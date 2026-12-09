import {useRef,useState} from 'react';
import {useApp} from '../context';
import {Button,Field,Notice,Select,useAction} from '../ui';
import {uiText,useUiLanguage} from '../i18n';
import {readingProfiles} from './mission-difficulty';
import {ReadingObservationFields,ReadingObservationHistory,readObservation} from './ReadingObservation';

export function TeacherEnglishAssessment({child}){
  useUiLanguage();
  const {repository,data,refresh}=useApp(),action=useAction();
  const [adding,setAdding]=useState(false),[notice,setNotice]=useState('');
  const sourceKey=useRef(null);
  const rows=data.records.filter(row=>row.kind==='english_assessment'&&row.data.child_id===child.id)
    .sort((a,b)=>String(b.data.assessment_date||'').localeCompare(String(a.data.assessment_date||''))||String(b.created_at||'').localeCompare(String(a.created_at||'')));

  function save(event){
    event.preventDefault();
    const fields=new FormData(event.currentTarget);
    action.run(async()=>{
      const observation=readObservation(fields);
      sourceKey.current||='english:'+crypto.randomUUID();
      await repository.rpc('save_english_assessment',{p_child_id:child.id,p_data:{
        source_key:sourceKey.current,source_title:String(fields.get('source')).trim(),assessment_date:fields.get('date'),
        reading_profile:fields.get('profile'),language:'en',notes:String(fields.get('notes')||'').trim(),
        ...(observation?{observation}:{}),
      }});
      await refresh();
      sourceKey.current=null;
      setAdding(false);
      setNotice(uiText('English assessment saved in the learner record.'));
    });
  }

  return <section className="teacher-placement" aria-label={uiText('English assessment')}>
    <h3>{uiText('English assessment')}</h3>
    <p>{uiText('Record English reading observations here. Each new learner begins with the tutorial.')}</p>
    {notice&&<Notice>{notice}</Notice>}{action.error&&<Notice error>{action.error}</Notice>}
    {!rows.length&&<Notice>{uiText('No English assessment recorded yet.')}</Notice>}
    <ReadingObservationHistory records={rows}/>
    <Button variant="secondary" disabled={action.busy} onClick={()=>setAdding(!adding)}>{uiText(adding?'Cancel assessment entry':'Record English assessment')}</Button>
    {adding&&<form className="form-stack panel" onSubmit={save}>
      <Field label="English assessment source" name="source" required minLength={3} maxLength={180} placeholder={uiText('Name of the actual school assessment')}/>
      <Field label="Assessment date" name="date" type="date" required/>
      <Select label="Source reading category" name="profile" required defaultValue="" values={[["","Choose the category recorded by the teacher"],...readingProfiles]}/>
      <ReadingObservationFields/>
      <Field label="Assessment notes"><textarea name="notes" rows={3} maxLength={1000}/></Field>
      <label className="checkbox"><input type="checkbox" required/>{uiText('I am recording an actual English assessment, not the Mother Tongue sheet.')}</label>
      <Button type="submit" disabled={action.busy}>{uiText('Save English assessment')}</Button>
    </form>}
  </section>;
}
