import { afterEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import library from "../public/offline-library.json";
import { DictionaryLookup } from "./dictionary-lookup";

const repository = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("./context", () => ({ useApp: () => ({ repository }) }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

function openDictionary() {
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => library })));
  render(<DictionaryLookup student />);
  return function search(value) {
    fireEvent.change(screen.getByRole("searchbox", { name: "Search dictionary" }), { target: { value } });
    fireEvent.click(screen.getByRole("button", { name: "Find word" }));
  };
}

it.each(["  GROUP?!  ", "Pángkat", "groups", "grupo"])("finds the group definition and bilingual example for %s", async query => {
  const search = openDictionary();
  search(query);
  expect(await screen.findByText("pangkat", { exact: true })).toBeTruthy();
  expect(screen.getByText("People or things together.")).toBeTruthy();
  expect(screen.getByText("Nagbabasa ang pangkat namin.")).toBeTruthy();
  expect(repository.api).not.toHaveBeenCalled();
});

it.each([
  ["grandmother", "lola"],
  ["silid-aralan", "classroom"],
  ["butterfly", "paruparo"],
  ["FOOD   CHAIN", "kadena ng pagkain"],
  ["pananagutan", "responsibility"],
])("looks up common vocabulary across grade levels for %s", async (query, partner) => {
  const search = openDictionary();
  search(query);
  expect(await screen.findByText(partner, { exact: true })).toBeTruthy();
});

it("labels a bilingual word with only a translation", async () => {
  const search = openDictionary();
  search("grandmother");
  expect(await screen.findByText("lola", { exact: true })).toBeTruthy();
  expect(screen.getByText("Translation")).toBeTruthy();
});

it("offers selectable suggestions for an unfinished Filipino word", async () => {
  repository.api.mockResolvedValueOnce({word: "PANGK", entries: [], suggestions: []});
  const search = openDictionary();
  search("PANGK");
  fireEvent.click(await screen.findByRole("button", { name: "pangkat", exact: true }));
  expect(await screen.findByText("group", { exact: true })).toBeTruthy();
});

it("uses the online dictionary for a word outside the offline list", async () => {
  repository.api.mockResolvedValueOnce({
    word: "Maynila",
    entries: [{ language: "fil", part_of_speech: "Proper noun", definitions: ["Kabisera ng Pilipinas."] }],
    suggestions: [],
  });
  const search = openDictionary();
  search(" Maynila ");
  expect(await screen.findByText("Kabisera ng Pilipinas.")).toBeTruthy();
  expect(repository.api).toHaveBeenCalledExactlyOnceWith("/v1/dictionary?q=Maynila", undefined, {
    signal: expect.any(AbortSignal), student: true,
  });
});

it("offers an online search when an unknown word is entered offline", async () => {
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  const search = openDictionary();
  search("zxqxyz");
  expect(await screen.findByText("Connect to the internet to search beyond the words saved on this device.")).toBeTruthy();
  expect(document.querySelector(".dictionary-word-card")).toBeNull();
  expect(repository.api).not.toHaveBeenCalled();
  expect(window.fetch.mock.calls.map(([url]) => url)).toEqual(["/offline-library.json"]);
});


it("keeps earlier translations available when a new word shares the Filipino term", async () => {
  const search = openDictionary();
  search("hangin");
  expect(await screen.findByText("air", { exact: true })).toBeTruthy();
  expect(await screen.findByText("wind", { exact: true })).toBeTruthy();
});

it("finds a bundled word when the downloadable library is unreachable", async () => {
  const search = openDictionary();
  window.fetch.mockRejectedValue(new TypeError("Offline"));
  search("group");
  expect(await screen.findByText("pangkat", { exact: true })).toBeTruthy();
  expect(screen.getByText("People or things together.")).toBeTruthy();
  expect(repository.api).not.toHaveBeenCalled();
});
