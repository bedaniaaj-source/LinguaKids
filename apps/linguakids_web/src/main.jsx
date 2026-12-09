import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { createRepository } from "./repository";
import { relayGooglePopup } from "./google-oauth";
import { AppReleaseUpdate } from "./app-release-update";
import "./styles.css";
import "./original-design.css";
import "./mobile.css";
import "./workspace-layout.css";
import "./lesson-art.css";
import "./admin.css";
import "./workspace-calm.css";
import "./materials-usability.css";
import "./public-refresh.css";
import "./reading-garden.css";
import './teacher-workspace.css';
import './teacher-enhancements.css';
import './studio.css';
import './educator-classroom.css';
import './learning-ui.css';
import './dashboard-refresh.css';

async function main() {
  if (relayGooglePopup()) return;
  // Flutter's old offline shell must not continue serving the replaced app.
  if ("serviceWorker" in navigator) {
    try {
      const registrations = await navigator.serviceWorker.getRegistrations();
      await Promise.all(
        registrations
          .filter(
            (r) =>
              r.active &&
              new URL(r.active.scriptURL).pathname.endsWith(
                "/flutter_service_worker.js",
              ),
          )
          .map((r) => r.unregister()),
      );
    } catch {
      // Optional cleanup must not prevent startup in restricted browser modes.
    }
  }
  const response = await fetch("/config.json", { cache: "no-store" });
  if (!response.ok)
    throw new Error(
      "Public connection settings are missing. Start LinguaKids with Open LinguaKids App.cmd.",
    );
  const config = await response.json();
  const demoBuild = import.meta.env.MODE === "preview" || import.meta.env.MODE === "development";
  const repository = config.LOCAL_COLLECTION
    ? (await import("./collection-repository")).createCollectionRepository(config)
    : demoBuild && config.PREVIEW
    ? (await import("./preview")).createPreviewRepository(config)
    : createRepository(config);
  createRoot(document.getElementById("root")).render(
    <>
      <App repository={repository} />
      {!repository.collection && !repository.preview && <AppReleaseUpdate />}
    </>,
  );
}
main().catch((error) => {
  document.getElementById("app-launch-intro")?.remove();
  const root = document.getElementById("root");
  root.textContent = "";
  const card = document.createElement("main");
  card.className = "startup-error";
  const title = document.createElement("h1");
  title.textContent = "LinguaKids could not open";
  const message = document.createElement("p");
  message.textContent = error.message;
  const retry = document.createElement("button");
  retry.className = "button";
  retry.textContent = "Try again";
  retry.onclick = () => window.location.reload();
  card.append(title, message, retry);
  root.append(card);
});

