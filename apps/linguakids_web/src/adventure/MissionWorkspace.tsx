import {useStudentLanguage,StudentLanguageSwitch} from './student-language';
import {useEffect, useRef, useState, type ReactNode} from 'react';
import {BentoWordPlay} from './BentoWordPlay';
import {BrandWordmark} from '../ui';
import {Mascot} from './Landscape';
import {missionArt} from './mission-art';

import type {AdventureStep, ConnectionStatus, MapStage, StudentProfile} from './types';
import './mission-workspace.css';
import './daylight.css';

const connectionLabel: Record<ConnectionStatus, string> = {
  online: 'Online · tala sa paaralan',
  'offline-collection': 'Offline-koleksyon aktibo',
  offline: 'Walang koneksyon',
  'awaiting-scoring': 'Nai-save · hinihintay ang online score',
  'awaiting-sync': 'Naka-save sa device · hinihintay ang sync',
};

type Props = {
  student: StudentProfile;
  mission: MapStage;
  missionNumber: number;
  step: AdventureStep;
  stars: number;
  connection: ConnectionStatus;
  pairs: {en: string; fil: string}[];
  replay: boolean;
  family?: boolean;
  onTranslate?: () => void;
  onDictionary?: () => void;
  onBack: () => void;
  children: ReactNode;
};

type HeaderProps = Pick<Props, 'student'|'stars'|'connection'|'onBack'|'onTranslate'|'family'> & {
  title:string;
  completed:number;
  total:number;
  progressLabel?:string;
  backDisabled?:boolean;
};

export function MissionHeader({student,stars,connection,title,completed,total,progressLabel,backDisabled,onBack,onTranslate,family}:HeaderProps) {
  const language=useStudentLanguage()?.language??'fil';
  const en=language==='en';
  const percent=Math.round(100*completed/Math.max(1,total));
  return <header className="mission-hud" lang={language}>
    <div className="mission-player">
      <div className="mission-player-mascot"><Mascot/></div>
      <div><span className="mission-logo"><BrandWordmark/></span>
        <small>{student.nickname} · {en?'Grade':'Baitang'} {student.grade_level} <span>★ {stars}</span></small>
      </div>
    </div>
    <div className="mission-hud-title">
      <div className="day-progress">
        <h1>{title}</h1>
        <span role="progressbar" aria-label={progressLabel??(en?'Mission progress':'Progreso ng misyon')}
          aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}
          aria-valuetext={`${completed}/${total} · ${percent}%`}>{completed}/{total} · {percent}%</span>
        <div className="day-progress-track" aria-hidden="true"><i style={{width:percent+'%'}}/></div>
      </div>
    </div>
    <div className="mission-hud-actions"><StudentLanguageSwitch/>
      {onTranslate&&<button type="button" className="mission-wood-button" onClick={onTranslate}>{en?'Translator':'Tagasalin'}</button>}
      <button type="button" className="mission-wood-button" onClick={onBack} disabled={backDisabled}
        aria-label={en?'Back to map':'Bumalik sa mapa'}>← {en?'Map':'Mapa'}</button>
      <span className="mission-connection" data-connection={connection} role="status"><i/><span>{family && connection==='online' ? (en?'Learning progress saved online':'Online · naka-save ang progreso') : en?({online:'Online · school records','offline-collection':'Offline collection active',offline:'Offline','awaiting-scoring':'Awaiting online score','awaiting-sync':'Saved on this device · Waiting to sync'})[connection]:connectionLabel[connection]}</span></span>
    </div>
  </header>;
}

const checkpoints=[
  {id:'explore',en:'Explore',fil:'Tingnan'},
  {id:'read',en:'Read',fil:'Basahin'},
  {id:'garden',en:'Word Garden',fil:'Word Garden'},
  {id:'match',en:'Match',fil:'Pagpares'},
  {id:'quiz',en:'Quiz',fil:'Pagsusulit'},
] as const;

function checkpointFor(step:AdventureStep) {
  switch(step.kind){
    case 'story':return 'read';
    case 'game':return step.mode==='word-builder'?'garden':'match';
    case 'quiz':return 'quiz';
    default:return 'explore';
  }
}

