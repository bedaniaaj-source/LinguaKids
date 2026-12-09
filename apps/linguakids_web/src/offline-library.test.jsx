import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { OfflineLibrary } from "./offline-library";
import { MaterialReader } from "./reader";
import library from "../public/offline-library.json";
import { dailyExercises, practiceDay } from "./daily-translation";

beforeEach(() => {
  localStorage.clear();
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
});

it("keeps offline translation progress after the library is closed and reopened", async () => {
  const fetch = vi.fn(async () => ({ ok: true, json: async () => library }));
  vi.stubGlobal("fetch", fetch);
  try {
    const first = render(<OfflineLibrary Reader={MaterialReader} initialGrade={1} openPractice/>);
    const exercise = dailyExercises(1, practiceDay(), undefined, 2)[0];
    fireEvent.change(screen.getByRole("textbox", { name: "Your Filipino translation" }), {
      target: { value: exercise.reference },
    });
    fireEvent.click(screen.getByRole("button", { name: "Check my translation" }));
    fireEvent.click(await screen.findByRole("button", { name: "Next sentence" }));
    expect(await screen.findByText("Sentence 2 / 10")).toBeTruthy();
    first.unmount();
    render(<OfflineLibrary Reader={MaterialReader} initialGrade={1} openPractice/>);
    expect(screen.getByText("Sentence 2 / 10")).toBeTruthy();
    expect(fetch.mock.calls.map(([url]) => url)).toEqual(["/offline-library.json", "/offline-library.json"]);
    expect(screen.queryByText(/earned today's Daily Translator badge/)).toBeNull();
  } finally { vi.unstubAllGlobals(); }
});

it("opens an offline lesson as a module with sections and a reading language control", async () => {
  const fetch = vi.fn(async () => ({ ok: true, json: async () => library }));
  vi.stubGlobal("fetch", fetch);
  try {
    render(<OfflineLibrary Reader={MaterialReader} initialGrade={1}/>);
    const lesson = library.materials.find(item => item.kind === "lesson" && item.grade_level === 1);
    const card = (await screen.findByRole("heading", { name: lesson.title, exact: true })).closest("article");
    fireEvent.click(within(card).getByRole("button", { name: "Open module" }));
    const module = screen.getByRole("dialog", { name: lesson.title });
    const sections = within(module).getByRole("navigation", { name: "Module sections" });
    fireEvent.click(within(sections).getByRole("button", { name: "Example", exact: true }));
    expect(within(module).getByRole("heading", { name: "Example", exact: true })).toBeTruthy();
    fireEvent.change(within(module).getByRole("combobox", { name: "Reading language" }), { target: { value: "fil" } });
    expect(module.querySelector(".offline-module-passages [lang='fil']")).toBeTruthy();
    expect(module.querySelector(".offline-module-passages [lang='en']")).toBeNull();
    fireEvent.click(within(sections).getByRole("button", { name: "Check your work", exact: true }));
    fireEvent.click(within(module).getByRole("button", { name: "Finish practice" }));
    expect(within(module).getByText("Practice complete")).toBeTruthy();
    expect(fetch.mock.calls.map(([url]) => url)).toEqual(["/offline-library.json"]);
  } finally { vi.unstubAllGlobals(); }
});

it("ships public practice across all grades and opens lessons, stories, games and the bilingual dictionary without an account", async () => {
  expect(library.materials).toHaveLength(144);
  for (const grade of [1, 2, 3, 4, 5, 6]) {
    const materials = library.materials.filter(material => material.grade_level === grade);
    expect(new Set(materials.map(material => material.kind))).toEqual(new Set(["lesson", "story", "game"]));
    expect(materials.filter(material => material.body.collection === "word-garden-classroom-v1")).toHaveLength(4);
    expect(materials.every(material => material.status === "published" && !material.owner_id && !material.body.questions)).toBe(true);
  }
  const fetch = vi.fn(async () => ({ ok: true, json: async () => library }));
  vi.stubGlobal("fetch", fetch);
  try {
    render(<OfflineLibrary Reader={MaterialReader}/>);
    fireEvent.change(screen.getByRole("combobox", { name: "Grade", exact: true }), { target: { value: "1" } });
    for (const [kind, category, control] of [["lesson", "Lessons", "Open module"], ["story", "Stories", "Read"], ["game", "Games", "Play"]]) {
      const material = library.materials.find(item => item.kind === kind && item.grade_level === 1);
      fireEvent.click(screen.getByRole("button", { name: category, exact: true }));
      const title = await screen.findByRole("heading", { name: material.title, exact: true });
      fireEvent.click(within(title.closest("article")).getByRole("button", { name: control }));
      const reader = screen.getByRole("dialog");
      if (kind !== "lesson") expect(within(reader).getByRole("button", { name: "Finish practice" })).toBeTruthy();
      expect(within(reader).queryAllByRole("button", { name: /^Listen/ })).toHaveLength(0);
      fireEvent.click(within(reader).getAllByRole("button", { name: "Close", exact: true })[0]);
    }
    fireEvent.click(screen.getByRole("button", { name: "Dictionary", exact: true }));
    fireEvent.change(screen.getByRole("searchbox", { name: "Search dictionary" }), { target: { value: "pusa" } });
    expect(screen.getAllByText("pusa").length).toBeGreaterThan(0);
    expect(screen.getByText("cat")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Quizzes", exact: true })).toBeNull();
    expect(fetch.mock.calls.map(([url]) => url)).toEqual(["/offline-library.json"]);
  } finally { vi.unstubAllGlobals(); }
});
