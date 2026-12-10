import React,{useState} from 'react';
import type {ConnectionStatus,MissionRewards,MissionBadge} from './types';
import './mission-rewards.css';
import './mission-celebration.css';

export function MedalArt({earned=true}:{earned?:boolean}){
 return <svg viewBox="0 0 72 80" width="60" height="68" aria-hidden="true" className={earned?'mission-medal':'mission-medal is-locked'}><path d="M17 40 9 77l20-9 10 10 5-37Z" fill="#00a896"/><path d="m34 42 5 36 13-11 13 4-12-34Z" fill="#237cbe"/><circle cx="36" cy="30" r="27" fill="#f5c95d" stroke="#a86a12" strokeWidth="3"/><circle cx="36" cy="30" r="21" fill="#ffe396" stroke="#e1a536" strokeWidth="2"/><path d="m36 14 5 10 11 2-8 8 2 11-10-5-10 5 2-11-8-8 11-2Z" fill="#b67517"/></svg>;
}

export function StudentRewards({rewards,language='fil',family=false}:{rewards?:MissionRewards;language?:'en'|'fil';family?:boolean}){
 const [page,setPage]=useState(1),[view,setView]=useState<'badges'|'ranking'>('badges');
 const en=language==='en',say=(fil:string,english:string)=>en?english:fil;
 if(!rewards)return <p role="status">{say('I-refresh ang mapa para makuha ang tala ng medalya.','Refresh the map to load your mission rewards.')}</p>;
 const local=rewards.source==='local_pending_verification',preview=rewards.source==='preview';
 const rows=rewards.leaderboard||[],pages=Math.max(1,Math.ceil(rows.length/10)),current=Math.min(page,pages);
 return <div className="student-rewards">
  <p className="reward-source">{family?say('Tala ng pag-aaral sa bahay','Home learning record'):preview?say('Halimbawa lamang · walang school records na binabago','Design preview only · no school records changed'):local?say('Sa laptop na ito lamang · kailangan pa ng cloud verification','This laptop only · awaiting cloud verification'):say('Beripikadong tala ng paaralan','Verified school records')}</p>
  {rewards.is_demo&&!preview&&<p>{say('Demo class lamang. Hiwalay sa tunay na klase.','Demo class only. Separate from the real classroom.')}</p>}
  <div className="reward-stats"><div><strong>{rewards.earned_count}</strong><span>{say('medalyang nakuha','mission badges earned')}</span></div><div><strong>{rewards.completed_missions}/{rewards.assigned_missions}</strong><span>{family?say('mga misyon sa bahay','home missions'):say('kasalukuyang missions','current assigned missions')}</span></div>{!family&&<div><strong>{rewards.rank==null?'—':`#${rewards.rank}${rewards.tied?' =':''}`}</strong><span>{say('iyong class rank','your class rank')}</span></div>}</div>
  {!family&&(rewards.placement_review_required?<p>{say('Kailangang kumpirmahin muna ng guro ang bagong mission placement bago ang ranking.','Your teacher needs to reconfirm the changed mission placement before ranking.')}</p>:rewards.rank==null&&<p>{say('Tapusin ang isang mission para makasama sa ranking.','Finish one mission to join the ranking.')}</p>)}
  {!family&&<div className="reward-view-switch" role="group" aria-label={say('Tingnan ang mga tagumpay','Achievement view')}><button type="button" aria-pressed={view==='badges'} onClick={()=>setView('badges')}>{say('Mga medalya','My badges')}</button><button type="button" aria-pressed={view==='ranking'} onClick={()=>setView('ranking')}>{say('Ranking ng klase','Class ranking')}</button></div>}
  {view==='badges'&&<><h3>{say('Mga medalya sa mission','Mission badges')}</h3>
  {!rewards.mission_badges.length?<p>{say('Naghihintay ang unang medalya mo. Tapusin ang lahat ng gawain sa isang mission!','Your first badge is waiting. Finish every task in a mission!')}</p>:<div className="mission-badge-grid">{rewards.mission_badges.map(badge=><article className="earned-mission-badge" key={`${badge.grade_level}:${badge.id}`}><MedalArt/><h4>{badge.title}</h4><span>{badge.difficulty}</span><small>{badge.verification==='local_pending_verification'?say('Naka-save · kailangan pang beripikahin','Saved · verification pending'):say('Nakuha na','Earned')}</small></article>)}</div>}
  <h3>{say('Mga tagumpay','Achievements')}</h3><div className="mission-milestones">{rewards.milestones.map(item=><article key={item.id} className={item.earned?'is-earned':''}><MedalArt earned={item.earned}/><div><strong>{item.target} {say(item.target===1?'mission na natapos':'missions na natapos',item.target===1?'mission finished':'missions finished')}</strong><span>{item.earned?say('Nakamit na!','Achieved!'):`${item.progress}/${item.target}`}</span><progress aria-label={`${item.target} ${say('missions na natapos','missions finished')}`} value={item.progress} max={item.target}/></div></article>)}</div>
  </>}
  {view==='ranking'&&<><h3>{say('Ranking ng klase','Class ranking')} · Grade {rewards.grade_level}</h3><p>{say('Completed missions muna, saka porsiyento ng assigned missions. Parehong resulta, parehong rank.','Completed missions first, then the percentage of assigned missions. Equal results share a rank.')}</p>
  {!!rows.length&&<><button type="button" className="quest-primary" onClick={()=>{const index=rows.findIndex(row=>row.is_you);if(index>=0)setPage(Math.floor(index/10)+1);}}>{say('Hanapin ang sarili kong row','Find my row')}</button><ol className="student-rankings" start={(current-1)*10+1}>{rows.slice((current-1)*10,current*10).map(row=><li key={row.alias} className={row.is_you?'is-you':''}><span className="ranking-position">{row.rank==null?'—':`#${row.rank}${row.tied?' =':''}`}</span><div><strong>{row.alias}{row.is_you?` · ${say('Ikaw','You')}`:''}</strong><small>{row.completed_missions}/{row.assigned_missions} missions · {row.completion_percent}%{row.placement_review_required?` · ${say('Teacher review muna','Placement review pending')}`:''}</small></div></li>)}</ol><nav className="reward-pagination" aria-label={say('Mga pahina ng ranking','Ranking pages')}><button type="button" disabled={current<=1} onClick={()=>setPage(current-1)}>{say('Nakaraan','Previous')}</button><span>{current}/{pages}</span><button type="button" disabled={current>=pages} onClick={()=>setPage(current+1)}>{say('Susunod','Next')}</button></nav></>}
  </>}
  {!family&&<p className="reward-note">{say('Hindi quiz grade ang ranking. Isang medalya lang bawat mission; walang dagdag sa pag-ulit. Nananatili ang earned badges kahit baguhin ng guro ang kasalukuyang missions.','Rankings are not quiz grades. Each mission earns one badge; retries do not add another. Earned badges stay in your history when the teacher updates current missions.')}</p>}
 </div>;
}

