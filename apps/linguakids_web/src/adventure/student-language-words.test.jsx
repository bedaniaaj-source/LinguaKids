import {beforeEach,it,expect} from 'vitest';
import {useState} from 'react';
import {render,screen,fireEvent} from '@testing-library/react';
import {StudentLanguageProvider,StudentLanguageSwitch,useStudentLanguage} from './student-language';
import {observePreviewWords,previewWordReport} from './preview-words';

beforeEach(()=>localStorage.clear());
it('counts unique learners, ignores unclear retries, and clears a corrected word',()=>{
  const data={children:['one','two'].map(id=>({id,nickname:id,active:true,grade_level:1,adult_id:'teacher'}))};
  const check=(id,correct,status='recognized')=>observePreviewWords(data,id,{recognition_status:status,expected_word_count:2,
    word_results:[{word:'Map',correct},{word:'map',correct:true}]});
  const report=()=>previewWordReport(data,{p_grade:1},'teacher');
  check('one',false);check('one',false);check('two',true);check('two',false,'unclear');
  expect(report().rows[0]).toMatchObject({word:'map',affected:1,tested:2,percentage:50,students:[{id:'one'}]});
  expect(previewWordReport(data,{p_grade:1},'other').total).toBe(0);
  check('one',true);expect(report().total).toBe(0);
});
it('preserves activity state when switching language and restores each learner on a shared browser',()=>{
  function Activity(){
    const {language}=useStudentLanguage();const [answer,setAnswer]=useState('');
    return <><StudentLanguageSwitch/><output>{language}</output><input aria-label="Answer" value={answer} onChange={e=>setAnswer(e.target.value)}/></>;
  }
  const learner=id=><StudentLanguageProvider key={id} learnerId={id}><Activity/></StudentLanguageProvider>;
  const view=render(learner('first'));
  fireEvent.change(screen.getByLabelText('Answer'),{target:{value:'map'}});
  fireEvent.change(screen.getByRole('combobox'),{target:{value:'en'}});
  expect(screen.getByLabelText('Answer').value).toBe('map');
  view.rerender(learner('second'));expect(screen.getByRole('combobox').value).toBe('fil');
  view.rerender(learner('first'));expect(screen.getByRole('combobox').value).toBe('en');
});
