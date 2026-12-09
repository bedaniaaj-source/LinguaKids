import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { AIManagement, ReadingPractice, Translator } from "./tools";
import {StudentPhotoTool} from "./object-translator";
import {TranslationPractice} from "./translation-practice";
let app;
const {scanObjects, warmObjectScanner} = vi.hoisted(() => ({
  scanObjects: vi.fn(), warmObjectScanner: vi.fn().mockResolvedValue(undefined),
}));
const {searchPhotoObjects} = vi.hoisted(() => ({searchPhotoObjects: vi.fn()}));
const {readPhotoText} = vi.hoisted(() => ({readPhotoText: vi.fn()}));
vi.mock("./scan-objects", () => ({scanObjects, warmObjectScanner}));
vi.mock("./visual-search", () => ({searchPhotoObjects}));
vi.mock("./photo-text", () => ({readPhotoText}));
vi.mock("./context", () => ({ useApp: () => app }));
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
  app = { repository: { api: vi.fn() }, data: { records: [], active_model: null } };
  searchPhotoObjects.mockResolvedValue(null);
});
const showPhotoTools = () => fireEvent.click(screen.getByRole("button", {name: "Camera & photos"}));
const showTextTools = () => fireEvent.click(screen.getByRole("button", {name: "Text", exact: true}));

it("reads a book cover locally and looks up the reviewed title before showing the catalog description", async () => {
  readPhotoText.mockResolvedValueOnce("Noli Me Tangere\nJosé Rizal");
  const fetcher=vi.fn().mockResolvedValueOnce({ok:true,json:async()=>({docs:[{
    key:"/works/OL1622789W",title:"Noli Me Tangere",author_name:["José Rizal"],subject:["Philippine fiction"],
  }]})}).mockResolvedValueOnce({ok:true,json:async()=>({description:"A novel about Philippine society."})});
  vi.stubGlobal("fetch",fetcher);
  render(<StudentPhotoTool language="en" grade={1} />);
  fireEvent.click(screen.getByRole("button",{name:"Labels & references"}));
  fireEvent.change(screen.getByLabelText("Choose a photo of objects"), {target:{files:[new File(["cover"],"book.png",{type:"image/png"})]}});
  const query=screen.getByRole("textbox",{name:"Book title or ISBN"});
  await waitFor(()=>expect(query.value).toBe("Noli Me Tangere"));
  expect(fetcher).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button",{name:"Search references"}));
  await screen.findByText("Philippine fiction",{exact:false});
  const [url, options]=fetcher.mock.calls[0];
  expect(url.searchParams.get("title")).toBe("Noli Me Tangere");
  expect(options.body).toBeUndefined();
  fireEvent.click(screen.getByRole("button",{name:"About this book"}));
  await screen.findByText("A novel about Philippine society.");
});

it("lists only Wikidata entries classified as humans for a typed public name", async () => {
  const fetcher=vi.fn().mockResolvedValueOnce({ok:true,json:async()=>({search:[
    {id:"Q1",label:"Mary Somerville"}, {id:"Q100",label:"Somerville sculpture"},
  ]})}).mockResolvedValueOnce({ok:true,json:async()=>({entities:{
    Q1:{claims:{P31:[{mainsnak:{datavalue:{value:{id:"Q5"}}}}]},descriptions:{en:{value:"science writer"}}},
    Q100:{claims:{}},
  }})});
  vi.stubGlobal("fetch",fetcher);
  render(<StudentPhotoTool language="en" grade={1} />);
  fireEvent.click(screen.getByRole("button",{name:"Labels & references"}));
  fireEvent.change(screen.getByRole("combobox",{name:"Look up"}),{target:{value:"person"}});
  fireEvent.change(screen.getByRole("textbox",{name:"Public figure’s name"}),{target:{value:"Mary Somerville"}});
  fireEvent.click(screen.getByRole("button",{name:"Search references"}));
  await screen.findByText("science writer");
  expect(screen.queryByText("Somerville sculpture")).toBeNull();
  expect(screen.getByRole("link",{name:"Wikidata"}).href).toBe("https://www.wikidata.org/wiki/Q1");
});

