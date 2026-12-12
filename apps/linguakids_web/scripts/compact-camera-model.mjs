import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';

async function compactModel(name) {
  const models = 'dist/assets/object-detector';
  const source = join(models, name);
  const destination = join(models, name + '-16bit');
  const model = JSON.parse(await readFile(join(source, 'model.json'), 'utf8'));
  let originalBytes = 0;
  let compactBytes = 0;

  await mkdir(destination, { recursive: true });
  for (const [index, group] of model.weightsManifest.entries()) {
    const shard = Buffer.concat(await Promise.all(group.paths.map(path => readFile(join(source, path)))));
    originalBytes += shard.length;
    let offset = 0;
    const weights = [];
    for (const weight of group.weights) {
      const count = weight.shape.reduce((product, size) => product * size, 1);
      const bytesPerElement = { float32: 4, int32: 4, bool: 1, uint8: 1, uint16: 2 }[weight.quantization?.dtype ?? weight.dtype];
      if (!bytesPerElement || offset + count * bytesPerElement > shard.length) {
        throw new Error('Unexpected camera weight format for ' + weight.name);
      }
      const original = shard.subarray(offset, offset + count * bytesPerElement);
      offset += original.length;
      if (weight.dtype !== 'float32' || weight.quantization || weight.shape.length < 2 || !count) {
        weights.push(original);
        continue;
      }
      let min = Infinity;
      let max = -Infinity;
      for (let i = 0; i < original.length; i += 4) {
        const value = original.readFloatLE(i);
        min = Math.min(min, value);
        max = Math.max(max, value);
      }
      if (!Number.isFinite(min) || !Number.isFinite(max)) {
        throw new Error('Invalid camera weights for ' + weight.name);
      }
      const scale = (max - min) / 65535 || 1;
      const compact = Buffer.alloc(count * 2);
      for (let i = 0; i < count; i++) {
        const value = Math.round((original.readFloatLE(i * 4) - min) / scale);
        compact.writeUInt16LE(Math.max(0, Math.min(65535, value)), i * 2);
      }
      weight.quantization = { dtype: 'uint16', min, scale };
      weights.push(compact);
    }
    if (offset !== shard.length) throw new Error('Camera weights did not match their manifest.');
    const compact = Buffer.concat(weights);
    compactBytes += compact.length;
    const shardSize = 4 * 1024 * 1024;
    group.paths = [];
    for (let offset = 0; offset < compact.length; offset += shardSize) {
      const name = 'group-' + (index + 1) + '-part-' + (group.paths.length + 1) + '.bin';
      await writeFile(join(destination, name), compact.subarray(offset, offset + shardSize));
      group.paths.push(name);
    }
  }
  await writeFile(join(destination, 'model.json'), JSON.stringify(model));
  console.log(name + ' weights reduced from ' + originalBytes + ' to ' + compactBytes + ' bytes.');
}

await compactModel('ssdlite-mobilenet-v2');
await compactModel('mobilenet-050');

const assets = 'dist/assets';
for (const name of await readdir(assets)) {
  if (!/^vision_wasm_.*\.wasm$/.test(name)) continue;
  const asset = join(assets, name);
  await writeFile(asset + '.gz', gzipSync(await readFile(asset), { level: 6 }));
}

const runtimeName = (await readdir(assets)).find(name => /^ort-wasm-simd-threaded-[\w-]+\.wasm$/.test(name));
if (!runtimeName) throw new Error('Camera ONNX runtime is missing.');
const encoder = await readFile(join(assets, 'object-detector/dinov2-small/model_quantized.onnx'));
const runtime = await readFile(join(assets, runtimeName));
const archive = gzipSync(Buffer.concat([encoder, runtime]));
const encoderVersion = createHash('sha256').update(encoder).digest('hex').slice(0, 16);
const partFolder = join(assets, runtimeName + '.parts-v1-' + encoderVersion);
const partBytes = 512 * 1024;
const parts = [];
await mkdir(partFolder, {recursive: true});
for (let offset = 0; offset < archive.length; offset += partBytes) {
  const part = archive.subarray(offset, offset + partBytes);
  const sha256 = createHash('sha256').update(part).digest('hex');
  await writeFile(join(partFolder, sha256 + '.bin'), part);
  parts.push({bytes: part.length, sha256});
}
await writeFile(join(partFolder, 'manifest.json'), JSON.stringify({
  modelBytes: encoder.length, runtimeBytes: runtime.length, parts,
}));
console.log(`Camera encoder and runtime: ${encoder.length + runtime.length} → ${archive.length} bytes in ${parts.length} parts.`);
