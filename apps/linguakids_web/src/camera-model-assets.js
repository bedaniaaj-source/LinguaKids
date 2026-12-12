const revision = "a4f11bd93157e50299f62471107c9fc61bb60694";
const repository = "Alexander23-Zues/Lingualearning";
const models = {
  efficientdet: {
    path: "/assets/object-detector/efficientdet-lite2/efficientdet_lite2.tflite",
    url: `https://cdn.jsdelivr.net/gh/${repository}@${revision}/assets/object-detector/efficientdet-lite2/efficientdet_lite2.tflite`,
    integrity: "sha256-s/UFVMsOpVnpAyiEX32bpNE8i/83KRTSTga8i7cvqJY=",
    timeout: 40_000,
  },
  dinov2: {
    path: "/assets/object-detector/dinov2-small/model_quantized.onnx",
    url: "https://huggingface.co/Xenova/dinov2-small/resolve/c2bb04a51fab207c420665f1946016107bffc701/onnx/model_quantized.onnx",
    integrity: "sha256-Ov3IvGO1BVjW5XcPW3mbuCRVwjERg6LeQ4A/NDop2Rc=",
    timeout: 70_000,
    preferBundled: true,
  },
};

export function visualModelFolder(runtimePath) {
  const digest = atob(models.dinov2.integrity.slice("sha256-".length));
  const version = Array.from(digest.slice(0, 8), byte => byte.charCodeAt(0).toString(16).padStart(2, "0")).join("");
  return `${runtimePath}.parts-v1-${version}`;
}

export async function loadCameraModel(name) {
  const model = models[name];
  async function download(url) {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(model.timeout),
      cache: "force-cache",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      integrity: model.integrity,
    });
    if (!response.ok) throw new Error(`Camera model download failed (${response.status})`);
    return new Uint8Array(await response.arrayBuffer());
  }
  const bundled = `${model.path}?v=${revision}`;
  if (import.meta.env.DEV || globalThis.navigator?.onLine === false) return download(bundled);
  if (model.preferBundled) {
    try {
      return await download(bundled);
    } catch {
      return download(model.url);
    }
  }
  try {
    return await download(model.url);
  } catch {
    return download(bundled);
  }
}