it("reads AlcoPlus from a product label and identifies the printed alcohol type locally", async () => {
  readPhotoText.mockResolvedValueOnce("Alco+Plus\nETHYL ALCOHOL\n70% Solution");
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  render(<StudentPhotoTool language="en" grade={1} />);
  fireEvent.click(screen.getByRole("button",{name:"Labels & references"}));
  fireEvent.change(screen.getByLabelText("Choose a photo of objects"), {target:{files:[
    new File(["label"],"product-label.png",{type:"image/png"}),
  ]}});
  const input = await screen.findByLabelText("Product label or poster title");
  expect(input.value).toMatch(/ETHYL ALCOHOL/);
  fireEvent.click(screen.getByRole("button",{name:"Search references"}));
  expect(screen.getByRole("heading",{name:"AlcoPlus"})).toBeTruthy();
  expect(screen.getByText(/Tugma sa label: etil na alkohol/)).toBeTruthy();
  expect(fetcher).not.toHaveBeenCalled();
});

it("can read a caption from a photo already scanned and find the named public figure", async () => {
  scanObjects.mockResolvedValueOnce({objects: [{en:"person",fil:"tao"}]});
  readPhotoText.mockResolvedValueOnce("SIR ISAAC NEWTON");
  render(<StudentPhotoTool language="en" grade={1} />);
  fireEvent.change(screen.getByLabelText("Choose a photo of objects"), {target:{files:[
    new File(["caption"],"captioned-picture.png",{type:"image/png"}),
  ]}});
  fireEvent.click(await screen.findByRole("button",{name:"Read a label or caption"}));
  const input = await screen.findByLabelText("Public figure’s name");
  expect(input.value).toBe("Isaac Newton");
  fireEvent.click(screen.getByRole("button",{name:"Search references"}));
  await screen.findByText(/grabidad at paggalaw/);
  expect(screen.getByRole("heading",{name:"Isaac Newton"})).toBeTruthy();
});

it("moves from the periodic table to an element lookup by symbol or atomic number", async () => {
  render(<StudentPhotoTool language="en" grade={1} />);
  fireEvent.click(screen.getByRole("button",{name:"Labels & references"}));
  fireEvent.change(screen.getByRole("combobox",{name:"Look up"}),{target:{value:"label"}});
  fireEvent.change(screen.getByRole("textbox",{name:"Product label or poster title"}),{
    target:{value:"PERIODIC TABLE OF THE ELEMENTS"},
  });
  fireEvent.click(screen.getByRole("button",{name:"Search references"}));
  fireEvent.click(screen.getByRole("button",{name:"Explore the elements"}));
  const element = screen.getByRole("textbox",{name:"Element name, symbol, or number"});
  fireEvent.change(element,{target:{value:"O"}});
  fireEvent.click(screen.getByRole("button",{name:"Search references"}));
  expect(screen.getByText("Oksiheno · Bilang atomiko 8")).toBeTruthy();
  fireEvent.change(element,{target:{value:"118"}});
  fireEvent.click(screen.getByRole("button",{name:"Search references"}));
  expect(screen.getByRole("heading",{name:"Oganesson · Og"})).toBeTruthy();
});

it("uses the English and Filipino vocabulary names of a walis tambo", async () => {
  scanObjects.mockResolvedValueOnce({objects: [{en:"walis tambo",fil:"walis tambo"}]});
  render(<StudentPhotoTool language="en" grade={1} />);
  fireEvent.change(screen.getByLabelText("Choose a photo of objects"), {target:{files:[
    new File(["broom"],"broom.png",{type:"image/png"}),
  ]}});
  await screen.findByRole("button",{name:"walis tambo",exact:true});
  fireEvent.click(screen.getByRole("button",{name:"English",exact:true}));
  expect(screen.getByRole("button",{name:"soft broom",exact:true})).toBeTruthy();
  const card = screen.getByRole("region", {name: "Vocabulary card"});
  expect(within(card).getByText("soft broom", {exact: true})).toBeTruthy();
});

