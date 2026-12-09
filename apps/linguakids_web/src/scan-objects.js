import {load} from "@tensorflow-models/coco-ssd";
import {getBackend, setBackend} from "@tensorflow/tfjs-core";
import {setWasmPaths} from "@tensorflow/tfjs-backend-wasm";
import "@tensorflow/tfjs-backend-cpu";
import wasm from "@tensorflow/tfjs-backend-wasm/dist/tfjs-backend-wasm.wasm?url";
import wasmSimd from "@tensorflow/tfjs-backend-wasm/dist/tfjs-backend-wasm-simd.wasm?url";
import wasmThreaded from "@tensorflow/tfjs-backend-wasm/dist/tfjs-backend-wasm-threaded-simd.wasm?url";
import {objectVocabulary} from "./object-vocabulary";
import {withPhotoTimeout} from "./photo-timeout";

const MODEL_URL = import.meta.env.DEV
  ? "/assets/object-detector/ssdlite-mobilenet-v2/model.json"
  : "/assets/object-detector/ssdlite-mobilenet-v2-16bit/model.json";
const DETECTOR_TIMEOUT_MS = 14_000;
const FOCUSED_DETECTOR_TIMEOUT_MS = 25_000;
const PET_CONFIRMATION_TIMEOUT_MS = 3_000;
const MIN_CONFIDENCE = 0.60;
const MIN_VERIFIER_CANDIDATE_SCORE = 0.45;
const WHOLE_IMAGE_AGREEMENT_SCORE = 0.35;
const EFFICIENTDET_ONLY_SCORE = 0.72;
const FOCUSED_CANDIDATE_SCORE = 0.50;
const FOCUSED_VERIFIER_SCORE = 0.90;
const COCO_SSD_ONLY_SCORE = 0.95;
const EFFICIENTDET_CONFLICT_SCORE = 0.50;
const LONG_EDGE = 512;
const CHECK_EDGE = 250;
const MIN_FOCUSED_AREA = 400; // 4% of the area inside the selected frame.
const MIN_FOCUSED_PERSON_AREA = 5000;
const VERIFY_LABELS = new Set(["bottle", "book", "cell phone"]);
const PET_LABELS = new Set(["cat", "dog"]);
const ACCESSORY_LABELS = new Set(["handbag", "backpack", "suitcase"]);
const CONTAINER_LABELS = new Set(["bottle", "cup", "bowl", "vase"]);
const EXTRA_LABELS = new Set(["shoe", "box", "can", "jug", "jar", "eraser", "pencil", "pencil case",
  "pen", "ruler", "calculator", "tablet", "headphones", "watch"]);
const FULL_IMAGE = {left: 0, top: 0, width: 100, height: 100};
let detector;
let backend;
let compactVerifier;

setWasmPaths({
  "tfjs-backend-wasm.wasm": wasm,
  "tfjs-backend-wasm-simd.wasm": wasmSimd,
  "tfjs-backend-wasm-threaded-simd.wasm": wasmThreaded,
});

function prepareBackend() {
  backend ??= (async () => {
    try {
      if (!await setBackend("wasm")) await setBackend("cpu");
    } catch {
      await setBackend("cpu");
    }
  })().catch(error => {
    backend = undefined;
    throw error;
  });
  return backend;
}

async function getDetector() {
  detector ??= prepareBackend().then(() => load({base: "lite_mobilenet_v2", modelUrl: MODEL_URL})).catch(error => {
    detector = undefined;
    throw error;
  });
  return detector;
}

export async function warmObjectScanner({focused = false} = {}) {
  if (focused) {
    compactVerifier ??= prepareBackend().then(() => import("./object-verifier")).then(async verifier => {
      await verifier.warmObjectVerifier();
      return verifier;
    }).catch(error => {
      compactVerifier = undefined;
      throw error;
    });
    await compactVerifier.catch(() => {});
    return;
  }
  await Promise.allSettled([
    getDetector(), import("./efficientdet").then(({loadEfficientDetector}) => loadEfficientDetector()),
  ]);
}

