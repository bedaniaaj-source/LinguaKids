import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useApp } from '../context';
import { errorText, homeFor } from '../domain';
import { assignedGrades } from '../grade-scope';
import { uiText, useUiLanguage } from '../i18n';
import { Button, Icon, Loading, Modal, Notice, Search, Select, useAction } from '../ui';
import { AdventureMap } from './AdventureMap';
import { pupilNameMatches, ReadingLevels, readingLevelsByStudent } from './school-mission-report';
import { StudentLanguageProvider } from './student-language';

function previewLink(grade) {
  return grade ? `/student-preview?grade=${grade}` : '/student-preview';
}

export function useRosterStudentSession() {
  const { openStudent, repository } = useApp();
  const navigate = useNavigate();
  const action = useAction();
  const [review, setReview] = useState(null);

  function reset() {
    setReview(null);
    action.setError('');
  }

  function start(pupil, selection = {}) {
    return action.run(async () => {
      const result = await repository.api(
        `/v1/manihala/pupils/${encodeURIComponent(pupil.id)}/learning-profile`, selection,
      );
      if (result.child_id) {
        await openStudent(result.child_id);
        navigate('/student');
      } else if (result.candidates?.length) {
        setReview({ pupil, candidates: result.candidates });
      } else {
        throw new Error(uiText('The learning profile could not be opened right now. Try again.'));
      }
    });
  }

  return { action, reset, review, start };
}

export function RosterProfileConfirmation({ session }) {
  const [selected, setSelected] = useState('');
  const { action, reset, review, start } = session;
  const options = review.candidates.filter(candidate => candidate.active).map(candidate => [
    candidate.id,
    [candidate.nickname, candidate.created_at?.slice(0, 10), candidate.id.slice(-8)].filter(Boolean).join(' · '),
  ]);
  return <div className="form-stack">
    <p>{uiText('Confirm which saved profile belongs to {0} before opening their old progress.', [review.pupil.nickname])}</p>
    {options.length ? <Select label="Saved learning profile" disabled={action.busy}
      value={selected} onChange={event => setSelected(event.target.value)}
      values={[[ '', 'Choose a saved profile' ], ...options]}/> :
      <Notice>{uiText('Saved profiles are archived. Reactivate the correct one in Manage saved profiles.')}</Notice>}
    {action.error && <Notice error>{action.error}</Notice>}
    <div className="actions student-picker-actions">
      <Button type="button" disabled={!selected || action.busy}
        onClick={() => void start(review.pupil, { legacy_child_id: selected })}>{uiText('Confirm and open profile')}</Button>
      <Button type="button" variant="secondary" disabled={action.busy}
        onClick={() => void start(review.pupil, { create_new: true })}>{uiText('Create separate profile')}</Button>
      <Button type="button" variant="secondary" disabled={action.busy} onClick={reset}>{uiText('Back')}</Button>
    </div>
  </div>;
}

export function TeacherStudentAccess({ grade, roster, records = [], dashboard = false }) {
  useUiLanguage();
  const { data, openStudent, user } = useApp();
  const navigate = useNavigate();
  const session = useRosterStudentSession();
  const { action, reset, review, start } = session;
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState('');
  const [query, setQuery] = useState('');
  const grades = assignedGrades(user);
  const profiles = (data?.children ?? []).filter(child => child.active &&
    (!child.is_demo || user.account_kind === 'review') &&
    (!child.adult_id || child.adult_id === user.id) &&
    grades.includes(Number(child.grade_level)) && (!grade || Number(child.grade_level) === Number(grade)))
    .sort((first, second) => first.nickname.localeCompare(second.nickname));
  const schoolPupils = roster?.filter(child => child.active && grades.includes(Number(child.grade_level)) &&
    (!grade || Number(child.grade_level) === Number(grade)))
    .sort((first, second) => first.nickname.localeCompare(second.nickname, undefined, { sensitivity: 'base' }));
  const pupils = schoolPupils ?? profiles;
  const pupil = pupils.find(child => child.id === selected);
  const filtered = schoolPupils?.filter(child => pupilNameMatches(child.nickname, query));
  const levels = schoolPupils ? readingLevelsByStudent(schoolPupils, records) : null;
  function close() {
    if (!action.busy) setOpen(false);
  }
  return <>
    <Button type="button" icon="graduation" className={dashboard ? 'dashboard-shortcut' : ''}
      data-tone={dashboard ? 'primary' : undefined} aria-label={dashboard ? uiText('Open student view') : undefined} onClick={() => {
      reset();
      if (!pupils.length) navigate(previewLink(grade));
      else { setSelected(''); setQuery(''); setOpen(true); }
    }}>{dashboard ? <span><strong>{uiText('Student view')}</strong><small>{uiText('Open classroom learning')}</small></span>
      : uiText('Open student view')}</Button>
    {open && <Modal title={uiText('Open student view')} onClose={close} className="educator-class-dialog educator-student-picker-dialog">
      {review ? <RosterProfileConfirmation key={review.pupil.id} session={session}/> : <div className="form-stack">
        <p>{uiText('Choose a pupil so their mission progress is saved to their profile.')}</p>
        {schoolPupils ? <>
          <Search label="Search pupils" placeholder="Search pupil name" value={query} onChange={setQuery}/>
          <span role="status">{uiText('{0} of {1} pupils', [filtered.length, schoolPupils.length])}</span>
          {filtered.length ? <fieldset className="educator-pupil-picker" disabled={action.busy}>
            <legend className="visually-hidden">{uiText('Choose a pupil')}</legend>
            {filtered.map(child => <label key={child.id} className="educator-pupil-option">
              <input type="radio" name="class-pupil" checked={selected === child.id} onChange={() => setSelected(child.id)}
                aria-label={child.nickname}/>
              <span><strong>{child.nickname}</strong>
                <ReadingLevels rows={levels.get(child.id)} showMissing/>
              </span>
            </label>)}
          </fieldset> : <Notice>{uiText('No pupils match your search.')}</Notice>}
          {pupil && <p>{uiText('Selected pupil: {0}', [pupil.nickname])}</p>}
        </> : <Select label="Student learning profile" value={pupil?.id ?? ''} onChange={event => setSelected(event.target.value)}
          disabled={action.busy} values={[[ '', 'Choose a pupil' ], ...profiles.map(child => [child.id, child.nickname])]}/>}
        {action.error && <Notice error>{action.error}</Notice>}
        <div className="actions student-picker-actions">
          <Button type="button" icon="arrow" disabled={!pupil || action.busy} onClick={() => {
            if (schoolPupils) void start(pupil);
            else void action.run(async () => {
              await openStudent(pupil.id);
              navigate('/student');
            });
          }}>{uiText(action.busy ? 'Opening student view…' : 'Start student session')}</Button>
          {!action.busy && <Link className="button secondary" to={previewLink(grade)}>{uiText('Preview without saving')}</Link>}
        </div>
      </div>}
    </Modal>}
  </>;
}

