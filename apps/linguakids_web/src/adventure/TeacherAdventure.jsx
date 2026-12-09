import {useEffect,useRef,useState} from 'react';
import {uiText,useUiLanguage} from '../i18n';
import {useSearchParams} from 'react-router-dom';
import {useApp} from '../context';
import {assignedGrades} from '../grade-scope';
import {Button,Field,Loading,Notice,Select,useAction} from '../ui';
import {useTeacherProgress} from './TeacherProgressContext';
import {ProgressLoadNotice} from './TeacherStudentProgress';
import {TeacherMissionMonitor} from './TeacherMissionMonitor';
import {TeacherClassRewards} from './TeacherRewards';
import {availableMissionMaterials,incompleteMissionDetails,materialMissionSteps,refreshSequenceMaterials,sequenceNeedsLibraryUpdate} from './teacher-sequence';
import './teacher-adventure.css';
import {addMission,difficultyBands,normalizeMissionBands} from './mission-difficulty';

export function TeacherAdventure({planningOnly=false}){
  useUiLanguage();
  const {repository,user,data}=useApp(),action=useAction();
  const progress=useTeacherProgress(),[params,setParams]=useSearchParams();
  const grades=assignedGrades(user);
  const requestedGrade=Number(params.get('grade'))||data.children.find(child=>child.id===params.get('student'))?.grade_level;
  const grade=grades.includes(requestedGrade)?requestedGrade:grades[0];
  const [definition,setDefinition]=useState(null),[loading,setLoading]=useState(false),[saved,setSaved]=useState(''),[loadError,setLoadError]=useState('');
  const [dirty,setDirty]=useState(false),[targetMission,setTargetMission]=useState('');
  const path=definition?.grade===grade?definition.path:null;
  const request=useRef(0);
  const [newDifficulty,setNewDifficulty]=useState('beginner');
  const requestedView=params.get('view');
  const view=planningOnly?'levels':['levels','progress','rewards'].includes(requestedView)?requestedView:'progress';
  async function load(){
    const current=++request.current;
    if(!grade)return;
    setLoading(true);setLoadError('');setSaved('');action.setError('');
    try{
      const value=await repository.rpc('educator_adventure',{p_grade:grade});
      if(current===request.current){
        setDefinition({grade,path:normalizeMissionBands(value)});
        setDirty(false);setTargetMission('');
      }
    }
    catch(error){if(current===request.current)setLoadError(error.message||'Could not load this grade’s mission sequence. Try again.');}
    finally{if(current===request.current)setLoading(false);}
  }
  useEffect(()=>{setDirty(false);void load();return()=>{request.current++;};},[grade,repository]);
  function editPath(edit){
    setDefinition(previous=>previous?.grade===grade?{grade,path:edit(previous.path)}:previous);
    setDirty(true);setSaved('');action.setError('');
  }
  function changeStage(id,field,value){
    editPath(previous=>({...previous,stages:previous.stages.map(stage=>stage.id===id?{...stage,[field]:value}:stage)}));
  }
  function move(from,index,to,offset){
    editPath(previous=>{
      const stages=structuredClone(previous.stages),[step]=stages[from].steps.splice(index,1);
      if(from===to)stages[to].steps.splice(Math.max(0,Math.min(stages[to].steps.length,index+offset)),0,step);
      else stages[to].steps.push(step);
      return {...previous,stages};
    });
  }
  const used=new Set(path?.stages.flatMap(s=>s.steps.map(step=>step.material_id))||[]);
  const unassigned=availableMissionMaterials(data.materials,grade).filter(material=>!used.has(material.id));
  const incomplete=incompleteMissionDetails(path?.stages||[]);
  const missionOptions=path?.stages.map((stage,index)=>[stage.id,`${index+1}. ${stage.title}`])||[];
  const destination=missionOptions.some(([id])=>id===targetMission)?targetMission:missionOptions[0]?.[0]||'';
  const focusedMaterial=data.materials.find(material=>material.id===params.get('material')&&material.grade_level===Number(grade));
  const focusedStage=path?.stages.find(stage=>stage.steps.some(step=>step.material_id===focusedMaterial?.id));
  return <div className="teacher-adventure">
    <div className="page-intro"><div><h2>{uiText(planningOnly?'Arrange mission sequence':'Missions')}</h2>
      {!planningOnly && <p>{uiText('Arrange grade missions and monitor student progress.')}</p>}</div></div>
    <Select label="Adventure grade" value={grade||''} disabled={action.busy||dirty||!grades.length} onChange={event=>{const next=new URLSearchParams(params);next.set('grade',event.target.value);next.delete('student');next.delete('material');setParams(next);}} values={grades.map(g=>[g,`Grade ${g}`])}/>
    {dirty&&<Notice>{uiText('Save or discard your mission edits before switching grades.')}</Notice>}
    {!planningOnly && <><div className="actions">{[['progress','Student progress'],['rewards','Achievements & rankings'],['levels','Arrange mission sequence']].map(([key,title])=><Button key={key} variant={view===key?'primary':'secondary'} onClick={()=>{const next=new URLSearchParams(params);next.set('view',key);setParams(next,{replace:true});}}>{uiText(title)}</Button>)}</div>
    <ProgressLoadNotice/></>}
    {loadError&&<Notice error>{loadError}</Notice>}
    {action.error&&<Notice error>{action.error}</Notice>}{saved&&<Notice>{saved}</Notice>}{loading&&<Loading/>}
    {!path&&!loading&&grade&&<Button variant="secondary" onClick={load}>Reload adventure</Button>}
    {path&&view==='levels'&&<fieldset disabled={action.busy} className="adventure-sequence-fields">
      <div className="actions"><Select label="Difficulty for new mission" value={newDifficulty} onChange={e=>setNewDifficulty(e.target.value)} values={difficultyBands}/><Button variant="secondary" disabled={path.stages.length>=30} onClick={()=>editPath(previous=>addMission(previous,newDifficulty))}>{uiText('Add mission')}</Button></div>
      <Notice>{uiText('Missions are grouped Beginner, Intermediate, then Advanced. Each mission needs its own lesson, game, English story and quiz. Only assigned activities count toward a mission.')}</Notice>
      {focusedMaterial&&<Notice><strong>{focusedMaterial.title}</strong><br/>{focusedStage?`This material is in ${focusedStage.title}. Open that level below to change its position.`:'This material has not been included yet. Add it below, then review and save the sequence.'}</Notice>}
      {sequenceNeedsLibraryUpdate(path,data.materials,grade)&&<Notice><strong>{uiText('Some assigned materials changed.')}</strong><p>{uiText('Refresh those activities to use current versions. Unassigned materials stay in the library and recorded results stay in the student record.')}</p><Button variant="secondary" onClick={()=>editPath(previous=>refreshSequenceMaterials(previous,data.materials,grade))}>{uiText('Refresh assigned activities')}</Button></Notice>}
      <Notice>Editing preserves recorded quiz attempts. Completed credit is retained for unchanged material versions and game modes. Updated materials require a new check. Every level needs a lesson, game, story and quiz.</Notice>
      {!path.stages.length&&<Notice error>Add available lessons, games, English stories and quizzes for this grade before preparing its adventure.</Notice>}
      {unassigned.length>0&&<details className="panel adventure-edit-level" open={focusedMaterial&&!focusedStage||undefined}>
        <summary><strong>{uiText('Optional grade materials')} ({unassigned.length})</strong></summary>
        {destination&&<Select label="Add new materials to" value={destination} onChange={event=>setTargetMission(event.target.value)} values={missionOptions}/>}
        {unassigned.map(material=><div className="adventure-edit-step" key={material.id}>
          <span>{uiText(material.kind)} · {material.title}</span>
          <Button variant="secondary" disabled={!destination} onClick={()=>editPath(previous=>({...previous,
            stages:previous.stages.map(stage=>stage.id===destination?
              {...stage,steps:[...stage.steps,...materialMissionSteps(material)]}:stage)
          }))}>{uiText('Add to selected mission')}</Button>
        </div>)}
      </details>}
      {difficultyBands.map(band=>{
        const stages=path.stages.filter(stage=>stage.difficulty===band);
        if(!stages.length)return null;
        return <section className="adventure-difficulty-group" key={band} aria-label={uiText(band)}>
          <h3>{uiText(band)} <small>({stages.length})</small></h3>
          {stages.map(stage=>{
            const i=path.stages.indexOf(stage);
            return <details className="panel adventure-edit-level" key={stage.id}>
              <summary><strong>Level {i+1} · {stage.title}</strong> <small>{stage.steps.length} {uiText('tasks')}</small></summary>
              {stage.subtitle&&<p>{stage.subtitle}</p>}
              <Field label={`Level ${i+1} title`} value={stage.title} maxLength={70} onChange={event=>changeStage(stage.id,'title',event.target.value)}/>
              <Field label={`Level ${i+1} subtitle`} value={stage.subtitle||''} maxLength={70} onChange={event=>changeStage(stage.id,'subtitle',event.target.value)}/>
              <Select label={`Difficulty for mission ${i+1}`} value={stage.difficulty} onChange={event=>{
                const difficulty=event.target.value;
                editPath(previous=>({...previous,stages:previous.stages.map(item=>item.id===stage.id?
                  {...item,difficulty}:item).sort((a,b)=>difficultyBands.indexOf(a.difficulty)-difficultyBands.indexOf(b.difficulty))}));
              }} values={difficultyBands}/>
              {!stage.steps.length&&<Button variant="ghost" onClick={()=>editPath(previous=>({...previous,
                stages:previous.stages.filter(item=>item.id!==stage.id)
              }))}>{uiText('Remove empty draft mission')}</Button>}
              <ol>{stage.steps.map((step,j)=><li key={step.id} className="adventure-edit-step">
                <span><small>{j+1}. {uiText(step.kind)}{step.mode?` · ${step.mode}`:''}</small><strong>{step.title}</strong></span>
                <div className="actions">
                  <Button variant="ghost" disabled={j===0} aria-label={`Move ${step.title} earlier`} onClick={()=>move(i,j,i,-1)}>↑</Button>
                  <Button variant="ghost" disabled={j===stage.steps.length-1} aria-label={`Move ${step.title} later`} onClick={()=>move(i,j,i,1)}>↓</Button>
                  <Select label={`Level for ${step.title}${step.mode?` ${step.mode}`:''}`} value={i}
                    onChange={event=>move(i,j,Number(event.target.value),0)} values={path.stages.map((_,index)=>[index,`Level ${index+1}`])}/>
                </div>
              </li>)}</ol>
            </details>;
          })}
        </section>;
      })}
      {dirty&&incomplete.length>0&&<Notice><ul>{incomplete.map(({index,missing,needsTitle})=><li key={index}>
        {uiText('Level {0} still needs {1}.',[index+1,[...(needsTitle?[uiText('a title')]:[]),...missing.map(kind=>uiText(kind))].join(', ')])}
      </li>)}</ul></Notice>}
      <div className="actions">
        <Button disabled={action.busy||!dirty||!path.stages.length||!!incomplete.length}
          onClick={()=>action.run(async()=>{
            const result=await repository.rpc('save_adventure',{p_grade:grade,p_revision:path.revision,p_stages:path.stages});
            setDefinition({grade,path:normalizeMissionBands(result)});setDirty(false);
            await progress.refresh();
            setSaved(uiText('Adventure sequence saved. Students will be asked to reopen an outdated activity.'));
          })}>{uiText('Save level sequence')}</Button>
        <Button variant="secondary" disabled={action.busy} onClick={load}>{uiText('Discard unsaved edits / Reload')}</Button>
      </div>
    </fieldset>}
    {view==='progress'&&<TeacherMissionMonitor grade={grade}/>}
    {view==='rewards'&&<TeacherClassRewards grade={grade}/>}
  </div>;
}

