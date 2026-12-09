import { useEffect, useId, useState } from 'react';
import { download, safeWebUrl } from './domain';
import { uiText, useUiLanguage } from './i18n';
import { LessonSource } from './lesson-source';
import { ListenButton } from './listen-button';
import { stopSpeech } from './speech';
import { printableTeachingMaterial, teachingDocument } from './teaching-material';
import { Button, Modal, Select } from './ui';

function Passages({ pages, language }) {
  const columns = [
    ['english', 'en', 'English'],
    ['filipino', 'fil', 'Filipino'],
  ].filter(([key, code]) => (language === 'both' || language === code) && pages.some(page => page[key]));
  return <div className="teacher-document-passages">
    {columns.map(([key, code, label]) => {
      const paragraphs = pages.map(page => page[key]).filter(Boolean);
      return <div key={code} lang={code}>
        <h3>{uiText(label)}</h3>
        {paragraphs.map((paragraph, index) => <p key={index}>{paragraph}</p>)}
        <ListenButton text={paragraphs.join(' ')} language={code}>{uiText('Listen')}</ListenButton>
      </div>;
    })}
  </div>;
}

function TeachingSection({ section, language }) {
  const List = section.ordered ? 'ol' : 'ul';
  return <>
    {section.text && <p>{uiText(section.text)}</p>}
    {section.items?.length > 0 && <List>{section.items.map((item, index) => <li key={index}>{uiText(item)}</li>)}</List>}
    {section.pages?.length > 0 && <Passages pages={section.pages} language={language} />}
    {section.pairs?.length > 0 && <table>
      <thead><tr><th scope="col">{uiText('English')}</th><th scope="col">{uiText('Filipino')}</th></tr></thead>
      <tbody>{section.pairs.map(({ en, fil }, index) => <tr key={index}><td lang="en">{en}<ListenButton className="button ghost teacher-document-word-audio" text={en} language="en" aria-label={uiText('Listen in English to {0}', [en])}><span className="sr-only">{uiText("Listen")}</span></ListenButton></td>
        <td lang="fil">{fil}<ListenButton className="button ghost teacher-document-word-audio" text={fil} language="fil" aria-label={uiText('Listen in Tagalog to {0}', [fil])}><span className="sr-only">{uiText("Listen")}</span></ListenButton></td></tr>)}</tbody>
    </table>}
    {section.questions?.length > 0 && <ol className="teacher-document-questions">
      {section.questions.map((question, index) => <li key={question.id || index}>
        <strong>{question.prompt}</strong>
        <ol type="A">{(question.options || []).map((option, i) => <li key={option.id || i}>{option.text}</li>)}</ol>
      </li>)}
    </ol>}
  </>;
}

export function TeachingMaterial({ material, relatedStory, onClose, onTry }) {
  const uiLanguage = useUiLanguage();
  const headingId = useId();
  const page = teachingDocument(material, relatedStory);
  const pages = page.sections.flatMap(section => section.pages || []);
  const hasEnglish = pages.some(passage => passage.english);
  const hasFilipino = pages.some(passage => passage.filipino);
  const [language, setLanguage] = useState(() =>
    hasEnglish && hasFilipino ? (uiLanguage === 'fil' ? 'fil' : 'both') : hasFilipino ? 'fil' : 'en'
  );
  useEffect(() => () => stopSpeech(), [material.id, language]);
  const quiz = material.kind === 'quiz';
  const recording = safeWebUrl(material.body?.pronunciation_url);
  const save = () => download(
    `${page.title}-${quiz ? 'worksheet' : 'teaching-material'}.html`,
    printableTeachingMaterial(material, page),
    'text/html;charset=utf-8',
  );
  return <Modal title={page.title} onClose={onClose} wide className="teaching-module-dialog teacher-document-dialog">
    <article className="teacher-document">
      <header className="teacher-document-toolbar">
        <div className="teaching-module-details">
          <span>{uiText('Grade {0}', [page.grade])}</span>
          <span>{uiText(page.label)}</span>
          <span>{uiText(page.duration)}</span>
          {quiz && <span>{uiText('Version {0}', [page.version])}</span>}
        </div>
        <div className="teacher-document-tools">
          {hasEnglish && hasFilipino && <Select label={uiText('Reading language')} value={language}
            onChange={event => setLanguage(event.target.value)}
            values={[[ 'both', 'English + Filipino' ], [ 'en', 'English' ], [ 'fil', 'Filipino' ]]} />}
          <Button variant="secondary" icon="download" onClick={save}>
            {uiText(quiz ? 'Download worksheet' : 'Download printable copy')}
          </Button>
          {onTry && <Button variant="secondary" icon="game" onClick={onTry}>{uiText(quiz ? 'Try quiz' : 'Try activity')}</Button>}
        </div>
      </header>
      <LessonSource material={material} />
      {recording && <audio controls src={material.body.pronunciation_url} aria-label={uiText('Reading audio')} />}
      {page.sections.map((section, index) => <section className="teacher-document-section"
        key={index} aria-labelledby={`${headingId}-${index}`}>
        <h2 id={`${headingId}-${index}`}>{uiText(section.title)}</h2>
        <TeachingSection section={section} language={language} />
      </section>)}
      {page.teacherNote && <aside className="teacher-document-note">
        <h2>{uiText('Teacher’s scoring notes')}</h2>
        <p>{uiText(page.teacherNote)}</p>
      </aside>}
    </article>
  </Modal>;
}