it("compares a scanned photo against public references and replaces the earlier suggestion", async () => {
  scanObjects.mockResolvedValueOnce({objects: [{en: "cup", fil: "tasa"}]});
  searchPhotoObjects.mockResolvedValueOnce({en: "bowl", fil: "mangkok", referenceSource: "wikimedia"});
  render(<StudentPhotoTool language="en" grade={1} />);
  const photo = new File(["photo"], "object.jpg", {type: "image/jpeg"});
  fireEvent.change(screen.getByLabelText("Choose a photo of objects"), {target: {files: [photo]}});
  const compare = await screen.findByRole("button", {name: "Find similar objects online"});
  fireEvent.click(compare);
  await screen.findByText("Compared with Wikimedia Commons photos");
  expect(screen.getByRole("button", {name: "mangkok", exact: true}).getAttribute("aria-pressed")).toBe("true");
  expect(searchPhotoObjects).toHaveBeenCalledWith(photo, undefined, {online: true});
  expect(app.repository.api).not.toHaveBeenCalled();
});
it("refreshes training runs after queuing exactly one job", async () => {
  app.data.records = [{ id: "fixture-dataset", kind: "dataset", status: "published", title: "Reviewed fixture dataset" }];
  app.repository.api.mockImplementation(async (_path, body) => body ? {} : []);
  render(<AIManagement />);
  await screen.findByText("No training jobs yet");
  fireEvent.click(screen.getByRole("button", { name: "Start training job" }));
  const dialog = screen.getByRole("dialog");
  fireEvent.change(within(dialog).getByRole("combobox", { name: "Approved dataset" }), { target: { value: "fixture-dataset" } });
  app.repository.api.mockImplementation(async (_path, body) => body ? {} : [{ id: "fixture-new-job", status: "queued", configuration: { epochs: 1, batch_size: 2 } }]);
  fireEvent.submit(within(dialog).getByRole("button", { name: "Queue training job" }).closest("form"));
  await screen.findByText("Training run · fixture-");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBe(null));
  expect(app.repository.api.mock.calls.filter(([, body]) => body)).toEqual([
    ["/v1/ai/jobs", { dataset_record_id: "fixture-dataset", epochs: 1, batch_size: 2 }],
  ]);
});
it("removes an old translation when the input changes and keeps its language stable while translating", async () => {
  let finish;
  app.repository.api.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  render(<Translator />);
  const input = screen.getByRole("textbox", { name: "Text to translate" });
  fireEvent.change(input, { target: { value: "A book." } });
  fireEvent.submit(screen.getByRole("button", { name: "Translate" }).closest("form"));
  expect(input.disabled).toBe(true);
  expect(screen.getByRole("button", { name: "Swap languages" }).disabled).toBe(true);
  finish({ translation: "Isang aklat." });
  await screen.findByText("Isang aklat.");
  fireEvent.change(input, { target: { value: "A tree." } });
  expect(screen.queryByText("Isang aklat.")).toBe(null);
});

afterEach(() => vi.unstubAllGlobals());
it("checks each part of a long reading against only its own recording", async () => {
  const track = { stop: vi.fn() };
  const getUserMedia = vi.fn(async () => ({ getTracks: () => [track] }));
  vi.stubGlobal("navigator", { ...navigator, mediaDevices: { getUserMedia } });
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL() { return "blob:reading"; }
    static revokeObjectURL() {}
  });
  let microphone;
  vi.stubGlobal("AudioWorkletNode", class {
    port = {};
    constructor() { microphone = this; }
    connect(target) { return target; }
    disconnect() {}
  });
  vi.stubGlobal("AudioContext", class {
    sampleRate = 16000;
    audioWorklet = { addModule: async () => {} };
    destination = {};
    createMediaStreamSource() { return { connect: (target) => target }; }
    createBiquadFilter() { return { frequency: {}, Q: {}, connect: (target) => target }; }
    createGain() { return { gain: { value: 1 }, connect() {} }; }
    async resume() {}
    async close() {}
  });

  app.repository.api.mockImplementation(async (_path, form) => ({
    transcript: form.get("expected_text"),
    matched_words: ["morning"],
    missing_words: [],
    word_results: [{ word: "morning", correct: true }],
  }));
  render(<ReadingPractice />);
  const text = screen.getByRole("textbox", { name: "Type the words you will read aloud" });
  expect(text.maxLength).toBe(3000);
  const passage = "Good morning everyone. ".repeat(20).trim();
  fireEvent.change(text, { target: { value: passage } });
  screen.getByText("Part 1 of 4");
  const record = async () => {
    fireEvent.click(screen.getByRole("button", { name: /Start recording/ }));
    const stop = await screen.findByRole("button", { name: "Stop recording" });
    microphone.port.onmessage({ data: new Float32Array(320).fill(0.12) });
    fireEvent.click(stop);
    fireEvent.click(screen.getByRole("button", { name: "Check my reading" }));
  };
  fireEvent.click(screen.getByRole("button", { name: /Start recording/ }));
  const stop = await screen.findByRole("button", { name: "Stop recording" });
  microphone.port.onmessage({ data: new Float32Array(320) });
  fireEvent.click(stop);
  screen.getByText("No speech was recorded. Read aloud and try recording again.");
  expect(screen.getByRole("button", { name: "Check my reading" }).disabled).toBe(true);
  expect(screen.queryByText("Here's what we heard")).toBe(null);
  expect(app.repository.api).not.toHaveBeenCalled();

  await record();
  await screen.findByText("1 of 4 parts checked");
  const [path, form] = app.repository.api.mock.calls[0];
  expect(path).toBe("/v1/ai/reading");
  expect(form.get("expected_text")).toBe("Good morning everyone. ".repeat(6).trim());
  expect(form.get("audio").size).toBe(684);

  fireEvent.click(screen.getByRole("button", { name: "Record the next part" }));
  screen.getByText("Part 2 of 4");
  expect(screen.getByRole("button", { name: "Check my reading" }).disabled).toBe(true);
  expect(app.repository.api).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "Previous part" }));
  screen.getByText("Here's what we heard");

  fireEvent.change(text, { target: { value: "expectation" } });
  expect(screen.queryByText("Here's what we heard")).toBe(null);
  await record();
  await screen.findByText("expectation", { selector: ".reading-result p" });
  expect(app.repository.api.mock.calls[1][1].get("expected_text")).toBe("expectation");

  app.repository.api.mockResolvedValue({ recognition_status: "unclear", speech_detected: true });
  await record();
  await screen.findByText("The recording was hard to understand. Listen to it or move closer to the microphone and try again.");
  expect(screen.queryByText("Here's what we heard")).toBe(null);
  expect(screen.getByLabelText("Your reading recording")).toBeTruthy();
});

