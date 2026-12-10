import {afterEach,beforeAll,beforeEach,expect,it,vi} from 'vitest';
import {act,fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {MemoryRouter} from 'react-router-dom';
import {StudentAdventure} from './StudentAdventure';
const fixture=vi.hoisted(()=>({locked:true,childSession:vi.fn(),repository:{studentRpc:vi.fn()},child:null}));
const showActivitySuccess=vi.hoisted(()=>vi.fn());
beforeAll(()=>{if(!HTMLDialogElement.prototype.showModal)HTMLDialogElement.prototype.showModal=function(){this.open=true;};if(!HTMLDialogElement.prototype.close)HTMLDialogElement.prototype.close=function(){this.open=false;};});
vi.mock('../context',()=>({useApp:()=>fixture}));
vi.mock('../speech',()=>({stopSpeech:vi.fn()}));
vi.mock('./student-alerts',()=>({DailyPracticeReminder:()=>null,showActivitySuccess}));
vi.mock('./AdventureMap',()=>({AdventureMap:({rewards,onStart,adventure,error,onOfflineLibrary,onJourney})=><div><span>Loaded badges: {rewards?.earned_count||0}</span>{error&&<p>{error}</p>}<button onClick={()=>onStart(adventure.stages[0].steps[0])}>Open fixture quiz</button><button onClick={onOfflineLibrary}>Offline Library</button><button onClick={onJourney}>Learning Journey</button></div>}));
const badge={id:'mission-one',grade_level:1,title:'Verified first mission',difficulty:'beginner',awarded_at:'2026-11-01T00:00:00Z',verification:'verified'};
function state(count=0){return {materials:[{id:'quiz',version:1,kind:'quiz'}],adventure:{revision:1,current_step_id:'quiz-step',stages:[{id:'mission-one',steps:[{id:'quiz-step',material_id:'quiz',material_version:1,kind:'quiz',status:'current'}]}]},rewards:{earned_count:count,mission_badges:count?[badge]:[]}};}
function Reader({onComplete,onClose}){return <button onClick={async()=>{await onComplete({},'fixture-submission');onClose();}}>Finish fixture quiz</button>;}
const content=()=> <MemoryRouter><StudentAdventure Reader={Reader}/></MemoryRouter>;
beforeEach(()=>{vi.clearAllMocks();fixture.child={token:'old-token',child:{id:'old-child',nickname:'Fixture',grade_level:1,preferences:{}}};});
afterEach(()=>{vi.restoreAllMocks();localStorage.clear();});
it.each([true,false])('syncs the same offline submission once for the same pupil (reopened=%s)',async(reopened)=>{
 let online=true;
 vi.spyOn(window.navigator,'onLine','get').mockImplementation(()=>online);
 fixture.repository.studentRpc.mockImplementation(async name=>{
  if(name==='student_adventure_complete')return {adventure:state().adventure,correct_count:4,total_count:5};
  return state();
 });
 const receipt=vi.fn();
 function OfflineReader({onComplete}){
  return <button onClick={()=>void onComplete({q1:'a'},'00000000-0000-4000-8000-000000000001').then(receipt,receipt)}>Save offline quiz</button>;
 }
 const attempts=()=>fixture.repository.studentRpc.mock.calls.filter(([name])=>name==='student_adventure_complete');
 const open=()=>render(<MemoryRouter><StudentAdventure Reader={OfflineReader}/></MemoryRouter>);
 const first=open();
 fireEvent.click(await screen.findByRole('button',{name:'Open fixture quiz'}));
 online=false;
 fireEvent(window,new Event('offline'));
 fireEvent.click(await screen.findByRole('button',{name:'Save offline quiz'}));
 await waitFor(()=>expect(receipt).toHaveBeenCalledWith({queued:true,syncOnReconnect:true}));
 expect(attempts()).toHaveLength(0);
 const learner=fixture.child;
 online=true;
 if(reopened){
  first.unmount();
  fixture.child={...learner,token:'other-token',child:{...learner.child,id:'other-child'}};
  const other=open();
  await screen.findByText('Loaded badges: 0');
  expect(attempts()).toHaveLength(0);
  other.unmount();
  fixture.child={...learner,token:'renewed-token'};
  open();
 }else{
  fireEvent(window,new Event('online'));
 }
 await waitFor(()=>expect(attempts()).toEqual([['student_adventure_complete',{
  p_step_id:'quiz-step',p_revision:1,p_submission_id:'00000000-0000-4000-8000-000000000001',p_answers:{q1:'a'},
 },fixture.child.token]]));
 fireEvent(window,new Event('online'));
 if(reopened)await screen.findByText('Loaded badges: 0');
 else await screen.findByText('Online · tala sa paaralan');
 expect(attempts()).toHaveLength(1);
});
it('celebrates only a newly saved badge and does not repeat it on a reload',async()=>{
 let completed=false;fixture.repository.studentRpc.mockImplementation(async name=>{if(name==='student_adventure_complete'){completed=true;return {adventure:state(1).adventure};}return state(completed?1:0);});
 render(content());await screen.findByText('Loaded badges: 0');fireEvent.click(screen.getByRole('button',{name:'Open fixture quiz'}));fireEvent.click(await screen.findByRole('button',{name:'Finish fixture quiz'}));
 expect(await screen.findByRole('heading',{name:'Binabati ka namin!'})).toBeTruthy();
 fireEvent.click(screen.getByRole('button',{name:'Magpatuloy sa mapa'}));
 await waitFor(()=>expect(screen.queryByRole('heading',{name:'Binabati ka namin!'})).toBeNull());
 expect(screen.getByText('Loaded badges: 1')).toBeTruthy();
});
it('does not announce historical badges as newly earned on first load',async()=>{
 fixture.repository.studentRpc.mockResolvedValue(state(1));render(content());
 await screen.findByText('Loaded badges: 1');expect(screen.queryByRole('heading',{name:'Binabati ka namin!'})).toBeNull();
});
it('opens the offline library within student mode at the learner’s grade',async()=>{
 fixture.child.child.grade_level=4;
 fixture.repository.studentRpc.mockResolvedValue(state());
 const fetchLibrary=vi.spyOn(window,'fetch').mockResolvedValue({ok:true,json:async()=>({materials:[],dictionary:[]})});
 render(content());
 fireEvent.click(await screen.findByRole('button',{name:'Offline Library'}));
 const library=screen.getByRole('dialog',{name:'Aklatang offline'});
 expect(within(library).getByRole('combobox',{name:'Baitang'}).value).toBe('4');
 expect(within(library).queryByRole('link',{name:'Open online learning'})).toBeNull();
 await waitFor(()=>expect(fetchLibrary).toHaveBeenCalledWith('/offline-library.json',expect.any(Object)));
 fireEvent.click(within(library).getByRole('button',{name:'Isara'}));
 expect(screen.queryByRole('dialog')).toBeNull();
});
it('shows a saved quiz score in the student journey and resumes the current task',async()=>{
 const current=state();
 const stage=current.adventure.stages[0];
 stage.title='Practice words';
 stage.status='active';
 stage.completed=0;
 stage.total=1;
 stage.steps[0].title='Word quiz';
 stage.steps[0].score={correct:0,total:5};
 fixture.repository.studentRpc.mockResolvedValue(current);
 render(content());
 fireEvent.click(await screen.findByRole('button',{name:'Learning Journey'}));
 const journey=screen.getByRole('dialog',{name:'Aking Paglalakbay'});
 expect(within(journey).getByText('Iskor sa pagsusulit 0/5 · 0%')).toBeTruthy();
 expect(within(journey).getByText('Practice words')).toBeTruthy();
 fireEvent.click(within(journey).getByRole('button',{name:'Ituloy ang misyon'}));
 await screen.findByRole('button',{name:'Finish fixture quiz'});
 expect(screen.queryByRole('dialog',{name:'Aking Paglalakbay'})).toBeNull();
});
it.each([
 ['a saved activity',{adventure_passed:true},false,true],
 ['an offline quiz awaiting scoring',{assessment_type:'pending_online_scoring'},false,false],
 ['a quiz that needs another try',{adventure_passed:false},false,false],
 ['a completed mission waiting for its badge',{adventure_passed:true},true,false],
])('shows the right celebration for %s',async(_description,receipt,completed,toast)=>{
 const initial=state();
 const adventure=state().adventure;
 if(completed)adventure.stages[0].status='completed';
 let submitted=false;
 const closed=vi.fn();
 fixture.repository.studentRpc.mockImplementation(async name=>{
  if(name==='student_translation_daily')return {day:'2026-12-01',completed:10};
  if(name==='student_adventure_complete'){
   submitted=true;
   return {...receipt,adventure,correct_count:5,total_count:5};
  }
  return submitted?{...initial,adventure}:initial;
 });
 function CompletionReader({onComplete}){
  return <button onClick={async()=>{await onComplete({},'fixture-saved-check');closed();}}>Submit fixture activity</button>;
 }
 render(<MemoryRouter><StudentAdventure Reader={CompletionReader}/></MemoryRouter>);
 fireEvent.click(await screen.findByRole('button',{name:'Open fixture quiz'}));
 fireEvent.click(await screen.findByRole('button',{name:'Submit fixture activity'}));
 await waitFor(()=>expect(closed).toHaveBeenCalledOnce());
 expect(showActivitySuccess).toHaveBeenCalledTimes(toast?1:0);
 expect(Boolean(screen.queryByRole('heading',{name:'Binabati ka namin!'}))).toBe(completed);
});
it('reloads a revised mission after a local conflict and reopens it with the new revision',async()=>{
 let revision=1;
 fixture.repository.studentRpc.mockImplementation(async (name,p)=>{
  if(name==='student_adventure_complete'){
   if(p.p_revision===1){
    revision=2;
    throw Object.assign(new Error('Your teacher updated the adventure. Reopen the map.'),{status:409});
   }
   return {adventure:current().adventure};
  }
  return current();
 });
 function current(){
  const result=state();
  result.adventure.revision=revision;
  return result;
 }
 function ConflictReader({onComplete}){
  return <button onClick={()=>void onComplete({},'synthetic-conflict').catch(()=>{})}>Save fixture quiz</button>;
 }
 render(<MemoryRouter><StudentAdventure Reader={ConflictReader}/></MemoryRouter>);
 fireEvent.click(await screen.findByRole('button',{name:'Open fixture quiz'}));
 fireEvent.click(await screen.findByRole('button',{name:'Save fixture quiz'}));
 await screen.findByRole('button',{name:'Open fixture quiz'});
 fireEvent.click(screen.getByRole('button',{name:'Open fixture quiz'}));
 fireEvent.click(await screen.findByRole('button',{name:'Save fixture quiz'}));
 await waitFor(()=>{
  const revisions=fixture.repository.studentRpc.mock.calls.filter(([name])=>name==='student_adventure_complete').map(([,p])=>p.p_revision);
  expect(revisions).toEqual([1,2]);
 });
});
it('ignores a late response from a previous child session',async()=>{
 let finishOld;fixture.repository.studentRpc.mockImplementation((name,args,token)=>token==='old-token'?new Promise(resolve=>{finishOld=resolve;}):Promise.resolve(state(0)));
 const view=render(content());
 fixture.child={token:'new-token',child:{id:'new-child',nickname:'New fixture',grade_level:1,preferences:{}}};view.rerender(content());
 await screen.findByText('Loaded badges: 0');
 await act(async()=>{finishOld(state(1));});
 expect(screen.getByText('Loaded badges: 0')).toBeTruthy();expect(screen.queryByText('Verified first mission')).toBeNull();
});
