import { useEffect, useRef, useState } from "react";
import { useApp } from "./context";
import { uiText, useUiLanguage } from "./i18n";
import { ListenButton } from "./listen-button";
import { Button, Notice, Search } from "./ui";
import vocabulary from "./photo-vocabulary.json";
import everyday from "./everyday-vocabulary.json";
import { objectVocabulary } from "./object-vocabulary";
import { classroomWords, cleanDictionaryTerm, dictionaryInflectionMatcher, dictionaryWordTerms, normalizeDictionaryTerm, suggestDictionaryWords } from "./classroom-dictionary";

const learningWords = new Map(Object.values(vocabulary).flatMap(cards =>
  Object.entries(cards).map(([en, details]) => [en, { en, fil: objectVocabulary[en], details }]),
));
for (const [en, [fil, , ...details]] of Object.entries(everyday)) {
  learningWords.set(en, { en, fil, details });
}
const bundledWords = [...classroomWords, ...learningWords.values()];

function findWords(words, matchesWord) {
  const matches = new Map();
  for (const word of words) {
    if (!matchesWord(word)) continue;
    const key = JSON.stringify([word.en, word.fil].filter(Boolean).map(normalizeDictionaryTerm));
    if (!matches.has(key) || (!matches.get(key).details?.length && word.details?.length)) {
      matches.set(key, word);
    }
  }
  return [...matches.values()];
}

async function savedLookup(term, signal, bundledMatches) {
  let savedWords = [];
  try {
    const response = await fetch("/offline-library.json", { signal });
    if (response.ok) {
      const { dictionary } = await response.json();
      if (Array.isArray(dictionary)) savedWords = dictionary;
    }
  } catch (error) {
    if (signal.aborted) throw error;
  }
  const exact = findWords([...bundledMatches, ...savedWords], word => dictionaryWordTerms(word).includes(term));
  const allWords = [...bundledWords, ...savedWords];
  const words = exact.length ? exact : findWords(allWords, dictionaryInflectionMatcher(term));
  return { words, suggestions: words.length ? [] : suggestDictionaryWords(allWords, term) };
}

function BilingualWord({ word }) {
  const [definitionEn, definitionFil, exampleEn, exampleFil] = word.details || [];
  return <article className="dictionary-word-card">
    {word.en && word.fil && !definitionEn && !definitionFil && <small className="dictionary-word-kind">{uiText("Translation")}</small>}
    {[["en", word.en, definitionEn, exampleEn], ["fil", word.fil, definitionFil, exampleFil]].filter(([, text]) => text).map(([language, text, definition, example]) =>
      <div key={language} className="dictionary-word-side" lang={language}>
        <small>{uiText(language === "en" ? "English" : "Filipino")}</small>
        <div className="dictionary-word-name"><strong>{text}</strong><ListenButton text={text} language={language} aria-label={uiText("Listen to “{0}”", [text])}>{uiText("Listen")}</ListenButton></div>
        {definition && <p>{definition}</p>}
        {example && <p className="dictionary-example">{example}</p>}
      </div>
    )}
  </article>;
}