function drawPhoto(image, longEdge) {
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, longEdge / Math.max(image.width, image.height));
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas;
}

async function decodePhoto(photo) {
  try {
    return await createImageBitmap(photo);
  } catch (bitmapError) {
    const url = URL.createObjectURL(photo);
    try {
      const image = new Image();
      image.src = url;
      await image.decode();
      return image;
    } catch {
      throw Object.assign(new Error("The photo could not be decoded", {cause: bitmapError}), {code: "unreadable_photo"});
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}

async function detect(model, canvas) {
  try {
    return await model.detect(canvas, 12, MIN_VERIFIER_CANDIDATE_SCORE);
  } catch (error) {
    if (getBackend() === "cpu") throw error;
    await setBackend("cpu");
    return model.detect(canvas, 12, MIN_VERIFIER_CANDIDATE_SCORE);
  }
}

async function compressForSecondView(canvas) {
  const jpeg = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", .94));
  if (!jpeg) return canvas;
  const image = await createImageBitmap(jpeg);
  try {
    canvas.getContext("2d").drawImage(image, 0, 0);
    return canvas;
  } finally {
    image.close();
  }
}

function sameObject(a, b) {
  const commonWidth = Math.max(0, Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left));
  const commonHeight = Math.max(0, Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top));
  const commonArea = commonWidth * commonHeight;
  return commonArea > .45 * (a.width * a.height + b.width * b.height - commonArea);
}

function containsTarget(box, target) {
  return target.x >= box.left && target.x <= box.left + box.width &&
    target.y >= box.top && target.y <= box.top + box.height;
}

function namedObjects(predictions, canvas, threshold, target) {
  const objects = new Map();
  for (const match of predictions.sort((a, b) => b.score - a.score)) {
    const name = match.class;
    const minimum = threshold ?? (VERIFY_LABELS.has(name) ? MIN_VERIFIER_CANDIDATE_SCORE : MIN_CONFIDENCE);
    if (!Number.isFinite(match.score) || match.score < minimum || !Object.hasOwn(objectVocabulary, name) || objects.has(name)) continue;
    const [left, top, width, height] = match.bbox;
    const clamp = (value, max) => Math.min(1, Math.max(0, value / max));
    const x = clamp(left, canvas.width);
    const y = clamp(top, canvas.height);
    const boxWidth = clamp(left + width, canvas.width) - x;
    const boxHeight = clamp(top + height, canvas.height) - y;
    if (!(boxWidth > 0 && boxHeight > 0)) continue;
    const box = {left: x * 100, top: y * 100, width: boxWidth * 100, height: boxHeight * 100};
    if (target && (name === "person" || !containsTarget(box, target))) continue;
    objects.set(name, {en: name, fil: objectVocabulary[name], score: match.score, box});
  }
  return [...objects.values()];
}

async function findCocoSsdObjects(canvas, check, target) {
  const model = await getDetector();
  const first = namedObjects(await detect(model, canvas), canvas, MIN_VERIFIER_CANDIDATE_SCORE, target);
  const second = check ? await compressForSecondView(check)
    .then(view => detect(model, view))
    .then(predictions => namedObjects(predictions, check, undefined, target))
    .catch(() => []) : [];
  const objects = new Map();
  for (const candidate of first) {
    const conflicting = second.find(other => other.score >= MIN_CONFIDENCE &&
      other.en !== candidate.en && sameObject(other.box, candidate.box));
    const candidateNeedsCheck = VERIFY_LABELS.has(candidate.en);
    if (conflicting && !(candidateNeedsCheck && VERIFY_LABELS.has(conflicting.en))) continue;
    let item = candidate;
    if (candidateNeedsCheck) {
      const label = await import("./object-verifier")
        .then(({verifyObject}) => verifyObject(canvas, candidate.box)).catch(() => null);
      if (!label) continue;
      item = {...candidate, en: label, fil: objectVocabulary[label]};
    }
    if (!objects.has(item.en)) objects.set(item.en, item);
    if (objects.size === 5) break;
  }
  return [...objects.values()];
}

