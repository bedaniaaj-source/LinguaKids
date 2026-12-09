import {browser, cast, div, expandDims, sub, tidy} from "@tensorflow/tfjs-core";
import {loadLayersModel, model} from "@tensorflow/tfjs-layers";
import head from "./object-verifier-model.json";

const MODEL_URL = import.meta.env.DEV
  ? "/assets/object-detector/mobilenet-050/model.json"
  : "/assets/object-detector/mobilenet-050-16bit/model.json";
const INPUT_SIZE = 224;
let networkPromise;
let extractor;

function loadNetwork() {
  networkPromise ??= loadLayersModel(MODEL_URL).catch(error => {
    networkPromise = undefined;
    throw error;
  });
  return networkPromise;
}

function loadExtractor() {
  extractor ??= loadNetwork().then(network =>
    model({inputs: network.inputs, outputs: network.getLayer("global_average_pooling2d_1").output}),
  ).catch(error => {
    extractor = undefined;
    throw error;
  });
  return extractor;
}

export function warmObjectVerifier() {
  return loadNetwork();
}

function crop(canvas, box) {
  const left = Math.max(0, Math.round((box.left - box.width * .10) * canvas.width / 100));
  const top = Math.max(0, Math.round((box.top - box.height * .10) * canvas.height / 100));
  const right = Math.min(canvas.width, Math.round((box.left + box.width * 1.10) * canvas.width / 100));
  const bottom = Math.min(canvas.height, Math.round((box.top + box.height * 1.10) * canvas.height / 100));
  const tile = document.createElement("canvas");
  tile.width = tile.height = INPUT_SIZE;
  tile.getContext("2d").drawImage(canvas, left, top, right - left, bottom - top, 0, 0, INPUT_SIZE, INPUT_SIZE);
  return tile;
}

function predictTile(network, tile) {
  return tidy(() => {
    const pixels = cast(browser.fromPixels(tile), "float32");
    return network.predict(expandDims(sub(div(pixels, 127.5), 1), 0));
  });
}

async function rankLabels(network, tile, classifier) {
  const prediction = predictTile(network, tile);
  try {
    const features = await prediction.data();
    const norm = Math.hypot(...features);
    if (!norm) return [];
    const scores = classifier.weights.map((weights, row) =>
      classifier.bias[row] + weights.reduce((sum, weight, i) => sum + weight * features[i] / norm, 0));
    const max = Math.max(...scores);
    const mass = scores.map(score => Math.exp(score - max));
    const total = mass.reduce((sum, value) => sum + value, 0);
    return mass.map((value, index) => ({label: classifier.classes[index], probability: value / total}))
      .sort((a, b) => b.probability - a.probability);
  } finally {
    prediction.dispose();
  }
}

function alternateTile(tile, mirrored) {
  const alternativeView = document.createElement("canvas");
  alternativeView.width = alternativeView.height = INPUT_SIZE;
  const context = alternativeView.getContext("2d");
  if (mirrored) {
    context.translate(INPUT_SIZE, 0);
    context.scale(-1, 1);
  } else {
    context.translate(0, INPUT_SIZE);
    context.rotate(-Math.PI / 2);
  }
  context.drawImage(tile, 0, 0);
  return alternativeView;
}

async function verifyCrop(canvas, box, classifier, mirrored = false) {
  const network = await loadExtractor();
  const tile = crop(canvas, box);
  const [first, second] = await rankLabels(network, tile, classifier);
  if (!first || first.label === "other" || first.probability < classifier.threshold ||
      first.probability - second.probability < classifier.margin) return null;

  const [alternative] = await rankLabels(network, alternateTile(tile, mirrored), classifier);
  const sameLabel = alternative?.label === first.label;
  const confident = alternative?.probability >= classifier.rotationThreshold;
  if (mirrored) return sameLabel && confident ? first : null;
  return confident && !sameLabel ? null : first;
}

export async function verifyObject(canvas, box) {
  return (await verifyCrop(canvas, box, head))?.label ?? null;
}

export async function verifyWideObject(canvas, box) {
  const {default: classifier} = await import("./wide-object-verifier-model.json");
  return verifyCrop(canvas, box, classifier, true);
}

async function petScores(network, tile) {
  const prediction = predictTile(network, tile);
  try {
    const scores = await prediction.data();
    if (scores.length !== 1000) return null;
    const sum = (start, end) => scores.subarray(start, end).reduce((total, score) => total + score, 0);
    // Zero-based ImageNet classes 151–268 are domestic dogs and 281–285 are domestic cats.
    return {dog: sum(151, 269), cat: sum(281, 286)};
  } finally {
    prediction.dispose();
  }
}

export async function verifyPet(canvas, box) {
  const network = await loadNetwork();
  const tile = crop(canvas, box);
  const primary = await petScores(network, tile);
  if (!primary) return null;
  const label = primary.dog >= .9 ? "dog" : primary.cat >= .9 ? "cat" : null;
  const isClearlyNotPet = scores => scores && scores.dog + scores.cat < .10;
  if (!label && !isClearlyNotPet(primary)) return null;
  const mirrored = await petScores(network, alternateTile(tile, true));
  if (!label) return isClearlyNotPet(mirrored) ? {notPet: true} : null;
  return mirrored?.[label] >= .8 ? {label, probability: Math.min(primary[label], mirrored[label])} : null;
}