export function TeacherStudentPreview({ Reader }) {
  useUiLanguage();
  const { data, user, repository, locked, ready, dataError, refresh } = useApp();
  const [params] = useSearchParams();
  const [revision, retry] = useState(0);
  const [loaded, setLoaded] = useState(null);
  const [completed, setCompleted] = useState(() => new Set());
  const [selected, setSelected] = useState(null);
  const navigate = useNavigate();
  const permits = assignedGrades(user);
  const requested = Number(params.get('grade'));
  const grade = permits.includes(requested) ? requested : permits[0];
  const authorized = ready && !locked && user?.role === 'educator' && user.status === 'active';
  useEffect(() => {
    if (!authorized || !grade) return;
    let cancelled = false;
    setLoaded(null);
    setSelected(null);
    setCompleted(new Set());
    repository.rpc('educator_adventure', { p_grade: grade }).then(path => {
      if (!cancelled) setLoaded({ grade, path });
    }).catch(problem => {
      if (!cancelled) setLoaded({ grade, error: errorText(problem) });
    });
    return () => { cancelled = true; };
  }, [authorized, grade, repository, revision, user?.id]);

  if (!ready) return <Loading/>;
  if (locked) return <Navigate to="/student" replace/>;
  if (!authorized) return <Navigate to={user ? homeFor(user) : '/login?role=educator'} replace/>;

  const current = loaded?.grade === grade ? loaded : null;
  const materials = new Map((data?.materials ?? [])
    .filter(item => Number(item.grade_level) === grade && (item.status === 'published' || item.status === 'classroom'))
    .map(item => [item.id, item]));
  const stages = (current?.path?.stages ?? []).flatMap(stage => {
    const steps = stage.steps.filter(step => {
      const material = materials.get(step.material_id);
      return material && material.version === step.material_version;
    });
    return steps.length ? [{ ...stage, steps }] : [];
  });
  const next = stages.flatMap(stage => stage.steps).find(step => !completed.has(step.id));
  const adventure = {
    revision: current?.path?.revision,
    quiz_pass_percent: 0,
    current_step_id: next?.id ?? null,
    stages: stages.map(stage => {
      const done = stage.steps.filter(step => completed.has(step.id)).length;
      return {
        ...stage, completed: done, total: stage.steps.length,
        status: done === stage.steps.length ? 'completed' : stage.steps.some(step => step.id === next?.id) ? 'active' : 'locked',
        steps: stage.steps.map(step => ({ ...step, status: completed.has(step.id) ? 'completed' :
          step.id === next?.id ? 'current' : 'locked' })),
      };
    }),
  };
  const back = () => navigate('/workspace/home');
  const error = current?.error || dataError;
  return <>
    <div className="educator-preview-bar">
      <Link className="button secondary" to="/workspace/home"><Icon name="back"/>{uiText('Back to educator dashboard')}</Link>
      <div><strong>{uiText('Grade {0} student preview', [grade])}</strong>
        <small>{uiText('Preview progress is temporary.')}</small></div>
    </div>
    {error ? <Notice error>{error} <Button type="button" variant="secondary" onClick={() => {
      if (dataError) void refresh();
      retry(value => value + 1);
    }}>{uiText('Try again')}</Button></Notice> : grade && (!current || !data) ? <Loading/> :
      !adventure.stages.length ? <Notice>{uiText('No mission materials are ready for this grade.')}</Notice> :
      <StudentLanguageProvider learnerId={`educator-preview-${user.id}`}>
        <AdventureMap student={{ id: 'classroom-preview', nickname: uiText('Class preview'), grade_level: grade }}
          adventure={adventure} stars={0} connection="online" classroomPreview openActiveStep
          onStart={setSelected} onReplay={setSelected} onTeacher={back}/>
        {selected && materials.has(selected.material_id) && <Reader key={selected.id} student previewOnly
          material={materials.get(selected.material_id)} initialGameMode={selected.mode || 'matching'}
          onClose={() => setSelected(null)} onComplete={() => {
            setCompleted(previous => new Set([...previous, selected.id]));
            return { preview: true };
          }}/>}
      </StudentLanguageProvider>}
  </>;
}
