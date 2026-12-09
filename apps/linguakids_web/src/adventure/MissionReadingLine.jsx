import {Fragment} from 'react';
import {uiText} from '../i18n';
import './mission-reading-line.css';

function normalizedWord(text) {
  return text.normalize('NFKC').toLowerCase().replaceAll('’', "'");
}

export function MissionReadingLine({
  part, language, result, error, label = uiText('Story words to read'),
  onPractice, pronunciationPractice = false, playbackTime = null, retryBySentence = false,
}) {
  const recognized = result?.recognition_status === 'recognized' && !error;
  const words = [...part.matchAll(/[\p{L}\p{N}][\p{L}\p{N}\p{M}]*(?:['’][\p{L}\p{N}\p{M}]+)*/gu)];
  const rows = result?.word_results;
  // Match positions, not unique words, so repeated words get their own feedback.
  const aligned = recognized && Array.isArray(rows) && rows.length === words.length &&
    words.every(([word], i) => typeof rows[i]?.word === 'string' && normalizedWord(rows[i].word) === normalizedWord(word));
  const soundCheck = aligned && result.pronunciation_assessment_available === true;
  const passed = recognized && (pronunciationPractice
    ? aligned && rows.length === 1 && rows[0].correct === true
    : result.adventure_evidence?.part_passed === true);
  const uncertain = Boolean(error) || result?.recognition_status === 'unclear' ||
    (aligned && words.length > 0 && rows.every(row => row.correct === false) && !(soundCheck && words.length === 1));
  const missingSpeech = result?.recognition_status === 'no_speech';
  const marked = aligned && !passed && !uncertain ? words.filter((_, i) => rows[i].correct === false) : [];
  const state = passed ? 'complete' : uncertain || missingSpeech ? 'unclear' : recognized ? 'retry' : undefined;

  let message = error;
  if (!message && passed) {
    message = uiText(pronunciationPractice
      ? soundCheck ? 'Well done! You read the short a sound.' : 'Well done! We heard the word.'
      : 'Well done! This part is complete.');
  } else if (!message && missingSpeech) {
    message = uiText('We didn’t hear your voice. Move closer to the microphone and record again.');
  } else if (!message && uncertain) {
    if (result?.unclear_sentence) {
      message = uiText('Couldn’t hear sentence {0} clearly.', [result.unclear_sentence]);
    } else if (pronunciationPractice) {
      message = uiText('Try saying the word in the story sentence.');
    } else {
      message = uiText(retryBySentence
        ? 'I heard your voice. Try one sentence at a time.'
        : 'Listen to your recording, then try reading again.');
    }
  } else if (!message && state === 'retry') {
    message = uiText(marked.length === 1 ? 'Try the red word again.' :
      marked.length ? 'Try the red words again.' : 'Try reading the whole line again.');
  }

  const timeMs = playbackTime === null ? -1 : playbackTime * 1000;
  let offset = 0;
  return <div className="mission-reading-line">
    <div className="mission-reading-heading">
      <span className="mission-reading-label">{label}</span>
      <div className="mission-reading-status" role="status" data-state={state}>
        {message && <>
          <span className="mission-reading-status-icon" aria-hidden="true">{passed ? '✓' : '↻'}</span>
          <span>{message}</span>
          {marked.length > 0 && <span className="sr-only">{uiText('Words to retry: {0}', [marked.map(match => match[0]).join(', ')])}</span>}
        </>}
      </div>
    </div>
    <p className="mission-reading-sentence" lang={language}>
      {words.map((match, index) => {
        const word = match[0];
        const earlier = part.slice(offset, match.index);
        offset = match.index + word.length;
        const row = aligned ? rows[index] : null;
        const following = Number.isFinite(row?.start_ms) && Number.isFinite(row?.end_ms) &&
          row.start_ms <= timeMs && timeMs < row.end_ms;
        const needsPractice = row?.correct === false && !passed && !uncertain;
        return <Fragment key={match.index}>{earlier}{
          needsPractice ? <mark>{onPractice
            ? <button type="button" className="mission-practice-word" aria-label={uiText('Practice {0}', [word])}
                onClick={() => onPractice(word)}>{word}</button>
            : word}</mark> :
          following ? <span data-following="true">{word}</span> : word
        }</Fragment>;
      })}
      {part.slice(offset)}
    </p>
    {marked.length > 0 && onPractice && <small className="mission-practice-hint">{uiText('Tap a red word to hear it and practice.')}</small>}
  </div>;
}
