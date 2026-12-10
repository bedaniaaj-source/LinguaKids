import {StudentLanguageProvider,useStudentLanguage} from './student-language';
import {useCallback,useEffect,useRef,useState} from 'react';
import {useNavigate,useSearchParams} from 'react-router-dom';
import {useApp} from '../context';
import {Translator} from '../tools';
import {DailyTranslationMedals,TranslationPractice,useDailyPractice} from '../translation-practice';
import {PHOTO_ACCEPT,StudentPhotoTool} from '../object-translator';
import {AdventureMap} from './AdventureMap';
import {Button,Loading,Notice,Modal,useAction} from '../ui';
import {MissionCelebration} from './StudentRewards';
import {MissionWorkspace} from './MissionWorkspace';
import {errorText} from '../domain';
import {uiText} from '../i18n';
import {stopSpeech} from '../speech';
import {AdventureTutorial} from './AdventureTutorial';
import {DailyPracticeReminder,showActivitySuccess} from './student-alerts';
import {FamilyProgress} from './FamilyProgress';
import {DictionaryLookup} from '../dictionary-lookup';
import {OfflineLibrary} from '../offline-library';
import {StudentJourney} from './StudentJourney';
import {ProfilePhotoEditor} from '../profile-photo';
import {clearMissionDraft} from './mission-draft';
import {readPendingMission,removePendingMission,savePendingMission} from './mission-outbox';
import '../offline-library.css';