type MissionCelebrationProps = {
  badges: MissionBadge[];
  quizScore?: {correct:number;total:number}|null;
  starsEarned?: number|null;
  nextMission?: string|null;
  reducedMotion?: boolean;
  connection?: ConnectionStatus;
  language?: 'en'|'fil';
  onContinue?: ()=>void;
  onReplay?: ()=>void;
  onMap?: ()=>void;
};

export function MissionCelebration({
  badges, quizScore, starsEarned, nextMission, reducedMotion=false, connection,
  language='en', onContinue, onReplay, onMap,
}:MissionCelebrationProps){
  const english=language==='en';
  const say=(en:string,fil:string)=>english?en:fil;
  const score=quizScore && Number.isInteger(quizScore.correct) && Number.isInteger(quizScore.total) &&
    quizScore.total>0 && quizScore.correct>=0 && quizScore.correct<=quizScore.total ? quizScore : null;
  const stars=typeof starsEarned==='number' && Number.isInteger(starsEarned) && starsEarned>=0 ? starsEarned : null;

  const connectionText=connection && {
    online: say('Online','Online'),
    'offline-collection': say('Offline collection','Lokal na koleksyon'),
    offline: say('Offline','Walang koneksyon'),
    'awaiting-scoring': say('Awaiting scoring','Hinihintay ang iskor'),
    'awaiting-sync': say('Waiting to sync','Hinihintay ang sync'),
  }[connection];

  return <section className="mission-celebration" data-reduced-motion={reducedMotion}>
    <header className="mission-celebration-hero">
      {connectionText&&<span className="mission-celebration-connection" data-connection={connection}>{connectionText}</span>}
      <div className="mission-celebration-confetti" aria-hidden="true">
        {Array.from({length:12},(_,index)=><i key={index}/>)}
      </div>
      <div className="mission-celebration-chest" aria-hidden="true">
        <div className="mission-celebration-glow"/>
        <div className="mission-celebration-chest-lid"/>
        <div className="mission-celebration-chest-base"/>
        <div className="mission-celebration-chest-lock">★</div>
      </div>
      <h3 className="mission-celebration-ribbon">{say('Mission complete!','Tapos na ang misyon!')}</h3>
      <p role="status">{say('Congratulations! You finished every required activity.','Binabati ka namin! Natapos mo ang lahat ng kailangang gawain.')}</p>
    </header>

    {(score||stars!==null)&&<dl className="mission-celebration-results">
      {score&&<div>
        <dt>{say('Quiz score','Iskor sa pagsusulit')}</dt>
        <dd>{score.correct}<span> / {score.total}</span></dd>
      </div>}
      {stars!==null&&<div>
        <dt>{say('Stars earned','Mga bituing nakuha')}</dt>
        <dd><span className="mission-celebration-star" aria-hidden="true">★</span> {stars}</dd>
      </div>}
    </dl>}

    {badges.length>0&&<ul className="mission-celebration-badges" aria-label={say('Mission badges','Mga medalya sa misyon')}>
      {badges.map(badge=><li key={badge.grade_level+':'+badge.id}>
        <MedalArt/>
        <div>
          <strong>{badge.title}</strong>
          <small>{badge.verification==='local_pending_verification'
            ?say('Saved on this device · awaiting verification','Naka-save rito · hinihintay ang beripikasyon')
            :badge.verification==='preview'
              ?say('Sample badge','Halimbawang medalya')
              :say('Badge earned!','Nakuha mo ang medalya!')}</small>
        </div>
      </li>)}
    </ul>}

    {nextMission&&<p className="mission-celebration-next">
      <span>{say('Next mission unlocked','Bukas na ang susunod na misyon')}</span>
      <strong>{nextMission}</strong>
    </p>}

    {(onContinue||onReplay||onMap)&&<div className="mission-celebration-actions">
      {onContinue&&<button type="button" className="mission-celebration-primary" onClick={onContinue}>
        {nextMission?say('Start next mission','Simulan ang susunod na misyon'):say('Continue to the map','Magpatuloy sa mapa')}
        <span aria-hidden="true">→</span>
      </button>}
      {onReplay&&<button type="button" className="mission-celebration-map" onClick={onReplay}>{say('Replay for practice','Ulitin para magsanay')}</button>}
      {onMap&&<button type="button" className="mission-celebration-map" onClick={onMap}>{say('Back to map','Bumalik sa mapa')}</button>}
    </div>}
  </section>;
}
