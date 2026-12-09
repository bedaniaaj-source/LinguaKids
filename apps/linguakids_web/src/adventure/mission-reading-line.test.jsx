import {fireEvent,render,screen} from '@testing-library/react';
import {expect,it,vi} from 'vitest';
import {MissionReadingLine} from './MissionReadingLine';

it('keeps punctuation and highlights every unconfirmed word in the original line',()=>{
  const result={recognition_status:'recognized',word_results:[
    {word:"It's",correct:false},{word:'a',correct:true},{word:'little',correct:false},{word:'bird',correct:true},
  ],adventure_evidence:{part_passed:false}};
  const {container}=render(<MissionReadingLine part="It’s a little bird!" language="en" result={result}/>);
  const sentence=container.querySelector('.mission-reading-sentence');
  expect(sentence.textContent).toBe('It’s a little bird!');
  expect([...sentence.querySelectorAll('mark')].map(node=>node.textContent)).toEqual(['It’s','little']);
  expect(screen.getByRole('status').textContent).toContain('Try the red words again.');
});

it('does not mark individual words when the results cannot be aligned with the displayed sentence',()=>{
  const result={recognition_status:'recognized',word_results:[{word:'different',correct:false}],adventure_evidence:{part_passed:false}};
  const {container}=render(<MissionReadingLine part="The book." language="en" result={result}/>);
  expect(container.querySelector('mark')).toBeNull();
  expect(screen.getByRole('status').textContent).toContain('Try reading the whole line again.');
});

it('shows an uncertain recording as a neutral retry even when an older server marked every word unconfirmed',()=>{
  const result={recognition_status:'recognized',word_results:[{word:'The',correct:false},{word:'book',correct:false}],
    adventure_evidence:{part_passed:false}};
  const {container,rerender}=render(<MissionReadingLine part="The book." language="en" result={result}/>);
  expect(container.querySelector('mark')).toBeNull();
  expect(screen.getByRole('status').dataset.state).toBe('unclear');
  rerender(<MissionReadingLine part="The book." language="en" result={{recognition_status:'unclear'}}/>);
  expect(screen.getByText('Listen to your recording, then try reading again.')).toBeTruthy();
  expect(container.querySelector('mark')).toBeNull();
});


it('opens word practice from just the affected word in the original sentence', () => {
  const onPractice = vi.fn();
  const result = {
    recognition_status: 'recognized',
    pronunciation_assessment_available: true,
    word_results: [{word: 'A', correct: true}, {word: 'cap', correct: false}],
  };
  render(<MissionReadingLine part="A cap." language="en" result={result} onPractice={onPractice}/>);
  fireEvent.click(screen.getByRole('button', {name: 'Practice cap'}));
  expect(onPractice).toHaveBeenCalledWith('cap');
});

it('follows the audio through aligned words and leaves gaps unhighlighted', () => {
  const result = {
    recognition_status: 'recognized',
    adventure_evidence: {part_passed: true},
    word_results: [
      {word: 'A', correct: true, start_ms: 120, end_ms: 350},
      {word: 'cap', correct: true, start_ms: 600, end_ms: 1100},
    ],
  };
  const {container, rerender} = render(<MissionReadingLine part="A cap." language="en" result={result} playbackTime={0.8}/>);
  expect(container.querySelector('[data-following="true"]').textContent).toBe('cap');
  rerender(<MissionReadingLine part="A cap." language="en" result={result} playbackTime={0.4}/>);
  expect(container.querySelector('[data-following="true"]')).toBeNull();
});
