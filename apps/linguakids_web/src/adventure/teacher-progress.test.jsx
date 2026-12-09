import {beforeEach,describe,expect,it,vi} from 'vitest';
import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import App from '../App';
import {createPreviewRepository} from '../preview';
import {gradebookMatrix,latestQuizAttempts,reportedMaterialVersion} from '../domain';
import {learnerProgress,quizDevelopment} from './teacher-progress';

const child={id:'test-learner',nickname:'Mia Test',grade_level:1,adult_id:'preview-educator',active:true,learning_level:'beginner',avatar_key:'owl'};
const quiz={id:'test-quiz',title:'Word check',kind:'quiz',grade_level:1,version:1,status:'published',body:{questions:[]}};
const attempt=(id,correct,date,version=1)=>({id,submission_id:id,child_id:child.id,material_id:quiz.id,material_title:quiz.title,material_version:version,grade_level:1,activity_kind:'quiz',correct_count:correct,total_count:5,completed_at:date,stars:0});
const history=[attempt('first',2,'2026-11-20'),attempt('best',4,'2026-11-21'),attempt('latest',3,'2026-11-22')];
function learner(status='current'){
  const steps=[{id:'lesson:1:read',material_id:'lesson',title:'Read the lesson',kind:'lesson',status:'completed'},
    {id:'test-quiz:1:read',material_id:quiz.id,material_version:1,title:quiz.title,kind:status==='needs_review'?'story':'quiz',status,score:status==='current'?{correct:3,total:5}:null,reading_checked:1,reading_total:2}];
  return {child_id:child.id,nickname:child.nickname,quiz_attempts:history,adventure:{revision:1,current_step_id:steps[1].id,stages:[{id:'stage-1',title:'First mission',status:'active',completed:1,total:2,steps}]}};
}
beforeEach(()=>{
  localStorage.clear();sessionStorage.clear();vi.restoreAllMocks();
  HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','');};
  HTMLDialogElement.prototype.close=function(){this.removeAttribute('open');};
});
async function mount(route='students',status='current'){
  const repository=createPreviewRepository();await repository.enterPreview('educator');
  const base=await repository.snapshot();let record=learner(status);
  repository.snapshot=vi.fn(async()=>({...base,children:[child],materials:[quiz],attempts:history,records:[]}));
  const original=repository.rpc.bind(repository);
  repository.rpc=vi.fn(async(name,args)=>{
    if(name==='educator_adventure_progress')return [structuredClone(record)];
    if(name==='educator_adventure')return {revision:1,stages:record.adventure.stages};
    return original(name,args);
  });
  window.history.replaceState(null,'',`/#/workspace/${route}`);
  render(<App repository={repository}/>);
  await waitFor(()=>expect(repository.rpc.mock.calls.some(([name])=>name==='educator_adventure_progress')).toBe(true));
  return {repository,change:next=>{record=next;}};
}

