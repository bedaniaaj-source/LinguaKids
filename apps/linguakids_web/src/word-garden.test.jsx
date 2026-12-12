import { beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MaterialReader } from './reader';
import { shuffledLetters, supportsWordGarden } from './word-garden';
import App from './App';
import { checkStoryParts } from './adventure/mission-test-reading';
import { missionPracticeRounds } from './adventure/MissionPractice';
import { createPreviewRepository } from './preview';

const material = {id:'garden',kind:'game',title:'Our garden words',grade_level:1,body:{pairs:[{en:'book',fil:'aklat'},{en:'sun',fil:'araw'}]}};
beforeEach(() => {
  localStorage.clear(); sessionStorage.clear(); window.history.replaceState(null,'','/#/');
  HTMLDialogElement.prototype.showModal = function(){this.setAttribute('open','');};
  HTMLDialogElement.prototype.close = function(){this.removeAttribute('open');};
});
function open(props={}) {return render(<MaterialReader material={material} onClose={()=>{}} initialGameMode="word-builder" {...props}/>);}
function type(word) {
  const game = screen.getByRole('region',{name:'Word Garden game'});
  for (const letter of word) fireEvent.keyDown(game,{key:letter});
}
function checkWord(word) {type(word);fireEvent.click(screen.getByRole('button',{name:'Check word',exact:true}));}

