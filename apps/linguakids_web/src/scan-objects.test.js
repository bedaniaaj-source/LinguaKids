import {beforeEach, expect, it, vi} from "vitest";
import {scanObjects} from "./scan-objects";

const {detect, verifyObject, verifyWideObject, verifyPet, detectEfficientObjects} = vi.hoisted(() => ({
  detect: vi.fn(), verifyObject: vi.fn(), verifyWideObject: vi.fn(), verifyPet: vi.fn(), detectEfficientObjects: vi.fn(),
}));
vi.mock("@tensorflow-models/coco-ssd", () => ({load: async () => ({detect})}));
vi.mock("@tensorflow/tfjs-core", () => ({getBackend: () => "wasm", setBackend: async () => true}));
vi.mock("@tensorflow/tfjs-backend-wasm", () => ({setWasmPaths() {}}));
vi.mock("@tensorflow/tfjs-backend-cpu", () => ({}));
vi.mock("./object-verifier", () => ({verifyObject, verifyWideObject, verifyPet}));
vi.mock("./efficientdet", () => ({detectEfficientObjects}));
beforeEach(() => {
  detectEfficientObjects.mockRejectedValue(new Error("Detector unavailable"));
  verifyWideObject.mockResolvedValue(null);
  verifyPet.mockResolvedValue(null);
});

