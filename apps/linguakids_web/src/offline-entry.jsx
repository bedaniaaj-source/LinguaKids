import { createRoot } from "react-dom/client";
import { OfflineLibrary, offlineLibraryLanguageKey } from "./offline-library";
import { MaterialReader } from "./reader";
import { setUiLanguage } from "./i18n";
import "./styles.css";
import "./original-design.css";
import "./mobile.css";
import "./lesson-art.css";
import "./offline-library.css";
import "./reading-garden.css";

const openPractice = new URLSearchParams(window.location.search).get("open") === "practice";
try { setUiLanguage(localStorage.getItem(offlineLibraryLanguageKey)); } catch {}
createRoot(document.getElementById("root")).render(<OfflineLibrary Reader={MaterialReader} openPractice={openPractice}/>);