it('shuffles without losing repeated letters and avoids the answer order when possible',()=>{
  const tiles = shuffledLetters('book',()=>.999);
  expect(tiles.join('')).not.toBe('BOOK');
  expect(tiles.sort()).toEqual(['B','K','O','O']);
  expect(supportsWordGarden([])).toBe(false);
  expect(supportsWordGarden([{en:'a',fil:'isa'}])).toBe(false);
  expect(supportsWordGarden(material.body.pairs)).toBe(true);
});
it('does not reuse a tile or award an incorrect word; undo, clear and shuffle keep the round playable',()=>{
  open();
  const tile = screen.getByRole('button',{name:/Letter B, tile/});
  fireEvent.click(tile);fireEvent.click(tile);
  expect(screen.getByLabelText('Your word: B')).toBeTruthy();
  fireEvent.click(screen.getByRole('button',{name:'Undo',exact:true}));
  expect(screen.getByLabelText('Your word: empty')).toBeTruthy();
  checkWord('koob');
  const feedback = within(screen.getByRole('region',{name:'Word Garden game'})).getByRole('status');
  expect(feedback.getAttribute('data-feedback')).toBe('retry');
  expect(feedback.textContent).toContain('Not quite.');
  expect(screen.getByRole('button',{name:'Finish preview'}).disabled).toBe(true);
  fireEvent.click(screen.getByRole('button',{name:'Clear',exact:true}));
  expect(feedback.hasAttribute('data-feedback')).toBe(false);
  type('oo');
  expect(screen.getByLabelText('Your word: OO')).toBeTruthy();
  fireEvent.click(screen.getByRole('button',{name:'Shuffle',exact:true}));
  expect(screen.getByLabelText('Your word: empty')).toBeTruthy();
  checkWord('book');
  expect(feedback.getAttribute('data-feedback')).toBe('correct');
  expect(feedback.textContent).toContain('Well done! book means aklat.');
});
it('requires every round and submits bilingual answers through the existing student completion path exactly once',async()=>{
  const complete=vi.fn(async()=>({stars:2}));
  open({student:true,onComplete:complete});
  checkWord('book');
  expect(screen.getByRole('button',{name:'Finish activity'}).disabled).toBe(true);
  expect(complete).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button',{name:'Next word'}));
  expect(document.activeElement).toBe(screen.getByRole('region',{name:'Word Garden game'}));
  checkWord('sun');
  const finish = screen.getByRole('button',{name:'Finish activity'});
  expect(finish.disabled).toBe(false);
  fireEvent.click(finish);fireEvent.click(finish);
  await waitFor(()=>expect(complete).toHaveBeenCalledTimes(1));
  expect(complete).toHaveBeenCalledWith({book:'aklat',sun:'araw'},expect.any(String));
});
it('keeps matching available, resets progress when changing modes and blocks empty games',()=>{
  const view=open();
  checkWord('book');
  fireEvent.click(screen.getByRole('button',{name:'Match words',exact:true}));
  expect(screen.getByRole('combobox',{name:'Match for book'}).value).toBe('');
  fireEvent.change(screen.getByRole('combobox',{name:'Match for book'}),{target:{value:'aklat'}});
  fireEvent.change(screen.getByRole('combobox',{name:'Match for sun'}),{target:{value:'araw'}});
  expect(screen.getByRole('button',{name:'Finish preview'}).disabled).toBe(false);
  fireEvent.click(screen.getByRole('button',{name:'Word Garden',exact:true}));
  expect(screen.getByText('0 / 2 found')).toBeTruthy();
  expect(screen.getByRole('button',{name:'Finish preview'}).disabled).toBe(true);
  view.unmount();
  open({material:{...material,body:{pairs:[]}}});
  expect(screen.getByRole('button',{name:'Finish preview'}).disabled).toBe(true);
});
it('supports longer words without putting more than eight tiles on the wheel',()=>{
  open({material:{...material,body:{pairs:[{en:'butterfly',fil:'paruparo'}]}}});
  expect(screen.getByRole('group',{name:'Shuffled letters'}).classList.contains('garden-letter-grid')).toBe(true);
  checkWord('butterfly');
  expect(screen.getByRole('button',{name:'Finish preview'}).disabled).toBe(false);
});
it('opens Word Garden as the current assigned mission task and saves only after every word is found',async()=>{
  const repository=createPreviewRepository();
  await repository.enterPreview('educator');
  const token='preview:preview-child-1';
  await repository.studentRpc('student_complete_tutorial',{},token);
  for(let i=0;i<2;i++){
    const state=await repository.studentRpc('student_adventure_state',{},token);
    const step=state.adventure.stages.flatMap(stage=>stage.steps).find(item=>item.id===state.adventure.current_step_id);
    const material=state.materials.find(item=>item.id===step.material_id);
    const answers=step.kind==='story' ? {_visited_pages:material.body.pages.map((_,index)=>index)} : {};
    await repository.studentRpc('student_adventure_complete',{p_step_id:step.id,p_revision:state.adventure.revision,p_submission_id:'fixture-prior-'+i,p_answers:answers},token);
  }
  const submit=vi.spyOn(repository,'studentRpc');
  async function finishMissionGame(pairs) {
    const state=await repository.studentRpc('student_adventure_state',{},token);
    const mission=state.adventure.stages.find(stage=>stage.steps.some(step=>step.id===state.adventure.current_step_id));
    const step=mission.steps.find(item=>item.id===state.adventure.current_step_id);
    const material=state.materials.find(item=>item.id===step.material_id);
    const rounds=missionPracticeRounds({material,step,mission,materials:state.materials,pairs,language:'en'});
    const extra=screen.getByRole('button',{name:'Extra practice',exact:true});
    expect(extra.disabled).toBe(false);
    fireEvent.click(extra);
    for (const [index,round] of rounds.entries()) {
      const group=screen.getByRole('group',{name:'Choose a word'});
      for (const answer of round.correct) {
        const label=round.choices.find(choice=>choice.index===answer).label;
        const button=within(group).getAllByRole('button',{name:label,exact:true}).find(option=>!option.disabled);
        fireEvent.click(button);
      }
      expect(submit.mock.calls.filter(([name])=>name==='student_adventure_complete')).toHaveLength(step.mode==='word-builder'?0:1);
      fireEvent.click(screen.getByRole('button',{name:index===rounds.length-1?'Finish activity':'Next practice'}));
    }
  }
  window.history.replaceState(null,'','/#/workspace/students');
  render(<App repository={repository}/>);
  fireEvent.click((await screen.findAllByRole('button',{name:'Continue assigned mission',exact:true}))[0]);
  fireEvent.click(await screen.findByRole('button',{name:/Magpatuloy/}));
  expect(screen.queryByRole('combobox',{name:'Learning activity'})).toBe(null);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByRole('progressbar',{name:'Progreso ng misyon'}).getAttribute('aria-valuenow')).toBe('40');
  fireEvent.change(screen.getByRole('combobox',{name:'English / Tagalog'}),{target:{value:'en'}});
  expect(screen.getByRole('region',{name:'Word Garden game'})).toBeTruthy();
  expect(screen.getByText('0 / 2 found')).toBeTruthy();
  expect(screen.queryByText('supot')).toBeNull();
  for(const [index,word] of ['cap','map'].entries()) {
    if(index)fireEvent.click(screen.getByRole('button',{name:'Next word'}));
    checkWord(word);
  }
  await finishMissionGame([{en:'cap',fil:'sumbrero'},{en:'map',fil:'mapa'}]);
  await waitFor(()=>expect(submit.mock.calls.some(([name])=>name==='student_adventure_complete')).toBe(true));
  const calls=submit.mock.calls.filter(([name])=>name==='student_adventure_complete');
  expect(calls).toHaveLength(1);
  expect(calls[0][1].p_answers).toEqual({cap:'sumbrero',map:'mapa'});
  fireEvent.click(await screen.findByRole('button',{name:'Next activity →'}));
  expect(screen.getByRole('button',{name:'supot',exact:true})).toBeTruthy();
  expect(screen.queryByRole('button',{name:'cap',exact:true})).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'supot',exact:true}));
  fireEvent.click(screen.getByRole('button',{name:'bag',exact:true}));
  expect(screen.getByRole('button',{name:'Extra practice'}).disabled).toBe(true);
  fireEvent.click(screen.getByRole('button',{name:'pusa',exact:true}));
  fireEvent.click(screen.getByRole('button',{name:'cat',exact:true}));
  await finishMissionGame([{en:'bag',fil:'supot'},{en:'cat',fil:'pusa'}]);
  await waitFor(()=>expect(submit.mock.calls.filter(([name])=>name==='student_adventure_complete')).toHaveLength(2));
  expect(submit.mock.calls.filter(([name])=>name==='student_adventure_complete')[1][1].p_answers)
    .toEqual({bag:'supot',cat:'pusa'});
});
