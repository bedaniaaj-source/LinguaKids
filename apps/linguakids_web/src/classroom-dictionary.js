import entriesByGrade from "./classroom-dictionary.json";

// Grade levels set the offline library's browsing level. Every word is searchable.
export const classroomWords = Object.entries(entriesByGrade).flatMap(([grade, entries]) =>
  entries.map(([en, fil, details, aliases]) => ({ en, fil, grade: Number(grade), details, aliases })),
);

export function cleanDictionaryTerm(value) {
  return value.trim()
    .replace(/^[.!?,¿¡"“”]+|[.!?,¿¡"“”]+$/gu, "")
    .trim()
    .replace(/\s+/gu, " ")
    .replace(/[‘’]/gu, "'")
    .replace(/[‐‑]/gu, "-")
    .normalize("NFC");
}

export function normalizeDictionaryTerm(value) {
  return cleanDictionaryTerm(value)
    .toLowerCase()
    // Allow Filipino stress marks to be omitted while retaining distinct letters such as ñ.
    .normalize("NFD")
    .replace(/([aeiou])[\u0300-\u036f]+/gu, "$1")
    .normalize("NFC");
}

export function dictionaryWordTerms({ en, fil, aliases = [] }) {
  return [en, fil, ...aliases].filter(Boolean).map(normalizeDictionaryTerm);
}


export function dictionaryInflectionMatcher(term) {
  if (term.startsWith("mga ")) {
    const singular = term.slice(4);
    return word => normalizeDictionaryTerm(word.fil ?? "") === singular;
  }

  // Ordinary English plurals, including the last word of a short phrase.
  const singulars = new Set();
  if (term.length >= 4 && term.endsWith("s") && !term.endsWith("ss")) {
    singulars.add(term.slice(0, -1));
    if (term.endsWith("es")) singulars.add(term.slice(0, -2));
    if (term.endsWith("ies")) singulars.add(term.slice(0, -3) + "y");
  }
  return word => singulars.has(normalizeDictionaryTerm(word.en));
}

function oneEditAway(left, right) {
  if (Math.abs(left.length - right.length) > 1 || left === right) return false;
  const [shorter, longer] = left.length <= right.length ? [left, right] : [right, left];
  let index = 0;
  while (index < shorter.length && shorter[index] === longer[index]) index++;
  if (shorter.length !== longer.length) return shorter.slice(index) === longer.slice(index + 1);
  return shorter.slice(index + 1) === longer.slice(index + 1) ||
    (shorter[index] === longer[index + 1] && shorter[index + 1] === longer[index] &&
      shorter.slice(index + 2) === longer.slice(index + 2));
}

export function suggestDictionaryWords(words, term) {
  const suggestions = new Map();
  function collect(matches, includeAliases = false) {
    for (const { en, fil, aliases = [] } of words) {
      const label = [en, fil].find(value => value && matches(normalizeDictionaryTerm(value)));
      const suggestion = label || (includeAliases && aliases.some(value => matches(normalizeDictionaryTerm(value))) ? en : "");
      if (suggestion) {
        const normalized = normalizeDictionaryTerm(suggestion);
        if (!suggestions.has(normalized)) suggestions.set(normalized, suggestion);
      }
      if (suggestions.size >= 5) return;
    }
  }
  collect(value => value.startsWith(term), true);
  if (!suggestions.size && /^\p{L}{4,30}$/u.test(term)) collect(value => !value.includes(" ") && oneEditAway(term, value));
  return [...suggestions.values()];
}

