import {useEffect, useId, useRef, useState} from "react";
import {Button, Field, Notice, Select} from "./ui";
import {describeBook, photoReferenceSuggestions, searchPhotoReference} from "./photo-references";
import {findElement, findPhotoLabels, findPublicCaption} from "./photo-catalog";

export function PhotoReference({image, language, kind, onKindChange}) {
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState([]);
  const [ocrStatus, setOcrStatus] = useState("");
  const [status, setStatus] = useState("");
  const [results, setResults] = useState([]);
  const [selection, setSelection] = useState(null);
  const listId = useId();
  const request = useRef(null);
  const kindAtCapture = useRef(kind);
  const say = (en,fil) => language==="fil" ? fil : en;
  useEffect(()=>()=>request.current?.abort(),[]);
  useEffect(()=>{
    if (!image) return;
    const controller = new AbortController();
    setOcrStatus("reading");
    void import("./photo-text").then(({readPhotoText})=>readPhotoText(image, controller.signal)).then(text=>{
      if (controller.signal.aborted) return;
      const options = photoReferenceSuggestions(text);
      const label = findPhotoLabels(text);
      const caption = findPublicCaption(text.trim(), true);
      setSuggestions(options);
      if (caption.length && ["book", "label"].includes(kindAtCapture.current)) {
        onKindChange("person");
        setQuery(current=>current || caption[0].title);
      } else if (kindAtCapture.current === "label" || (kindAtCapture.current === "book" && label.length)) {
        const reviewedText = text.replace(/\s+/gu, " ").trim().slice(0,320);
        onKindChange("label");
        setQuery(current=>current || reviewedText);
      } else if (kindAtCapture.current === "person") {
        const people = findPublicCaption(text);
        onKindChange("person");
        setQuery(current=>current || (people.length === 1 ? people[0].title : options[0] || ""));
      } else if (kindAtCapture.current === "element") {
        const matches = [...new Set(text.split(/\r?\n/).map(line=>findElement(line)?.en).filter(Boolean))];
        setQuery(current=>current || (matches.length === 1 ? matches[0] : ""));
      } else {
        setQuery(current=>current || options[0] || "");
      }
      setOcrStatus(text.trim() ? "ready" : "empty");
    }).catch(()=>{
      if (!controller.signal.aborted) setOcrStatus("failed");
    });
    return ()=>controller.abort();
  },[image,onKindChange]);

  function switchKind(next) {
    request.current?.abort();
    onKindChange(next);
    setQuery("");
    setResults([]);
    setStatus("");
    setSelection(null);
  }

  function startRequest() {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    return AbortSignal.any ? AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]) : controller.signal;
  }
  async function search(event) {
    event.preventDefault();
    if (kind === "label" || kind === "element") {
      const element = kind === "element" ? findElement(query) : null;
      const matches = kind === "label" ? findPhotoLabels(query) : element ? [{
        title: `${element.en} · ${element.symbol}`,
        note: `Atomic number ${element.number}`,
        noteFil: `${element.fil} · Bilang atomiko ${element.number}`,
        url: element.url,
      }] : [];
      setResults(matches);
      setStatus(matches.length ? "" : "empty");
      return;
    }
    const signal = startRequest();
    setStatus("searching");
    setResults([]);
    setSelection(null);
    try {
      const matches = await searchPhotoReference(kind,query,language,signal);
      if (signal.aborted) return;
      setResults(matches);
      setStatus(matches.length ? "" : "empty");
    } catch {
      if (signal.reason?.name!=="AbortError") setStatus("failed");
    }
  }
  async function openBook(book) {
    const signal = startRequest();
    setSelection({key:book.key, loading:true});
    try {
      const description = await describeBook(book.key,signal);
      if (!signal.aborted) setSelection({key:book.key, description});
    } catch {
      if (signal.reason?.name!=="AbortError") setSelection({key:book.key, failed:true});
    }
  }
  const searching = status==="searching";
  const inputLabel = {
    book: say("Book title or ISBN", "Pamagat o ISBN"),
    person: say("Public figure’s name", "Pangalan ng kilalang tao"),
    label: say("Product label or poster title", "Label ng produkto o pamagat ng poster"),
    element: say("Element name, symbol, or number", "Pangalan, simbolo, o numero ng elemento"),
  }[kind];
  const help = {
    book: say("Aim at the printed title or ISBN, or type it below.", "Itapat sa nakasulat na pamagat o ISBN, o i-type ito sa ibaba."),
    person: say("Scan a printed caption or type the person’s name.", "I-scan ang nakasulat na pangalan sa larawan o i-type ito."),
    label: say("Aim at the label or poster title. Check the text before looking it up.", "Itapat sa label o pamagat ng poster. Suriin ang natukoy na teksto bago maghanap."),
    element: say("Look up an element by name, symbol, or atomic number. Try O, Oxygen, or 8.", "Hanapin ang elemento gamit ang pangalan, simbolo, o bilang atomiko. Subukan ang O, Oxygen, o 8."),
  }[kind];
  return <section className="photo-reference">
    <p>{help}</p>
    <form className="form-stack" onSubmit={search}>
      {ocrStatus==="reading" && <small role="status">{say("Reading text from the photo…", "Binabasa ang teksto sa larawan…")}</small>}
      {["empty","failed"].includes(ocrStatus) && <Notice>{say("The text could not be read. Type it below or use a clearer image.", "Hindi mabasa ang teksto. I-type ito sa ibaba o gumamit ng mas malinaw na larawan.")}</Notice>}
      <Select label={say("Look up", "Hanapin")} value={kind} disabled={searching || ocrStatus==="reading"}
        onChange={event=>switchKind(event.target.value)} values={[
          ["book",say("Book","Aklat")],["person",say("Public figure","Kilala sa publiko")],
          ["label",say("Product label or poster","Label ng produkto o poster")],["element",say("Chemical element","Elementong kemikal")],
        ]}/>
      <Field label={inputLabel}>
        <input value={query} onChange={event=>{
          setQuery(event.target.value);setResults([]);setStatus("");setSelection(null);
        }} maxLength={kind === "label" ? 320 : 140} list={suggestions.length?listId:undefined} disabled={searching} required/>
      </Field>
      {suggestions.length>0 && <datalist id={listId}>{suggestions.map(value=><option key={value} value={value}/>)}</datalist>}
      <Button type="submit" icon="search" disabled={searching || !query.trim()}>
        {searching?say("Searching…","Naghahanap…"):say("Search references","Maghanap ng sanggunian")}
      </Button>
    </form>
    {status==="empty" && <Notice>{say("No matching entry. Check the text and try another search.", "Walang tugmang tala. Suriin ang teksto at subukang muli.")}</Notice>}
    {status==="failed" && <Notice error>{say("Couldn’t reach the reference site. Try again online.", "Hindi makausap ang sanggunian. Subukan ulit kapag online.")}</Notice>}
    {results.length>0 && <div className="photo-reference-results">
      <strong>{say("Possible matches", "Mga posibleng tugma")}</strong>
      {results.map(item=><article key={item.url ? `${item.url}:${item.title}` : item.title}>
        <h4>{item.title}</h4>
        {item.noteFil ? <div className="photo-reference-languages">
          <p lang="en"><small>English</small>{item.note}</p>
          <p lang="fil"><small>Filipino</small>{item.noteFil}</p>
        </div> : item.note && <p>{item.note}</p>}
        {item.topics?.length>0 && <p>{say("Topics", "Mga paksa")}{' · '}{item.topics.join(", ")}</p>}
        {item.chart && <Button type="button" variant="secondary" onClick={()=>switchKind("element")}>
          {say("Explore the elements", "Tingnan ang mga elemento")}
        </Button>}
        {item.key && (selection?.key!==item.key || selection.failed) && <Button type="button" variant="secondary" onClick={()=>openBook(item)}>{say("About this book", "Tungkol sa aklat")}</Button>}
        {selection && selection.key===item.key && (selection.loading ? <small role="status">{say("Loading the description…","Kinukuha ang paglalarawan…")}</small>
          : <p>{selection.description || (selection.failed ? say("Couldn’t load the description.", "Hindi makuha ang paglalarawan.") : say("This catalog entry has no description.", "Walang paglalarawan ang tala.") )}</p>)}
        {item.url && <a href={item.url} target="_blank" rel="noreferrer">
          {item.key ? "Open Library" : item.url.startsWith("https://www.wikidata.org/") ? "Wikidata" : say("View source", "Tingnan ang sanggunian")}
        </a>}
      </article>)}
    </div>}
  </section>;
}