it("translates a student's sentence using the child session in either direction", async () => {
  app.child = { token: "test-child" };
  app.repository.api.mockResolvedValueOnce({ translation: "Nasa bag niya ang mapa." })
    .mockResolvedValueOnce({ translation: "The cat" });
  render(<Translator student />);
  const input = screen.getByRole("textbox", { name: "Text to translate" });
  for (const [source, target, text, result] of [
    ["en", "fil", "The map is in his bag.", "Nasa bag niya ang mapa."],
    ["fil", "en", "Ang pusa", "The cat"],
  ]) {
    if (source === "fil") fireEvent.click(screen.getByRole("button", { name: "Swap languages" }));
    fireEvent.change(input, { target: { value: text } });
    fireEvent.click(screen.getByRole("button", { name: "Translate" }));
    await screen.findByText(result);
    expect(app.repository.api).toHaveBeenLastCalledWith("/v1/student-translation", expect.objectContaining({
      source_language: source, target_language: target, text, student_token: "test-child",
    }), { student: true });
  }
});

it("copies a selected photo word into the educator translator", async () => {
  app.user = {role: "educator", grade_levels: [1]};
  scanObjects.mockResolvedValueOnce({objects: [{en: "cat", fil: "pusa"}, {en: "bottle", fil: "bote"}]});
  render(<Translator />);
  showPhotoTools();
  const photo = new File(["sample image"], "objects.png", {type: "image/png"});
  fireEvent.change(screen.getByLabelText("Choose a photo of objects"), {target: {files: [photo]}});
  await screen.findByRole("button", {name: "pusa"});
  expect(scanObjects).toHaveBeenCalledWith(photo);
  expect(screen.getByRole("button", {name: "pusa"}).getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(screen.getByRole("button", {name: "bote"}));
  fireEvent.click(screen.getByRole("button", {name: "English"}));
  expect(screen.getByRole("button", {name: "bottle"}).getAttribute("aria-pressed")).toBe("true");
  showTextTools();
  const input = screen.getByRole("textbox", {name: "Text to translate"});
  expect(input.value).toBe("bote");
  fireEvent.click(screen.getByRole("button", {name: "Translate"}));
  expect(app.repository.api).not.toHaveBeenCalled();
  expect(screen.getByText("bottle", {selector:".translation-output div"})).toBeTruthy();
  expect(screen.getByRole("button", {name: "Listen", exact:true})).toBeTruthy();
});

it("marks the object tapped in the live camera and sends its position inside the crop", async () => {
  app.child = {token: "test-child"};
  const track = {stop: vi.fn()};
  const getUserMedia = vi.fn(async () => ({getTracks: () => [track]}));
  vi.stubGlobal("navigator", {mediaDevices: {getUserMedia}});
  const drawImage = vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({drawImage});
  const photo = new Blob(["camera picture"], {type: "image/jpeg"});
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(callback => callback(photo));
  scanObjects.mockResolvedValueOnce({objects: [{en: "chair", fil: "upuan", evidence: "target-region"}]});
  searchPhotoObjects.mockClear().mockResolvedValueOnce({en: "pen", fil: "bolpen"});
  const {unmount} = render(<StudentPhotoTool language="en" grade={1} />);
  fireEvent.click(screen.getByRole("button", {name: "Open camera"}));
  const camera = await screen.findByLabelText("Camera preview");
  await waitFor(() => expect(camera.srcObject).toBeTruthy());
  await waitFor(() => expect(warmObjectScanner).toHaveBeenCalledTimes(1));
  expect(scanObjects).not.toHaveBeenCalled();
  expect(getUserMedia).toHaveBeenCalledWith(expect.objectContaining({audio: false}));
  Object.defineProperties(camera, {videoWidth: {value: 1200}, videoHeight: {value: 800}});
  fireEvent.canPlay(camera);
  const selector = screen.getByRole("button", {name: "Choose an object in the camera"});
  vi.spyOn(selector, "getBoundingClientRect").mockReturnValue({left: 10, top: 20, width: 600, height: 400});
  fireEvent.click(screen.getByRole("button", {name: "Small frame"}));
  fireEvent.click(selector, {clientX: 190, clientY: 340, detail: 1});
  expect(selector.querySelector(".translator-camera-target").style.top).toBe("80%");
  fireEvent.click(screen.getByRole("button", {name: "Scan this object"}));
  await screen.findByRole("button", {name: "bolpen"});
  const card = screen.getByRole("region", {name: "Vocabulary card"});
  expect(within(card).getByText("pen", {exact: true})).toBeTruthy();
  expect(drawImage).toHaveBeenCalledWith(camera, 60, 400, 600, 400, 0, 0, 600, 400);
  expect(scanObjects).toHaveBeenCalledWith(photo, {focused: true, target: {x: 50, y: 60}});
  expect(searchPhotoObjects).toHaveBeenCalledWith(photo, {x: 50, y: 60}, {online: false});
  expect(screen.queryByText("upuan")).toBeNull();
  expect(app.repository.api).not.toHaveBeenCalled();
  expect(track.stop).toHaveBeenCalledTimes(1);
  unmount();
  expect(track.stop).toHaveBeenCalledTimes(1);
});

it("leaves typed text in place when a photo has no confident object match", async () => {
  app.user = {role: "educator", grade_levels: [1]};
  scanObjects.mockResolvedValueOnce({objects: []});
  render(<Translator />);
  const input = screen.getByRole("textbox", {name: "Text to translate"});
  fireEvent.change(input, {target: {value: "I am writing a sentence."}});
  showPhotoTools();
  const photo = new File(["featureless image"], "blank.webp", {type: "image/webp"});
  fireEvent.change(screen.getByLabelText("Choose a photo of objects"), {target: {files: [photo]}});
  await screen.findByText(/couldn’t recognize an object/i);
  expect(input.value).toBe("I am writing a sentence.");
  expect(screen.getByRole("button", {name: "Upload photo"}).disabled).toBe(false);
  expect(app.repository.api).not.toHaveBeenCalled();
});

it("clears a previous photo word while a different photo is being scanned", async () => {
  app.user = {role: "educator", grade_levels: [1]};
  let finishNewScan;
  scanObjects.mockResolvedValueOnce({objects: [{en: "shoe", fil: "sapatos"}]})
    .mockImplementationOnce(() => new Promise(resolve => { finishNewScan = resolve; }));
  render(<Translator />);
  const text = screen.getByRole("textbox", {name: "Text to translate"});
  showPhotoTools();
  const upload = screen.getByLabelText("Choose a photo of objects");
  fireEvent.change(upload, {target: {files: [new File(["first"], "shoe.jpg", {type: "image/jpeg"})]}});
  await waitFor(() => expect(text.value).toBe("shoe"));
  fireEvent.change(upload, {target: {files: [new File(["second"], "jar.jpg", {type: "image/jpeg"})]}});
  await waitFor(() => expect(finishNewScan).toBeTypeOf("function"));
  expect(text.value).toBe("");
  expect(screen.queryByText("sapatos")).toBeNull();
  finishNewScan({objects: []});
  await screen.findByText(/couldn’t recognize an object/i);
  expect(text.value).toBe("");
});

it("keeps photo upload available and retries after camera permission is allowed", async () => {
  const track = {stop: vi.fn()};
  const getUserMedia = vi.fn()
    .mockRejectedValueOnce(new DOMException("Denied", "NotAllowedError"))
    .mockResolvedValueOnce({getTracks: () => [track]});
  vi.stubGlobal("navigator", {mediaDevices: {getUserMedia}});
  render(<StudentPhotoTool language="en" grade={1} />);
  fireEvent.click(screen.getByRole("button", {name: "Open camera"}));
  await screen.findByText("Camera access is off");
  expect(screen.getByText(/set Camera to Allow/)).toBeTruthy();
  expect(screen.getByRole("button", {name: "Upload photo"}).disabled).toBe(false);
  fireEvent.click(screen.getByRole("button", {name: "Retry camera"}));
  const camera = await screen.findByLabelText("Camera preview");
  Object.defineProperties(camera, {videoWidth: {value: 640}, videoHeight: {value: 480}});
  fireEvent.loadedData(camera);
  expect(screen.getByRole("button", {name: "Scan selected area"}).disabled).toBe(false);
  fireEvent.click(screen.getByRole("button", {name: "Close camera"}));
  expect(track.stop).toHaveBeenCalledTimes(1);
  expect(screen.queryByText("Camera access is off")).toBeNull();
});

it("lets a pupil upload a clear photo after the camera has no match", async () => {
  const track = {stop: vi.fn()};
  const getUserMedia = vi.fn(async () => ({getTracks: () => [track]}));
  vi.stubGlobal("navigator", {mediaDevices: {getUserMedia}});
  const capture = new Blob(["camera picture"], {type: "image/jpeg"});
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({drawImage: vi.fn()});
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(callback => callback(capture));
  scanObjects.mockResolvedValueOnce({objects: []}).mockResolvedValueOnce({objects: [{en:"dog", fil:"aso"}]});
  render(<StudentPhotoTool language="en" grade={1} />);
  fireEvent.click(screen.getByRole("button", {name: "Open camera"}));
  const camera = await screen.findByLabelText("Camera preview");
  Object.defineProperties(camera, {videoWidth: {value: 640}, videoHeight: {value: 480}});
  fireEvent.loadedData(camera);
  fireEvent.click(screen.getByRole("button", {name: "Scan selected area"}));
  await screen.findByText(/couldn’t recognize an object.*tap Upload photo/i);
  expect(track.stop).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("button", {name: "Upload photo"}).disabled).toBe(false);
  const photo = new File(["clear picture"], "dog.jpg", {type: "image/jpeg"});
  fireEvent.change(screen.getByLabelText("Choose a photo of objects"), {target: {files: [photo]}});
  await screen.findByRole("button", {name: "aso"});
  expect(scanObjects).toHaveBeenLastCalledWith(photo);
});

