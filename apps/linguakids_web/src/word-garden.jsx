import { uiText, useUiLanguage } from "./i18n";
import { useEffect, useRef, useState } from 'react';
import { ListenButton } from './listen-button';
import { Button, Icon } from './ui';
import { WordGameFeedback } from './word-game-feedback';
import { missionArt, WordPicture } from './adventure/mission-art';

export const wordLetters = (word) => Array.from(String(word || '').normalize('NFC').toLocaleUpperCase('en')).filter(letter => /\p{L}/u.test(letter));
export function supportsWordGarden(pairs) {
  return Array.isArray(pairs) && pairs.length > 0 && pairs.every(pair =>
    typeof pair.en === 'string' && typeof pair.fil === 'string' && pair.fil.trim() &&
    wordLetters(pair.en).length >= 2 && wordLetters(pair.en).length <= 16);
}
export function shuffledLetters(word, random = Math.random) {
  const original = wordLetters(word), letters = [...original];
  for (let i = letters.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [letters[i], letters[j]] = [letters[j], letters[i]];
  }
  if (letters.join('') === original.join('') && new Set(letters).size > 1) letters.push(letters.shift());
  return letters;
}

export function WordGarden({ pairs, answers, onSolve, review = false }) {
  useUiLanguage();
  const [round, setRound] = useState(() => Math.max(0, pairs.findIndex(pair => answers[pair.en] !== pair.fil)));
  const pair = pairs[round];
  return <WordRound key={round} pair={pair} round={round} pairs={pairs} answers={answers} onSolve={onSolve} review={review}
    onNext={() => setRound(pairs.findIndex(item => answers[item.en] !== item.fil))} />;
}

