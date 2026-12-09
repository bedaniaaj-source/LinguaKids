import {act, fireEvent, render, screen, within} from "@testing-library/react";
import {afterEach, expect, it, vi} from "vitest";
import {InstallApp} from "./install-app";

HTMLDialogElement.prototype.showModal ??= function () { this.setAttribute("open", ""); };
HTMLDialogElement.prototype.close ??= function () { this.removeAttribute("open"); };

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("opens the browser install prompt on the first tap of the install button", async () => {
  vi.stubGlobal("matchMedia", () => ({matches: true}));
  const event = new Event("beforeinstallprompt", {cancelable: true});
  event.prompt = vi.fn().mockResolvedValue({outcome: "accepted"});
  window.dispatchEvent(event);
  render(<InstallApp />);
  await act(async () => { fireEvent.click(screen.getByRole("button", {name: "Install app"})); });
  expect(event.prompt).toHaveBeenCalledOnce();
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("offers an Android browser handoff in Messenger", async () => {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (Linux; Android 15; Mobile) [FBAN/Messenger;FBAV/523.0]");
  render(<InstallApp />);
  await act(async () => { fireEvent.click(screen.getByRole("button")); });
  const panel = within(screen.getByRole("dialog", {name: "Install LinguaKids"}));
  expect(panel.getByRole("link", {name: "Open in Chrome"}).getAttribute("href")).toContain("package=com.android.chrome");
  expect(panel.getByRole("button", {name: "Copy app link"})).toBeTruthy();
});
