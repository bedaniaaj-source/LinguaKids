import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";

const manifestSource = await readFile("dist/.vite/manifest.json", "utf8");
const manifest = JSON.parse(manifestSource);
const paths = new Set([
  "offline.html",
  "offline-library.json",
  "icons/linguakids-favicon-32.png",
  "manifest.webmanifest",
  "icons/linguakids-192.png",
  "icons/linguakids-512.png",
  "icons/linguakids-maskable-512.png",
  "icons/linguakids-apple-180.png",
  "icons/linguakids-wordmark.png",
  // The story reader uses this atlas. The other illustrations belong to the online workspace.
  "assets/animal-story-atlas.png",
  // Word Garden is also available from the download-only library.
  ...["garden", "cap", "map", "bag", "cat", "dog", "bird", "fish", "turtle"].map(name => `assets/adventure/mission-art/${name}.webp`),
  "assets/Baloo2-Variable.ttf",
]);
const visited = new Set();
function include(key) {
  if (visited.has(key)) return;
  visited.add(key);
  const entry = manifest[key];
  if (!entry) throw new Error(`Missing offline bundle entry ${key}`);
  for (const file of [entry.file, ...(entry.css || []), ...(entry.assets || [])]) paths.add(file);
  for (const dependency of entry.imports || []) include(dependency);
}
include("offline.html");
const shell = await readFile("dist/index.html", "utf8");
const libraryHash = createHash("sha256").update(await readFile(new URL(import.meta.url)));
let bytes = 0;
for (const path of paths) {
  const file = await readFile("dist/" + path);
  bytes += file.length;
  libraryHash.update(path).update(file);
}
const libraryVersion = libraryHash.digest("hex").slice(0, 16);
const hash = createHash("sha256").update(libraryVersion).update(manifestSource).update(shell);
const commit = process.env.RAILWAY_GIT_COMMIT_SHA;
if (/^[a-f0-9]{40}$/u.test(commit ?? "")) hash.update(commit);
// The classifier can change independently of Vite's hashed bundle files.
const classifierPath = "assets/object-detector/dinov2-small/classifier.json";
try {
  const classifier = await readFile("dist/" + classifierPath);
  hash.update(classifierPath).update(classifier);
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}
const urls = [...paths].map(path => "/" + path);
const version = hash.digest("hex").slice(0, 16);
const name = "linguakids-learning-library-" + libraryVersion;
const releaseTag = `<meta name="linguakids-release" content="${version}">`;
await writeFile("dist/index.html", shell.replace("</head>", `  ${releaseTag}\n  </head>`));
await writeFile("dist/release.json", JSON.stringify({version, libraryVersion}));
const worker = `
const NAME = ${JSON.stringify(name)};
const ASSETS = new Set(${JSON.stringify(urls)});
self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(NAME);
    try {
      await cache.addAll([...ASSETS].map(path => new Request(path, { cache: "reload" })));
    } catch (error) {
      await caches.delete(NAME);
      throw error;
    }
    await self.skipWaiting();
  })());
});
self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name !== NAME && name.startsWith("linguakids-learning-library-")) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});
self.addEventListener("fetch", event => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== self.location.origin) return;
  const appLaunch = !url.search || (url.searchParams.get("launch") === "android" &&
    [...url.searchParams].every(([key, value]) => (key === "launch" && value === "android") || (key === "open" && value === "practice")));
  if (event.request.mode === "navigate" && appLaunch && ["/", "/index.html"].includes(url.pathname)) {
    event.respondWith(fetch(event.request, { cache: "no-cache" }).catch(async () => {
      const cache = await caches.open(NAME);
      return await cache.match("/offline.html") || Response.error();
    }));
    return;
  }
  if (!ASSETS.has(url.pathname)) return;
  event.respondWith((async () => {
    const cache = await caches.open(NAME);
    return await cache.match(url.pathname) || fetch(event.request);
  })());
});
`;
await writeFile("dist/linguakids-library-sw.js", worker);
console.log(`Offline Library includes ${urls.length} files (${(bytes / 1024 / 1024).toFixed(1)} MB).`);
