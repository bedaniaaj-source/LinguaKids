// Compare production scanner bundles on labeled photos in a real browser.
const { readFile, stat } = require("node:fs/promises");
const { extname, resolve, sep } = require("node:path");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");

const mime = {
  ".js": "text/javascript", ".wasm": "application/wasm",
  ".json": "application/json", ".jpg": "image/jpeg",
};

function overlap(a, b) {
  const width = Math.max(0, Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0]));
  const height = Math.max(0, Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1]));
  const intersection = width * height;
  return intersection / (a[2] * a[3] + b[2] * b[3] - intersection);
}

async function evaluate(browser, dataRoot, samples, dist, focused) {
  const manifest = JSON.parse(await readFile(resolve(dist, ".vite/manifest.json"), "utf8"));
  const path = manifest["src/scan-objects.js"].file;
  const context = await browser.newContext({serviceWorkers: "block"});
  const page = await context.newPage();
  const efficientAssets = new Set();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("http://linguakids.test/**", async route => {
    const pathname = new URL(route.request().url()).pathname;
    if (pathname === "/") return route.fulfill({body: "<!doctype html>", contentType: "text/html"});
    const root = pathname.startsWith("/images/") ? dataRoot : dist;
    const file = resolve(root, "." + pathname);
    if (!file.startsWith(root + sep) || !(await stat(file).catch(() => null))?.isFile()) {
      return route.fulfill({status: 404});
    }
    if (/vision_wasm.*\.wasm$|efficientdet_lite2\.tflite$/.test(file)) efficientAssets.add(pathname);
    return route.fulfill({path: file, contentType: mime[extname(file)] || "application/octet-stream"});
  });

  try {
    await page.goto("http://linguakids.test/");
    await page.evaluate(async path => { window.scan = (await import("/" + path)).scanObjects; }, path);
    const counts = { photos: samples.length, categories: new Set(samples.map(row => row.target.name)).size,
      shown: 0, confirmed: 0, wrongLabel: 0, unconfirmed: 0, targetFound: 0,
      retake: 0, firstConfirmed: 0, firstWrongLabel: 0 };
    const focusedCounts = {correct: 0, wrong: 0, retake: 0, falseShoes: 0, unknownRejected: 0};
    const confusions = new Map();
    for (const {file, target, annotations} of samples) {
      const objects = await page.evaluate(async ({file, focused}) => {
        const response = await fetch("/images/" + file);
        if (!response.ok) throw new Error("Missing benchmark image " + file);
        return (await window.scan(await response.blob(), {focused})).objects;
      }, {file, focused});
      if (!objects.length) counts.retake++;
      const first = objects.find(object => object.en !== "person") || objects[0];
      if (focused) {
        focusedCounts[first ? first.en === target.name ? "correct" : "wrong" : "retake"]++;
        if (first && first.en !== target.name) {
          const pair = `${target.name} → ${first.en}`;
          confusions.set(pair, (confusions.get(pair) ?? 0) + 1);
        }
        if (first?.en === "shoe" && target.name !== "shoe") focusedCounts.falseShoes++;
        if (!first && target.name === "other") focusedCounts.unknownRejected++;
        continue;
      }
      for (const object of objects) {
        const {left, top, width, height} = object.box;
        const box = [left, top, width, height].map(value => value / 100);
        const nearby = annotations.filter(annotation => overlap(box, annotation.box) >= .5);
        const correct = nearby.some(annotation => annotation.name === object.en);
        counts.shown++;
        if (correct) {
          counts.confirmed++;
          if (object === first) counts.firstConfirmed++;
        } else if (nearby.length) {
          counts.wrongLabel++;
          if (object === first) counts.firstWrongLabel++;
        } else {
          counts.unconfirmed++;
        }
      }
      if (objects.some(object => {
        const {left, top, width, height} = object.box;
        return object.en === target.name && overlap([left, top, width, height].map(value => value / 100), target.box) >= .5;
      })) counts.targetFound++;
    }
    const blankCount = await page.evaluate(async focused => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 384;
      return (await window.scan(await new Promise(resolve => canvas.toBlob(resolve, "image/png")), {focused})).objects.length;
    }, focused);
    if (blankCount || errors.length) throw new Error(JSON.stringify({blankCount, errors}));
    if (manifest["src/efficientdet.js"] && efficientAssets.size !== 2) {
      throw new Error("The upgraded scanner did not load both EfficientDet assets");
    }
    console.log(JSON.stringify({
      dist, ...(focused ? {photos: counts.photos, categories: counts.categories, ...focusedCounts,
        confusions: Object.fromEntries([...confusions].sort((a, b) => b[1] - a[1]))} : counts),
      efficientAssets: [...efficientAssets],
    }, null, 2));
  } finally {
    await context.close();
  }
}

async function main() {
  const args = process.argv.slice(2);
  const focused = args.includes("--focused");
  const [data, split, ...builds] = args.filter(arg => arg !== "--focused");
  if (!data || !split || !builds.length) {
    throw new Error("Usage: node evaluate_object_scanner.cjs [--focused] <data directory> <manifest.json|reserve.json> <dist> [<dist>]");
  }
  const {samples} = JSON.parse(await readFile(resolve(data, split), "utf8"));
  const browser = await chromium.launch({channel: process.env.PLAYWRIGHT_CHANNEL || "msedge"});
  try {
    for (const dist of builds) await evaluate(browser, resolve(data), samples, resolve(dist), focused);
  } finally {
    await browser.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
