import {beforeEach,expect,it,vi} from 'vitest';
import {fireEvent,render,screen,within} from '@testing-library/react';
const state=vi.hoisted(()=>({context:null}));
vi.mock('./context',()=>({useApp:()=>state.context}));
import {GradeAdmissions,AccountModeBanner} from './grade-admissions';
beforeEach(()=>{
 HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','');};HTMLDialogElement.prototype.close=function(){this.removeAttribute('open');};
 state.context={repository:{rpc:vi.fn(async()=>[{grade_level:1,student_count:10}]),api:vi.fn()},refresh:vi.fn()};
});
it('recovers a failed roster load without hiding the error',async()=>{
 const repo=state.context.repository;repo.rpc.mockRejectedValueOnce(new Error('Roster unavailable'));
 render(<GradeAdmissions/>);await screen.findByRole('alert');fireEvent.click(screen.getByRole('button',{name:'Try again'}));
 await screen.findByText('No teacher registered yet.');expect(repo.rpc).toHaveBeenCalledTimes(2);
});
it('shows direct registration availability without invitation controls or stale approved-email data',async()=>{
 const repo=state.context.repository;repo.rpc.mockResolvedValue([{grade_level:1,student_count:10,approved_email:'old@school.edu.ph',invitation_ready:true}]);
 render(<GradeAdmissions/>);await screen.findByText('No teacher registered yet.');
 expect(screen.queryByRole('button',{name:'Authorize teacher'})).toBeNull();
 expect(screen.queryByRole('button',{name:'Reissue invitation'})).toBeNull();
 expect(screen.queryByText('old@school.edu.ph')).toBeNull();
 expect(repo.rpc).toHaveBeenCalledExactlyOnceWith('admin_grade_roster');
});
it('retains a failed replacement reason and retries the exact selected account',async()=>{
 const repo=state.context.repository;repo.rpc.mockResolvedValue([{grade_level:2,email:'first@school.edu.ph',profile_id:'first-id',email_confirmed:true,owned_student_count:3,owned_attempt_count:1},{grade_level:2,email:'t@school.edu.ph',profile_id:'selected-id',email_confirmed:false,owned_student_count:12,owned_attempt_count:4}]);repo.api.mockRejectedValueOnce(new Error('Removal interrupted')).mockResolvedValueOnce({grade_level:2});
 render(<GradeAdmissions/>);await screen.findByText('first@school.edu.ph');fireEvent.click(await screen.findByRole('button',{name:'Release pending registration'}));
 let modal=within(screen.getByRole('dialog'));fireEvent.change(modal.getByLabelText('Reason'),{target:{value:'Abandoned registration'}});fireEvent.click(modal.getByRole('checkbox'));
 fireEvent.submit(screen.getByRole('dialog').querySelector('form'));await screen.findByText('Removal interrupted');expect(modal.getByLabelText('Reason').value).toBe('Abandoned registration');expect(state.context.refresh).not.toHaveBeenCalled();
 fireEvent.submit(screen.getByRole('dialog').querySelector('form'));await screen.findByText('The selected account was closed. Its student records were retained.');expect(repo.api).toHaveBeenLastCalledWith('/v1/admin/grades/2/release',{expected_user_id:'selected-id',mode:'pending',reason:'Abandoned registration'});
});
it('labels the all-grade demonstration identity',()=>{
 state.context.user={role:'educator',account_kind:'review'};render(<AccountModeBanner/>);expect(screen.getByRole('status').textContent).toMatch(/demonstration.*Grades 1–6/);
});
it('assigns a replacement adviser through the grade roster',async()=>{
 const repo=state.context.repository;
 repo.rpc.mockImplementation(async name=>name==='admin_grade_roster'?[
   {grade_level:1,profile_id:'old',adviser_id:'old',name:'Previous',email_confirmed:true,status:'active'},
   {grade_level:1,profile_id:'new',adviser_id:'old',name:'Replacement',email_confirmed:true,status:'active'},
 ]:1);
 render(<GradeAdmissions/>);
 fireEvent.click(await screen.findByRole('button',{name:'Replace adviser'}));
 const dialog=within(screen.getByRole('dialog'));
 fireEvent.change(dialog.getByRole('combobox',{name:'New adviser'}),{target:{value:'new'}});
 fireEvent.change(dialog.getByLabelText('Reason'),{target:{value:'New school assignment'}});
 fireEvent.click(dialog.getByRole('button',{name:'Save grade adviser'}));
 await screen.findByText('The grade adviser was saved.');
 expect(repo.rpc).toHaveBeenCalledWith('admin_set_grade_adviser',{p_grade:1,p_previous:'old',p_next:'new',p_reason:'New school assignment'});
 expect(repo.api).not.toHaveBeenCalled();
});

it('labels Grade 2 as awaiting its school roster when there are no real profiles',async()=>{
 const repo=state.context.repository;
 const roster=screenGradeCount=>[
   {grade_level:1,student_count:2,profile_id:null},
   {grade_level:2,student_count:screenGradeCount,profile_id:'grade-2',name:'Grade 2 teacher',email_confirmed:true,status:'active'},
 ];
 repo.rpc.mockResolvedValue(roster(0));
 const view=render(<GradeAdmissions/>);
 expect(await screen.findByText('Grade 2 school roster pending')).toBeTruthy();
 view.unmount();
 repo.rpc.mockResolvedValue(roster(3));render(<GradeAdmissions/>);
 await screen.findByText('Grade 2 teacher');
 expect(screen.queryByText('Grade 2 school roster pending')).toBeNull();
});
