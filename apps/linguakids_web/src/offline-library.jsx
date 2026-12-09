import { uiText, useUiLanguage } from "./i18n";
import { useEffect, useMemo, useState } from "react";
import { classroomWords, dictionaryInflectionMatcher, dictionaryWordTerms, normalizeDictionaryTerm } from "./classroom-dictionary";
import { supportsWordGarden } from "./word-garden";
import { OfflineModule } from "./offline-module";
import { OfflineTranslationPractice } from "./translation-practice";
import { practiceDay } from "./daily-translation";
import { isInstalledLaunch } from "./install-app";
import { Brand, Button, Empty, Icon, Notice, Search, Select } from "./ui";

const categories = [
  ["lesson", "Lessons", "layers", "Open module"],
  ["story", "Stories", "book", "Read"],
  ["game", "Games", "game", "Play"],
  ["dictionary", "Dictionary", "letters"],
];
const grades = [["", "All grades"], ...[1, 2, 3, 4, 5, 6].map(level => [String(level), `Grade ${level}`])];
const pageSize = 8;
const libraryUrl = "/offline-library.json";
const workerUrl = "/linguakids-library-sw.js";
const gradeKey = "linguakids.offline-library.grade";
export const offlineLibraryLanguageKey = "linguakids.offline-library.language";

function downloadedGrade() {
  try { return Number(localStorage.getItem(gradeKey)); }
  catch { return 0; }
}

async function savedOnDevice() {
  if (!("serviceWorker" in navigator) || !("caches" in window)) return false;
  const registration = await navigator.serviceWorker.getRegistration();
  const names = await caches.keys();
  const libraryCache = names.find(name => name.startsWith("linguakids-learning-library-"));
  const saved = libraryCache && await caches.match(libraryUrl, { cacheName: libraryCache });
  return !!saved && registration?.active?.scriptURL.endsWith(workerUrl);
}