function checkWideObject(canvas, box) {
  return import("./object-verifier").then(({verifyWideObject}) => verifyWideObject(canvas, box)).catch(() => null);
}

function namedSuggestion({label, probability}, box) {
  return {en: label, fil: objectVocabulary[label], score: probability, box};
}

function isFocusedObject({box, en}) {
  const minimum = en === "person" ? MIN_FOCUSED_PERSON_AREA : MIN_FOCUSED_AREA;
  return box.width * box.height >= minimum &&
    Math.abs(box.left + box.width / 2 - 50) <= 30 && Math.abs(box.top + box.height / 2 - 50) <= 30;
}

async function verifyFocusedCandidate(item, canvas, target) {
  const strong = item.score >= EFFICIENTDET_ONLY_SCORE;
  if (item.score >= FOCUSED_VERIFIER_SCORE || item.en === "person" || PET_LABELS.has(item.en) ||
      (!target && !isFocusedObject(item))) return strong ? item : null;
  const match = await checkWideObject(canvas, item.box);
  if (match?.probability >= FOCUSED_VERIFIER_SCORE && Object.hasOwn(objectVocabulary, match.label) &&
      (strong || match.label === item.en)) return namedSuggestion(match, item.box);
  return strong ? item : null;
}

async function combineObjectDetections(cocoObjects, efficientObjects, canvas, focused, target) {
  const overlaps = (a, b) => sameObject(a.box, b.box);
  const agreed = cocoObjects.filter(item => efficientObjects.some(other =>
    other.en === item.en && overlaps(item, other) && Math.max(item.score, other.score) >= MIN_CONFIDENCE));
  const strongCoco = cocoObjects.filter(item => item.score >= COCO_SSD_ONLY_SCORE &&
    !efficientObjects.some(other => other.score >= EFFICIENTDET_CONFLICT_SCORE && other.en !== item.en && overlaps(item, other)));
  const selected = new Map();
  for (const item of [...agreed, ...strongCoco]) selected.set(item.en, item);
  const minimum = focused ? FOCUSED_CANDIDATE_SCORE : EFFICIENTDET_ONLY_SCORE;
  for (const item of efficientObjects) {
    if (selected.size >= 5 || item.score < minimum || selected.has(item.en) ||
        cocoObjects.some(other => other.score >= MIN_CONFIDENCE && other.en !== item.en && overlaps(item, other))) continue;
    if (VERIFY_LABELS.has(item.en)) {
      if (item.score < EFFICIENTDET_ONLY_SCORE) continue;
      const label = await import("./object-verifier")
        .then(({verifyObject}) => verifyObject(canvas, item.box)).catch(() => null);
      if (label !== item.en) continue;
      selected.set(item.en, item);
      continue;
    }
    const candidate = focused ? await verifyFocusedCandidate(item, canvas, target) : item;
    if (candidate && !selected.has(candidate.en)) selected.set(candidate.en, candidate);
  }
  return [...selected.values()];
}

function rankFocusedObjects(objects, target) {
  const importance = ({box, score}) => box.width * box.height * score;
  if (target) {
    const distance = ({box}) => Math.hypot(target.x - box.left - box.width / 2, target.y - box.top - box.height / 2);
    return objects.sort((a, b) => distance(a) - distance(b) || b.score - a.score);
  }
  return objects
    .filter(isFocusedObject)
    .sort((a, b) => Number(a.en === "person") - Number(b.en === "person") || importance(b) - importance(a));
}

