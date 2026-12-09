import { useEffect, useId, useRef, useState } from "react";
import { uiText, useUiLanguage } from "./i18n";
import { LessonArt } from "./lesson-art";
import { LessonSource } from "./lesson-source";
import { Button, Icon, Modal, Select } from "./ui";

const guidedSections = ["Learn", "Example", "Try it", "Check your work"];
const practiceSections = ["Learn", "Example", "Read and think", "Try it"];
const languages = [["both", "English + Filipino"], ["en", "English"], ["fil", "Filipino"]];
const EnglishLabel = /^(?:Learn|Example|Practice|Check|Read|Try it):\s*/iu;
const FilipinoLabel = /^(?:Alamin|Halimbawa|Magsanay|Suriin|Basahin|Subukan):\s*/iu;

export function OfflineModule({ material, onClose }) {
  const interfaceLanguage = useUiLanguage();
  const [language, setLanguage] = useState(() => interfaceLanguage === "fil" ? "fil" : "both");
  const [section, setSection] = useState(0);
  const [finished, setFinished] = useState(false);
  const heading = useRef(null);
  const completion = useRef(null);
  const headingId = useId();
  const body = material.body || {};
  const pages = body.pages?.length ? body.pages : [body];
  const guided = body.collection === "deped-topic-lessons-v1";
  const titles = pages.map((page, index) =>
    page.title || uiText((guided ? guidedSections : practiceSections)[index] || "Lesson section {0}", [index + 1]));
  const current = pages[section];
  const text = [
    ["en", "English", current.english?.replace(EnglishLabel, "")],
    ["fil", "Filipino", current.filipino?.replace(FilipinoLabel, "")],
  ].filter(([code, , passage]) => passage && (language === "both" || language === code));

  useEffect(() => {
    if (finished) completion.current?.focus();
  }, [finished]);

  function showSection(index) {
    setSection(index);
    setFinished(false);
    heading.current?.focus();
  }

  return <Modal title={material.title} onClose={onClose} wide className="offline-module-dialog">
    <article className="offline-module">
      <header className="offline-module-overview">
        <span className="offline-grade">{uiText("Grade {0}", [material.grade_level])}</span>
        <span>{uiText("Lesson module")}</span>
        <Select label={uiText("Reading language")} value={language}
          values={languages} onChange={event => setLanguage(event.target.value)} />
      </header>
      <div className="offline-module-layout">
        <nav aria-label={uiText("Module sections")} className="offline-module-sections">
          <h3>{uiText("Module sections")}</h3>
          <ol>{titles.map((title, index) => <li key={index}>
            <button type="button" aria-current={index === section ? "step" : undefined} onClick={() => showSection(index)}>
              <span aria-hidden="true">{index + 1}</span>{title}
            </button>
          </li>)}</ol>
        </nav>
        <section className="offline-module-page" aria-labelledby={headingId}>
          <h3 id={headingId} ref={heading} tabIndex={-1}>{titles[section]}</h3>
          <div className="offline-module-passages" data-bilingual={text.length === 2}>
            {text.map(([code, label, passage]) => <div key={code} lang={code}>
              {text.length === 2 && <h4>{uiText(label)}</h4>}
              <p>{passage}</p>
            </div>)}
          </div>
          {!guided && <figure className="offline-module-illustration">
            <LessonArt material={material} pageIndex={section} scene={current.scene} />
          </figure>}
          <p role="status" className="offline-module-completion" ref={completion} tabIndex={-1}>
            {finished && <><Icon name="check" size={18}/>{uiText("Practice complete")}</>}
          </p>
          <footer className="offline-page-actions">
            <Button type="button" variant="secondary" icon="back" disabled={section === 0}
              onClick={() => showSection(section - 1)}>{uiText("Previous")}</Button>
            <span>{uiText("Section {0} of {1}", [section + 1, pages.length])}</span>
            {section < pages.length - 1
              ? <Button type="button" onClick={() => showSection(section + 1)}>{uiText("Next")}</Button>
              : <Button type="button" onClick={() => {
                  if (finished) onClose();
                  else setFinished(true);
                }}>{uiText(finished ? "Back to library" : "Finish practice")}</Button>}
          </footer>
        </section>
      </div>
      <LessonSource material={material} offline />
    </article>
  </Modal>;
}
