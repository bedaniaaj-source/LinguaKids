import {useState, type CSSProperties} from 'react';
import type {AdventureStep,MapStage} from './types';
import './mission-activities.css';

type Language='en'|'fil';
const activities={
  lesson:{icon:'🔎',en:'Look & learn',fil:'Tingnan at matuto'},
  dictionary:{icon:'📖',en:'Discover words',fil:'Kilalanin ang mga salita'},
  vocabulary:{icon:'📖',en:'Discover words',fil:'Kilalanin ang mga salita'},
  game:{icon:'🧩',en:'Match words',fil:'Pagpares ng salita'},
  story:{icon:'🎙️',en:'Story reading',fil:'Basahin ang kuwento'},
  quiz:{icon:'🏁',en:'Quiz challenge',fil:'Pagsusulit'},
};
const builder={icon:'🌱',en:'Word Garden',fil:'Word Garden'};

export function missionActivity(step:AdventureStep){
  return step.kind==='game'&&step.mode==='word-builder'?builder:activities[step.kind];
}

export function missionPercent(mission:Pick<MapStage,'completed'|'total'>){
  return mission.total>0?Math.floor(100*mission.completed/mission.total):0;
}

export function MissionProgress({mission,language='en',segmented=false}:{mission:MapStage;language?:Language;segmented?:boolean}){
  const en=language==='en';
  const percent=missionPercent(mission);
  const bar=<progress aria-label={en?'Mission progress':'Progreso ng misyon'} value={mission.completed} max={Math.max(1,mission.total)}/>;
  return <div className="mission-progress">
    <div className="mission-progress-copy">
      <span>{mission.completed} / {mission.total} {en?'activities done':'gawain ang tapos'}</span>
      <strong>{percent}%</strong>
    </div>
    {segmented?<div className="mission-progress-track" style={{'--mission-segment':`${100/Math.max(1,mission.total)}%`} as CSSProperties}>{bar}</div>:bar}
  </div>;
}

export function MissionTrail({mission,currentId,language,onStart,busy=false,embedded=false}:{
  mission:MapStage;currentId:string|null;language:Language;
  onStart?:(step:AdventureStep)=>void;busy?:boolean;embedded?:boolean;
}){
  const en=language==='en';
  const [showAll,setShowAll]=useState(false);
  const steps=mission.steps;
  const currentIndex=steps.findIndex(step=>step.id===currentId);
  const canExpand=embedded&&steps.length>5;
  const compact=canExpand&&!showAll;
  const offset=compact?Math.max(0,Math.min(currentIndex-1,steps.length-5)):0;
  const visible=compact?steps.slice(offset,offset+5):steps;
  return <>
    {!embedded&&<MissionProgress mission={mission} language={language}/>}
    <ol className="mission-trail-list" start={offset+1} aria-label={en?'Required activities':'Mga kailangang gawain'}>
      {visible.map((step,index)=>{
        const activity=missionActivity(step);
        const isCurrent=step.id===currentId;
        const locked=step.status==='locked';
        const pending=step.status==='pending_online_scoring';
        const done=step.status==='completed';
        return <li key={step.id} className={`mission-trail-stop is-${step.status}`} aria-current={isCurrent?'step':undefined}>
          <span className="mission-stop-icon" aria-hidden="true">{activity.icon}</span>
          <div className="mission-stop-copy">
            <small>{embedded&&`${offset+index+1} · `}{activity[language]}</small>
            <strong>{step.title}</strong>
            {step.kind==='quiz'&&step.score&&<span>{step.score.correct}/{step.score.total} · {Math.round(100*step.score.correct/Math.max(1,step.score.total))}%</span>}
            {step.status==='needs_review'&&<span>{en?'Try again or ask your teacher.':'Puwedeng umulit o magpatulong sa guro.'}</span>}
          </div>
          {done?<span className="mission-stop-status done">✓ {en?'Done':'Tapos'}</span>:
            locked?<span className="mission-stop-status">🔒 {en?'Locked':'Naka-lock'}</span>:
            pending?<span className="mission-stop-status">{en?'Awaiting score':'Hinihintay ang score'}</span>:
            isCurrent&&(onStart?<button type="button" className="quest-primary" disabled={busy} onClick={()=>onStart(step)}>{en?'Start':'Simulan'} →</button>:
              <span className="mission-stop-status">{en?'You are here':'Dito ka na!'}</span>)}
        </li>;
      })}
    </ol>
    {canExpand&&<button className="mission-trail-expand" type="button" aria-expanded={showAll} onClick={event=>{
      if(showAll){
        const deck=event.currentTarget.closest('[data-mission-scroll]');
        const heading=event.currentTarget.closest('details')?.querySelector('summary');
        if(deck)deck.scrollTop=0;
        if(heading&&heading.getBoundingClientRect().top<0)heading.scrollIntoView?.({block:'start'});
        heading?.focus({preventScroll:true});
      }
      setShowAll(value=>!value);
    }}>
      {showAll?(en?'Show fewer steps':'Ipakita ang malalapit na hakbang'):(en?`All ${steps.length} steps`:`Lahat ng ${steps.length} hakbang`)}
      <span aria-hidden="true">{showAll?'▴':'▾'}</span>
    </button>}
    {mission.status==='completed'&&<p className="quest-success">★ {en?'Mission complete!':'Tapos na ang misyon!'}</p>}
  </>;
}
