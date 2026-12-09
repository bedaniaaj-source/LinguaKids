import {useId, useState} from 'react';
import hunts from './picture-hunts.json';
import readingRounds from './mission-reading-rounds.json';
import {missionTopicArt} from './mission-art';
import './picture-hunt.css';

export function pictureHuntFor(artwork) {
  const key = artwork?.src.match(/\/(topic-g[1-6]-[1-6])\.webp$/)?.[1];
  return key && Object.hasOwn(hunts, key) ? {...hunts[key], key} : null;
}

export function pictureReadingRounds(pages, artwork, language, starter) {
  const topic = pictureHuntFor(artwork);
  const scene = topic ? artwork : missionTopicArt(1, 'Animal friends', language);
  const hunt = topic ?? pictureHuntFor(scene);
  const addition = starter && pages.length === 2 && readingRounds[topic?.key];
  const clueFor = ([target, english, filipino]) => {
    const [, nameEn, nameFil] = hunt.spots.find(([id]) => id === target);
    return [target, english, filipino, `Look for “${nameEn}”.`, `Hanapin ang “${nameFil}”.`];
  };
  let clues;
  let passages = pages;
  if (addition) {
    const [english, filipino] = addition.ending;
    passages = [...pages, {english, filipino}];
    const extra = addition.clues.map(clueFor);
    clues = hunt.clues.length === 2 ? [...hunt.clues, extra[0]] :
      hunt.page === 0 ? [hunt.clues[0], ...extra] : [extra[0], hunt.clues[0], extra[1]];
  } else {
    clues = hunt.spots.map(([target, nameEn, nameFil]) =>
      clueFor([target, `Can you find “${nameEn}” in the picture?`, `Makikita mo ba ang “${nameFil}” sa larawan?`]));
    if (pages.length < 3) {
      const review = [
        {english:'Think back to what happened first. Which detail do you remember?', filipino:'Balikan ang unang nangyari. Aling detalye ang naaalala mo?'},
        {english:'Tell someone one thing you learned from the story.', filipino:'Ikuwento sa iba ang isang natutuhan mo sa kuwento.'},
      ];
      passages = [...pages, ...review.slice(0, 3 - pages.length)];
    }
  }
  return passages.map((passage, index) => ({
    passage, artwork: scene, hunt: {...hunt, clues: [clues[index % clues.length]]},
  }));
}

export function PictureHunt({hunt, artwork, language, found, onFind}) {
  const clueId = useId();
  const [missed, setMissed] = useState('');
  const english = language === 'en';
  const done = found === hunt.clues.length;
  const [target, clueEn, clueFil, hintEn, hintFil] = hunt.clues[Math.min(found, hunt.clues.length - 1)];
  const foundTargets = hunt.clues.slice(0, found).map(([id]) => id);
  const latest = foundTargets.at(-1);
  const celebrateTail = hunt.key === 'topic-g1-2' && latest === 'cat';

  function pick(id) {
    if (done || foundTargets.includes(id)) return;
    if (id === target) {
      setMissed('');
      onFind(id);
    } else {
      setMissed(id);
    }
  }

  return <section className="picture-hunt" aria-labelledby={clueId}>
    <div className="picture-hunt-header">
      <h3>{english ? 'Find it in the picture' : 'Hanapin sa Larawan'}</h3>
      {hunt.clues.length > 1 && <span aria-label={english ? `${found} of ${hunt.clues.length} clues found` : `${found} sa ${hunt.clues.length} pahiwatig ang nahanap`}>
        {found} / {hunt.clues.length}
      </span>}
    </div>
    <p className="picture-hunt-clue" id={clueId} lang={language}>{english ? clueEn : clueFil}</p>
    <figure className="picture-hunt-image">
      <img {...artwork} />
      {celebrateTail && <span className="picture-hunt-tail" aria-hidden="true"/>}
      {hunt.spots.map(([id, nameEn, nameFil, [left, top, width, height]]) => {
        const solved = foundTargets.includes(id);
        return <button type="button" key={id} className="picture-hunt-spot"
          aria-label={english ? nameEn : nameFil} aria-disabled={done || solved}
          data-state={solved ? 'found' : missed === id ? 'retry' : undefined}
          data-latest={latest === id}
          style={{left: left + '%', top: top + '%', width: width + '%', height: height + '%'}}
          onClick={() => pick(id)}>
          <span className="picture-hunt-marker" aria-hidden="true">{solved ? '✓' : missed === id ? '↻' : ''}</span>
        </button>;
      })}
    </figure>
    <div className="picture-hunt-feedback" role="status" data-state={missed ? 'retry' : found ? 'found' : undefined}>
      {missed ? <><strong>{english ? '↻ Try again.' : '↻ Subukan ulit.'}</strong> {english ? hintEn : hintFil}</>
        : found > 0 ? <><strong>{english ? '✓ Correct!' : '✓ Tama!'}</strong>
          {!done && (english ? ' Find one more clue.' : ' Hanapin pa ang isa.')}</>
          : <>{english ? 'Tap your answer in the picture.' : 'Pindutin ang sagot sa larawan.'}</>}
    </div>
  </section>;
}
