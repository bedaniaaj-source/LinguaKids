import {render,screen,within} from '@testing-library/react';
import {it,expect} from 'vitest';
import {TeacherRoster} from './TeacherRoster';
import {recommendedPupilPractice} from './ManihalaReadingWorkspace';
it('shows both school assessments next to the correct learner',()=>{
  const child={id:'school-test',nickname:'Sample learner',active:true,grade_level:5};
  const records=['English','Filipino'].map((name,i)=>({id:name,kind:'school_reading_profile',data:{
    child_id:child.id,language:i?'fil':'en',reading_profile:i?'Independent':'Instructional',source_title:name}}));
  render(<TeacherRoster records={records} students={[child]} progress={{byChild:new Map()}} attempts={[]}/>);
  const row=screen.getByRole('button',{name:child.nickname}).closest('tr');
  expect(within(row).getByText('English · Instructional')).toBeTruthy();
  expect(within(row).getByText('Filipino · Independent')).toBeTruthy();
});
it('uses the pupil’s current reading profile and only that pupil’s scored quizzes', () => {
  const pupil = {key: 'official', childId: 'saved', levels: [
    {data: {language: 'en', reading_profile: 'Developing Reader', assessment_date: '2026-10-01'}},
    {data: {language: 'en', reading_profile: 'Reading at Grade Level', assessment_date: '2026-12-01'}},
  ]};
  const story = {kind: 'story', title: 'A Walk to School'};
  const lesson = {kind: 'lesson', title: 'Read Together'};
  const game = {kind: 'game', title: 'Match the words'};
  const materials = [story, lesson, game];
  const quiz = {activity_kind: 'quiz', completed_at: '2026-12-02', correct_count: 1, total_count: 5};
  expect(recommendedPupilPractice(pupil, materials, [{...quiz, child_id: 'another pupil'}]).suggestion).toBe(story);
  expect(recommendedPupilPractice(pupil, materials, [{...quiz, child_id: 'saved'}]).suggestion).toBe(lesson);
  expect(recommendedPupilPractice({...pupil, levels: [pupil.levels[0]]}, materials, []).suggestion).toBe(game);
});