async function checkTargetView(canvas, target, longScale, shortScale) {
  const wide = canvas.width >= canvas.height;
  const tile = document.createElement("canvas");
  tile.width = Math.max(1, Math.round(canvas.width * (wide ? longScale : shortScale)));
  tile.height = Math.max(1, Math.round(canvas.height * (wide ? shortScale : longScale)));
  const start = (position, length, size) => Math.max(0, Math.min(length - size, Math.round(position * length / 100 - size / 2)));
  const x = start(target.x, canvas.width, tile.width);
  const y = start(target.y, canvas.height, tile.height);
  tile.getContext("2d").drawImage(canvas, x, y, tile.width, tile.height, 0, 0, tile.width, tile.height);
  const detail = await checkWideObject(tile, FULL_IMAGE);
  if (!detail || detail.label === "person" || !Object.hasOwn(objectVocabulary, detail.label)) return null;
  const box = {left: x * 100 / canvas.width, top: y * 100 / canvas.height,
    width: tile.width * 100 / canvas.width, height: tile.height * 100 / canvas.height};
  return {...namedSuggestion(detail, box), evidence: "target-region"};
}

async function checkTappedObject(canvas, target) {
  // Two views keep the outline of the tapped object and trim different edges of the background.
  const detail = await checkTargetView(canvas, target, .74, .96);
  if (detail?.score >= .86) return [detail];
  const alternate = await checkTargetView(canvas, target, .86, .96);
  if (detail && alternate && detail.en !== alternate.en) return [];
  if (alternate?.score >= .86) return [alternate];
  if (detail?.score >= .80 && alternate?.score >= .80) return [detail.score >= alternate.score ? detail : alternate];
  const match = (detail?.score ?? 0) >= (alternate?.score ?? 0) ? detail : alternate;
  if (!match) return [];
  const context = await checkWideObject(canvas, FULL_IMAGE);
  return context?.label === match.en && context.probability >= .86 ? [match] : [];
}

async function compactTargetMatch(canvas, target, verifier) {
  const crop = {left: Math.max(0, Math.min(24, target.x - 38)),
    top: Math.max(0, Math.min(24, target.y - 38)), width:76, height:76};
  const pet = await verifier.verifyPet(canvas, crop);
  if (PET_LABELS.has(pet?.label) && pet.probability >= .85) {
    const confirmation = await verifier.verifyPet(canvas, FULL_IMAGE);
    if (confirmation?.label === pet.label && confirmation.probability >= .93) {
      return {...namedSuggestion(pet, crop), evidence: "confirmed-crop"};
    }
  }
  const detail = await checkTargetView(canvas, target, .74, .96);
  if (!detail || detail.score < .90 || !EXTRA_LABELS.has(detail.en)) return null;
  const wider = await checkTargetView(canvas, target, .86, .96);
  return wider?.en === detail.en && wider.score >= .90 ? detail : null;
}

async function checkObjectDetails(canvas, objects, focused, target) {
  const canSuggest = label => Object.hasOwn(objectVocabulary, label) && (focused || EXTRA_LABELS.has(label));
  const resolved = new Map();
  for (const item of objects) {
    let candidate = item;
    if (PET_LABELS.has(item.en)) {
      const match = await import("./object-verifier")
        .then(({verifyPet}) => verifyPet(canvas, item.box)).catch(() => null);
      if (match?.notPet) continue;
      if (match?.label && match.label !== item.en) candidate = namedSuggestion(match, item.box);
    } else if (focused && item.en === "book") {
      const match = await checkWideObject(canvas, item.box);
      if (match?.label === "box" && match.probability >= FOCUSED_VERIFIER_SCORE) candidate = namedSuggestion(match, item.box);
    } else if (ACCESSORY_LABELS.has(item.en)) {
      const match = await checkWideObject(canvas, item.box);
      if (match?.label === "shoe" && match.probability >= .84) candidate = namedSuggestion(match, item.box);
      else if (item.en === "handbag" && match?.label !== "handbag") continue;
    } else if (CONTAINER_LABELS.has(item.en)) {
      const match = await checkWideObject(canvas, item.box);
      if (["jar", "jug", "can"].includes(match?.label) && match.probability >= .86) candidate = namedSuggestion(match, item.box);
    }
    if (!resolved.has(candidate.en)) resolved.set(candidate.en, candidate);
    if (focused && candidate.en !== "person") return [candidate];
  }
  if (target) return checkTappedObject(canvas, target);
  if (![...resolved.keys()].some(label => label !== "person")) {
    const match = await checkWideObject(canvas, FULL_IMAGE);
    if (match && canSuggest(match.label) && match.probability >= .84) return [namedSuggestion(match, FULL_IMAGE)];
    if (focused) {
      // A slight shift in the live frame can leave a thin strip of background.
      // Give the classifier a tighter view of pixels already inside the frame.
      const inner = document.createElement("canvas");
      const x = Math.round(canvas.width * .02);
      const y = Math.round(canvas.height * .02);
      inner.width = canvas.width - 2 * x;
      inner.height = canvas.height - 2 * y;
      inner.getContext("2d").drawImage(canvas, x, y, inner.width, inner.height, 0, 0, inner.width, inner.height);
      const central = await checkWideObject(inner, FULL_IMAGE);
      if (central && canSuggest(central.label) && central.probability >= .86) {
        return [namedSuggestion(central, {
          left: x * 100 / canvas.width, top: y * 100 / canvas.height,
          width: inner.width * 100 / canvas.width, height: inner.height * 100 / canvas.height,
        })];
      }
    }
  }
  return [...resolved.values()];
}