export function OfflineLibrary({ Reader, embedded = false, initialGrade, openPractice = false }) {
  const language = useUiLanguage();
  const [library, setLibrary] = useState(null);
  const [category, setCategory] = useState("lesson");
  const [grade, setGrade] = useState(() => {
    const level = initialGrade ?? downloadedGrade();
    return [1, 2, 3, 4, 5, 6].includes(Number(level)) ? String(level) : "";
  });
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [practising, setPractising] = useState(openPractice);
  const installed = isInstalledLaunch();
  const onlineHome = installed && new URLSearchParams(window.location.search).get("launch") === "android"
    ? "/?launch=android" : "/";

  function changeGrade(value) {
    setGrade(value);
    setPage(1);
    try { localStorage.setItem(gradeKey, value); } catch {}
  }
  useEffect(() => {
    const controller = new AbortController();
    fetch(libraryUrl, { signal: controller.signal }).then(response => {
      if (!response.ok) throw new Error("Open the library while connected to download it.");
      return response.json();
    }).then(setLibrary).catch(error => {
      if (!controller.signal.aborted) setError(error.message);
    });
    savedOnDevice().then(setSaved).catch(() => {});
    return () => controller.abort();
  }, []);

  async function saveLibrary() {
    setBusy(true);
    setError("");
    let timer;
    const controlWait = new AbortController();
    try {
      if (!("serviceWorker" in navigator) || !("caches" in window)) throw new Error("Open LinguaKids over HTTPS in a browser that supports offline storage.");
      const registration = await navigator.serviceWorker.register(workerUrl, { updateViaCache: "none" });
      // The first install already checked the network. Returning users check for a new release.
      if (registration.active) await registration.update();
      const installing = registration.installing || registration.waiting;
      const activated = installing && new Promise((resolve, reject) => {
        function check() {
          if (installing.state === "activated" || installing.state === "redundant") {
            installing.removeEventListener("statechange", check);
            if (installing.state === "activated") resolve();
            else reject(new Error(registration.active
              ? "The update could not finish. Your previous download is still available."
              : "The library could not download. Check your connection and try again."));
          }
        }
        installing.addEventListener("statechange", check);
        check();
      });
      // An active worker can finish installing just before it claims this page.
      // Wait for control before telling the learner that it is safe to go offline.
      const controlled = (activated || navigator.serviceWorker.ready).then(() =>
        new Promise(resolve => {
          const workers = navigator.serviceWorker;
          function check() {
            if (!workers.controller?.scriptURL.endsWith(workerUrl)) return;
            controlWait.abort();
            resolve();
          }
          workers.addEventListener("controllerchange", check, { signal: controlWait.signal });
          check();
        }));
      await Promise.race([
        controlled,
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("The download could not finish. Reconnect and try again.")), 120000); }),
      ]);
      if (!await savedOnDevice()) throw new Error("The library is still downloading. Try again in a moment.");
      setSaved(true);
      try {
        localStorage.setItem(gradeKey, grade);
        localStorage.setItem(offlineLibraryLanguageKey, language);
      } catch {}
      const response = await fetch(libraryUrl);
      if (response.ok) setLibrary(await response.json());
    } catch (error) {
      setError(error.message || "Could not save the library. Check your connection and storage.");
    } finally {
      controlWait.abort();
      clearTimeout(timer);
      setBusy(false);
    }
  }

  const dictionaryEntries = useMemo(() => {
    const unique = new Map();
    for (const word of [...(library?.dictionary || []), ...classroomWords]) {
      const terms = dictionaryWordTerms(word);
      const key = [word.en, word.fil].map(normalizeDictionaryTerm).join("\u0000");
      const existing = unique.get(key);
      unique.set(key, {
        word: { ...existing?.word, ...word, grade: Math.min(existing?.word.grade ?? word.grade, word.grade) },
        terms: existing ? [...new Set([...existing.terms, ...terms])] : terms,
      });
    }
    return [...unique.values()];
  }, [library]);
  const term = normalizeDictionaryTerm(query);
  const matches = text => normalizeDictionaryTerm(text).includes(term);
  const dictionary = category === "dictionary";
  const matchesInflection = dictionaryInflectionMatcher(term);
  const [, categoryLabel, categoryIcon, openLabel] = categories.find(([key]) => key === category);
  const rows = dictionary
    ? dictionaryEntries.filter(({word, terms}) => (!grade || word.grade <= Number(grade)) &&
      (terms.some(value => value.includes(term)) || matchesInflection(word)))
      .sort((left, right) => Number(right.terms.includes(term)) - Number(left.terms.includes(term)))
      .map(({word}) => word)
    : (library?.materials || []).filter(material =>
      material.kind === category && (!grade || material.grade_level === Number(grade)) &&
      matches([material.title, material.body?.filipino_title, material.summary].join(" ")));
  const pageCount = Math.ceil(rows.length / pageSize);
  const visiblePage = Math.min(page, pageCount || 1);
  const visibleRows = rows.slice((visiblePage - 1) * pageSize, visiblePage * pageSize);
  const Container = embedded ? "section" : "main";
  return (
    <Container className={embedded ? "offline-library offline-library--student" : "offline-library"}>
      {!embedded && <header className="offline-library-header">
        <a href={onlineHome} aria-label={uiText("Open LinguaKids online")}><Brand /></a>
        <a className="button secondary" href={onlineHome}>{uiText("Open online learning")}</a>
      </header>}
      <section className="offline-library-intro">
        <div className="offline-library-intro-copy">
          {!embedded && <h1>{uiText("Offline Library")}</h1>}
          <p>{uiText("Download lessons, stories, games, the dictionary, and translation practice. Mission results are saved when you play the assigned missions online.")}</p>
        </div>
        <div className="offline-library-save">
          <Button type="button" icon={saved ? "refresh" : "download"} disabled={busy || !library}
            onClick={saveLibrary}>{busy ? uiText("Downloading…") : saved ? uiText("Check for updates") : uiText("Save library on this device")}</Button>
          {saved && <span role="status"><Icon name="check" size={16}/>{uiText("Available offline on this browser")}</span>}
        </div>
        {error && <Notice error>{error}</Notice>}
      </section>
      {practising ? <section className="offline-translation">
        <Select label={uiText("Practice grade")} value={grade}
          values={[["", "Choose a grade"], ...grades.slice(1)]} onChange={event => changeGrade(event.target.value)}/>
        {grade ? <OfflineTranslationPractice key={`${grade}:${practiceDay()}`} grade={Number(grade)}
          language={language} onBack={() => setPractising(false)}/> :
          <Button type="button" variant="secondary" onClick={() => setPractising(false)}>{uiText("Back to library")}</Button>}
      </section> : <>
      <Button type="button" variant="secondary" icon="translate"
        onClick={() => setPractising(true)}>{uiText("Practice translating offline")}</Button>
      <div className="offline-library-categories" role="group" aria-label={uiText("Learning activities")}>
        {categories.map(([key, label, icon]) => <button key={key} type="button"
          aria-pressed={category === key} onClick={() => { setCategory(key); setQuery(""); setPage(1); }}>
          <Icon name={icon} size={18}/>{uiText(label)}
        </button>)}
      </div>
      <div className="offline-library-filters">
        <Search value={query} label={dictionary ? uiText("Search dictionary") : uiText("Search activities")}
          placeholder={dictionary ? "Search English or Filipino…" : "Search by topic…"}
          onChange={value => { setQuery(value); setPage(1); }} />
        <Select label={dictionary ? uiText("Word level") : uiText("Grade")} value={grade}
          onChange={event => changeGrade(event.target.value)} values={grades} />
      </div>
      {library && <div className="offline-library-results">
        <span><Icon name={categoryIcon} size={18}/>{uiText(categoryLabel)}</span>
        <span role="status">{uiText("{0} results", [rows.length])}</span>
      </div>}
      {library && (dictionary ? (
        <dl className="offline-library-grid offline-words">{visibleRows.map(word =>
          <div key={JSON.stringify([word.en, word.fil])}><dt lang="en">{word.en}</dt><dd lang="fil">{word.fil}</dd></div>)}</dl>
      ) : (
        <div className="offline-library-grid">{visibleRows.map(material => {
          const length = material.body?.pages?.length || material.body?.pairs?.length;
          const topic = material.kind === "lesson" && material.summary?.split(". Four bilingual pages")[0];
          const description = material.kind === "lesson" ? (topic !== material.summary ? topic : "") : material.summary;
          return <article className="offline-library-card" key={material.id}>
            <div className="offline-library-card-top">
              <Icon name={categoryIcon} size={22}/>
              <span className="offline-grade">{uiText("Grade {0}", [material.grade_level])}</span>
            </div>
            <h2>{material.title}</h2>
            {description && <p>{description}</p>}
            <div className="offline-library-card-footer">
              {length && <span>{uiText({lesson:"{0} sections",story:"{0} pages",game:"{0} pairs"}[material.kind], [length])}</span>}
              <Button type="button" variant="secondary" icon="arrow" onClick={() => setSelected(material)}>{uiText(openLabel)}</Button>
            </div>
          </article>;
        })}</div>
      ))}
      {pageCount > 1 && <nav className="offline-page-actions offline-library-pagination" aria-label={uiText("Library pages")}>
        <Button type="button" variant="secondary" icon="back" disabled={visiblePage === 1}
          onClick={() => setPage(visiblePage - 1)}>{uiText("Previous")}</Button>
        <span>{uiText("Page {0} of {1}", [visiblePage, pageCount])}</span>
        <Button type="button" variant="secondary" disabled={visiblePage === pageCount}
          onClick={() => setPage(visiblePage + 1)}>{uiText("Next")}</Button>
      </nav>}
      {library && rows.length === 0 && <Empty title={uiText("No matches")}>{uiText("Try another search or grade.")}</Empty>}
      {!library && !error && <p role="status">{uiText("Opening the library…")}</p>}
      {selected?.kind === "lesson" && <OfflineModule key={selected.id} material={selected} onClose={() => setSelected(null)} />}
      {selected && selected.kind !== "lesson" && <Reader key={selected.id} material={selected} offlinePractice
        initialGameMode={selected.body.collection === "word-garden-classroom-v1" && supportsWordGarden(selected.body.pairs) ? "word-builder" : "matching"}
        onClose={() => setSelected(null)} />}
      </>}
    </Container>
  );
}
