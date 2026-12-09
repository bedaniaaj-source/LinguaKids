import {expect, it} from "vitest";
import {chooseEverydayMatch, chooseFocusedMatch, chooseForegroundLabel, chooseVisualMatch} from "./visual-search-policy";

const settings = {threshold: .72, margin: .25};

it("requires two independent tap-centered crops to agree on a thin school item", () => {
  const narrow = [{label: "pen", score: .49}, {label: "pencil", score: .10}];
  const wider = [{label: "pen", score: .40}, {label: "chair", score: .14}];
  expect(chooseForegroundLabel(narrow, wider)).toMatchObject({label: "pen", score: .40});
  expect(chooseForegroundLabel(narrow, [{label: "chair", score: .97}])).toBeNull();
  expect(chooseForegroundLabel(narrow, [{label: "pen", score: .42}, {label: "pencil", score: .36}])).toBeNull();
  expect(chooseForegroundLabel([{label: "chair", score: .99}], [{label: "chair", score: .95}])).toBeNull();
});

it("keeps a clear local result available without public reference photos", () => {
  const ranked = [{label: "mango", score: .82}, {label: "lemon", score: .14}];
  expect(chooseVisualMatch(ranked, new Map(), settings)).toMatchObject({label: "mango", online: false});
});

it("uses visually stronger online evidence to resolve two plausible labels", () => {
  const ranked = [{label: "bowl", score: .48}, {label: "cup", score: .44}];
  const references = new Map([["bowl", .56], ["cup", .73]]);
  expect(chooseVisualMatch(ranked, references, settings)).toMatchObject({label: "cup", online: true});
});

it("withholds an uncertain answer if a reference is missing or the images are too similar", () => {
  const ranked = [{label: "bowl", score: .52}, {label: "cup", score: .41}];
  expect(chooseVisualMatch(ranked, new Map([["cup", .8]]), settings)).toBeNull();
  expect(chooseVisualMatch(ranked, new Map([["bowl", .69], ["cup", .71]]), settings)).toBeNull();
});

it("rejects a photo outside the learned classes", () => {
  expect(chooseVisualMatch([{label: "other", score: .74}, {label: "cup", score: .25}],
    new Map([["cup", .91]]), settings)).toBeNull();
});

it("withholds a tapped result when the nearby view favors the background", () => {
  const target = [{label:"flower",score:.81},{label:"potted plant",score:.10}];
  expect(chooseFocusedMatch(target,[{label:"potted plant",score:.88}],settings)).toBeNull();
  expect(chooseFocusedMatch(target,[{label:"flower",score:.67},{label:"potted plant",score:.16}],settings)).toMatchObject({label:"flower"});
});

it("requires stronger agreement to change an unrelated detection", () => {
  const notebook = [{label:"notebook",score:.93},{label:"other",score:.05}];
  const weakNotebook = [{label:"notebook",score:.56},{label:"other",score:.26}];
  expect(chooseEverydayMatch(notebook,notebook,settings,"book")).toMatchObject({label:"notebook"});
  expect(chooseEverydayMatch(notebook,weakNotebook,settings,"bottle")).toBeNull();
  expect(chooseEverydayMatch(notebook,[{label:"other",score:.95}],settings,"book")).toBeNull();
  expect(chooseEverydayMatch(notebook,notebook,settings,"bottle")).toMatchObject({label:"notebook"});
});
