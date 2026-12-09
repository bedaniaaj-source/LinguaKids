import {render,screen,within} from '@testing-library/react';
import {it,expect} from 'vitest';
import {TeacherRoster} from './TeacherRoster';
it('shows both school assessments next to the correct learner',()=>{
  const child={id:'school-test',nickname:'Sample learner',active:true,grade_level:5};
  const records=['English','Filipino'].map((name,i)=>({id:name,kind:'school_reading_profile',data:{
    child_id:child.id,language:i?'fil':'en',reading_profile:i?'Independent':'Instructional',source_title:name}}));
  render(<TeacherRoster records={records} students={[child]} progress={{byChild:new Map()}} attempts={[]}/>);
  const row=screen.getByRole('button',{name:child.nickname}).closest('tr');
  expect(within(row).getByText('English · Instructional')).toBeTruthy();
  expect(within(row).getByText('Filipino · Independent')).toBeTruthy();
});
