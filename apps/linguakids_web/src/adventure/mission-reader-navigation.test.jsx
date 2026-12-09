import {fireEvent, render, screen} from '@testing-library/react';
import {expect, it, vi} from 'vitest';
import {MaterialReader} from '../reader';
import {missionTopicArt} from './mission-art';
import {exploreChallenge} from './MissionActivities';
import {pictureHuntFor, pictureReadingRounds} from './PictureHunt';
import gradeStarters from '../../../../content/missions/grade-starters.json';

vi.mock('../context',()=>({useApp:()=>({repository:{}})}));

const quiz={
  id:'tropical-quiz',version:1,kind:'quiz',title:'Word quiz',grade_level:1,
  body:{questions:[
    {id:'one',prompt:'What shows where to go?',options:[{id:'map',text:'A map'},{id:'hat',text:'A hat'}]},
    {id:'two',prompt:'What can you wear?',options:[{id:'hat',text:'A hat'},{id:'map',text:'A map'}]},
  ]},
};

function openQuiz(receipt) {
  const submit=vi.fn().mockResolvedValue(receipt);
  const next=vi.fn();
  render(<MaterialReader material={quiz} student embedded guidedStep={{kind:'quiz'}}
    onClose={()=>{}} onNext={next} onRetry={()=>{}} onComplete={submit}/>);
  return {submit,next};
}

function answerQuestions() {
  fireEvent.click(screen.getByRole('button',{name:'A. A map'}));
  fireEvent.click(screen.getByRole('button',{name:'Next question'}));
  fireEvent.click(screen.getByRole('button',{name:'A. A hat'}));
  fireEvent.click(screen.getByRole('button',{name:'Check my answers'}));
}

it('guides a learner one quiz question at a time and shows the saved correct count',async()=>{
  const {submit,next}=openQuiz({adventure_passed:true,correct_count:2,total_count:2,stars:2});
  expect(screen.getByRole('button',{name:'Next question'}).disabled).toBe(true);
  expect(screen.queryByRole('button',{name:'Check my answers'})).toBeNull();
  expect(screen.queryByRole('button',{name:'Close'})).toBeNull();
  answerQuestions();
  const score=await screen.findByText('Correct answers');
  expect(score.parentElement.textContent).toContain('2 / 2');
  expect(submit).toHaveBeenCalledExactlyOnceWith({one:'map',two:'hat'},expect.any(String));
  fireEvent.click(screen.getByRole('button',{name:'Next activity →'}));
  expect(next).toHaveBeenCalledOnce();
});

it('shows pending work with no correct count or next step before scoring',async()=>{
  openQuiz({adventure_passed:false,assessment_type:'pending_online_scoring'});
  answerQuestions();
  const heading=await screen.findByRole('heading',{name:/Awaiting online scoring/});
  expect(heading.closest('[data-result]').dataset.result).toBe('pending');
  expect(screen.queryByText('Correct answers')).toBeNull();
  expect(screen.queryByRole('button',{name:/Next activity/})).toBeNull();
});

it('shows which answers were right only after receiving a scored submission',async()=>{
  openQuiz({adventure_passed:false,correct_count:1,total_count:2,stars:1,question_responses:[
    {question_id:'one',correct:true},{question_id:'two',correct:false},
  ]});
  fireEvent.click(screen.getByRole('button',{name:'A. A map'}));
  expect(screen.queryByText('✓ Correct')).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'Next question'}));
  fireEvent.click(screen.getByRole('button',{name:'A. A hat'}));
  fireEvent.click(screen.getByRole('button',{name:'Check my answers'}));
  expect(await screen.findByText('✓ Correct')).toBeTruthy();
  expect(screen.getByText('Try this one again')).toBeTruthy();
});

function openStory(grade, index, extra = {}) {
  const story = gradeStarters[grade][index];
  const material = {
    id: 'picture-story', version: 1, title: story.unit, kind: 'story', grade_level: grade,
    body: {
      unit_title: story.unit, mission_starter: {position: index + 1},
      pages: story.english.map((english, i) => ({english, filipino: story.filipino[i]})),
    },
  };
  const onComplete = vi.fn().mockResolvedValue({adventure_passed:true});
  const onNext = vi.fn();
  const rendered = render(<MaterialReader material={material} student embedded guidedStep={{kind:'story'}}
    onComplete={onComplete} onNext={onNext} onClose={()=>{}} {...extra}/>);
  return {...rendered, onComplete, onNext};
}

it('requires the Animal Friends picture answer and saves the normal reading completion', async () => {
  const {container,onComplete,onNext} = openStory(1,1);
  const nextPage = screen.getByRole('button',{name:'Next page'});
  expect(screen.getByText('Find the animal sitting on the mat.')).toBeTruthy();
  expect(nextPage.disabled).toBe(true);
  fireEvent.click(screen.getByRole('button',{name:'Dog',exact:true}));
  expect(screen.getByText('↻ Try again.')).toBeTruthy();
  expect(nextPage.disabled).toBe(true);
  fireEvent.click(screen.getByRole('button',{name:'Cat',exact:true}));
  expect(screen.getByText('✓ Correct!')).toBeTruthy();
  expect(container.querySelector('.picture-hunt-tail')).toBeTruthy();
  expect(nextPage.disabled).toBe(false);
  fireEvent.click(nextPage);
  fireEvent.click(screen.getByRole('button',{name:'Previous'}));
  expect(screen.getByText('✓ Correct!')).toBeTruthy();
  fireEvent.click(screen.getByRole('button',{name:'Next page'}));
  expect(screen.getByRole('button',{name:'Next page'}).disabled).toBe(true);
  fireEvent.click(screen.getByRole('button',{name:'Dog',exact:true}));
  fireEvent.click(screen.getByRole('button',{name:'Next page'}));
  expect(screen.getByRole('button',{name:'Finish activity'}).disabled).toBe(true);
  fireEvent.click(screen.getByRole('button',{name:'Bird',exact:true}));
  fireEvent.click(screen.getByRole('button',{name:'Finish activity'}));
  expect(await screen.findByText('You did it!')).toBeTruthy();
  expect(onComplete).toHaveBeenCalledExactlyOnceWith({_visited_pages:[0,1]},expect.any(String));
  fireEvent.click(screen.getByRole('button',{name:'Next activity →'}));
  expect(onNext).toHaveBeenCalledOnce();
});

