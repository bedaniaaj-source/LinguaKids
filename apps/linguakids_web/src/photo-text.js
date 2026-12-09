import {createWorker, PSM} from "tesseract.js";
import workerPath from "tesseract.js/dist/worker.min.js?url";
import corePath from "tesseract.js-core/tesseract-core-lstm.wasm.js?url";

const letterCount = text => text.match(/\p{L}/gu)?.length ?? 0;

async function labelView(image) {
  const bitmap = await createImageBitmap(image);
  try {
    const scale = Math.min(2, 1450 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    context.filter = "grayscale(1) contrast(1.45)";
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    bitmap.close();
  }
}

export async function readPhotoText(image, signal) {
  signal.throwIfAborted();
  let worker;
  let rejectFailure;
  const failed = new Promise((_, reject) => { rejectFailure = reject; });
  const cancel = () => rejectFailure(new DOMException("Photo reading cancelled", "AbortError"));
  signal.addEventListener("abort", cancel, {once:true});
  const timer = setTimeout(() => rejectFailure(new Error("Photo reading timed out")), 35_000);
  const reading = async () => {
    worker = await createWorker(["eng","fil"], 1, {
      workerPath, corePath, langPath:"/assets/photo-ocr", cachePath:"linguakids-ocr-v1",
      workerBlobURL:false, errorHandler:rejectFailure,
    });
    if (signal.aborted) return "";
    await worker.setParameters({tessedit_pageseg_mode:PSM.SPARSE_TEXT});
    const {data} = await worker.recognize(image);
    if (signal.aborted || letterCount(data.text) >= 8) return data.text;
    const clearer = await labelView(image).catch(() => null);
    if (signal.aborted || !clearer) return data.text;
    await worker.setParameters({tessedit_pageseg_mode:PSM.SINGLE_BLOCK});
    const {data: alternate} = await worker.recognize(clearer);
    return letterCount(alternate.text) > letterCount(data.text) ? alternate.text : data.text;
  };
  const job = reading();
  try {
    return await Promise.race([job, failed]);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", cancel);
    if (worker) await worker.terminate();
    else void job.finally(() => worker?.terminate()).catch(() => {});
  }
}
