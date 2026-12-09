import {useEffect, useState} from "react";
import {isInstalledLaunch} from "./install-app";
import {uiText, useUiLanguage} from "./i18n";
import "./app-release-update.css";

const checkInterval = 5 * 60 * 1000;
const libraryWorker = "/linguakids-library-sw.js";
const reload = () => window.location.reload();

function canResumeFromMap() {
  return window.location.hash === "#/student" &&
    Boolean(document.querySelector(".quest-storybook-deck")) &&
    !document.querySelector("dialog[open], .swal2-container");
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
    if (!current || !isInstalledLaunch()) return;
    const controller = new AbortController();
    let checkInProgress = false;
    let libraryVersion;
    let returning = false;

    async function check() {
      if (document.hidden || navigator.onLine === false || checkInProgress) return;
      checkInProgress = true;
      try {
        const response = await fetch("/release.json", {cache: "no-store", signal: controller.signal});
        if (!response.ok) return;
        const {version} = await response.json();
        if (!/^[a-f0-9]{16}$/.test(version ?? "") || controller.signal.aborted) return;
        if (version !== libraryVersion) {
          libraryVersion = version;
          void updateSavedLibrary().catch(() => { libraryVersion = undefined; });
        }
        if (version !== current && returning && canResumeFromMap()) {
          reload();
          return;
        }
        setAvailable(version !== current);
      } catch {
        // A connection failure leaves the current version and saved library available.
      } finally {
        returning = false;
        checkInProgress = false;
      }
    }

    function resume() {
      if (document.hidden) return;
      returning = true;
      void check();
    }

    void check();
    const timer = window.setInterval(check, checkInterval);
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("online", check);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("online", check);
    };
  }, []);

  if (!available) return null;
  return <aside className="app-release-update" aria-label={uiText("LinguaKids update")}>
    <span role="status">{uiText("A LinguaKids update is ready.")}</span>
    <button type="button" onClick={reload}>{uiText("Update now")}</button>
  </aside>;
}
