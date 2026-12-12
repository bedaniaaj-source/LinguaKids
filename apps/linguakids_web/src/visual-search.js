import {env, InferenceSession, Tensor} from "onnxruntime-web/wasm";
import ortModule from "../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.mjs?url";
import ortWasm from "../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm?url";
import {objectVocabulary} from "./object-vocabulary";
import {loadCameraModel, visualModelFolder} from "./camera-model-assets";
import {downloadVisualAssets} from "./visual-model-download";
import {chooseEverydayMatch, chooseFocusedMatch, chooseForegroundLabel, chooseVisualMatch, foregroundCandidate, MIN_REFERENCE_SIMILARITY} from "./visual-search-policy";

const BASE = "/assets/object-detector/dinov2-small/";
const SIZE = 224;
const MEAN = [.485, .456, .406];
const STD = [.229, .224, .225];
const COMMONS_API = "https://commons.wikimedia.org/w/api.php";
const MEDIA_HOSTS = new Set(["thumb.wikimedia.org", "upload.wikimedia.org"]);
const COMMONS_CATEGORIES = {
  bowl: "Bowls", cup: "Cups", dog: "Dogs", cat: "Cats", box: "Boxes",
  glasses: "Eyeglasses", stapler: "Staplers", flashlight: "Flashlights",
  guitar: "Guitars", kettle: "Kettles", flower: "Flowers", camera: "Cameras",
  helmet: "Helmets", mango: "Mangoes", grapes: "Grapes", lemon: "Lemons",
  pineapple: "Pineapples", watermelon: "Watermelons", bottle: "Bottles",
  umbrella: "Umbrellas", "soap dispenser": "Soap dispensers", "cell phone": "Mobile phones",
  pen: "Ballpoint pens", pencil: "Pencils", ruler: "Rulers",
  "walis tambo": "Walis Tambô (reed broom)", dustpan: "Dustpans",
  "drinking glass": "Drinking glasses", "computer monitor": "Computer monitors",
};
let model;
let downloadProgress;
let hasRuntime = false;
const progressListeners = new Set();
const referenceCache = new Map();

env.wasm.numThreads = 1;
env.wasm.wasmPaths = {mjs: ortModule, wasm: ortWasm};

async function visualAssets() {
  if (import.meta.env.DEV || !globalThis.DecompressionStream || !globalThis.crypto?.subtle) {
    return {modelBytes: await loadCameraModel("dinov2")};
  }
  return downloadVisualAssets(visualModelFolder(ortWasm), percent => {
    downloadProgress = percent;
    for (const listener of progressListeners) listener(percent);
  });
}

async function getModel() {
  model ??= (async () => {
    const [response, {modelBytes, runtimeBytes}] = await Promise.all([
      fetch(BASE + "classifier.json", {
        cache: globalThis.navigator?.onLine === false ? "force-cache" : "no-cache",
      }),
      visualAssets(),
    ]);
    if (!response.ok) throw new Error("Visual classifier is unavailable");
    const classifier = await response.json();
    if (runtimeBytes && !hasRuntime) env.wasm.wasmBinary = runtimeBytes;
    const session = await InferenceSession.create(modelBytes, {executionProviders: ["wasm"]});
    hasRuntime = true;
    delete env.wasm.wasmBinary;
    return [session, classifier];
  })().catch(error => {
    model = undefined;
    downloadProgress = undefined;
    throw error;
  });
  return model;
}

export async function prepareVisualModel(onProgress) {
  progressListeners.add(onProgress);
  try {
    if (downloadProgress !== undefined) onProgress(downloadProgress);
    await getModel();
  } finally {
    progressListeners.delete(onProgress);
  }
}

function dot(a, b) {
  return a.reduce((sum, value, index) => sum + value * b[index], 0);
}

function region(width, height, target, fractions) {
  if (!target) return {x: 0, y: 0, width, height};
  const landscape = width >= height;
  const [widthFraction, heightFraction] = fractions ?? (landscape ? [.74, .96] : [.96, .74]);
  const cropWidth = Math.max(1, Math.round(width * widthFraction));
  const cropHeight = Math.max(1, Math.round(height * heightFraction));
  const start = (value, dimension, crop) => Math.max(0, Math.min(dimension - crop,
    Math.round(value * dimension / 100 - crop / 2)));
  return {x: start(target.x, width, cropWidth), y: start(target.y, height, cropHeight),
    width: cropWidth, height: cropHeight};
}