it("explains why an HTTP network address cannot open a live camera", () => {
  const getUserMedia = vi.fn();
  vi.stubGlobal("navigator", {mediaDevices: {getUserMedia}});
  vi.stubGlobal("isSecureContext", false);
  render(<StudentPhotoTool language="en" grade={1} />);
  fireEvent.click(screen.getByRole("button", {name: "Open camera"}));
  expect(screen.getByText("Live camera needs a secure connection")).toBeTruthy();
  expect(getUserMedia).not.toHaveBeenCalled();
  expect(screen.getByRole("button", {name: "Upload photo"}).disabled).toBe(false);
});

it("gives an educator an illustrated bilingual vocabulary card without uploading the photo", async () => {
  app.user = {role: "educator", grade_levels: [6]};
  scanObjects.mockResolvedValueOnce({
    objects: [{en: "dog", fil: "aso", score: 0.94, box: {left: 10, top: 8, width: 60, height: 70}}],
    preview: "data:image/jpeg;base64,AA", width: 320, height: 240,
  });
  render(<Translator />);
  showPhotoTools();
  const photo = new File(["sample image"], "dog.jpg", {type: "image/jpeg"});
  fireEvent.change(screen.getByLabelText("Choose a photo of objects"), {target: {files: [photo]}});
  const card = await screen.findByRole("region", {name: "Vocabulary card"});
  expect(within(card).getByText("Animals")).toBeTruthy();
  expect(within(card).getByText("An animal that barks.")).toBeTruthy();
  expect(within(card).getByText("Hayop na tumatahol.")).toBeTruthy();
  expect(within(card).getByText("The dog guards the house.")).toBeTruthy();
  expect(within(card).getByText("Binabantayan ng aso ang bahay.")).toBeTruthy();
  expect(within(card).getByText(/suggested match/i)).toBeTruthy();
  expect(app.repository.api).not.toHaveBeenCalled();
});

