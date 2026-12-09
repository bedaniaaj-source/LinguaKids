import { afterEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import library from "../public/offline-library.json";
import { DictionaryLookup } from "./dictionary-lookup";
import { OfflineLibrary } from "./offline-library";

const repository = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("./context", () => ({ useApp: () => ({ repository }) }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function openDictionary(options = {}) {
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => library })));
  render(<DictionaryLookup student {...options} />);
  return function search(value) {
    fireEvent.change(screen.getByRole("searchbox", { name: "Search dictionary" }), { target: { value } });
    fireEvent.click(screen.getByRole("button", { name: "Find word" }));
  };
}

it.each([
  ["ship", "barko"],
  ["barko", "ship"],
  ["ships", "barko"],
  ["  MGA   BARKÓ  ", "ship"],
])("explains the vessel and gives an example in both languages for %s", async (query, partner) => {
  const search = openDictionary();
  search(query);
  const [word] = await screen.findAllByText(partner, { exact: true });
  const vessel = within(word.closest("article"));
  expect(vessel.getByText("A large vessel that travels on water.")).toBeTruthy();
  expect(vessel.getByText("Dumaong ang barko sa pantalan.")).toBeTruthy();
  expect(repository.api).not.toHaveBeenCalled();
});

it.each([
  ["sailing", "maglayag"],
  ["pampasaherong barko", "ferry"],
  ["lighthouse", "parola"],
  ["seashell", "kabibe"],
  ["mosquitoes", "lamok"],
  ["dentist", "dentista"],
  ["takdang-aralin", "homework"],
  ["cabbages", "repolyo"],
  ["salbabida", "life jacket"],
  ["nag-iisip", "think"],
  ["purse", "pitaka"],
  ["subtract", "magbawas"],
])("includes common words and their everyday forms for %s", async (query, partner) => {
  const search = openDictionary();
  search(query);
  expect(await screen.findByText(partner, { exact: true })).toBeTruthy();
});

it("suggests a real headword for a transposed spelling without treating it as exact", async () => {
  repository.api.mockResolvedValueOnce({word: "bakro", entries: [], suggestions: []});
  const search = openDictionary();
  search("bakro");
  expect(screen.queryByText("A large vessel that travels on water.")).toBeNull();
  fireEvent.click(await screen.findByRole("button", { name: "barko", exact: true }));
  expect(await screen.findByText("A large vessel that travels on water.")).toBeTruthy();
});


it("lets a learner open Translator after an unmatched online lookup", async () => {
  repository.api.mockResolvedValueOnce({word: "zxqxyz phrase", entries: [], suggestions: []});
  const openTranslator = vi.fn();
  const search = openDictionary({ onTranslate: openTranslator });
  search("  zxqxyz phrase  ");
  expect(await screen.findByText("Try the base word, a shorter phrase, or the word in the other language.")).toBeTruthy();
  expect(openTranslator).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Open Translator" }));
  expect(openTranslator).toHaveBeenCalledWith("zxqxyz phrase");
  expect(repository.api).toHaveBeenCalledTimes(1);
});


it("finds the new vessel entry through Offline Library at Grade 1", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => library })));
  render(<OfflineLibrary initialGrade={1} />);
  fireEvent.click(screen.getByRole("button", { name: "Dictionary", exact: true }));
  const search = screen.getByRole("searchbox", { name: "Search dictionary" });
  fireEvent.change(search, { target: { value: "ships" } });
  expect(await screen.findByText("barko", { exact: true })).toBeTruthy();
  fireEvent.change(search, { target: { value: "mga barkó" } });
  expect(screen.getByText("ship", { exact: true })).toBeTruthy();
  expect(window.fetch.mock.calls.map(([url]) => url)).toEqual(["/offline-library.json"]);
});