async function embed(session, blob, target, fractions) {
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIZE;
  const context = canvas.getContext("2d", {willReadFrequently: true});
  const crop = region(bitmap.width, bitmap.height, target, fractions);
  const box = {left: crop.x * 100 / bitmap.width, top: crop.y * 100 / bitmap.height,
    width: crop.width * 100 / bitmap.width, height: crop.height * 100 / bitmap.height};
  try {
    context.drawImage(bitmap, crop.x, crop.y, crop.width, crop.height, 0, 0, SIZE, SIZE);
  } finally {
    bitmap.close();
  }
  const rgba = context.getImageData(0, 0, SIZE, SIZE).data;
  let sum = 0;
  let squared = 0;
  const sampleCount = SIZE * SIZE / 16;
  for (let i = 0; i < rgba.length; i += 64) {
    const light = .21 * rgba[i] + .72 * rgba[i + 1] + .07 * rgba[i + 2];
    sum += light;
    squared += light * light;
  }
  if (squared / sampleCount - (sum / sampleCount) ** 2 < 12) return null;
  const values = new Float32Array(3 * SIZE * SIZE);
  for (let channel = 0; channel < 3; channel++) {
    for (let pixel = 0; pixel < SIZE * SIZE; pixel++) {
      values[channel * SIZE * SIZE + pixel] = (rgba[pixel * 4 + channel] / 255 - MEAN[channel]) / STD[channel];
    }
  }
  const input = new Tensor("float32", values, [1, 3, SIZE, SIZE]);
  try {
    const {last_hidden_state: output} = await session.run({pixel_values: input});
    try {
      const cls = output.data.slice(0, output.dims.at(-1));
      const norm = Math.hypot(...cls);
      if (!norm) throw new Error("Empty object features");
      return {features: cls.map(value => value / norm), box};
    } finally {
      output.dispose();
    }
  } finally {
    input.dispose();
  }
}

function rank(features, classifier) {
  const scores = classifier.weights.map((row, i) => dot(row, features) + classifier.bias[i]);
  const peak = Math.max(...scores);
  const mass = scores.map(score => Math.exp(score - peak));
  const total = mass.reduce((a, b) => a + b, 0);
  return mass.map((value, i) => ({label: classifier.classes[i], score: value / total}))
    .sort((a, b) => b.score - a.score);
}

function schoolItem(features, classifier) {
  if (!classifier) return null;
  const [first, second] = rank(features, classifier);
  const threshold = classifier.thresholds[first?.label];
  return threshold !== undefined && first.score >= threshold && first.score - second.score >= classifier.margin
    ? first : null;
}

const SCHOOL_OBJECT_LABELS = new Set(["eraser", "pencil", "twig broom", "ladle"]);

async function findThinForeground(session, photo, target, classifier) {
  for (const [primary, confirmation] of [
    [[.94, .28], [.94, .36]],
    [[.28, .94], [.36, .94]],
  ]) {
    const view = await embed(session, photo, target, primary);
    if (!view) continue;
    const ranked = rank(view.features, classifier);
    if (!foregroundCandidate(ranked)) continue;
    const second = await embed(session, photo, target, confirmation);
    if (!second) continue;
    const match = chooseForegroundLabel(ranked, rank(second.features, classifier));
    if (match) return {...view, match};
  }
  return null;
}

function mediaUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || !MEDIA_HOSTS.has(url.hostname)) return null;
    url.search = "";
    return url.href;
  } catch {
    return null;
  }
}

