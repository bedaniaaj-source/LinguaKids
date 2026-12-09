import {useState} from 'react';
import {ListenButton} from '../listen-button';

const words = text => text.match(/[\p{L}\p{M}\d]+(?:[’'\-][\p{L}\p{M}\d]+)*/gu) ?? [];
const clean = text => text.trim().replace(/[.!?…]+$/u, '');

function excerpts(material, language) {
  const field = language === 'fil' ? 'filipino' : 'english';
  const body = material?.body ?? {};
  return [...new Set((body.pages?.length ? body.pages : [body]).flatMap(page =>
    (page[field]?.match(/[^.!?]+[.!?]*/gu) ?? []).map(clean)
  ).filter(line => words(line).length >= 3))];
}

function orderRound(items, title, instruction) {
  if (items.length < 2 || new Set(items).size === 1) return null;
  const order = items.map((_, i) => i);
  const choices = [...order.slice(1), order[0]];
  return {title, instruction, choices: choices.map(index => ({index, label: items[index]})), correct: order};
}

function wordOrder(line, limit, title, instruction) {
  return line && orderRound(words(line).slice(0, limit), title, instruction);
}

function listeningRound(lines, lineIndex, language, title, instruction) {
  const text = lines[lineIndex];
  if (!text) return null;
  const candidates = words(text);
  const answer = candidates[candidates.length - 1];
  const other = [...new Set([...candidates, ...lines.flatMap(words)])]
    .filter(word => word.toLowerCase() !== answer.toLowerCase()).slice(0, 2);
  if (!other.length) return null;
  const choices = [...other];
  choices.splice(lineIndex % (other.length + 1), 0, answer);
  return {title, instruction, audio: answer, language, clue: candidates.slice(0,-1).join(' ') + ' ____',
    choices:choices.map((label, index) => ({index, label})), correct:[choices.indexOf(answer)]};
}

export function missionPracticeRounds({material, step, mission, materials = [], pairs, language}) {
  const fil = language === 'fil';
  const say = (en, tagalog) => fil ? tagalog : en;
  const limit = material.grade_level <= 2 ? 4 : material.grade_level <= 4 ? 6 : 8;
  const course = mission?.steps?.flatMap(candidate =>
    materials.filter(item => item.id === candidate.material_id && item.version === candidate.material_version)) ?? [];
  const related = course.find(item => item.kind === 'story') ?? course.find(item => item.kind === 'lesson');
  const lines = excerpts(['quiz','game'].includes(material.kind) ? related : material, language);
  const sortWords = (items, locale) => [...new Set(items)].sort((a,b)=>a.localeCompare(b, locale)).slice(0,limit);
  const sentence = (line, title, instruction) => wordOrder(line, limit, title, instruction);
  const hear = (index, title) => listeningRound(lines, index, language, title,
    say('Listen to the word or use the sentence clue. Pick the word that fits.', 'Pakinggan ang salita o gamitin ang pahiwatig sa pangungusap. Piliin ang angkop na salita.'));
  let rounds;
  if (material.kind === 'lesson') {
    rounds = [
      sentence(lines[0], say('Build a lesson phrase', 'Buuin ang parirala'), say('Tap the words in the order they appeared in the lesson.', 'Pindutin ang mga salita ayon sa ayos nito sa aralin.')),
      hear(lines.length - 1, say('Lesson listening clue', 'Pahiwatig mula sa aralin')),
    ];
  } else if (material.kind === 'story') {
    const events = lines.slice(0,3).map(line => words(line).slice(0,limit + 2).join(' '));
    rounds = [
      orderRound([...new Set(events)], say('Put the story in order', 'Ayusin ang nangyari sa kuwento'), say('Tap the clues from the beginning of the story to the end.', 'Pindutin ang mga pahiwatig mula simula hanggang wakas.'))
        ?? sentence(lines[0], say('Build a story line', 'Buuin ang linya sa kuwento'), say('Tap the words as they appeared in the story.', 'Pindutin ang mga salita ayon sa ayos nito sa kuwento.')),
      hear(lines.length - 1, say('Recover a story word', 'Hanapin ang salita sa kuwento')),
    ];
  } else if (material.kind === 'game') {
    const garden = step?.mode === 'word-builder';
    const field = garden ? 'en' : 'fil';
    const gameWords = sortWords(pairs.map(pair => pair[field]), field);
    const sort = orderRound(gameWords, say(garden ? 'Sort the garden words' : 'Sort the Filipino words', garden ? 'Ayusin ang mga salita sa hardin' : 'Ayusin ang mga salitang Filipino'),
      say('Tap the words in alphabetical order.', 'Pindutin ang mga salita ayon sa alpabeto.'));
    const phrase = sentence(lines[garden ? 0 : lines.length - 1],
      say(garden ? 'Build a phrase' : 'Rebuild the sentence', garden ? 'Buuin ang parirala' : 'Buuin ang pangungusap'),
      say('Tap the words in the order they appear in the reading.', 'Pindutin ang mga salita ayon sa ayos nito sa binasa.'));
    rounds = garden ? [sort, phrase ?? hear(0, say('Listen for a word', 'Pakinggan ang salita'))]
      : [hear(lines.length - 1, say('Listen for the missing word', 'Pakinggan ang nawawalang salita')), sort ?? phrase];
  } else if (material.kind === 'quiz') {
    rounds = [
      hear(0, say('Review a reading clue', 'Balikan ang pahiwatig sa binasa')),
      sentence(lines.at(-1), say('Check the word order', 'Suriin ang ayos ng mga salita'),
        say('Recall the reading and tap its words in order.', 'Alalahanin ang binasa at pindutin ang mga salita ayon sa ayos nito.')),
    ];
  }
  return (rounds ?? []).filter(Boolean).map(round => ({...round, reading:lines.slice(0,4)}));
}

export function MissionPractice({round, position, total, solved, picks, onPick, onSolve, language}) {
  const [retry, setRetry] = useState(false);
  const fil = language === 'fil';
  const say = (en, tagalog) => fil ? tagalog : en;
  function pick(index) {
    if (solved || picks.includes(index)) return;
    // Repeated words are interchangeable in a sentence.
    if (round.choices.find(choice => choice.index === index)?.label !==
        round.choices.find(choice => choice.index === round.correct[picks.length])?.label) {
      setRetry(true);
      return;
    }
    const next = [...picks, index];
    onPick(next);
    setRetry(false);
    if (next.length === round.correct.length) onSolve();
  }
  const shown = solved ? round.correct : picks;
  return <section className="mission-explore-round mission-extra-practice" aria-label={say('Extra mission practice','Dagdag na pagsasanay')}>
    <div className="mission-explore-title">
      <small>{say('Practice','Pagsasanay')} {position + 1} / {total}</small>
      <h3>{round.title}</h3>
    </div>
    <p>{round.instruction}</p>
    {round.clue && <p className="mission-explore-prompt" lang={round.language}>{round.clue}</p>}
    {round.audio && <ListenButton text={round.audio} language={round.language}>{say('Listen to the clue','Pakinggan ang pahiwatig')}</ListenButton>}
    {round.reading.length > 0 && <details className="mission-practice-reading">
      <summary>{say('Review the reading','Balikan ang binasa')}</summary>
      {round.reading.map(line => <p key={line}>{line}</p>)}
    </details>}
    {round.correct.length > 1 && <p className="mission-explore-prompt" aria-live="polite">
      {shown.map(index => round.choices.find(choice => choice.index === index)?.label).join(' ') || say('Your order appears here.','Dito makikita ang iyong sagot.')}
    </p>}
    <div className="mission-explore-choices" role="group" aria-label={say('Choose a word','Pumili ng salita')}>
      {round.choices.map(({index, label}) => <button key={index} type="button" disabled={solved || shown.includes(index)}
        data-answer={shown.includes(index) ? 'correct' : undefined} onClick={() => pick(index)}>{label}</button>)}
    </div>
    <p className="mission-explore-feedback" role="status">{solved
      ? say('✓ Practice complete.','✓ Tapos na ang pagsasanay.')
      : retry ? say('Try a different choice.','Sumubok ng ibang sagot.') : ''}</p>
  </section>;
}
