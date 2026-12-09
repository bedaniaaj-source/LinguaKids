import {findPublicCaption} from "./photo-catalog";

const books = "https://openlibrary.org";
const wikidata = "https://www.wikidata.org";
const compact = value => typeof value === "string" ? value.replace(/\s+/gu, " ").trim() : "";

function isbn(text) {
  const code = text.replace(/^ISBN(?:-1[03])?[ :]+/i,"").replace(/[\s-]/g,"").toUpperCase();
  if (/^97[89]\d{10}$/.test(code)) {
    const sum = [...code].reduce((total,digit,index)=>total+Number(digit)*(index%2?3:1),0);
    return sum%10===0 ? code : "";
  }
  if (/^\d{9}[\dX]$/.test(code)) {
    const sum = [...code].reduce((total,digit,index)=>total+(digit==="X"?10:Number(digit))*(10-index),0);
    return sum%11===0 ? code : "";
  }
  return "";
}

export function photoReferenceSuggestions(text) {
  const lines = text.split(/\r?\n/).map(compact).filter(line=>line.length>=3 && line.length<=160);
  const identifiers = lines.map(isbn).filter(Boolean);
  return [...new Set([...identifiers,...lines.filter(line=>/\p{L}/u.test(line))])].slice(0,8);
}

async function fetchJson(origin,path,parameters,signal) {
  const url = new URL(path,origin);
  url.search = new URLSearchParams(parameters);
  const response = await fetch(url,{signal, credentials:"omit",referrerPolicy:"no-referrer"});
  if (!response.ok) throw new Error("Reference service unavailable");
  return response.json();
}

export async function searchPhotoReference(kind,query,language,signal) {
  const term = compact(query).slice(0,140);
  if (!term) return [];
  if (kind === "book") {
    const code = isbn(term);
    const data = await fetchJson(books,"/search.json",{
      ...(code ? {q:`isbn:${code}`} : {title:term}),
      fields:"key,title,author_name,first_publish_year,subject",limit:"4",
    },signal);
    return (data.docs ?? []).filter(book=>/^\/works\/OL\d+W$/.test(book.key) && compact(book.title)).map(book=>({
      title:book.title, note:[book.author_name?.slice(0,2).join(", "),book.first_publish_year].filter(Boolean).join(" · "),
      topics:book.subject?.slice(0,3) ?? [], key:book.key, url:books+book.key,
    }));
  }
  const localEntries = findPublicCaption(term, true);
  if (localEntries.length) return localEntries;
  const wikiLanguage = language==="fil" ? "tl" : "en";
  const parameters = {format:"json",origin:"*"};
  const results = await fetchJson(wikidata,"/w/api.php",{
    ...parameters,action:"wbsearchentities",language:"en",uselang:wikiLanguage,search:term,limit:"7",
  },signal);
  const matches = (results.search ?? []).filter(person=>/^Q\d+$/.test(person.id));
  if (!matches.length) return [];
  const {entities}=await fetchJson(wikidata,"/w/api.php",{
    ...parameters,action:"wbgetentities",ids:matches.map(person=>person.id).join("|"),
    props:"claims|descriptions",languages:wikiLanguage==="en"?"en":"tl|en",
  },signal);
  return matches.filter(person=>entities?.[person.id]?.claims?.P31?.some(claim=>claim.mainsnak?.datavalue?.value?.id==="Q5"))
    .slice(0,4).map(person=>{
      const descriptions=entities[person.id].descriptions;
      return {title:person.label, note:descriptions?.[wikiLanguage]?.value || descriptions?.en?.value || "",
        url:`${wikidata}/wiki/${person.id}`};
    });
}

export async function describeBook(key,signal) {
  if (!/^\/works\/OL\d+W$/.test(key)) return "";
  const {description} = await fetchJson(books,key+".json",{},signal);
  return compact(typeof description === "string" ? description : description?.value).slice(0,480);
}