it('gives Grade 6 a different evidence challenge in every part', () => {
  openStory(6,0);
  const next = screen.getByRole('button',{name:'Next page'});
  expect(next.disabled).toBe(true);
  fireEvent.click(screen.getByRole('button',{name:'Poster by the wash area'}));
  fireEvent.click(next);
  fireEvent.click(screen.getByRole('button',{name:'Tap the pupil is touching'}));
  fireEvent.click(screen.getByRole('button',{name:'Next page'}));
  const finish = screen.getByRole('button',{name:'Finish activity'});
  expect(screen.getByText('Finish the picture hunt to continue.')).toBeTruthy();
  expect(finish.disabled).toBe(true);
  fireEvent.click(screen.getByRole('button',{name:'Tap the pupil is touching'}));
  expect(screen.getByText('↻ Try again.')).toBeTruthy();
  fireEvent.click(screen.getByRole('button',{name:'Pupil by the sink'}));
  expect(finish.disabled).toBe(false);
});

it('unlocks an Explore slide with a lesson word different from the word-game targets', async () => {
  const material = {id:'explore-drums', version:1, title:'Sound words', kind:'lesson', grade_level:2,
    body:{pages:[{english:'A drum made a loud sound.',filipino:'Malakas ang tunog ng tambol.'}]}};
  const onComplete = vi.fn().mockResolvedValue({adventure_passed:true});
  render(<MaterialReader material={material} student embedded guidedStep={{kind:'lesson'}}
    lessonWords={[{en:'drum',fil:'tambol'}, {en:'bell',fil:'kampana'}, {en:'guitar',fil:'gitara'}]}
    onClose={()=>{}} onComplete={onComplete}/>);
  const finish = screen.getByRole('button',{name:'Finish activity'});
  expect(finish.disabled).toBe(true);
  fireEvent.click(screen.getByRole('button',{name:'sound',exact:true}));
  expect(screen.getByText('Try a different word.')).toBeTruthy();
  expect(finish.disabled).toBe(true);
  fireEvent.click(screen.getByRole('button',{name:'loud',exact:true}));
  expect(finish.disabled).toBe(false);
  fireEvent.click(finish);
  expect(await screen.findByText('You did it!')).toBeTruthy();
  expect(onComplete).toHaveBeenCalledExactlyOnceWith({_visited_pages:[0]},expect.any(String));
});

it('gives the garden lesson four bilingual challenges without repeating its color translations', () => {
  const colorPairs=[{en:'red',fil:'pula'},{en:'blue',fil:'asul'},{en:'yellow',fil:'dilaw'},{en:'green',fil:'berde'}];
  for (const language of ['en','fil']) {
    const rounds=Array.from({length:4},(_,index)=>exploreChallenge({},language,colorPairs,index,1,[],'Colors in the garden'));
    expect(new Set(rounds.map(round=>round.answer)).size).toBe(4);
    expect(rounds.every(round=>round.application&&!colorPairs.some(pair=>pair[language]===round.answer))).toBe(true);
  }
});

it('keeps the hunt playable during replay without requiring it again', () => {
  openStory(1,1,{replay:true});
  expect(screen.getByRole('button',{name:'Cat',exact:true})).toBeTruthy();
  expect(screen.getByRole('button',{name:'Next page'}).disabled).toBe(false);
});

it('provides three distinct bilingual picture rounds for every starter story in Grades 1 through 6', () => {
  for (const [grade, stories] of Object.entries(gradeStarters)) {
    for (const story of stories) {
      const hunt = pictureHuntFor(missionTopicArt(grade, story.unit));
      const rounds = pictureReadingRounds(story.english.map((english,index)=>({english,filipino:story.filipino[index]})),
        missionTopicArt(grade, story.unit),'en',true);
      expect(rounds, story.unit).toHaveLength(3);
      expect(new Set(rounds.map(round=>round.hunt.clues[0][0])).size, story.unit).toBe(3);
      for (const {hunt: roundHunt, passage} of rounds) {
        expect(passage.english && passage.filipino).toBeTruthy();
        expect(roundHunt.clues[0].every(Boolean)).toBe(true);
      }
      expect(hunt, story.unit).not.toBeNull();
      expect(hunt.page).toBeLessThan(story.english.length);
      expect(hunt.clues).toHaveLength(grade === '6' ? 2 : 1);
      expect(new Set(hunt.clues.map(([target]) => target)).size).toBe(hunt.clues.length);
      for (const [target, ...copy] of hunt.clues) {
        expect(hunt.spots.some(([id]) => id === target)).toBe(true);
        expect(copy.every(value => value.length > 0)).toBe(true);
      }
      for (const [,nameEn,nameFil,[x,y,w,h]] of hunt.spots) {
        expect(nameEn && nameFil).toBeTruthy();
        expect(x+w).toBeLessThanOrEqual(100);
        expect(y+h).toBeLessThanOrEqual(100);
      }
    }
  }
});
