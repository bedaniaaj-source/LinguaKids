import { afterEach, beforeEach } from "vitest";
import { cleanup, configure } from "@testing-library/react";
import { setUiLanguage } from "./i18n";
configure({asyncUtilTimeout:5000});
// jsdom lacks innerText. SweetAlert2 uses it for headings, labels and buttons.
if (!("innerText" in HTMLElement.prototype)) {
  Object.defineProperty(HTMLElement.prototype, "innerText", {
    configurable: true,
    get() { return this.textContent; },
    set(value) { this.textContent = value; },
  });
}
beforeEach(() => {
  if (!window.matchMedia) {
    window.matchMedia = media => ({
      media,
      matches: false,
      addEventListener() {},
      removeEventListener() {},
    });
  }
  setUiLanguage("en");
});
afterEach(() => cleanup());
