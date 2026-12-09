import {useId} from "react";
import {ListenButton} from "./listen-button";
import vocabulary from "./photo-vocabulary.json";
import everyday from "./everyday-vocabulary.json";
import {photoObjectName} from "./object-vocabulary";

const categoryNames = {
  animals: ["Animals", "Mga hayop"],
  travel: ["Travel and roads", "Biyehe at kalsada"],
  personal: ["Personal items", "Personal na gamit"],
  sports: ["Play and sports", "Laro at isports"],
  food: ["Food", "Pagkain"],
  home: ["Home and kitchen", "Bahay at kusina"],
  technology: ["Technology", "Teknolohiya"],
  school: ["School supplies", "Gamit sa paaralan"],
};

const cardsByName = new Map(Object.entries(vocabulary).flatMap(([category, cards]) =>
  Object.entries(cards).map(([name, contents]) => [name, {category, contents}])));
for (const [name, [, category, ...contents]] of Object.entries(everyday)) {
  cardsByName.set(name, {category, contents});
}

export function PhotoVocabularyCard({item, language, target, grade, disabled}) {
  const titleId = useId();
  const card = cardsByName.get(item.en);
  if (!card) return null;
  const say = (en, fil) => language === "fil" ? fil : en;
  const [definitionEn, definitionFil, simpleEn, simpleFil, extendedEn, extendedFil] = card.contents;
  const [categoryEn, categoryFil] = item.en === "person" ? ["People", "Mga tao"] : categoryNames[card.category];
  const examples = grade >= 4 && extendedEn ? [extendedEn, extendedFil] : [simpleEn, simpleFil];
  const languages = target === "en" ? ["en", "fil"] : ["fil", "en"];
  return <section className="photo-vocabulary-card" aria-labelledby={titleId}>
    <header>
      <h4 id={titleId}>{say("Vocabulary card", "Kard ng talasalitaan")}</h4>
      <span>{say(categoryEn, categoryFil)}</span>
      {Number.isFinite(item.score) && <small>
        {say("Suggested match — check the photo", "Iminungkahing tugma — tingnan ang larawan")}
      </small>}
      {item.referenceSource === "wikimedia" && <small>
        {say("Compared with Wikimedia Commons photos", "Inihambing sa mga larawan mula sa Wikimedia Commons")}
      </small>}
    </header>
    <div className="photo-vocabulary-words">
      {languages.map(code => {
        const english = code === "en";
        const name = photoObjectName(item, code);
        return <div key={code} className="photo-vocabulary-word" lang={code}>
          <small>{english ? "English" : "Filipino"}</small>
          <div className="photo-vocabulary-name">
            <strong>{name}</strong>
            <ListenButton text={name} language={code} reading disabled={disabled}
              aria-label={say(`Listen to “${name}”`, `Pakinggan ang “${name}”`)}>{say("Listen", "Pakinggan")}</ListenButton>
          </div>
          <p>{english ? definitionEn : definitionFil}</p>
          <p className="photo-vocabulary-example">{examples[english ? 0 : 1]}</p>
        </div>;
      })}
    </div>
    <p className="photo-vocabulary-practice">{grade <= 2
      ? say("Point to the object and say its name.", "Ituro ang bagay at sabihin ang pangalan nito.")
      : grade <= 4
        ? say("Use the word in a sentence about your photo.", "Gamitin ang salita sa pangungusap tungkol sa larawan mo.")
        : say("Describe how the object is used in English and Filipino.", "Ilarawan ang gamit ng bagay sa Ingles at Filipino.")}</p>
  </section>;
}
