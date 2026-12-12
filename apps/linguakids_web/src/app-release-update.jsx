import {useEffect, useState} from "react";
import {uiText, useUiLanguage} from "./i18n";
import "./app-release-update.css";

const checkInterval = 60 * 1000;
const idleDelay = 8000;
const requestTimeout = 15000;
const libraryWorker = "/linguakids-library-sw.js";
const reloadKey = "linguakids.release-reload";
const reload = () => window.location.reload();

export function canReloadHere() {
  const {pathname, search, hash} = window.location;
  if (pathname !== "/" || (search && search !== "?launch=android")) return false;
  if (document.querySelector('dialog[open], [role="dialog"], .swal2-container, [aria-busy="true"]') ||
      document.activeElement?.closest('input, textarea, select, [contenteditable="true"]')) return false;
  if (hash === "#/student") return Boolean(document.querySelector(".quest-storybook-deck"));
  if (hash === "#/workspace/home") return Boolean(document.querySelector('.workspace-main[data-section="home"]'));
  if (hash === "#/workspace/overview") return Boolean(document.querySelector('.workspace-main[data-section="overview"]'));
  return hash === "" || hash === "#/";
}

async function updateSavedLibrary() {
  const registration = await navigator.serviceWorker?.getRegistration();
  if (registration?.active && new URL(registration.active.scriptURL).pathname === libraryWorker) {
    await registration.update();
  }
}

export function AppReleaseUpdate() {
  useUiLanguage();
  const [available, setAvailable] = useState(false);

  useEffect(() => {
    const current = document.querySelector('meta[name="linguakids-release"]')?.content;
    if (!current) return;
    const controller = new AbortController();
    let checkInProgress = false;
    let newest;
    let libraryVersion;
    let lastActivity = Date.now();
    let reloadTimer;

    function scheduleReload() {
      window.clearTimeout(reloadTimer);
      if (!newest || document.hidden || navigator.onLine === false) return;
      reloadTimer = window.setTimeout(() => {
        if (document.hidden || navigator.onLine === false || !canReloadHere()) return;
        const attempt = `${current}:${newest}`;
        try {
          // A stale response during rollout must not force the same tab into a reload loop.
          if (sessionStorage.getItem(reloadKey) === attempt) return;
          sessionStorage.setItem(reloadKey, attempt);
        } catch {
          return;
        }
        reload();
      }, Math.max(0, idleDelay - (Date.now() - lastActivity)));
    }

    async function check() {
      if (document.hidden || navigator.onLine === false || checkInProgress) return;
      checkInProgress = true;
      const request = new AbortController();
      const abortRequest = () => request.abort();
      const timeout = window.setTimeout(abortRequest, requestTimeout);
      controller.signal.addEventListener("abort", abortRequest, {once: true});
      try {
        const response = await fetch("/release.json", {cache: "no-store", signal: request.signal});
        if (!response.ok) return;
        const {version, libraryVersion: savedLibraryVersion = version} = await response.json();
        if (!/^[a-f0-9]{16}$/.test(version ?? "") || controller.signal.aborted) return;
        if (savedLibraryVersion !== libraryVersion) {
          libraryVersion = savedLibraryVersion;
          void updateSavedLibrary().catch(() => { libraryVersion = undefined; });
        }
        newest = version !== current ? version : undefined;
        setAvailable(Boolean(newest));
        scheduleReload();
      } catch {
        // A connection failure leaves the current version and saved library available.
      } finally {
        window.clearTimeout(timeout);
        controller.signal.removeEventListener("abort", abortRequest);
        checkInProgress = false;
      }
    }

    function activity() {
      lastActivity = Date.now();
      scheduleReload();
    }

    function resume() {
      scheduleReload();
      void check();
    }

    void check();
    const timer = window.setInterval(check, checkInterval);
    const activityEvents = ["pointerdown", "keydown", "input", "focusout", "hashchange"];
    for (const event of activityEvents) window.addEventListener(event, activity, true);
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("focus", resume);
    window.addEventListener("online", resume);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      window.clearTimeout(reloadTimer);
      for (const event of activityEvents) window.removeEventListener(event, activity, true);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("focus", resume);
      window.removeEventListener("online", resume);
    };
  }, []);

  if (!available) return null;
  return <aside className="app-release-update" aria-label={uiText("LinguaKids update")}>
    <span role="status">{uiText("A LinguaKids update is ready.")}</span>
    <button type="button" onClick={reload}>{uiText("Update now")}</button>
  </aside>;
}