export function StudentAdventure({Reader}){
  const {child}=useApp();
  return <StudentLanguageProvider key={child?.child?.id} learnerId={child?.child?.id} family={child?.family}><AdventureContent Reader={Reader}/></StudentLanguageProvider>;
}
function AdventureContent({Reader}){
  const {language}=useStudentLanguage();
  const {repository,child,locked,childSession,endFamilyLearning,renewFamilyLearning}=useApp();
  const navigate=useNavigate();
  const [params,setParams]=useSearchParams();
  const [state,setState]=useState(null),[error,setError]=useState(''),[loading,setLoading]=useState(false);
  const [tool,setTool]=useState(null);
  const photoUpload=useRef(null);
  const practiceLaunch = useRef(new URLSearchParams(window.location.search).get('open') === 'practice');
  const [showTutorial,setShowTutorial]=useState(false);
  const [selected,setSelected]=useState(null),[round,setRound]=useState(0);
  const [earned,setEarned]=useState([]),seenAwards=useRef(null),scope=useRef(child?.token),request=useRef(0);
  const [rewardResult,setRewardResult]=useState(null);
  const outboxKey=child?.child?.id&&!repository.collection&&!repository.preview
    ? JSON.stringify([child.child.id,Boolean(child.family)]) : null;
  const [pendingKey,setPendingKey]=useState(()=>readPendingMission(outboxKey)?outboxKey:null);
  const syncing=useRef(new Set());
  const activeOutbox=useRef(null);
  const logout = useAction();
  const renew = useRef(renewFamilyLearning);
  renew.current = renewFamilyLearning;
  const {progress:dailyProgress,refresh:refreshDaily}=useDailyPractice(repository,locked&&state?child?.token:null);
  const reducedMotion=child?.child.preferences?.reduced_motion===true;
  scope.current=child?.token;
  const [online,setOnline]=useState(navigator.onLine!==false);
  useEffect(()=>{
    const update=()=>setOnline(navigator.onLine!==false);
    window.addEventListener('online',update);window.addEventListener('offline',update);
    return()=>{window.removeEventListener('online',update);window.removeEventListener('offline',update);};
  },[]);
  useEffect(()=>{
    const old={muted:document.documentElement.dataset.muted,motion:document.documentElement.dataset.reducedMotion};
    document.documentElement.dataset.muted=String(child?.child.preferences?.sound===false);
    document.documentElement.dataset.reducedMotion=String(child?.child.preferences?.reduced_motion===true);
    return()=>{document.documentElement.dataset.muted=old.muted||'false';document.documentElement.dataset.reducedMotion=old.motion||'false';stopSpeech();};
  },[child?.token]);
  const requestStudent = useCallback(async (name, payload, token) => {
    try {
      return await repository.studentRpc(name, payload, token);
    } catch (error) {
      if (error?.code !== '42501' || !child?.family || scope.current !== token) throw error;
      const nextToken = await renew.current?.(token);
      if (!nextToken) throw error;
      return repository.studentRpc(name, payload, nextToken);
    }
  }, [repository, child?.family]);
  const load=useCallback(async()=>{
    if(!child?.token)return;
    const current=++request.current,token=child.token;
    setLoading(true);setError('');
    try{
      const result=await requestStudent('student_adventure_state',{},token);
      if(current!==request.current||scope.current!==token)return;
      if(child.family && result?.home_curriculum !== true)
        throw new Error(uiText('Home missions are unavailable right now. Try again shortly.'));
      if(!result?.adventure)throw new Error('The adventure is not prepared yet. Ask your teacher to reopen your learning profile.');
      const badges=result.rewards?.mission_badges||[],ids=new Set(badges.map(b=>`${b.grade_level}:${b.id}`));
      if(seenAwards.current){const added=badges.filter(b=>!seenAwards.current.has(`${b.grade_level}:${b.id}`));if(added.length)setEarned(added);}
      seenAwards.current=ids;setState(result);return result;
    }catch(e){if(current===request.current&&scope.current===token)setError(errorText(e));}
    finally{if(current===request.current&&scope.current===token)setLoading(false);}
  },[requestStudent,child?.token,child?.family]);
  const reload=useRef(load);
  reload.current=load;
  useEffect(()=>{
    activeOutbox.current=locked?outboxKey:null;
    return()=>{activeOutbox.current=null;};
  },[locked,outboxKey]);
  const syncPending=useCallback(async()=>{
    const token=child?.token;
    if(!locked||!token||!outboxKey||!navigator.onLine||syncing.current.has(outboxKey))return;
    const entry=readPendingMission(outboxKey);
    if(!entry)return;
    syncing.current.add(outboxKey);
    try{
      await requestStudent('student_adventure_complete',entry.payload,token);
      removePendingMission(outboxKey,entry.payload.p_submission_id);
      clearMissionDraft(entry.draftKey);
      if(activeOutbox.current===outboxKey){setPendingKey(null);await reload.current();}
    }catch(e){
      if(e?.status===400||e?.status===409){
        // The server rejected these answers or their activity revision. Keep the reader draft.
        removePendingMission(outboxKey,entry.payload.p_submission_id);
        if(activeOutbox.current===outboxKey){
          setPendingKey(null);await reload.current();
          if(activeOutbox.current===outboxKey)setError(errorText(e));
        }
      }else if(activeOutbox.current===outboxKey){
        setError(language==='fil'?'Naka-save ang sagot sa device. Subukang i-sync muli.':'Your answers are saved on this device. Try syncing again.');
      }
    }finally{syncing.current.delete(outboxKey);}
  },[child?.token,language,locked,outboxKey,requestStudent]);
  useEffect(()=>{
    setPendingKey(readPendingMission(outboxKey)?outboxKey:null);
    if(online)void syncPending();
  },[online,outboxKey,syncPending]);
  useEffect(()=>{
    setState(null);setSelected(null);setShowTutorial(false);setTool(null);setEarned([]);setRewardResult(null);seenAwards.current=null;
    if(!child||!locked){
      // Student state can clear before HashRouter finishes the logout navigation.
      if (/^#\/student\/?(?:\?|$)/i.test(window.location.hash)) {
        navigate(locked ? '/adult-unlock' : '/login',{replace:true});
      }
      return;
    }
  },[child?.child?.id,locked,navigate]);
  useEffect(()=>{
    scope.current=child?.token;
    if(locked && child?.token)void load();
    return()=>{request.current++;scope.current=null;};
  },[child?.token,locked,load]);
  function clearLink(){
    if(child?.initial_activity_id){const {initial_activity_id,...session}=child;childSession(session);}
    if(params.has('activity')||params.has('quiz')){const next=new URLSearchParams(params);next.delete('activity');next.delete('quiz');setParams(next,{replace:true});}
  }
  useEffect(()=>{
    const id=params.get('activity')||params.get('quiz')||child?.initial_activity_id;
    if(!state||!id)return;
    const step=state.adventure.stages.flatMap(s=>s.steps).find(s=>s.id===state.adventure.current_step_id);
    if(step?.material_id===id)start(step);
    else setError('This activity comes later. Finish your current adventure step first.');
    clearLink();
  },[state?.child?.id,params,child?.initial_activity_id]);
  function openStep(step,mission,replay=false){
    if(replay&&state.adventure.replay_completed===false)return;
    const material=state.materials.find(m=>m.id===step.material_id&&m.version===step.material_version);
    if(!material){setError('This material changed. Ask your teacher to update the learning adventure.');return;}
    setError('');setRewardResult(null);setSelected({step,material,missionId:mission.id,revision:state.adventure.revision,replay});setRound(0);
  }
  function start(step){
    if(state.adventure.tutorial_status==='required'){setShowTutorial(true);return;}
    if(step.id!==state.adventure.current_step_id){setError('Finish the current adventure step first.');return;}
    if(readPendingMission(outboxKey)){setError(language==='fil'?'Naka-save ang sagot sa device. Kumonekta sa internet para magpatuloy.':'Your answers are saved on this device. Connect to sync them before continuing.');return;}
    if(step.status==='pending_online_scoring'){setError('Your answers are saved. Wait for the verified online score before continuing.');return;}
    const mission=state.adventure.stages.find(stage=>stage.steps.some(item=>item.id===step.id));
    if(mission)openStep(step,mission);
  }
  async function refreshActivity(){
    const refreshed=await load();
    if(refreshed&&selected&&refreshed.adventure.revision!==selected.revision){
      setSelected(current=>current===selected?null:current);
      setError(uiText('Your teacher updated the adventure. Open the current activity from the refreshed map.'));
    }
  }
  async function finish(answers,submissionId){
    const token=child.token;
    const payload={p_step_id:selected.step.id,p_revision:selected.revision,p_submission_id:submissionId,p_answers:answers};
    if(readPendingMission(outboxKey))throw new Error('Sync your saved answers before submitting another activity.');
    if(outboxKey&&navigator.onLine===false){
      try{
        if(!savePendingMission(outboxKey,{payload,draftKey:missionDraftKey}))throw new Error('Another activity is waiting to sync.');
      }catch{
        throw new Error(language==='fil'?'Hindi na-save ang sagot sa device. Kumonekta sa internet at subukang muli.':'Your answers could not be saved on this device. Reconnect and try again.');
      }
      setPendingKey(outboxKey);
      return {queued:true,syncOnReconnect:true};
    }
    let value;
    try{
      value=await requestStudent('student_adventure_complete',payload,token);
    }catch(e){
      if(e?.status===409&&scope.current===token)await refreshActivity();
      throw e;
    }
    if(scope.current!==token)return value;
    const saved=value.adventure_passed===true&&!value.queued&&value.assessment_type!=='pending_online_scoring';
    const missionComplete=saved&&value.adventure?.stages?.find(stage=>stage.id===selected.missionId)?.status==='completed'
      &&state.adventure.stages.find(stage=>stage.id===selected.missionId)?.status!=='completed';
    setState(current=>({...current,adventure:value.adventure||current.adventure}));
    const refreshed=await load();
    if(scope.current!==token)return value;
    setRewardResult({missionId:selected.missionId,stars:value.stars,
      quizScore:selected.step.kind==='quiz'?{correct:value.correct_count,total:value.total_count}:null,missionComplete});
    const earnedMission=refreshed?.rewards?.mission_badges?.some(badge=>badge.id===selected.missionId)
      &&!state.rewards?.mission_badges?.some(badge=>badge.id===selected.missionId);
    if(saved&&!missionComplete&&!earnedMission)showActivitySuccess({language,reducedMotion});
    return value;
  }
  async function finishTutorial(){
    const token=child.token;
    if(state.adventure.tutorial_status!=='complete'){
      if(!repository.collection&&navigator.onLine===false)throw new Error('Reconnect to save the tutorial and open your next mission.');
      const adventure=await requestStudent('student_complete_tutorial',{},token);
      if(scope.current!==token)return;
      setState(current=>({...current,adventure}));
      if(adventure.tutorial_status==='complete')showActivitySuccess({language,reducedMotion});
    }
    setShowTutorial(false);
  }
  const leaveLearning=()=>{
    stopSpeech();
    if(child?.family){
      void logout.run(async () => {
        await endFamilyLearning();
        navigate('/login?mode=family',{replace:true});
      });
    }else navigate('/adult-unlock');
  };
  const libraryTitle=language==='en'?'Offline Library':'Aklatang offline';
  const openLibrary=()=>setTool({kind:'library'});
  useEffect(()=>{
    if (!locked || !state || !practiceLaunch.current) return;
    practiceLaunch.current = false;
    const url = new URL(window.location.href);
    url.searchParams.delete("open");
    window.history.replaceState(window.history.state, "", url);
    setTool(online || repository.collection ? {kind:'practice'} : {kind:'library',practice:true});
  },[locked,state,online,repository.collection]);
  const libraryDialog=locked&&child&&tool?.kind==='library'&&<Modal title={libraryTitle} onClose={()=>setTool(null)} wide className="offline-library-dialog">
    <OfflineLibrary Reader={Reader} embedded initialGrade={child.child?.grade_level} openPractice={tool.practice}/>
  </Modal>;
  function refreshMap(){return readPendingMission(outboxKey)?syncPending():load();}
  if(!child||!state)return <main className="startup-error"><Loading text="Opening your adventure…"/>{error&&<><Notice error>{error}</Notice><Button onClick={refreshMap} disabled={loading}>Try again</Button></>}{logout.error&&<Notice error>{logout.error}</Notice>}{locked&&child&&<Button variant="secondary" onClick={openLibrary}>{libraryTitle}</Button>}{libraryDialog}<Button variant="secondary" disabled={logout.busy} onClick={leaveLearning}>{child?.family ? language==="en" ? "Log out" : "Mag-log out" : "← Back to teacher"}</Button></main>;
  const pending=state.adventure.stages.some(s=>s.steps.some(step=>step.status==='pending_online_scoring'));
  const canReplay=state.adventure.replay_completed!==false;
  const connection=outboxKey&&pendingKey===outboxKey?'awaiting-sync':pending?'awaiting-scoring':repository.collection?'offline-collection':online?'online':'offline';
  const missionDraftKey=selected&&!selected.replay&&!repository.preview ? JSON.stringify([
    child.child.id, Boolean(child.family), selected.revision, selected.step.id, selected.material.version,
    selected.material.body?.quiz_application_revision ?? 0,
  ]) : undefined;
  const mission=selected&&state.adventure.stages.find(stage=>stage.id===selected.missionId);
  const nextInMission=selected?.replay
    ? mission?.steps.slice(mission.steps.findIndex(step=>step.id===selected.step.id)+1).find(step=>step.status==='completed')
    : mission?.steps.find(step=>step.id===state.adventure.current_step_id&&step.id!==selected.step.id&&step.status==='current');
  const lessonWords=['lesson','story'].includes(selected?.step.kind)
    ? mission?.steps.filter(step=>step.kind==='game'&&step.mode!=='word-builder').flatMap(step=>
      state.materials.find(material=>material.id===step.material_id&&material.version===step.material_version)?.body?.pairs||[])||[]
    : [];
  const celebratedMissionId=earned[0]?.id??(rewardResult?.missionComplete?rewardResult.missionId:null);
  const completedMission=state.adventure.stages.find(stage=>stage.id===celebratedMissionId);
  const unlockedMission=completedMission&&state.adventure.stages[state.adventure.stages.indexOf(completedMission)+1];
  const nextUnlocked=unlockedMission?.status==='active'&&unlockedMission.steps.find(step=>step.id===state.adventure.current_step_id&&step.status==='current');
  const receipt=rewardResult?.missionId===celebratedMissionId?rewardResult:null;
  const showCelebration=Boolean(celebratedMissionId&&(!selected||receipt)&&!showTutorial);
  function closeReader(){
    setSelected(null);clearLink();
    if(!selected?.replay&&navigator.onLine!==false)void load();
  }
  function clearCelebration(){setEarned([]);setRewardResult(null);}
  function returnToMap(){clearCelebration();closeReader();}
  function openTranslator(text='',source='en'){setTool({kind:'text',text,source});}
  function openPractice(){setTool(online||repository.collection?{kind:'practice'}:{kind:'library',practice:true});}
  function openDictionary(){setTool({kind:'dictionary'});}
  function closeTool(){
    stopSpeech();setTool(null);
    if(tool?.kind==='practice')void refreshDaily();
  }
  const toolTitle={
    text:language==='en'?'Translator':'Tagasalin',
    photo:language==='en'?'Camera & photos':'Camera at larawan',
    practice:language==='en'?'Practice translating':'Magsanay magsalin',
    dictionary:language==='en'?'English–Filipino dictionary':'Diksiyonaryong Ingles–Filipino',
    journey:language==='en'?'My Learning Journey':'Aking Paglalakbay',
    profile:language==='en'?'Learner profile':'Profile ng mag-aaral',
  };
  return <>
    <input ref={photoUpload} type="file" accept={PHOTO_ACCEPT} hidden onChange={event=>{
      const file=event.currentTarget.files?.[0];
      event.currentTarget.value='';
      if(file)setTool({kind:'photo',file});
    }}/>
    <DailyPracticeReminder learnerId={child.child.id} progress={dailyProgress}
      enabled={locked&&!mission&&!showTutorial&&!showCelebration&&!tool}
      language={language} reducedMotion={reducedMotion} onStart={openPractice}/>
    {libraryDialog}
    {tool&&tool.kind!=='library'&&<Modal key={tool.kind} title={toolTitle[tool.kind]} onClose={closeTool} wide
      className={tool.kind==='photo'?'student-camera-dialog':undefined}>
      {tool.kind==='text'&&<Translator student initialText={tool.text} initialSource={tool.source}/>}
      {tool.kind==='photo'&&<StudentPhotoTool language={language} grade={child.child.grade_level}
        repository={repository} studentToken={child.token} initialPhoto={tool.file} initialCamera={tool.camera}/>}
      {tool.kind==='practice'&&<TranslationPractice repository={repository} token={child.token} language={language} onBack={closeTool}/>}
      {tool.kind==='dictionary'&&<DictionaryLookup student onTranslate={openTranslator}/>}
      {tool.kind==='profile'&&<ProfilePhotoEditor scope="learner" profileId={child.child.id} fallback="🦉"/>}
      {tool.kind==='journey'&&<StudentJourney adventure={state.adventure} language={language}
        onContinue={step=>{closeTool();start(step);}} onTutorial={()=>{closeTool();setShowTutorial(true);}}/>}
    </Modal>}
    {!mission&&!showTutorial&&<AdventureMap onTranslate={()=>openTranslator()} onPhoto={()=>setTool({kind:'photo'})} onUploadPhoto={()=>photoUpload.current?.click()} onPractice={openPractice} onDictionary={openDictionary} onOfflineLibrary={openLibrary} onJourney={()=>setTool({kind:'journey'})}
      onProfilePhoto={child.child.is_demo ? undefined : ()=>setTool({kind:'profile'})}
      student={child.child} adventure={state.adventure} stars={state.stars||0} rewards={state.rewards} connection={connection}
      reducedMotion={reducedMotion} familyProgress={child.family ? <FamilyProgress adventure={state.adventure} daily={dailyProgress}/> : undefined}
      translationMedals={<DailyTranslationMedals progress={dailyProgress} language={language}/>}
      onStart={start} openActiveStep family={child.family} onTeacher={leaveLearning} onTutorial={()=>{setError('');setShowTutorial(true);}} onRefresh={refreshMap} busy={loading||logout.busy} error={logout.error||error}
      onReplay={canReplay?(step,stage)=>{if(step.status==='completed')openStep(step,stage,true);}:undefined}/>}
    {showTutorial&&<AdventureTutorial student={child.child} stars={state.stars||0} connection={connection} family={child.family}
      onTranslate={()=>openTranslator()} onComplete={finishTutorial} onClose={()=>setShowTutorial(false)}/>}
    {selected&&mission&&<MissionWorkspace family={child.family} onTranslate={()=>openTranslator()} onDictionary={openDictionary} student={child.child} mission={mission}
      missionNumber={state.adventure.stages.indexOf(mission)+(state.adventure.tutorial_status?2:1)}
      step={selected.step} stars={state.stars||0} connection={connection} replay={selected.replay} pairs={lessonWords} onBack={returnToMap}>
        {error&&<Notice error>{error}</Notice>}
        <Reader key={`${selected.step.id}:${round}:${selected.replay}`} material={selected.material} student guidedStep={selected.step}
          missionDraftKey={missionDraftKey}
          guidedMission={mission} homeLearning={child.family} distinctGameRounds={state.distinct_game_rounds === true}
          lessonWords={lessonWords} embedded expandedPractice replay={selected.replay}
          onNext={nextInMission?()=>selected.replay?openStep(nextInMission,mission,true):start(nextInMission):undefined}
          storyMaterials={state.materials}
          initialLanguage="en" initialGameMode={selected.step.mode||'matching'} onComplete={selected.replay?undefined:finish}
          onTranslateQuestion={openTranslator}
          onRetry={()=>setRound(value=>value+1)} onClose={closeReader}/>
      </MissionWorkspace>}
    {showCelebration&&<Modal title={language==='en'?'Congratulations!':'Binabati ka namin!'} onClose={returnToMap}>
      <MissionCelebration badges={earned} quizScore={receipt?.quizScore} starsEarned={receipt?.stars}
        nextMission={nextUnlocked?unlockedMission.title:null} connection={connection} reducedMotion={reducedMotion} language={language}
        onContinue={nextUnlocked?()=>{clearCelebration();start(nextUnlocked);}:returnToMap}
        onReplay={canReplay&&completedMission?.status==='completed'&&completedMission.steps.length?()=>{
          clearCelebration();openStep(completedMission.steps[0],completedMission,true);
        }:undefined}
        onMap={nextUnlocked?returnToMap:undefined}/>
    </Modal>}
  </>;
}