it("retries a failed photo scan without reopening the file picker", async () => {
  app.child = {token: "test-child", child: {grade_level: 1}};
  scanObjects.mockRejectedValueOnce(Object.assign(new Error("model unavailable"), {code: "models_unavailable"})).mockResolvedValueOnce({
    objects: [{en: "dog", fil: "aso", score: 0.94, box: {left: 10, top: 8, width: 60, height: 70}}],
    preview: "data:image/jpeg;base64,AA", width: 320, height: 240,
  });
  render(<StudentPhotoTool language="en" grade={1} />);
  const photo = new File(["sample image"], "dog.jpg", {type: "image/jpeg"});
  fireEvent.change(screen.getByLabelText("Choose a photo of objects"), {target: {files: [photo]}});
  await screen.findByText(/object scanner couldn’t start/i);
  fireEvent.click(await screen.findByRole("button", {name: "Retry photo"}));
  const card = await screen.findByRole("region", {name: "Vocabulary card"});
  expect(within(card).getByText("The dog barks.")).toBeTruthy();
  expect(within(card).getByText("Tumatahol ang aso.")).toBeTruthy();
});

it("checks a student's own Filipino translation and clears feedback when they revise it", async () => {
  app.child = {token: "test-child", child: {grade_level: 1}};
  app.repository.studentRpc = vi.fn(async () => ({
    day: "2026-11-30", grade_level: 1, completed: 0, earned_days: 0, recent_days: [],
  }));
  const onBack = vi.fn();
  render(<TranslationPractice repository={app.repository} token={app.child.token} language="en" onBack={onBack} />);
  await screen.findByText("The map is under the table.");
  const answer = screen.getByRole("textbox", {name: "Your Filipino translation"});
  const check = screen.getByRole("button", {name: "Check my translation"});
  fireEvent.change(answer, {target: {value: "Ang mapa ay nasa ibabaw ng mesa."}});
  fireEvent.click(check);
  await screen.findByText(/Try again.*meaning changed/);
  fireEvent.change(answer, {target: {value: "Ang mapa'y nasa ilalim ng mesa."}});
  expect(screen.queryByText(/Try again.*meaning changed/)).toBeNull();
  fireEvent.click(check);
  await screen.findByText(/Correct! Same meaning/);
  expect(app.repository.api).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", {name: "Back to map"}));
  expect(onBack).toHaveBeenCalledTimes(1);
});