async function findReferenceUrls(label, fromCategory, options) {
  const search = fromCategory ? {
    generator: "categorymembers", gcmlimit: "12", gcmtype: "file", gcmnamespace: "6",
    gcmtitle: "Category:" + (COMMONS_CATEGORIES[label] ?? label[0].toUpperCase() + label.slice(1) + "s"),
  } : {
    generator: "search", gsrnamespace: "6", gsrlimit: "8",
    gsrsearch: `intitle:"${label}" filetype:bitmap`,
  };
  const query = new URLSearchParams({
    action: "query", ...search, prop: "imageinfo", iiprop: "url|mime",
    iiurlwidth: "320", format: "json", formatversion: "2", origin: "*",
  });
  const response = await fetch(COMMONS_API + "?" + query, {...options, signal: AbortSignal.timeout(4000)});
  if (!response.ok) return [];
  const result = await response.json();
  return (result.query?.pages ?? []).sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
    .flatMap(page => page.imageinfo ?? [])
    .filter(image => ["image/jpeg", "image/png"].includes(image.mime))
    .map(image => mediaUrl(image.thumburl)).filter(Boolean);
}

async function fetchReferences(session, label, classifier) {
  const options = {credentials: "omit", referrerPolicy: "no-referrer", redirect: "error"};
  const category = await findReferenceUrls(label, true, options).catch(() => []);
  const additional = category.length < 3 ? await findReferenceUrls(label, false, options).catch(() => []) : [];
  const urls = [...new Set([...category, ...additional])].slice(0, 5);
  const attempts = await Promise.allSettled(urls.map(async url => {
    const image = await fetch(url, {...options, signal: AbortSignal.timeout(4000)});
    if (!image.ok) throw new Error("Could not load the public image");
    const blob = await image.blob();
    if (!["image/jpeg", "image/png"].includes(blob.type) || blob.size > 1_000_000) throw new Error("Invalid public image");
    const reference = await embed(session, blob);
    if (!reference || !rank(reference.features, classifier).slice(0, 3)
      .some(item => item.label === label && item.score >= .12)) return null;
    return reference.features;
  }));
  return attempts.flatMap(attempt => attempt.status === "fulfilled" && attempt.value ? [attempt.value] : []);
}

function referencesFor(session, label, classifier) {
  if (!referenceCache.has(label)) {
    referenceCache.set(label, fetchReferences(session, label, classifier).catch(() => []).then(features => {
      if (!features.length) referenceCache.delete(label);
      return features;
    }));
  }
  return referenceCache.get(label);
}

const loadEverydayClassifier = () => import("./everyday-object-model.json").then(module => module.default);

function everydayMatch(first, alternate, classifier, detected) {
  const match = chooseEverydayMatch(rank(first.features, classifier),
    alternate ? rank(alternate.features, classifier) : null, classifier, detected);
  return match && Object.hasOwn(objectVocabulary, match.label) ? match : null;
}

async function confirmEverydayDetail(session, photo, target, ranked, classifier, detected) {
  const point = target ?? {x: 50, y: 50};
  const views = target ? [[.82, .92]] : [[.92, .96], [.82, .92]];
  for (const crop of views) {
    const alternate = await embed(session, photo, point, crop);
    const match = alternate && chooseEverydayMatch(ranked, rank(alternate.features, classifier), classifier, detected);
    if (match) return match;
  }
  return null;
}

export async function refinePhotoObject(photo, target, detected) {
  const [session] = await getModel();
  const first = await embed(session, photo, target, target ? [.68, .76] : undefined);
  if (!first) return null;
  const classifier = await loadEverydayClassifier();
  const ranked = rank(first.features, classifier);
  const candidate = chooseVisualMatch(ranked, new Map(), classifier);
  if (!candidate || candidate.label === detected || !Object.hasOwn(objectVocabulary, candidate.label)) return null;
  const match = await confirmEverydayDetail(session, photo, target, ranked, classifier, detected);
  return match ? {en: match.label, fil: objectVocabulary[match.label], score: match.score, box: first.box} : null;
}

export async function suggestPhotoObjects(photo, target) {
  const [session, classifier] = await getModel();
  const crop = await embed(session, photo, target, target ? [.68, .76] : undefined);
  if (!crop) return [];
  const [first, second] = rank(crop.features, classifier);
  const useful = item => item && !["person", "other"].includes(item.label) &&
    Object.hasOwn(objectVocabulary, item.label);
  if (!useful(first) || !useful(second) || first.score < .38 || second.score < .18 ||
      first.score + second.score < .72 || first.score - second.score >= classifier.margin) return [];
  return [first, second].map(({label}) => ({en: label, fil: objectVocabulary[label], box: crop.box}));
}

