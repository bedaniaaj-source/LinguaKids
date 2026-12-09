import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";

const checksums = JSON.parse(await readFile("scripts/railway-assets-checksums.json", "utf8"));
for (const [path, expected] of Object.entries(checksums)) {
  const actual = createHash("sha256").update(await readFile(`public/${path}`)).digest("hex");
  if (actual !== expected) throw new Error(`Static release asset integrity check failed: ${path}`);
}

console.log(`Verified ${Object.keys(checksums).length} browser model and voice files.`);
