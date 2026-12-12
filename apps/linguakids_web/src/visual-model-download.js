const CACHE = "linguakids-camera-model-parts";
const IDLE_MS = 35_000;

async function tryDownload(url, read) {
  for (let attempt = 0; ; attempt++) {
    const controller = new AbortController();
    let timer;
    function resetTimeout() {
      clearTimeout(timer);
      timer = setTimeout(() => controller.abort(), IDLE_MS);
    }
    resetTimeout();
    try {
      const response = await fetch(url, {
        signal: controller.signal, credentials: "omit", referrerPolicy: "no-referrer",
      });
      if (!response.ok) throw new Error(`Camera asset returned ${response.status}`);
      return await read(response, resetTimeout);
    } catch (error) {
      controller.abort();
      if (attempt === 2 || globalThis.navigator?.onLine === false) throw error;
    } finally {
      clearTimeout(timer);
    }
    await new Promise(resolve => setTimeout(resolve, (attempt + 1) * 1000));
  }
}

async function verifyPart(bytes, part) {
  if (bytes.byteLength !== part.bytes) throw new Error("Incomplete camera model part");
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  const sha256 = Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
  if (sha256 !== part.sha256) throw new Error("Invalid camera model part");
  return bytes;
}

async function readPart(response, part, onData) {
  const bytes = new Uint8Array(part.bytes);
  const reader = response.body.getReader();
  let offset = 0;
  try {
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      bytes.set(value, offset);
      offset += value.length;
      onData();
    }
  } finally {
    reader.releaseLock();
  }
  return verifyPart(bytes.subarray(0, offset), part);
}

export async function downloadVisualAssets(folder, onProgress) {
  onProgress(0);
  try {
    const cache = await globalThis.caches?.open(CACHE).catch(() => null);
    const manifestUrl = folder + "/manifest.json";
    const cachedManifest = await cache?.match(manifestUrl).catch(() => null);
    const manifest = await cachedManifest?.json().catch(() => null) ??
      await tryDownload(manifestUrl, response => response.json());
    const {modelBytes, runtimeBytes, parts} = manifest;
    if (!Number.isInteger(modelBytes) || modelBytes <= 0 || !Number.isInteger(runtimeBytes) || runtimeBytes <= 0 ||
        !Array.isArray(parts) || !parts.length || parts.some(part =>
          !/^[a-f0-9]{64}$/.test(part.sha256) || !Number.isInteger(part.bytes) || part.bytes <= 0)) {
      throw new Error("Invalid camera model manifest");
    }
    if (!cachedManifest) await cache?.put(manifestUrl, Response.json(manifest)).catch(() => {});

    const total = parts.reduce((sum, part) => sum + part.bytes, 0);
    const chunks = [];
    let downloaded = 0;
    for (const part of parts) {
      const url = `${folder}/${part.sha256}.bin`;
      const cached = await cache?.match(url).catch(() => null);
      let bytes = await cached?.arrayBuffer().then(buffer => verifyPart(new Uint8Array(buffer), part)).catch(() => null);
      if (!bytes) {
        bytes = await tryDownload(url, (response, onData) => readPart(response, part, onData));
        await cache?.put(url, new Response(bytes)).catch(() => {});
      }
      chunks.push(bytes);
      downloaded += bytes.length;
      onProgress(Math.floor(downloaded * 100 / total));
    }
    const archive = new Blob(chunks).stream().pipeThrough(new DecompressionStream("gzip"));
    const buffer = await new Response(archive).arrayBuffer();
    if (buffer.byteLength !== modelBytes + runtimeBytes) throw new Error("Incomplete camera model");
    return {
      modelBytes: new Uint8Array(buffer, 0, modelBytes),
      runtimeBytes: new Uint8Array(buffer, modelBytes, runtimeBytes),
    };
  } catch (error) {
    throw Object.assign(new Error("Could not download the camera model", {cause: error}), {code: "camera_model_download"});
  }
}
