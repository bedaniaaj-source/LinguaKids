import {afterEach, expect, it} from "vitest";
import {canReloadHere} from "./app-release-update";

afterEach(() => {
  document.body.replaceChildren();
  window.history.replaceState(null, "", "/");
});

it.each([
  ["/", "", true],
  ["/?launch=android#/student", '<div class="quest-storybook-deck"></div>', true],
  ["/#/student", '<main class="quest-mission"></main>', false],
  ["/#/workspace/overview", '<main class="workspace-main" data-section="overview"></main>', true],
  ["/#/workspace/home", '<main class="workspace-main" data-section="home"></main>', true],
  ["/#/workspace/reports", '<main class="workspace-main" data-section="reports"></main>', false],
  ["/#/reset-password", "", false],
  ["/?auth=recovery", "", false],
  ["/auth/confirm", "", false],
])("checks whether %s can safely receive an automatic refresh", (url, markup, expected) => {
  window.history.replaceState(null, "", url);
  document.body.innerHTML = markup;
  expect(canReloadHere()).toBe(expected);
});

it("waits until the pupil chooser is closed", () => {
  window.history.replaceState(null, "", "/#/workspace/overview");
  document.body.innerHTML = '<main class="workspace-main" data-section="overview"><div role="dialog"></div></main>';
  expect(canReloadHere()).toBe(false);
  document.querySelector('[role="dialog"]').remove();
  expect(canReloadHere()).toBe(true);
});

it("waits while an input is focused on an eligible page", () => {
  document.body.innerHTML = "<input>";
  const input = document.querySelector("input");
  input.focus();
  expect(canReloadHere()).toBe(false);
  input.blur();
  expect(canReloadHere()).toBe(true);
});