function gardenTiles(word) {
  const tiles = shuffledLetters(word);
  const extra = Array.from('MCAPB').find(letter => !tiles.includes(letter));
  if (extra) tiles.splice(Math.floor(Math.random()*(tiles.length+1)),0,extra);
  return tiles;
}
function WordRound({ pair, round, pairs, answers, onSolve, onNext, review }) {
  useUiLanguage();
  const gameRef = useRef(null);
  useEffect(() => {
    if (round > 0) {
      gameRef.current?.focus({preventScroll:true});
      const dialog = gameRef.current?.closest('dialog');
      if (dialog) dialog.scrollTop = 0;
    }
  }, [round]);
  const [letters, setLetters] = useState(() => gardenTiles(pair.en));
  const [selected, setSelected] = useState([]);
  const [needsRetry, setNeedsRetry] = useState(false);
  const target = wordLetters(pair.en);
  const solved = answers[pair.en] === pair.fil;
  const found = pairs.filter(item => answers[item.en] === item.fil).length;
  function choose(index) {
    if (solved) return;
    setSelected(previous => previous.length >= target.length || previous.includes(index) ? previous : [...previous, index]);
    setNeedsRetry(false);
  }
  function check() {
    if (solved || !selected.length) return;
    if (selected.map(index => letters[index]).join('') === target.join('')) {
      onSolve(pair);
    } else setNeedsRetry(true);
  }
  function keyboard(event) {
    if (event.ctrlKey || event.altKey || event.metaKey || event.repeat || solved) return;
    if (event.key === 'Backspace') {
      event.preventDefault(); setSelected(previous => previous.slice(0, -1)); setNeedsRetry(false);
    } else if (event.key === 'Escape') {
      // Escape belongs to the dialog, so it remains available to close the game.
    } else if (event.key.length === 1 && /\p{L}/u.test(event.key)) {
      event.preventDefault();
      const index = letters.findIndex((letter, i) => letter === event.key.toLocaleUpperCase('en') && !selected.includes(i));
      if (index >= 0) choose(index);
    } else if (event.key === 'Enter' && event.target === event.currentTarget) {
      event.preventDefault(); check();
    }
  }
  return <section ref={gameRef} className="word-garden" aria-label={uiText("Word Garden game")} tabIndex={0} onKeyDown={keyboard}>
    <header className="garden-heading">
      <div>{!review && <span className="eyebrow">{uiText("BUILD A LITTLE DISCOVERY")}</span>}<h2>{uiText("Word Garden")}{!review && <span aria-hidden="true"> 🌱</span>}</h2></div>
      <span className="garden-counter">{found} / {pairs.length}{uiText(" found")}</span>
    </header>
    <progress aria-label={uiText("Words found")} max={pairs.length} value={found} />
    <div className="garden-layout">
      <div className="day-garden-clue">
        {!review && <div className="mission-garden-picture">
          <img className="day-plant" src={missionArt('garden')} alt="" width={600} height={400}
            style={{transform:'scale('+(.9+.1*found/pairs.length)+')'}}/>
          <WordPicture word={pair.en}/>
        </div>}
        <div className="mission-garden-word">
          <strong lang="fil">{pair.fil}</strong>
          <ListenButton text={pair.en} language="en">{uiText('Listen')}</ListenButton>
        </div>
      </div>
      <div className="garden-board">
        <p className="garden-clue">{uiText("Filipino clue ")}<strong>{pair.fil}</strong></p>
        <p className="garden-instructions">{uiText("Tap letters in order, or type the English word.")}</p>
        <div onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();const tile=e.dataTransfer.getData("application/x-garden-tile");if(/^\d+$/.test(tile)&&Number(tile)<letters.length)choose(Number(tile));}} className="garden-slots" aria-label={uiText("Your word: {0}", [selected.map(index => letters[index]).join('') || 'empty'])}>
          {target.map((_, index) => <span key={index} className={solved ? 'solved' : ''} aria-hidden="true">{letters[selected[index]] || ''}</span>)}
        </div>
        <div className={`garden-letters ${letters.length > 8 ? 'garden-letter-grid' : ''}`} role="group" aria-label={uiText("Shuffled letters")}>
          {letters.map((letter, index) => {
            const angle = 2 * Math.PI * index / letters.length - Math.PI / 2;
            return <button type="button" key={index} className="garden-letter" draggable={!solved&&!selected.includes(index)} onDragStart={e=>e.dataTransfer.setData("application/x-garden-tile",String(index))}
              style={{'--x': `${50 + 34 * Math.cos(angle)}%`, '--y': `${50 + 34 * Math.sin(angle)}%`}}
              aria-label={uiText("Letter {0}, tile {1}", [letter, index + 1])} aria-pressed={selected.includes(index)}
              disabled={solved || selected.includes(index)} onClick={() => choose(index)}>{letter}</button>;
          })}
          {!review && letters.length <= 8 && <Icon name="spark" size={30} />}
        </div>
        <div className="garden-actions">
          {solved ? (found < pairs.length ? <Button className="garden-check" icon="arrow" onClick={onNext}>{uiText("Next word")}</Button> : <p className="garden-done">{uiText("Every word found! Finish below to save your activity.")}</p>) :
            <Button className="garden-check" disabled={selected.length !== target.length} onClick={check}>{uiText("Check word")}</Button>}
          <div className="garden-tools">
            <Button variant="ghost" disabled={solved || !selected.length} onClick={() => {setSelected(selected.slice(0,-1));setNeedsRetry(false);}}>{uiText("Undo")}</Button>
            <Button variant="ghost" disabled={solved || !selected.length} onClick={() => {setSelected([]);setNeedsRetry(false);}}>{uiText("Clear")}</Button>
            <Button variant="ghost" icon="refresh" disabled={solved} onClick={() => {setLetters(gardenTiles(pair.en));setSelected([]);setNeedsRetry(false);}}>{uiText("Shuffle")}</Button>
          </div>
        </div>
        <WordGameFeedback kind={solved ? 'correct' : needsRetry ? 'retry' : undefined} round={round}>
          {solved ? uiText("Well done! {0} means {1}.", [pair.en, pair.fil])
            : needsRetry ? uiText("Not quite. Undo a letter or clear your word and try again.")
            : uiText("{0} letters · Word {1} of {2}", [target.length, round + 1, pairs.length])}
        </WordGameFeedback>

      </div>
      <aside className="garden-found" aria-label={uiText("Word discoveries")}>
        <h3>{uiText(review ? "Word list" : "Your discoveries")}</h3>{!review && <p>{uiText("One word at a time. Watch your garden grow.")}</p>}
        <ol>{pairs.map((item, index) => <li key={index} aria-current={index === round ? 'step' : undefined}>
          <span className="garden-seed" aria-hidden="true">{answers[item.en] === item.fil ? (review ? '✓' : '🌿') : index + 1}</span>
          <span><strong>{answers[item.en] === item.fil ? item.en : uiText("{0} letters", [wordLetters(item.en).length])}</strong><small>{item.fil}</small></span>
          {answers[item.en] === item.fil && <span aria-label={uiText("Word found")}>✓</span>}
        </li>)}</ol>
      </aside>
    </div>
  </section>;
}
