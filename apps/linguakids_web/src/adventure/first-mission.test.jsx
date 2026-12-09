import {beforeEach,expect,it} from 'vitest';
import {createPreviewRepository} from '../preview';

beforeEach(()=>{localStorage.clear();sessionStorage.clear();});

it.each([1,6])('saves the first Grade %i mission from tutorial through one badge and the educator record', async grade=>{
  const repo=createPreviewRepository();
  await repo.enterPreview('educator');
  const id=await repo.rpc('save_child_profile',{p_data:{nickname:'Test learner',grade_level:grade,active:true,preferences:{}}});
  const {token}=await repo.rpc('open_child_session',{p_child_id:id});
  const state=()=>repo.studentRpc('student_adventure_state',{},token);
  const complete=(step,revision,answers,submission)=>repo.studentRpc('student_adventure_complete',{
    p_step_id:step.id,p_revision:revision,p_answers:answers,p_submission_id:submission,
  },token);
  expect((await state()).adventure.tutorial_status).toBe('required');
  await repo.studentRpc('student_complete_tutorial',{},token);
  const initial=await state();
  const stage=initial.adventure.stages[0];
  const revision=initial.adventure.revision;
  for(const [i,step] of stage.steps.entries()){
    const current=await state();
    expect(current.adventure.current_step_id).toBe(step.id);
    expect(current.adventure.stages[0].completed).toBe(i);
    expect(current.rewards.earned_count).toBe(0);
    const material=current.materials.find(m=>m.id===step.material_id);
    let answers={};
    if(step.kind==='story'){
      await expect(complete(step,revision,{},'unread')).rejects.toThrow(/every story page/);
    }
    if(material.body.pages) answers._visited_pages=material.body.pages.map((_,index)=>index);
    if(step.kind==='game') answers=Object.fromEntries(material.body.pairs.map(pair=>[pair.en,pair.fil]));
    if(step.kind==='quiz'){
      const qs=material.body.questions;
      const wrong=q=>q.options.find(option=>option.id!==q.correct_option_id).id;
      const attempt=n=>Object.fromEntries(qs.map((q,index)=>[q.id,index<n?q.correct_option_id:wrong(q)]));
      expect(qs.length).toBe(5);
      expect((await complete(step,revision,attempt(3),'retry')).adventure_passed).toBe(false);
      expect((await state()).rewards.earned_count).toBe(0);
      answers=attempt(4);
    }
    const receipt=await complete(step,revision,answers,step.id);
    expect(receipt.adventure_passed).toBe(true);
    if(step.kind==='quiz'){
      expect(receipt.question_responses).toEqual(material.body.questions.map((question,index)=>({
        question_id:question.id,correct:index<4,
      })));
    }
    expect((await complete(step,revision,answers,step.id)).id).toBe(receipt.id);
  }
  const done=await state();
  expect(done.adventure.stages[1].status).toBe('active');
  expect(done.rewards.earned_count).toBe(1);
  expect(done.rewards.rank).toBe(1);
  const records=await repo.rpc('educator_adventure_progress',{p_grade:grade});
  const learner=records.find(row=>row.child_id===id);
  expect(learner.quiz_attempts.map(a=>a.correct_count)).toEqual([3,4]);
  expect(learner.rewards.mission_badges).toEqual(done.rewards.mission_badges);
  const reopened=createPreviewRepository();
  expect((await reopened.studentRpc('student_mission_rewards',{},token)).mission_badges).toEqual(done.rewards.mission_badges);
});
