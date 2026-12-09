import catalog from "./photo-catalog.json";
import elements from "./periodic-elements.json";

const normalize = text => text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
  .replace(/[^\p{L}\d]+/gu, " ").trim();
const includesPhrase = (text, phrase) => ` ${text} `.includes(` ${normalize(phrase)} `);

function alcoholDescription(text, name) {
  const ethyl = ["ethyl alcohol", "ethanol", "etil na alkohol"].some(value => includesPhrase(text, value));
  const isopropyl = ["isopropyl alcohol", "isopropanol"].some(value => includesPhrase(text, value));
  const ethylOnly = ethyl && !isopropyl;
  const isopropylOnly = isopropyl && !ethyl;
  const en = ethylOnly ? "ethyl alcohol" : isopropylOnly ? "isopropyl alcohol" : "rubbing alcohol";
  const fil = ethylOnly ? "etil na alkohol" : isopropylOnly ? "isopropil na alkohol" : "alkohol na panglinis";
  return {
    title: name,
    note: `Label match: ${en}. Check the container for its exact type and strength.`,
    noteFil: `Tugma sa label: ${fil}. Tingnan sa lalagyan ang eksaktong uri at lakas nito.`,
  };
}

export function findPhotoLabels(query) {
  const text = normalize(query);
  return catalog.products.filter(item => item.aliases.some(alias => includesPhrase(text, alias)) &&
    (!item.require || item.require.some(word => includesPhrase(text, word))))
    .map(item => ({
      ...(item.kind === "alcohol" ? alcoholDescription(text, item.name) : {
        title: item.name, note: item.en, noteFil: item.fil,
      }),
      chart: item.kind === "chart", url: item.source,
    }));
}

export function findPublicCaption(query, exact = false) {
  const text = normalize(query);
  return catalog.people.filter(([name, aliases]) => [name, ...aliases].some(alias => exact
    ? text === normalize(alias) : includesPhrase(text, alias)))
    .map(([title, , note, noteFil, url]) => ({title, note, noteFil, url}));
}

export function findElement(query) {
  const term = normalize(query);
  if (!term) return null;
  const spelling = {"aluminum": "aluminium", "cesium": "caesium", "sulphur": "sulfur"};
  const index = elements.findIndex(([symbol, name, filipino], number) =>
    term === String(number + 1) || [symbol, name, filipino].some(alias =>
      alias && normalize(alias) === (spelling[term] ?? term)));
  if (index < 0) return null;
  const [symbol, en, fil = en] = elements[index];
  return {symbol, en, fil, number: index + 1, url: `https://pubchem.ncbi.nlm.nih.gov/element/${index + 1}`};
}