it("uses the shoe verifier before showing a handbag label", async () => {
  vi.stubGlobal("createImageBitmap", async () => ({width: 192, height: 192, close() {}}));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({drawImage() {}});
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/jpeg;base64,AA");
  const predictedBag = {class: "handbag", score: .97, bbox: [10, 20, 150, 135]};
  detect.mockResolvedValue([predictedBag]);
  detectEfficientObjects.mockResolvedValue([predictedBag]);
  verifyWideObject.mockResolvedValueOnce({label: "shoe", probability: .92}).mockResolvedValueOnce(null).mockResolvedValueOnce(null)
    .mockResolvedValueOnce({label: "handbag", probability: .93});
  try {
    const photo = new Blob(["fixture"], {type: "image/jpeg"});
    expect((await scanObjects(photo)).objects).toMatchObject([{en: "shoe", fil: "sapatos"}]);
    expect((await scanObjects(photo)).objects).toEqual([]);
    expect((await scanObjects(photo)).objects).toMatchObject([{en: "handbag", fil: "bag na pambitbit"}]);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("shows only the main object in a focused camera capture", async () => {
  vi.stubGlobal("createImageBitmap", async () => ({width: 192, height: 192, close() {}}));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({drawImage() {}});
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/jpeg;base64,AA");
  const predictions = [
    {class: "apple", score: .99, bbox: [0, 0, 29, 35]},
    {class: "dog", score: .90, bbox: [40, 24, 110, 138]},
  ];
  detect.mockResolvedValue(predictions);
  detectEfficientObjects.mockResolvedValue(predictions);
  try {
    const result = await scanObjects(new Blob(["fixture"], {type: "image/jpeg"}), {focused: true});
    expect(result.objects.map(item => item.en)).toEqual(["dog"]);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("can recover a shoe when only the inner portion of a focused photo is clear", async () => {
  vi.stubGlobal("createImageBitmap", async () => ({width: 192, height: 192, close() {}}));
  const drawImage = vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({drawImage});
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/jpeg;base64,AA");
  detect.mockResolvedValue([]);
  detectEfficientObjects.mockResolvedValue([]);
  verifyWideObject.mockResolvedValueOnce(null).mockResolvedValueOnce({label: "shoe", probability: .92});
  try {
    const result = await scanObjects(new Blob(["fixture"], {type: "image/jpeg"}), {focused: true});
    expect(result.objects).toMatchObject([{en: "shoe", fil: "sapatos"}]);
    expect(drawImage).toHaveBeenCalledWith(expect.any(HTMLCanvasElement), 4, 4, 184, 184, 0, 0, 184, 184);
  } finally {
    vi.unstubAllGlobals();
  }
});

it.each(["jar", "pencil case", "ruler"])("uses a confirmed %s label when the general detectors see only the background", async label => {
  vi.stubGlobal("createImageBitmap", async () => ({width: 192, height: 192, close() {}}));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({drawImage() {}});
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/jpeg;base64,AA");
  const background = {class: "person", score: .95, bbox: [5, 0, 180, 190]};
  detect.mockResolvedValue([background]);
  detectEfficientObjects.mockResolvedValue([background]);
  verifyWideObject.mockResolvedValue({label, probability: .95});
  try {
    const result = await scanObjects(new Blob(["fixture"], {type: "image/jpeg"}), {focused: true});
    expect(result.objects.map(item => item.en)).toEqual([label]);
  } finally {
    vi.unstubAllGlobals();
  }
});

it.each(["apple", "dog", "backpack", "chair"])("checks %s across both whole-image models", async label => {
  vi.stubGlobal("createImageBitmap", async () => ({width: 192, height: 192, close() {}}));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({drawImage() {}});
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/jpeg;base64,AA");
  const bbox = [15, 22, 130, 120];
  detect.mockResolvedValue([{class: label, score: .8, bbox}]);
  detectEfficientObjects
    .mockResolvedValueOnce([{class: label, score: .55, bbox}])
    .mockResolvedValueOnce([{class: "banana", score: .83, bbox}]);
  try {
    const photo = new Blob(["fixture"], {type: "image/jpeg"});
    expect((await scanObjects(photo)).objects).toMatchObject([{en: label}]);
    expect((await scanObjects(photo)).objects).toEqual([]);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("accepts a strong independent detection and skips weak or unsupported labels", async () => {
  vi.stubGlobal("createImageBitmap", async () => ({width: 192, height: 192, close() {}}));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({drawImage() {}});
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/jpeg;base64,AA");
  detect.mockResolvedValue([]);
  detectEfficientObjects.mockResolvedValue([
    {class: "unsupported", score: .99, bbox: [5, 5, 50, 50]},
    {class: "bus", score: .86, bbox: [70, 60, 110, 110]},
    {class: "bird", score: .50, bbox: [10, 10, 50, 45]},
  ]);
  try {
    const photo = new Blob(["fixture"], {type: "image/jpeg"});
    expect((await scanObjects(photo)).objects).toMatchObject([{en: "bus", fil: "bus"}]);
    expect((await scanObjects(photo)).objects).toHaveLength(1);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("asks for a new photo when two views give different names for the same object", async () => {
  const previous = globalThis.createImageBitmap;
  globalThis.createImageBitmap = async () => ({width: 640, height: 480, close() {}});
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({drawImage() {}});
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/jpeg;base64,AA");
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(callback =>
    callback(new Blob(["jpeg"], {type: "image/jpeg"})));
  detect.mockImplementation(async image => [{
    class: image.width > 400 ? "cat" : "dog",
    score: .9,
    bbox: [0, 0, image.width, image.height],
  }]);
  try {
    const result = await scanObjects(new Blob(["fixture"], {type: "image/jpeg"}));
    expect(result.objects).toEqual([]);
  } finally {
    globalThis.createImageBitmap = previous;
  }
});

it.each(["book", "cell phone"])("checks a %s detection before showing a vocabulary card", async label => {
  vi.stubGlobal("createImageBitmap", async () => ({width: 192, height: 192, close() {}}));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({drawImage() {}});
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/jpeg;base64,AA");
  detect.mockResolvedValue([{class: label, score: .97, bbox: [10, 20, 140, 150]}]);
  verifyObject.mockResolvedValue("bottle");
  try {
    const result = await scanObjects(new Blob(["fixture"], {type: "image/jpeg"}));
    expect(result.objects).toMatchObject([{en: "bottle", fil: "bote", box: {width: expect.any(Number)}}]);
    verifyObject.mockResolvedValue(null);
    expect((await scanObjects(new Blob(["another photo"], {type: "image/jpeg"}))).objects).toEqual([]);
  } finally {
    vi.unstubAllGlobals();
  }
});

it.each([
  {name: "person", coco: .9, efficient: .87, bbox: [5, 0, 180, 190]},
  {name: "apple", coco: .55, efficient: .69, bbox: [71, 71, 50, 50]},
])("keeps a supported $name when both models agree inside the camera frame", async ({name, coco, efficient, bbox}) => {
  vi.stubGlobal("createImageBitmap", async () => ({width: 192, height: 192, close() {}}));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({drawImage() {}});
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/jpeg;base64,AA");
  detect.mockResolvedValue([{class: name, score: coco, bbox}]);
  detectEfficientObjects.mockResolvedValue([{class: name, score: efficient, bbox}]);
  try {
    const result = await scanObjects(new Blob(["fixture"], {type: "image/jpeg"}), {focused: true});
    expect(result.objects).toMatchObject([{en: name}]);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("checks a close pet detection against the original MobileNet classes", async () => {
  vi.stubGlobal("createImageBitmap", async () => ({width: 192, height: 192, close() {}}));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({drawImage() {}});
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/jpeg;base64,AA");
  const candidate = {class: "cat", score: .88, bbox: [20, 8, 155, 171]};
  detect.mockResolvedValue([candidate]);
  detectEfficientObjects.mockResolvedValue([candidate]);
  verifyPet.mockResolvedValue({label: "dog", probability: .96});
  try {
    const result = await scanObjects(new Blob(["fixture"], {type: "image/jpeg"}), {focused: true});
    expect(result.objects).toMatchObject([{en: "dog", fil: "aso"}]);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("keeps the first detection if the optional smaller view fails", async () => {
  vi.stubGlobal("createImageBitmap", async () => ({width: 512, height: 384, close() {}}));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({drawImage() {}});
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/jpeg;base64,AA");
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(() => { throw new Error("Canvas encoder unavailable"); });
  detect.mockResolvedValue([{class: "bus", score: .96, bbox: [60, 42, 380, 200]}]);
  try {
    const result = await scanObjects(new Blob(["fixture"], {type: "image/jpeg"}), {focused: true});
    expect(result.objects).toMatchObject([{en: "bus"}]);
  } finally {
    vi.unstubAllGlobals();
  }
});

it.each([
  {detected: "clock", score: .64, confirmed: "clock", expected: "clock"},
  {detected: "remote", score: .80, confirmed: "calculator", expected: "calculator"},
])("uses a trained $confirmed crop to verify the camera result", async ({detected, score, confirmed, expected}) => {
  vi.stubGlobal("createImageBitmap", async () => ({width: 192, height: 192, close() {}}));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({drawImage() {}});
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/jpeg;base64,AA");
  detect.mockResolvedValue([]);
  detectEfficientObjects.mockResolvedValue([{class: detected, score, bbox: [48, 48, 96, 96]}]);
  verifyWideObject.mockResolvedValue({label: confirmed, probability: .94});
  try {
    const result = await scanObjects(new Blob(["fixture"], {type: "image/jpeg"}), {focused: true});
    expect(result.objects).toEqual([expect.objectContaining({
      en: expected, box: {left: 25, top: 25, width: 50, height: 50},
    })]);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("does not present a small background person as the target of a camera scan", async () => {
  vi.stubGlobal("createImageBitmap", async () => ({width: 192, height: 192, close() {}}));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({drawImage() {}});
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/jpeg;base64,AA");
  const person = {class: "person", score: .96, bbox: [45, 24, 85, 116]};
  detect.mockResolvedValue([person]);
  detectEfficientObjects.mockResolvedValue([person]);
  try {
    const result = await scanObjects(new Blob(["fixture"], {type: "image/jpeg"}), {focused: true});
    expect(result.objects).toEqual([]);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("withholds a pet label when both classifier views strongly rule it out", async () => {
  vi.stubGlobal("createImageBitmap", async () => ({width: 192, height: 192, close() {}}));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({drawImage() {}});
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/jpeg;base64,AA");
  const cat = {class: "cat", score: .94, bbox: [17, 25, 155, 141]};
  detect.mockResolvedValue([]);
  detectEfficientObjects.mockResolvedValue([cat]);
  verifyPet.mockResolvedValue({notPet: true});
  try {
    const result = await scanObjects(new Blob(["fixture"], {type: "image/jpeg"}), {focused: true});
    expect(result.objects).toEqual([]);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("selects only the object under the tap even when a person overlaps it", async () => {
  vi.stubGlobal("createImageBitmap", async () => ({width: 192, height: 192, close() {}}));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({drawImage() {}});
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/jpeg;base64,AA");
  const scene = [
    {class: "person", score: .99, bbox: [5, 0, 180, 190]},
    {class: "cup", score: .93, bbox: [48, 35, 68, 96]},
    {class: "apple", score: .85, bbox: [110, 116, 39, 40]},
  ];
  detect.mockResolvedValue(scene);
  detectEfficientObjects.mockResolvedValue(scene);
  try {
    const photo = new Blob(["fixture"], {type: "image/jpeg"});
    expect((await scanObjects(photo, {focused: true, target: {x: 65, y: 72}})).objects.map(item => item.en)).toEqual(["apple"]);
    expect((await scanObjects(photo, {focused: true, target: {x: 45, y: 43}})).objects.map(item => item.en)).toEqual(["cup"]);
    expect((await scanObjects(photo, {focused: true, target: {x: 82, y: 28}})).objects).toEqual([]);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("uses a verified crop around the tap when the detectors see only the person behind it", async () => {
  vi.stubGlobal("createImageBitmap", async () => ({width: 192, height: 120, close() {}}));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({drawImage() {}});
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/jpeg;base64,AA");
  const person = {class: "person", score: .99, bbox: [0, 0, 185, 115]};
  detect.mockResolvedValue([person]);
  detectEfficientObjects.mockResolvedValue([person]);
  verifyWideObject.mockResolvedValueOnce({label: "cup", probability: .81})
    .mockResolvedValueOnce({label: "cup", probability: .91});
  try {
    const photo = new Blob(["fixture"], {type: "image/jpeg"});
    const {objects} = await scanObjects(photo, {focused: true, target: {x: 50, y: 50}});
    expect(objects).toMatchObject([{en: "cup", fil: "tasa"}]);
    expect(objects[0].box.width).toBeLessThan(100);
    expect(verifyWideObject.mock.calls[0][0].width).toBeLessThan(192);
    verifyWideObject.mockResolvedValueOnce({label: "cup", probability: .81})
      .mockResolvedValueOnce({label: "bowl", probability: .94});
    expect((await scanObjects(photo, {focused: true, target: {x: 50, y: 50}})).objects).toEqual([]);
  } finally {
    vi.unstubAllGlobals();
  }
});
