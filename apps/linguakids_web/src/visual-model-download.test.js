import {createHash, webcrypto} from "node:crypto";
import {Blob} from "node:buffer";
import {gzipSync} from "node:zlib";
import {afterEach, expect, it, vi} from "vitest";
import {downloadVisualAssets} from "./visual-model-download";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("resumes a cold camera download after losing the connection without fetching saved parts again", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("Blob", Blob);
  vi.stubGlobal("crypto", webcrypto);
  const bytes = gzipSync(Buffer.from([1, 2, 3, 4, 5]));
  const pieces = [bytes.subarray(0, 12), bytes.subarray(12)];
  const manifest = {
    modelBytes: 3,
    runtimeBytes: 2,
    parts: pieces.map(piece => ({
      bytes: piece.length, sha256: createHash("sha256").update(piece).digest("hex"),
    })),
  };
  const cache = new Map();
  vi.stubGlobal("caches", {open: async () => ({
    match: async url => cache.get(url)?.clone(),
    put: async (url, response) => cache.set(url, response),
  })});
  const requests = [];
  let connected = false;
  vi.stubGlobal("fetch", async url => {
    if (url.endsWith("/manifest.json")) return Response.json(manifest);
    const index = manifest.parts.findIndex(part => url.endsWith(part.sha256 + ".bin"));
    requests.push(index);
    if (index === 1 && !connected) throw new TypeError("connection lost");
    return new Response(pieces[index]);
  });
  const publish = vi.fn();
  const initial = downloadVisualAssets("/visual", publish);
  const failure = expect(initial).rejects.toMatchObject({code: "camera_model_download"});
  await vi.runAllTimersAsync();
  await failure;
  expect(requests).toEqual([0, 1, 1, 1]);
  expect(publish).toHaveBeenCalledWith(48);

  connected = true;
  const {modelBytes, runtimeBytes} = await downloadVisualAssets("/visual", publish);
  expect([...modelBytes]).toEqual([1, 2, 3]);
  expect([...runtimeBytes]).toEqual([4, 5]);
  expect(requests).toEqual([0, 1, 1, 1, 1]);
  expect(publish).toHaveBeenLastCalledWith(100);
});