export async function searchPhotoObjects(photo, target, {online = true} = {}) {
  const [session, classifier] = await getModel();
  const schoolBaseline = classifier.schoolBaseline && {...classifier.schoolBaseline, classes: classifier.classes};
  const foreground = target ? await findThinForeground(session, photo, target, schoolBaseline ?? classifier) : null;
  const captured = foreground ?? await embed(session, photo, target, target ? [.68, .76] : undefined);
  if (!captured) return null;
  const {features, box} = captured;
  const ranked = foreground ? [foreground.match] : rank(features, classifier);
  const wide = target && !foreground ? await embed(session, photo, target, [.82, .92]) : null;
  const focused = wide ? chooseFocusedMatch(ranked, rank(wide.features, classifier), classifier) : null;
  const previous = target ? focused : chooseVisualMatch(ranked, new Map(), classifier);
  const baselineRanked = !foreground && schoolBaseline ? rank(features, schoolBaseline) : null;
  const baselineMatch = baselineRanked && (target
    ? wide && chooseFocusedMatch(baselineRanked, rank(wide.features, schoolBaseline), schoolBaseline)
    : chooseVisualMatch(baselineRanked, new Map(), schoolBaseline));
  const schoolMatch = SCHOOL_OBJECT_LABELS.has(baselineMatch?.label) ? baselineMatch : null;
  const preferred = schoolMatch ?? previous;
  const everydayClassifier = !foreground && (!target || wide) ? await loadEverydayClassifier().catch(() => null) : null;
  let everyday = everydayClassifier && everydayMatch(captured, wide, everydayClassifier, target ? preferred?.label : undefined);
  if (!target && everyday && preferred && everyday.label !== preferred.label) {
    everyday = await confirmEverydayDetail(session, photo, null, rank(features, everydayClassifier), everydayClassifier, preferred.label)
      .catch(() => null);
  }
  if (everyday) {
    const vectors = online && navigator.onLine !== false ? await referencesFor(session, everyday.label, everydayClassifier) : [];
    return {en: everyday.label, fil: objectVocabulary[everyday.label], score: everyday.score, box,
      referenceSource: vectors.some(vector => dot(features, vector) >= MIN_REFERENCE_SIMILARITY) ? "wikimedia" : undefined};
  }
  if (schoolMatch) {
    return {en: schoolMatch.label, fil: objectVocabulary[schoolMatch.label], score: schoolMatch.score, box};
  }
  if (!foreground && !(schoolBaseline ? baselineMatch : previous)) {
    const specialist = schoolItem(features, classifier.schoolObjects);
    if (specialist && (!target || wide && schoolItem(wide.features, classifier.schoolObjects)?.label === specialist.label)) {
      return {en: specialist.label, fil: objectVocabulary[specialist.label], score: specialist.score, box};
    }
  }
  if (target && !foreground && !focused) return null;
  const references = new Map();
  if (online && navigator.onLine !== false && ranked[0]?.label !== "other") {
    await Promise.all(ranked.slice(0, 2).filter(item => item.score >= .18 && Object.hasOwn(objectVocabulary, item.label))
      .map(async item => {
        const vectors = await referencesFor(session, item.label, classifier);
        if (vectors.length) references.set(item.label, Math.max(...vectors.map(value => dot(features, value))));
      }));
  }
  const match = foreground
    ? {...foreground.match, online: references.get(foreground.match.label) >= MIN_REFERENCE_SIMILARITY}
    : focused ? {...focused, online: references.get(focused.label) >= MIN_REFERENCE_SIMILARITY}
      : chooseVisualMatch(ranked, references, classifier);
  return match && Object.hasOwn(objectVocabulary, match.label)
    ? {en: match.label, fil: objectVocabulary[match.label], score: match.score, box,
      referenceSource: match.online ? "wikimedia" : undefined}
    : null;
}
