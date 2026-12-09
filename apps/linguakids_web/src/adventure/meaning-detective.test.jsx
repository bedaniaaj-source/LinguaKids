import {expect,it} from 'vitest';
import {fireEvent,render,screen,within} from '@testing-library/react';
import {DetectiveScore,MeaningDetective,TeacherDetectiveResults} from './MeaningDetective';

it('lets the learner mark and unmark a line they used as a clue',()=>{
  render(<MeaningDetective skill="inference" story={{body:{pages:[{english:'The tap was running. Mai turned the handle.'}]}}}/>);
  fireEvent.click(screen.getByText('Open the story clues'));
  const clue=screen.getByRole('button',{name:'Mai turned the handle.'});
  expect(clue.getAttribute('aria-pressed')).toBe('false');
  fireEvent.click(clue);
  expect(clue.getAttribute('aria-pressed')).toBe('true');
  expect(screen.getByText('Clue marked. Go back to the question.')).toBeTruthy();
});

it('shows checked reading items independently of the full quiz result',()=>{
  const meaning_detective=[{skill:'evidence',correct:true},{skill:'inference',correct:false}];
  render(<><DetectiveScore checks={meaning_detective}/><TeacherDetectiveResults attempts={[
    {id:'older-untagged',material_title:'Older quiz'},{id:'new',material_title:'The poster',meaning_detective},
  ]}/></>);
  expect(screen.getByText('Story clues solved: 1/2')).toBeTruthy();
  const results=screen.getByRole('region',{name:'Meaning Detective results'});
  expect(within(results).getByText('1/1')).toBeTruthy();
  expect(within(results).getByText('0/1')).toBeTruthy();
  expect(within(results).queryByText('Older quiz')).toBeNull();
});
