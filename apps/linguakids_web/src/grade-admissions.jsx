import {useEffect,useState} from 'react';
import {useApp} from './context';
import {uiText} from './i18n';
import {Button,Field,Modal,Notice,Select,useAction} from './ui';
export function GradeAdmissions(){
 const {repository,refresh}=useApp(),action=useAction();
 const [assignment,setAssignment]=useState(null),[replacement,setReplacement]=useState('');
 const [rows,setRows]=useState([]),[loading,setLoading]=useState(true),[error,setError]=useState(''),[release,setRelease]=useState(null),[notice,setNotice]=useState('');
 async function load(){setLoading(true);setError('');try{setRows(await repository.rpc('admin_grade_roster'));}catch(e){setError(e.message);}finally{setLoading(false);}}
 useEffect(()=>{load();},[repository]);
 const gradeTwo=rows.find(row=>row.grade_level===2);
 const gradeTwoRosterPending=!repository.preview&&gradeTwo?.student_count===0;
 return <section className="panel grade-admissions"><div className="section-heading"><div><h3>{uiText('Teacher registrations by grade')}</h3><p>{uiText('Teachers can register for the same grade. The school designates one adviser for each grade.')}</p></div></div>
 {loading&&<p role="status">{uiText('Loading grade registrations…')}</p>}
 {error&&<Notice error>{error}<Button variant="secondary" onClick={load}>{uiText('Try again')}</Button></Notice>}
 {notice&&<Notice>{notice}</Notice>}
 {!loading&&!error&&gradeTwoRosterPending&&<Notice>{uiText('Grade 2 school roster pending')}</Notice>}
 {!loading&&!error&&<div className="grade-admission-grid">{rows.map(row=><article key={row.profile_id||`grade-${row.grade_level}`}><h4>{uiText('Grade {0}',[row.grade_level])}</h4><p>{row.profile_id?(row.status==='suspended'?uiText('Suspended'):row.email_confirmed?uiText('Verified teacher'):uiText('Awaiting email confirmation')):uiText('No teacher registered yet.')}</p>{row.profile_id&&<><p>{row.name}</p><p>{row.email}</p><small>{uiText('Owned student profiles')}: {row.owned_student_count}</small></>}<div className="actions">
 {row.profile_id&&row.adviser_id===row.profile_id&&<strong>{uiText('Assigned adviser')}</strong>}
 {row.profile_id&&row.email_confirmed&&row.status==='active'&&!row.adviser_id&&<Button variant="secondary" onClick={()=>{
   setReplacement(row.profile_id);action.setError('');setAssignment({...row,previous:null});
 }}>{uiText('Assign adviser')}</Button>}
 {row.profile_id&&(row.adviser_id===row.profile_id||(!row.adviser_id&&row.owned_student_count>0))&&<Button variant="secondary" onClick={()=>{
   setReplacement('');action.setError('');setAssignment({...row,previous:row.profile_id});
 }}>{uiText('Replace adviser')}</Button>}
 {row.profile_id&&row.adviser_id!==row.profile_id&&<Button variant="secondary" onClick={()=>{action.setError('');setRelease(row);}}>{uiText(row.email_confirmed?'Close educator account':'Release pending registration')}</Button>}
 </div></article>)}</div>}
 {assignment&&<Modal title={uiText(assignment.previous?'Replace grade adviser':'Assign grade adviser')} onClose={()=>{if(!action.busy)setAssignment(null);}}>
  <form className="form-stack" onSubmit={event=>{
    event.preventDefault();
    const reason=String(new FormData(event.currentTarget).get('reason')).trim();
    action.run(async()=>{
      await repository.rpc('admin_set_grade_adviser',{p_grade:assignment.grade_level,p_previous:assignment.previous,
        p_next:replacement,p_reason:reason});
      setNotice(uiText('The grade adviser was saved.'));setAssignment(null);await load();await refresh();
    });
  }}>
   <p>{uiText('Grade {0}',[assignment.grade_level])}</p>
   {assignment.previous&&<p>{assignment.name} · {uiText('Student profiles and their learning history will move to the new adviser.')}</p>}
   <Select label={uiText('New adviser')} value={replacement} required onChange={event=>setReplacement(event.target.value)}
     values={[[ '', 'Choose an educator' ],...rows.filter(row=>row.grade_level===assignment.grade_level&&row.profile_id&&
       row.profile_id!==assignment.previous&&row.email_confirmed&&row.status==='active').map(row=>[row.profile_id,row.name+' · '+row.email])]} />
   <Field label="Reason" name="reason" required minLength={3} maxLength={500}/>
   {action.error&&<Notice error>{action.error}</Notice>}
   <Button type="submit" disabled={action.busy||!replacement}>{uiText('Save grade adviser')}</Button>
  </form>
 </Modal>}
 {release&&<Modal title={uiText(release.email_confirmed?'Close educator account':'Release pending registration')} onClose={()=>setRelease(null)}><form className="form-stack" onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);action.run(async()=>{await repository.api('/v1/admin/grades/'+release.grade_level+'/release',{expected_user_id:release.profile_id,mode:release.email_confirmed?'replace':'pending',reason:String(f.get('reason')).trim()});setNotice(uiText('The selected account was closed. Its student records were retained.'));setRelease(null);await load();await refresh();});}}>
 <p><strong>{release.email}</strong> · {uiText('Grade {0}',[release.grade_level])}</p><p>{uiText('This closes the selected login. The account’s student profiles and activity history are kept.')}</p><p>{uiText('Owned student profiles')}: {release.owned_student_count} · {uiText('Recorded activities')}: {release.owned_attempt_count}</p><Field label="Reason" name="reason" required minLength={3}/><label className="checkbox"><input type="checkbox" required/>{uiText('I confirm the selected grade and teacher account.')}</label>{action.error&&<Notice error>{action.error}</Notice>}<Button type="submit" disabled={action.busy}>{uiText('Confirm account closure')}</Button></form></Modal>}
 </section>;
}
export function AccountModeBanner(){
 const {user,data}=useApp();
 if(user?.account_kind==='review')return <div className="review-mode-banner" role="status">{uiText('Review / demonstration account · Grades 1–6 · Demo students and results')}</div>;
 if(user?.role==='administrator'&&data?.demo_students_hidden)return <div className="review-mode-banner">{uiText('Demonstration student records are excluded from school reports.')}</div>;
 return null;
}
