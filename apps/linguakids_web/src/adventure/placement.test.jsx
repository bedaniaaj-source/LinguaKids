import {beforeEach,expect,it,vi} from 'vitest';
import {fireEvent,render,screen,waitFor} from '@testing-library/react';
import {TeacherEnglishAssessment} from './TeacherEnglishAssessment';
import {normalizeMissionBands,addMission} from './mission-difficulty';
import {learnerProgress} from './teacher-progress';
const fixture=vi.hoisted(()=>({repository:{rpc:vi.fn()},data:{records:[]},refresh:vi.fn()}));
vi.mock('../context',()=>({useApp:()=>fixture}));
const child={id:'synthetic-child',grade_level:1};
beforeEach(()=>{vi.clearAllMocks();fixture.data.records=[];fixture.repository.rpc.mockResolvedValue('assessment-1');});

it('keeps English assessment history separate from placement and Mother Tongue',()=>{
  fixture.data.records=[{kind:'reading_assessment',data:{child_id:child.id,language:'fil'}}];
  render(<TeacherEnglishAssessment child={child}/>);
  expect(screen.getByText('No English assessment recorded yet.')).toBeTruthy();
  expect(screen.getByText('Record English reading observations here. Each new learner begins with the tutorial.')).toBeTruthy();
  expect(screen.queryByRole('button',{name:'Confirm starting mission'})).toBeNull();
  expect(fixture.repository.rpc).not.toHaveBeenCalled();
});

it('records teacher English evidence without requesting a starting mission',async()=>{
  render(<TeacherEnglishAssessment child={child}/>);
  fireEvent.click(screen.getByRole('button',{name:'Record English assessment'}));
  fireEvent.change(screen.getByLabelText('English assessment source'),{target:{value:'Teacher assessment form'}});
  fireEvent.change(screen.getByLabelText('Assessment date'),{target:{value:'2026-01-01'}});
  fireEvent.change(screen.getByLabelText('Source reading category'),{target:{value:'Developing Reader'}});
  fireEvent.submit(screen.getByRole('button',{name:'Save English assessment'}).closest('form'));
  await waitFor(()=>expect(fixture.repository.rpc).toHaveBeenCalledWith('save_english_assessment',{
    p_child_id:child.id,p_data:expect.objectContaining({language:'en',source_title:'Teacher assessment form',reading_profile:'Developing Reader'}),
  }));
  expect(await screen.findByText('English assessment saved in the learner record.')).toBeTruthy();
  expect(fixture.repository.rpc).toHaveBeenCalledTimes(1);
});

it('labels tutorial readiness without counting it in academic progress',()=>{
  const learner={adventure:{tutorial_status:'required',current_step_id:'lesson',stages:[{id:'first',status:'active',steps:[{id:'lesson',status:'current'}]}]}};
  expect(learnerProgress(learner)).toMatchObject({state:'not-started',label:'Tutorial to do',completed:0,total:1,current:null});
  learner.adventure.tutorial_status='complete';
  expect(learnerProgress(learner)).toMatchObject({state:'not-started',label:'Ready to start',completed:0,total:1,current:{id:'lesson'}});
});
it('normalizes legacy groups and inserts an empty draft without changing existing mission IDs',()=>{
 const normalized=normalizeMissionBands({revision:1,stages:Array.from({length:5},(_,i)=>({id:`old-${i}`,steps:[]}))});
 expect(normalized.stages.map(s=>s.difficulty)).toEqual(['beginner','beginner','intermediate','intermediate','advanced']);
 const updated=addMission(normalized,'intermediate');expect(updated.stages).toHaveLength(6);expect(updated.stages[4].difficulty).toBe('intermediate');
 expect(updated.stages.filter(s=>s.id.startsWith('old-')).map(s=>s.id)).toEqual(['old-0','old-1','old-2','old-3','old-4']);
});
it('excludes earlier unassigned work from completion totals without giving it credit',()=>{
 const summary=learnerProgress({adventure:{current_step_id:null,stages:[{id:'early',status:'not-assigned',steps:[{id:'old',status:'not-assigned'}]},{id:'assigned',status:'completed',steps:[{id:'new',status:'completed'}]}]}});
 expect(summary).toMatchObject({state:'completed',completed:1,total:1,percent:100});
});
