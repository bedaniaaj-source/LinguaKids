// Extract MobileNet features from the public dataset crops prepared by Python.
const {readFileSync, writeFileSync} = require("node:fs");
const {createRequire} = require("node:module");
const {join, resolve} = require("node:path");
const web = resolve(__dirname, "../../apps/linguakids_web");
const requireWeb = createRequire(join(web, "package.json"));
const tf = requireWeb("@tensorflow/tfjs-core");
const {model, loadLayersModel} = requireWeb("@tensorflow/tfjs-layers");
requireWeb("@tensorflow/tfjs-backend-cpu");
requireWeb("@tensorflow/tfjs-backend-wasm");
const options = process.argv.slice(3);
const customModel = options.find(option => option !== "--wide");
const modelDir = customModel
  ? resolve(customModel)
  : join(web, "public/assets/object-detector/mobilenet-050");
const dataset = resolve(process.argv[2]);
const pixels = 224 * 224 * 3;

async function main() {
  await tf.setBackend("wasm");
  const graph = JSON.parse(readFileSync(join(modelDir, "model.json"), "utf8"));
  const weights = readFileSync(join(modelDir, "weights"));
  const network = await loadLayersModel(tf.io.fromMemory({
    modelTopology: graph.modelTopology,
    weightSpecs: graph.weightsManifest[0].weights,
    weightData: weights.buffer.slice(weights.byteOffset, weights.byteOffset + weights.byteLength),
  }));
  const extractor = model({inputs: network.inputs, outputs: network.getLayer("global_average_pooling2d_1").output});
  const samples = JSON.parse(readFileSync(join(dataset, "samples.json"), "utf8"));
  const augmented = samples.map(sample => ({...sample,
    rotation: sample.split === "validation" ? "clockwise" : "counterclockwise",
  }));
  if (options.includes("--wide")) augmented.push(...samples.map(sample => ({...sample, rotation: "mirror"})));
  samples.push(...augmented);
  for (let offset = 0; offset < samples.length; offset += 16) {
    const batch = samples.slice(offset, offset + 16);
    const data = new Float32Array(batch.length * pixels);
    batch.forEach((sample, index) => {
      const image = readFileSync(join(dataset, sample.file));
      if (image.length !== pixels) throw new Error(`Invalid RGB crop: ${sample.file}`);
      for (let y = 0; y < 224; y++) {
        for (let x = 0; x < 224; x++) {
          let source = y * 224 + x;
          if (sample.rotation === "clockwise") source = (223 - x) * 224 + y;
          if (sample.rotation === "counterclockwise") source = x * 224 + 223 - y;
          if (sample.rotation === "mirror") source = y * 224 + 223 - x;
          const target = index * pixels + (y * 224 + x) * 3;
          for (let c = 0; c < 3; c++) data[target + c] = image[3 * source + c] / 127.5 - 1;
        }
      }
    });
    const features = tf.tidy(() => extractor.predict(tf.tensor4d(data, [batch.length, 224, 224, 3])));
    const values = await features.array();
    features.dispose();
    batch.forEach((sample, index) => { sample.features = values[index]; });
    if (offset % 64 === 0) console.log(`Embedded ${offset + batch.length}/${samples.length} crops`);
  }
  writeFileSync(join(dataset, "embeddings.json"), JSON.stringify(samples));
}

main().catch(error => { console.error(error); process.exitCode = 1; });