export async function scanObjects(photo, {focused = false, target} = {}) {
  const image = await decodePhoto(photo);
  let canvas, check;
  try {
    canvas = drawPhoto(image, LONG_EDGE);
    if (Math.max(canvas.width, canvas.height) > CHECK_EDGE) check = drawPhoto(image, CHECK_EDGE);
  } finally {
    image.close?.();
  }
  const result = objects => ({
    objects,
    preview: objects.length ? canvas.toDataURL("image/jpeg", 0.85) : "",
    width: canvas.width,
    height: canvas.height,
  });
  if (focused && target && compactVerifier) {
    const match = await withPhotoTimeout(compactVerifier.then(verifier => compactTargetMatch(canvas, target, verifier)),
      PET_CONFIRMATION_TIMEOUT_MS).catch(() => null);
    if (match) return result([match]);
  }
  const timeout = focused ? FOCUSED_DETECTOR_TIMEOUT_MS : DETECTOR_TIMEOUT_MS;
  const primary = withPhotoTimeout(findCocoSsdObjects(canvas, check, target), timeout);
  const secondary = withPhotoTimeout(import("./efficientdet").then(async ({detectEfficientObjects}) =>
    namedObjects(await detectEfficientObjects(canvas), canvas, WHOLE_IMAGE_AGREEMENT_SCORE, target)), timeout);
  const combined = Promise.allSettled([primary, secondary]);
  if (focused) {
    const candidates = rankFocusedObjects(await primary.catch(() => []), target);
    const best = candidates[0];
    if (best?.score >= .90 && isFocusedObject(best) && PET_LABELS.has(best.en)) {
      const confirmed = await withPhotoTimeout(import("./object-verifier")
        .then(({verifyPet}) => verifyPet(canvas, best.box)), PET_CONFIRMATION_TIMEOUT_MS).catch(() => null);
      if (confirmed?.label === best.en) return result([namedSuggestion(confirmed, best.box)]);
    }
  }
  const [coco, efficient] = await combined;
  if (coco.status === "rejected" && efficient.status === "rejected") {
    const timedOut = [coco.reason, efficient.reason].find(error => error?.code === "scan_timeout");
    if (timedOut) throw timedOut;
    throw Object.assign(new Error("Both object detectors failed", {cause: coco.reason}), {code: "models_unavailable"});
  }
  const detected = efficient.status === "fulfilled"
    ? await combineObjectDetections(coco.status === "fulfilled" ? coco.value : [], efficient.value, canvas, focused, target)
    : coco.value.filter(item => item.score >= MIN_CONFIDENCE || VERIFY_LABELS.has(item.en));
  const objects = await checkObjectDetails(canvas, focused ? rankFocusedObjects(detected, target) : detected, focused, target);
  return result(objects);
}