describe('teacher progress integrity',()=>{
  it('shows mission work and the latest graded mission quiz together with a direct student record link', async () => {
    const {change} = await mount('home');
    const record = learner();
    record.quiz_attempts = [
      ...history.map(result => ({...result, step_id: 'test-quiz:1:read', stage_id: 'stage-1'})),
      {...attempt('another-mission', 5, '2026-11-23'), step_id: 'different-step'},
      {...attempt('queued-quiz', null, '2026-11-24'), step_id: 'test-quiz:1:read', assessment_type: 'pending_online_scoring'},
      {...attempt('zero', 0, '2026-11-25'), step_id: 'test-quiz:1:read', stage_id: 'stage-1', quiz_application_revision: 1},
      {...attempt('different-version', 5, '2026-11-26', 2), step_id: 'test-quiz:1:read'},
    ];
    change(record);
    const results = screen.getByRole('region', {name: 'Mission results'});
    await within(results).findByText('1 of 2 tasks done');
    fireEvent.click(screen.getByRole('button', {name: 'Refresh mission progress'}));
    await within(results).findByText('0/5');
    expect(within(results).getByText('First mission · v1.1')).toBeTruthy();
    expect(within(results).getByText('1 of 2 tasks done')).toBeTruthy();
    expect(within(results).getByText('Needs another try')).toBeTruthy();
    fireEvent.click(within(results).getByRole('link', {name: /Mia Test/}));
    await screen.findByRole('dialog', {name: /Mia Test/});
    expect(screen.getByRole('link', {name: 'Open learner gradebook'})).toBeTruthy();
  });
  it('keeps latest, best, first, true zero and quiz versions separate',()=>{
    const values=[...history,attempt('zero',0,'2026-11-23'),attempt('new-version',5,'2026-11-24',2),{...attempt('pending',null,'2026-11-25'),assessment_type:'pending_online_scoring'}];
    const rows=quizDevelopment(values);
    expect(rows).toHaveLength(2);
    expect(rows[0].first.correct_count).toBe(2);
    expect(rows[0].latest.correct_count).toBe(0);
    expect(rows[0].best.correct_count).toBe(4);
    expect(rows[0].attempts).toBe(4);
    expect(latestQuizAttempts(values)).toHaveLength(2);
    const matrix=gradebookMatrix({materials:[{...quiz,version:2}],attempts:values},[child]);
    expect(matrix.rows[0].cells.map(cell=>cell.text).sort()).toEqual(['0/5','5/5']);
    expect(matrix.rows[0].cells.find(cell=>cell.text==='0/5').best.correct_count).toBe(rows[0].best.correct_count);
  });
  it('separates revised built-in question sets from legacy scores on the same material version',()=>{
    const old=attempt('original',2,'2026-11-20');
    const revised={...attempt('revised',4,'2026-12-01'),quiz_application_revision:1};
    const offline={...attempt('off-device',5,'2026-12-02'),
      material_snapshot:{body:{quiz_application_revision:1}}};
    const attempts=[old,revised,offline];
    expect(quizDevelopment(attempts).map(row=>[row.first.id,row.latest.id,row.change])).toEqual([
      ['original','original',0],['revised','off-device',20],
    ]);
    expect(latestQuizAttempts(attempts).map(row=>row.id)).toEqual(['original','off-device']);
    const matrix=gradebookMatrix({materials:[{...quiz,body:{quiz_application_revision:1}}],attempts},[child]);
    expect(matrix.columns).toHaveLength(2);
    const historical=matrix.columns.findIndex(column=>column.historical);
    expect(matrix.rows[0].cells[historical].text).toBe('2/5');
    expect(matrix.rows[0].cells.find(cell=>cell.attempt?.id==='off-device').text).toBe('5/5');
    expect(matrix.columns.map(reportedMaterialVersion).sort()).toEqual(['1','1.1']);
  });
  it('records a revised question set when a preview learner submits a quiz',async()=>{
    const repository=createPreviewRepository();
    const data=await repository.snapshot();
    const material=data.materials.find(item=>item.kind==='quiz'&&item.body.quiz_application_revision===1);
    const student=data.children[0];
    const score=await repository.studentRpc('student_complete_material',{
      p_material_id:material.id,p_version:material.version,p_submission_id:'revised-preview-quiz',p_answers:{},
    },`preview:${student.id}`);
    expect(score.quiz_application_revision).toBe(1);
    expect((await repository.snapshot()).attempts).toContainEqual(score);
  });
  it('never represents missing records or pending scoring as completed progress',()=>{
    expect(learnerProgress(null).percent).toBe(null);
    const pending=learner('pending_online_scoring');
    expect(learnerProgress(pending)).toMatchObject({state:'pending-scoring',completed:1,total:2});
    expect(learnerProgress(learner('needs_review'))).toMatchObject({state:'reading-retry',label:'Reading needs another try'});
    expect(learnerProgress(learner()).state).toBe('quiz-retry');
  });
  it('connects the roster to current missions and preserves every quiz result',async()=>{
    await mount();
    await screen.findByText('Word check');
    expect(screen.getByText('Word check')).toBeTruthy();
    fireEvent.click(screen.getByRole('button',{name:'Mission record & results'}));
    const dialog=await screen.findByRole('dialog');
    expect(within(dialog).getByText('Level 1: First mission')).toBeTruthy();
    expect(within(dialog).queryByRole('button',{name:/Start quiz/})).toBeNull();
    fireEvent.click(within(dialog).getByRole('button',{name:'Results & learning development'}));
    const latest=within(dialog).getByRole('columnheader',{name:'Latest grade'});
    const development=latest.closest('table');
    expect(within(development).getByRole('cell',{name:/3\/5 \(60%\)/})).toBeTruthy();
    expect(within(development).getByRole('cell',{name:'4/5 (80%)'})).toBeTruthy();
    expect(within(dialog).getAllByRole('row')).toHaveLength(6);
  });
  it('reflects a new student result on refresh without losing earlier attempts',async()=>{
    const {change}=await mount();
    await screen.findByText('Word check');
    const updated=learner();updated.adventure.current_step_id=null;updated.adventure.stages[0].status='completed';updated.adventure.stages[0].steps[1].status='completed';
    updated.quiz_attempts=[...history,attempt('passed',5,'2026-11-24')];change(updated);
    fireEvent.click(screen.getByRole('button',{name:'Refresh mission progress'}));
    await screen.findByText('All assigned missions finished');
    fireEvent.click(screen.getByRole('button',{name:'Mission record & results'}));
    const dialog=await screen.findByRole('dialog');fireEvent.click(within(dialog).getByRole('button',{name:'Results & learning development'}));
    expect(within(dialog).getAllByRole('cell',{name:'5/5 (100%)'})).toHaveLength(1);
    expect(within(dialog).getAllByRole('row')).toHaveLength(7);
  });
  it('takes legacy reading review links to student progress',async()=>{
    const {repository}=await mount('journey?view=review','needs_review');
    expect(await screen.findByRole('heading',{name:'Student adventure progress'})).toBeTruthy();
    expect(repository.rpc.mock.calls.map(([name])=>name)).not.toContain('educator_reading_words');
    expect(screen.queryByRole('button',{name:/Reading reviews|Approve observed reading/i})).toBeNull();
    expect(repository.rpc.mock.calls.map(([name])=>name)).not.toContain('educator_reading_review');
    expect(repository.rpc.mock.calls.map(([name])=>name)).not.toContain('approve_adventure_reading');
  });
  it('describes old uncertain reading states as a retry in the student record',async()=>{
    await mount('students?mission=reading-review','needs_review');
    await screen.findByText('Reading needs another try',{selector:'.mission-status'});
    expect(screen.getByLabelText('Mission status').value).toBe('reading-retry');
    fireEvent.click(screen.getByRole('button',{name:'Mission record & results'}));
    const dialog=await screen.findByRole('dialog');
    expect(within(dialog).getAllByText(/Reading needs another try/i).length).toBeGreaterThan(0);
    expect(within(dialog).queryByRole('link',{name:'Review observed reading'})).toBeNull();
  });
  it('opens the student subset from the dashboard mission-status link',async()=>{
    await mount('home');
    fireEvent.click(screen.getByRole('button',{name:'Class analytics',exact:true}));
    const analytics=await screen.findByRole('region',{name:'Class learning analytics'});
    fireEvent.click(within(analytics).getByRole('link',{name:/Needs attention/}));
    await screen.findByRole('heading',{name:'Students & missions'});
    expect(screen.getByLabelText('Mission status').value).toBe('needs-attention');
    expect(screen.getByLabelText('Profile status').value).toBe('active');
    expect(screen.getByRole('button',{name:child.nickname})).toBeTruthy();
  });
  it('carries the selected grade to the key classroom destinations',async()=>{
    await mount('home');
    fireEvent.change(screen.getByLabelText('Class grade'),{target:{value:'3'}});
    expect(screen.getByRole('link',{name:'Students & missions'}).getAttribute('href')).toBe('#/workspace/students?grade=3');
    expect(screen.getByRole('link',{name:'Arrange grade missions'}).getAttribute('href')).toBe('#/workspace/journey?view=levels&grade=3');
    expect(within(screen.getByRole('region',{name:'Mission results'})).getByRole('link',{name:'View gradebook'}).getAttribute('href')).toBe('#/workspace/reports?grade=3');
  });
  it('saves a complete mission without forcing optional library materials into it',async()=>{
    const repository=createPreviewRepository();await repository.enterPreview('educator');
    const base=await repository.snapshot();
    const materials=['lesson','game','story','quiz'].map(kind=>({id:kind,title:`Class ${kind}`,kind,grade_level:1,version:1,status:'published',
      body:kind==='story'?{pages:[{english:'Mia reads a story.'}]}:{}}));
    const optional={...materials[2],id:'extra',title:'Optional story'};
    const path={revision:4,stages:[{id:'stage-1',title:'Ready mission',difficulty:'beginner',
      steps:materials.map(m=>({id:`${m.id}:1:${m.kind==='game'?'matching':'read'}`,material_id:m.id,material_version:1,
        title:m.title,kind:m.kind,mode:m.kind==='game'?'matching':undefined}))}]};
    repository.snapshot=vi.fn(async()=>({...base,materials:[...materials,optional]}));
    const rpc=repository.rpc.bind(repository);
    repository.rpc=vi.fn(async(name,args)=>{
      if(name==='educator_adventure')return path;
      if(name==='save_adventure')return {revision:5,stages:args.p_stages};
      if(name==='educator_adventure_progress')return [];
      return rpc(name,args);
    });
    window.history.replaceState(null,'','/#/workspace/journey?view=levels&grade=1');
    render(<App repository={repository}/>);
    fireEvent.change(await screen.findByLabelText('Level 1 title'),{target:{value:'Updated mission title'}});
    const save=screen.getByRole('button',{name:'Save level sequence'});
    expect(save.disabled).toBe(false);
    fireEvent.click(save);
    await screen.findByText(/Adventure sequence saved/);
    const saved=repository.rpc.mock.calls.find(([name])=>name==='save_adventure')[1].p_stages;
    expect(saved[0].steps.map(step=>step.material_id)).toEqual(['lesson','game','story','quiz']);
  });
  it('opens old recordings links on the learner’s mission record',async()=>{
    await mount(`students?student=${child.id}&tab=recordings`);
    const dialog=await screen.findByRole('dialog');
    expect(within(dialog).queryByRole('button',{name:'Recordings'})).toBeNull();
    expect(within(dialog).getByRole('button',{name:'Results & learning development'})).toBeTruthy();
  });
});
