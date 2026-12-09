import {fireEvent,render,screen,within} from '@testing-library/react';
import {useState} from 'react';
import {expect,it,vi} from 'vitest';
import {MissionLesson,MissionWordMatch} from './MissionActivities';

vi.mock('../lesson-art',()=>({LessonArt:()=> <div aria-hidden="true"/>}));
vi.mock('../listen-button',()=>({ListenButton:({children})=><button type="button">{children}</button>}));
vi.mock('../speech',()=>({stopSpeech:vi.fn(),speak:vi.fn().mockResolvedValue(undefined)}));

const pairs=[{en:'cap',fil:'sumbrero'},{en:'map',fil:'mapa'},{en:'bag',fil:'supot'}];

it('presents the supplied lesson as a bilingual slide with the mission game words',()=>{
  render(<MissionLesson material={{id:'fixture',title:'Short a'}} page={0} count={4}
    current={{english:'Learn: Say cap and map.',filipino:'Alamin: Sabihin ang cap at map.'}}
    language="both" onLanguage={()=>{}} words={pairs}/>);
  expect(screen.getByText('Slide 1 of 4')).toBeTruthy();
  expect(screen.getByRole('heading',{name:'Learn'})).toBeTruthy();
  expect(screen.getByRole('heading',{name:'Alamin'})).toBeTruthy();
  const card=screen.getByRole('button',{name:'cap',exact:true});
  expect(within(card).queryByText('sumbrero')).toBeNull();
  fireEvent.click(card);
  expect(within(card).getByText('sumbrero')).toBeTruthy();
});

it('connects any opposite-side pair, keeps the ropes, and submits the existing answer shape',()=>{
  const onAnswer=vi.fn();
  function Round(){
    const [answers,setAnswers]=useState({});
    return <MissionWordMatch pairs={pairs} answers={answers} onSolve={pair=>{
      const next={...answers,[pair.en]:pair.fil};setAnswers(next);onAnswer(next);
    }}/>;
  }
  render(<Round/>);
  const bar=screen.getByRole('progressbar',{name:'Word match progress'});
  const status=screen.getByRole('status');
  const cap=screen.getByRole('button',{name:'cap',exact:true});
  const map=screen.getByRole('button',{name:'map',exact:true});
  const mapa=screen.getByRole('button',{name:'mapa',exact:true});
  const supot=screen.getByRole('button',{name:'supot',exact:true});
  const board=screen.getByRole('region',{name:'Word matching game'});
  const ropes=()=>board.querySelectorAll('[data-match-rope="solved"]');
  fireEvent.click(map);
  expect(map.getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(supot);
  expect(status.textContent).toContain('Try a different word.');
  expect(status.getAttribute('data-feedback')).toBe('retry');
  expect(bar.getAttribute('value')).toBe('0');
  expect(onAnswer).not.toHaveBeenCalled();
  expect(ropes()).toHaveLength(0);

  fireEvent.click(mapa);
  expect(status.textContent).toContain('Nice match! map means mapa.');
  expect(ropes()).toHaveLength(1);
  expect(map.getAttribute('aria-disabled')).toBe('true');
  fireEvent.click(cap);
  fireEvent.click(screen.getByRole('button',{name:'sumbrero',exact:true}));
  expect(status.getAttribute('data-feedback')).toBe('correct');
  expect(status.textContent).toContain('Nice match! cap means sumbrero.');
  expect(bar.getAttribute('value')).toBe('2');

  fireEvent.click(screen.getByRole('button',{name:'bag',exact:true}));
  fireEvent.click(supot);
  expect(status.textContent).toContain('Nice match! bag means supot.');
  expect(screen.getByText('You matched every word!')).toBeTruthy();
  expect(ropes()).toHaveLength(3);
  expect(onAnswer).toHaveBeenLastCalledWith({cap:'sumbrero',map:'mapa',bag:'supot'});
});