export function DictionaryLookup({ query, onChange, student = false, onTranslate }) {
  useUiLanguage();
  const { repository } = useApp();
  const offlineEdition = repository.collection || repository.preview;
  const [ownQuery, setOwnQuery] = useState("");
  const searchValue = query ?? ownQuery;
  const term = normalizeDictionaryTerm(searchValue);
  const change = onChange ?? setOwnQuery;
  const [state, setState] = useState(null);
  const request = useRef(null);

  useEffect(() => () => request.current?.abort(), []);

  async function lookup(value) {
    const word = normalizeDictionaryTerm(value);
    request.current?.abort();
    if (!word || word.length > 80 || !/^[\p{L}\p{M}\p{N}\s'’\-]+$/u.test(word) || !/\p{L}/u.test(word)) {
      setState({ term: word, invalid: true });
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    const bundledMatches = findWords(bundledWords, entry => dictionaryWordTerms(entry).includes(word));
    setState(bundledMatches.length ? { term: word, data: { words: bundledMatches } } : { term: word, busy: true });
    let saved;
    try {
      saved = await savedLookup(word, controller.signal, bundledMatches);
      if (controller.signal.aborted) return;
      const offline = navigator.onLine === false;
      if (saved.words.length || offlineEdition || offline) {
        setState({ term: word, data: { ...saved, offline } });
      } else {
        const data = await repository.api("/v1/dictionary?q=" + encodeURIComponent(cleanDictionaryTerm(value)), undefined, {
          signal: controller.signal, student: true,
        });
        if (!Array.isArray(data?.entries)) throw new Error("Dictionary response unavailable.");
        if (!controller.signal.aborted) {
          const suggestions = data.entries.length ? [] : [...new Set([...saved.suggestions, ...(data.suggestions || [])])].slice(0, 5);
          setState({ term: word, data: { ...data, suggestions } });
        }
      }
    } catch {
      if (!controller.signal.aborted) setState({ term: word, error: true, data: saved });
    }
  }

  const visible = state?.term === term ? state : null;
  const data = visible?.data;
  const sourceLanguages = [...new Set(data?.entries?.map(entry => entry.language))]
    .filter(language => language === "en" || language === "fil");
  return (
    <section className={`dictionary-lookup${student ? " student-dictionary" : ""}`} aria-label={uiText("Dictionary lookup")}>
      <form className="actions dictionary-search" onSubmit={event => { event.preventDefault(); void lookup(searchValue); }}>
        <Search label={uiText("Search dictionary")} placeholder={uiText("Search English or Filipino")}
          value={searchValue} onChange={value => { request.current?.abort(); setState(null); change(value); }} />
        <Button type="submit" icon="search" disabled={!term || term.length > 80 || visible?.busy}>
          {uiText(student ? "Find word" : "Look up definitions")}
        </Button>
      </form>
      {student && !term && <div className="dictionary-starters">
        {["cat", "lapis", "map"].map(word => <Button key={word} variant="secondary" onClick={() => { change(word); void lookup(word); }}>{word}</Button>)}
      </div>}
      {(term.length > 80 || visible?.invalid) && <Notice>{uiText("Enter a word or short phrase to look up.")}</Notice>}
      {visible?.busy && <p role="status">{uiText("Looking up definitions…")}</p>}
      {visible?.error && <Notice error>{uiText("The online dictionary is unavailable. Check your connection and try again.")}</Notice>}
      {data?.words?.length > 0 && <div className="dictionary-matches" aria-live="polite">
        {data.words.map(word => <BilingualWord key={word.en + ":" + word.fil} word={word}/>)}
      </div>}
      {data?.entries?.length > 0 && (
        <article className="panel">
          <h3>{data.word}</h3>
          {data.entries.map((entry, index) => (
            <section key={index}>
              <h4>{uiText(entry.language === "fil" ? "Tagalog" : "English")} · {entry.part_of_speech}</h4>
              {data.entries.findIndex((item) => item.language === entry.language) === index &&
                <ListenButton text={data.word} language={entry.language}>{uiText("Listen")}</ListenButton>}
              <ol>{entry.definitions.map((definition, i) => <li key={i}>{definition}</li>)}</ol>
            </section>
          ))}
          {data.offline?<small>{uiText('Saved bilingual word list · available offline')}</small>:<small>
            <a href={"https://en.wiktionary.org/wiki/" + encodeURIComponent(data.word)} target="_blank" rel="noreferrer">Wiktionary</a>
            {" · "}
            <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noreferrer">CC BY-SA 4.0</a>
          </small>}
        </article>
      )}
      {data && !data.entries?.length && !data.words?.length && (!visible?.error || data.suggestions?.length > 0) && (
        <Notice>
          {uiText(data.suggestions?.length ? "Try one of these words." : data.offline && !offlineEdition
            ? "Connect to the internet to search beyond the words saved on this device."
            : offlineEdition
            ? "This word is not in the learning dictionary. Check the spelling."
            : "No English or Tagalog definition found. Check the spelling.")}
          {data.suggestions?.length > 0 && (
            <div className="actions">{data.suggestions.map((suggestion) => (
              <Button key={suggestion} type="button" variant="ghost" onClick={() => { change(suggestion); void lookup(suggestion); }}>
                {suggestion}
              </Button>
            ))}</div>
          )}
          {!data.suggestions?.length && <p>{uiText("Try the base word, a shorter phrase, or the word in the other language.")}</p>}
        </Notice>
      )}
      {student && onTranslate && visible && !visible.busy && !visible.invalid && !data?.words?.length && (
        <div className="actions">
          {sourceLanguages.length > 1 ? sourceLanguages.map(source => (
            <Button type="button" variant="secondary" key={source}
              onClick={() => onTranslate(searchValue.trim(), source)}>
              {uiText(source === "en" ? "Translate from English" : "Translate from Filipino")}
            </Button>
          )) : (
            <Button type="button" variant="secondary" onClick={() => sourceLanguages.length
              ? onTranslate(searchValue.trim(), sourceLanguages[0]) : onTranslate(searchValue.trim())}>
              {uiText("Open Translator")}
            </Button>
          )}
        </div>
      )}
    </section>
  );
}