export function MissionWorkspace({student, mission, missionNumber, step, stars, connection, pairs, replay, family, onBack, onTranslate, onDictionary, children}: Props) {
  const language=useStudentLanguage()?.language??'fil';
  const say=(fil:string,en:string)=>language==='en'?en:fil;
  const activityHeading = useRef<HTMLHeadingElement>(null);
  const [trailOpen, setTrailOpen] = useState(() => window.matchMedia?.('(min-width: 940px)').matches ?? true);
  const [compactTrail, setCompactTrail] = useState(() => window.matchMedia?.('(max-width: 600px)').matches ?? false);
  const label = (item: AdventureStep) => ({lesson:say('Tingnan','Explore'),story:say('Basahin','Read'),game:item.mode==='word-builder'?'Word Garden':say('Pagpares','Match'),quiz:say('Pagsusulit','Quiz'),dictionary:say('Mga salita','Words'),vocabulary:say('Talasalitaan','Vocabulary')})[item.kind];
  const activity = checkpointFor(step);
  const activityNumber = mission.steps.findIndex(item => item.id === step.id) + 1;
  const groups=checkpoints.flatMap(group=>{
    const steps=mission.steps.filter(item=>checkpointFor(item)===group.id&&item.status!=='not-assigned');
    if(!steps.length)return [];
    return [{...group,steps,completed:steps.filter(item=>item.status==='completed').length}];
  });

  useEffect(() => {
    if(window.scrollY>0)window.scrollTo(0,0);
    activityHeading.current?.focus({preventScroll:true});
  }, [step.id]);
  useEffect(() => {
    const layout = window.matchMedia?.('(min-width: 940px)');
    const compact = window.matchMedia?.('(max-width: 600px)');
    const syncTrail = (event: MediaQueryListEvent) => setTrailOpen(event.matches);
    const syncCompact = (event: MediaQueryListEvent) => setCompactTrail(event.matches);
    layout?.addEventListener('change', syncTrail);
    compact?.addEventListener('change', syncCompact);
    return () => {
      layout?.removeEventListener('change', syncTrail);
      compact?.removeEventListener('change', syncCompact);
    };
  }, []);

  const trail = <details className="mission-workspace-trail" open={trailOpen} onToggle={event=>setTrailOpen(event.currentTarget.open)} lang={language}>
        <summary><span className="mission-trail-label">{say('Mga Hakbang','Steps')}</span>
          <span className="mission-trail-counter">{activityNumber} / {mission.total}</span></summary>
        <ul className="day-rail" aria-label={say('Mga bahagi ng misyon','Mission checkpoints')}>{groups.map(group=>{
          const active=group.id===activity;
          const status=group.completed===group.steps.length?'completed':group.steps.every(item=>item.status==='locked')?'locked':'current';
          return <li key={group.id} data-active={active} data-status={status} aria-current={active?'step':undefined}>
            <img className="mission-checkpoint-art" src={missionArt(group.id)} alt="" width={48} height={44}/>
            <div className="mission-checkpoint-copy">
              <strong>{group[language]}</strong>
              <small>
                {active?say('Dito ka na!','You are here!'):status==='completed'?say('✓ Tapos','✓ Done'):status==='locked'?say('🔒 Naka-lock','🔒 Locked'):null}
                {group.steps.length>1&&<span>{group.completed}/{group.steps.length} {say('tapos','done')}</span>}
              </small>
            </div>
          </li>;
        })}</ul>
      </details>;
  return <main className="mission-workspace" data-grade={student.grade_level} data-activity={activity} data-replay={replay} data-calm={Boolean(student.preferences?.reduced_motion)}>
    <MissionHeader student={student} stars={stars} connection={connection} family={family} onBack={onBack} onTranslate={onTranslate}
      title={`${say('Misyon','Mission')} ${missionNumber} · ${mission.title}`} completed={mission.completed} total={mission.total}/>

    <div className="mission-deck" data-compact-trail={compactTrail}>
      {!compactTrail&&trail}
      <section className="mission-workspace-station" aria-labelledby="mission-activity-title">
        <header className="mission-station-header">
          <div className="mission-station-heading">
            <img className="mission-station-art" src={missionArt(activity)} alt="" width={64} height={48}/>
            <div>
              <p lang={language}>{replay ? say('Pagsasanay','Practice') : `${say("Gawain","Activity")} ${activityNumber} / ${mission.total}`}</p>
              <h2 id="mission-activity-title" ref={activityHeading} tabIndex={-1}>{label(step)}</h2>
            </div>
          </div>
          <div className="mission-station-tools">
            {compactTrail&&trail}
            <details key={step.id} className="mission-pocket">
            <summary>{pairs.length ? say('Mga Salita','Words') : say('Gabay','Help')} <span aria-hidden="true">▾</span></summary>
            <div className="mission-pocket-content">
              <div className="mission-mascot-guide">
                <Mascot animal={step.kind === 'game' ? 'tamaraw' : 'tarsier'}/>
                <p lang={language}>{replay ? say('Puwede mong balikan ang mga gawain para magsanay.','Revisit activities to practice.') :
                  step.kind === 'story' ? say('Sundan ang kuwento habang pinapakinggan ang orihinal at ang salin.','Follow the story as you listen to the original and its translation.') :
                  step.kind === 'quiz' ? say('Basahin ang tanong at piliin ang sagot.','Read the question and choose an answer.') :
                  say('Tingnan ang larawan at pakinggan ang mga salita.','Look at the picture and listen to the words.')}</p>
              </div>
              {pairs.length > 0 && <BentoWordPlay key={step.id} pairs={pairs} story={step.kind === 'story'}/>}
              {onDictionary && <button type="button" className="mission-wood-button" onClick={event => {
                const pocket = event.currentTarget.closest('details');
                if (pocket) pocket.open = false;
                onDictionary();
              }}>{say('Buksan ang diksiyonaryo','Open dictionary')}</button>}
            </div>
            </details>
          </div>
        </header>
        {children}
      </section>
    </div>
  </main>;
}