it("lets a student advance after a correct Filipino paraphrase", async () => {
  app.child = {token: "test-child", child: {grade_level: 1}};
  app.repository.studentRpc = vi.fn(async (_name, parameters) => ({
    day: "2026-11-30", grade_level: 1, completed: parameters.p_position ?? 1, earned_days: 0, recent_days: [],
  }));
  render(<TranslationPractice repository={app.repository} token={app.child.token} language="en" onBack={vi.fn()} />);
  await screen.findByText("I see a red bag.");
  const answer = screen.getByRole("textbox", {name: "Your Filipino translation"});
  const check = screen.getByRole("button", {name: "Check my translation"});
  fireEvent.change(answer, {target: {value: "Pulang bag ang nakikita mo."}});
  fireEvent.click(check);
  await screen.findByText(/Try again.*meaning changed/);
  expect(screen.queryByRole("button", {name: "Next sentence"})).toBeNull();
  fireEvent.change(answer, {target: {value: "pulang bag ang nakikita ko"}});
  fireEvent.click(check);
  await screen.findByText(/Correct! Same meaning/);
  fireEvent.click(screen.getByRole("button", {name: "Next sentence"}));
  await screen.findByText("The cat is on the mat.");
  expect(app.repository.studentRpc).toHaveBeenCalledWith(
    "student_translation_daily", {p_day: "2026-11-30", p_position: 2}, "test-child",
  );
});
