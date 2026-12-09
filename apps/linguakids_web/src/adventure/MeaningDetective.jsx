import {useState} from 'react';
import {uiText} from '../i18n';
import './meaning-detective.css';

const labels={detail:'Find a detail',purpose:'Identify the purpose',evidence:'Find the evidence',inference:'Read between the lines'};
const prompts={
  detail:'Find a line that tells you the answer.',
  purpose:'Look for what the writer wants the reader to do.',
  evidence:'Find which words support the answer you choose.',
  inference:'Mark a line that helped you. Say how that clue supports your answer.',
};

function storyLines(story) {
  const pages=story.body?.pages||[];
  const segmenter=globalThis.Intl?.Segmenter?new Intl.Segmenter('en',{granularity:'sentence'}):null;
  return pages.flatMap(page=>{
    const text=String(page?.english||'').trim();
    if(!text)return [];
    return segmenter?Array.from(segmenter.segment(text),part=>part.segment.trim()):text.split(/(?<=[.!?])\s+/u);
  });
}

export function MeaningDetective({skill,story}) {
  const [marked,setMarked]=useState(null);
  const lines=story?storyLines(story):[];
  if(!Object.hasOwn(labels,skill))return null;
  return <section className="meaning-detective" aria-label={uiText('Meaning Detective')}>
    <div className="detective-heading"><span aria-hidden="true">🔎</span><div>
      <h3>{uiText('Meaning Detective')}</h3><p>{uiText(prompts[skill])}</p>
    </div></div>
    {lines.length>0&&<details>
      <summary>{uiText('Open the story clues')}</summary>
      <div className="detective-clues" role="group" aria-label={uiText('Story clue lines')}>
        {lines.map((line,index)=><button type="button" key={index} aria-pressed={marked===index}
          onClick={()=>setMarked(marked===index?null:index)}>{line}</button>)}
      </div>
      <small role="status">{uiText(marked===null?'Tap a line to mark your clue.':'Clue marked. Go back to the question.')}</small>
    </details>}
  </section>;
}

function verifiedChecks(values) {
  return Array.isArray(values)?values.filter(item=>Object.hasOwn(labels,item?.skill)&&typeof item.correct==='boolean'):[];
}

export function DetectiveScore({checks}) {
  const verified=verifiedChecks(checks);
  if(!verified.length)return null;
  return <p className="detective-score">{uiText('Story clues solved: {0}/{1}',[
    verified.filter(item=>item.correct).length,verified.length,
  ])}</p>;
}

export function TeacherDetectiveResults({attempts}) {
  const annotated=attempts.map(attempt=>({attempt,checks:verifiedChecks(attempt.meaning_detective)}))
    .filter(item=>item.checks.length);
  if(!annotated.length)return null;
  return <section className="panel teacher-detective-results" aria-label={uiText('Meaning Detective results')}>
    <h3>{uiText('Meaning Detective results')}</h3>
    <p>{uiText('Latest scored attempt for each quiz version. These items measure understanding with the story available.')}</p>
    {annotated.map(({attempt,checks})=>{
      const skills=Object.keys(labels).flatMap(skill=>{
        const responses=checks.filter(item=>item.skill===skill);
        return responses.length?[{skill,correct:responses.filter(item=>item.correct).length,total:responses.length}]:[];
      });
      return <article key={attempt.id}>
        <strong>{attempt.material_title}</strong>
        <ul>{skills.map(({skill,correct,total})=><li key={skill}>
          <span>{uiText(labels[skill])}</span><strong>{correct}/{total}</strong>
        </li>)}</ul>
      </article>;
    })}
  </section>;
}
