import {beforeEach,expect,it,vi} from 'vitest';
import {fireEvent,render,screen,waitFor} from '@testing-library/react';
import {MaterialReader} from './reader';
import {educatorNav} from './domain';
import {speak} from './speech';
let app, speechStatus = 'idle';
vi.mock('./context',()=>({useApp:()=>app}));
vi.mock('./speech',async original=>({...await original(),useSpeechState:()=>({status:speechStatus,error:''}),usePreparedSpeech:()=>({ready:true}),prepareSpeech:vi.fn(async()=>{}),stopSpeech:vi.fn(),speak:vi.fn(async()=>{})}));
const story={id:'story-fixture',title:'Story practice',kind:'story',grade_level:1,body:{pages:[{english:'The book is on the table.',filipino:'Ang aklat ay nasa mesa.'},{english:'The cat is under the chair.',filipino:'Nasa ilalim ng upuan ang pusa.'}]}};
beforeEach(()=>{
 speechStatus='idle';
 HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','')};
 HTMLDialogElement.prototype.close=function(){this.removeAttribute('open')};
 app={user:{grade_levels:[1]},child:{token:'student-test-token'},repository:{api:vi.fn(async(_,form)=>({transcript:form.get('expected_text'),matched_words:['the'],missing_words:[],word_results:[{word:'The',correct:true}]}))}};
});
it('gives pupil story browsing in both languages without a recording action',()=>{
 render(<MaterialReader material={story} student onClose={()=>{}}/>);
 expect(screen.queryByRole('button',{name:'Practice reading this story'})).toBeNull();
 expect(screen.getByText(story.body.pages[0].english)).toBeTruthy();
 fireEvent.click(screen.getByRole('button',{name:'Next',exact:true}));
 fireEvent.change(screen.getByRole('combobox',{name:'Reading language'}),{target:{value:'fil'}});
 expect(screen.getByText(story.body.pages[1].filipino)).toBeTruthy();
 expect(app.repository.api).not.toHaveBeenCalled();
});
it('keeps offline stories readable',()=>{
 render(<MaterialReader material={story} offlinePractice onClose={()=>{}}/>);
 expect(screen.getByText(story.body.pages[0].english)).toBeTruthy();
 expect(screen.queryByRole('button',{name:'Practice reading this story'})).toBeNull();
 expect(screen.getByRole('button',{name:'Next',exact:true})).toBeTruthy();
 expect(educatorNav.some(([key])=>key==='reading')).toBe(false);
});

it('saves a teacher story after every picture round and keeps both audio choices',async()=>{
 const onComplete=vi.fn(async()=>({adventure_passed:true,stars:1}));
 const initial={id:'story-step',kind:'story',reading_total:2,reading_checked:0};
 render(<MaterialReader material={story} student embedded guidedStep={initial}
   onComplete={onComplete} onClose={()=>{}}/>);
 expect(screen.queryByRole('button',{name:'Check my reading'})).toBeNull();
 fireEvent.click(screen.getByRole('button',{name:'Listen to the original'}));
 expect(speak).toHaveBeenCalledWith(story.body.pages[0].english,'en',false,true);
 fireEvent.click(screen.getByRole('button',{name:'Listen to the translation'}));
 expect(speak).toHaveBeenCalledWith(story.body.pages[0].filipino,'fil',false,true);
 expect(onComplete).not.toHaveBeenCalled();
 fireEvent.click(screen.getByRole('button',{name:'Cat',exact:true}));
 fireEvent.click(screen.getByRole('button',{name:'Next page'}));
 fireEvent.click(screen.getByRole('button',{name:'Dog',exact:true}));
 fireEvent.click(screen.getByRole('button',{name:'Next page'}));
 fireEvent.click(screen.getByRole('button',{name:'Bird',exact:true}));
 fireEvent.click(screen.getByRole('button',{name:'Finish activity'}));
 await waitFor(()=>expect(onComplete).toHaveBeenCalledWith({_visited_pages:[0,1]},expect.any(String)));
});
it('does not add story recording controls to lessons',()=>{
 render(<MaterialReader material={{...story,kind:'lesson'}} onClose={()=>{}}/>);
 expect(screen.queryByRole('button',{name:'Practice reading this story'})).toBeNull();
});
it('keeps a long story in short visible recording parts instead of repeating the full page',()=>{
 const longText='We read a wonderful story together in our classroom. '.repeat(12).trim();
 render(<MaterialReader material={{...story,body:{pages:[{english:longText,filipino:'Mahabang kuwento.'}]}}} onClose={()=>{}}/>);
 fireEvent.click(screen.getByRole('button',{name:'Practice reading this story'}));
 const text=screen.getByRole('textbox',{name:'Story words to read'});
 expect(text.value.length).toBeLessThanOrEqual(72);
 expect(text.value.split(/\s+/).length).toBeLessThanOrEqual(8);
 expect(screen.getByRole('combobox',{name:'Reading language'}).value).toBe('en');
 expect(document.querySelector('.story-art')).toBeNull();
 expect(document.querySelector('.bilingual')).toBeNull();
 const previous=text.value;
 fireEvent.click(screen.getByRole('button',{name:'Next part',exact:true}));
 expect(text.value).not.toBe(previous);
 expect(screen.getByRole('button',{name:'Check my reading'}).disabled).toBe(true);
});
it('shows one stop-reading control when practice is open',()=>{
 speechStatus='playing';
 render(<MaterialReader material={story} onClose={()=>{}}/>);
 expect(screen.getAllByRole('button',{name:'Stop reading',exact:true})).toHaveLength(1);
 fireEvent.click(screen.getByRole('button',{name:'Practice reading this story'}));
 expect(screen.getAllByRole('button',{name:'Stop reading',exact:true})).toHaveLength(1);
});
