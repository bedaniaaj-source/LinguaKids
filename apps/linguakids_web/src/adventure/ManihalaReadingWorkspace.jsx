import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useApp } from '../context';
import { assignedGrades } from '../grade-scope';
import { errorText, grades as schoolGrades, learningShelf } from '../domain';
import { uiText, useUiLanguage } from '../i18n';
import { MaterialReader } from '../reader';
import { Button, Icon, Loading, Modal, Notice, Select } from '../ui';
import { ManihalaClassActivities } from './ManihalaClassActivities';
import { ClassReadingOverview } from './ClassReadingOverview';
import { DashboardLink } from '../dashboard-cards';
import { RosterProfileConfirmation, TeacherStudentAccess, useRosterStudentSession } from './TeacherStudentAccess';
import { ReadingLevels, readingLevelsByStudent, SchoolMissionReport } from './school-mission-report';

export function useManihalaReadingWorkspace(enabled = true) {
  const { repository, user, data } = useApp();
  const [result, setResult] = useState({ loading: true });
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    setResult({ loading: true });
    repository.rpc('manihala_educator_reading_workspace').then(value => {
      if (!cancelled) setResult({ value });
    }).catch(error => {
      if (!cancelled) setResult({ error: errorText(error) });
    });
    return () => { cancelled = true; };
  }, [repository, user.id, data, revision, enabled]);
  return { ...result, retry: () => setRevision(previous => previous + 1) };
}

export function adviserAccountStatus(adviser) {
  if (!adviser.profile_id) return { tone: 'pending', label: 'Registration pending' };
  if (adviser.status === 'suspended') return { tone: 'inactive', label: 'Suspended' };
  if (adviser.verified) return { tone: 'verified', label: 'Verified teacher' };
  return { tone: 'pending', label: 'Awaiting email confirmation' };
}

export function ManihalaAdviserDirectory() {
  useUiLanguage();
  const { value, loading, error, retry } = useManihalaReadingWorkspace();
  const [params, setParams] = useSearchParams();
  const grade = schoolGrades.includes(Number(params.get('grade'))) ? params.get('grade') : '';
  const advisers = value?.advisers?.filter(adviser => !grade || Number(adviser.grade_level) === Number(grade));
  return <section className="panel grade-admissions staff-grade-directory">
    <div className="section-heading">
      <div><h2>{uiText('Manihala grade advisers')}</h2><p>{uiText('Registration and email verification for the designated teachers in Grades 1–6.')}</p></div>
      <Select label="Grade filter" value={grade} onChange={event => {
        const next = new URLSearchParams(params);
        if (event.target.value) next.set('grade', event.target.value);
        else next.delete('grade');
        setParams(next, { replace: true });
      }} values={ [['','All grades'],...schoolGrades.map(level=>[level,uiText('Grade {0}', [level])])] }/>
    </div>
    {loading && <Loading/>}
    {error && <Notice error>{error} <Button variant="secondary" onClick={retry}>{uiText('Try again')}</Button></Notice>}
    {!!advisers?.length && <div className="table-wrap"><table>
      <thead><tr>{['Grade', 'Teacher', 'Pupils on school list', 'Account status'].map(label => <th scope="col" key={label}>{uiText(label)}</th>)}</tr></thead>
      <tbody>{advisers.map(adviser => <tr key={adviser.grade_level}>
        <td>{adviser.grade_level}</td>
        <th scope="row">{adviser.name}</th>
        <td>{adviser.school_roll_count ?? '—'}</td>
        <td>{uiText(adviserAccountStatus(adviser).label)}</td>
      </tr>)}</tbody>
    </table></div>}
    {advisers?.length === 0 && <p>{uiText('No adviser on file for this grade.')}</p>}
  </section>;
}

const practiceKinds = [
  ['lesson', 'Lesson'],
  ['story', 'Story'],
  ['game', 'Game'],
];

function PupilPracticePreview({ pupil, materials, onClose }) {
  const [material, setMaterial] = useState(null);
  const eligible = learningShelf(materials).filter(item =>
    item.grade_level === pupil.grade && item.status === 'published');
  const activities = practiceKinds.flatMap(([kind, label]) => {
    const item = eligible.find(entry => entry.kind === kind);
    return item ? [{ item, label }] : [];
  });
  if (material) return <MaterialReader key={material.id} material={material} previewOnly onClose={() => setMaterial(null)}/>;
  return <Modal title={uiText('Practice for {0}', [pupil.nickname])} onClose={onClose}>
    <p>{uiText('Grade {0} practice · Educator demo preview', [pupil.grade])}</p>
    {activities.length ? <ul className="stack">
      {activities.map(({ item, label }) => <li key={item.id}>
        <Button type="button" variant="secondary" onClick={() => setMaterial(item)}>
          {uiText('{0} · {1}', [uiText(label), item.title])}
        </Button>
      </li>)}
    </ul> : <p>{uiText('No published practice materials are available for this grade.')}</p>}
  </Modal>;
}

export function TeacherStudentsPage({ renderProfiles }) {
  useUiLanguage();
  const { data } = useApp();
  const { value, loading, error, retry } = useManihalaReadingWorkspace();
  const [params] = useSearchParams();
  const [preview, setPreview] = useState(null);
  const [profile, setProfile] = useState(null);
  const session = useRosterStudentSession();
  const { action, reset, review, start } = session;
  if (loading) return <Loading/>;
  if (error) return <Notice error>{error} <Button variant="secondary" onClick={retry}>{uiText('Try again')}</Button></Notice>;
  if (value?.roster_source !== 'school_list') return renderProfiles(false);

  const grade = Number(value.grade_level);
  const roster = value.children.filter(child => child.active && !child.is_demo && Number(child.grade_level) === grade);
  const profileRequested = data.children.some(child =>
    child.id === params.get('student') && Number(child.grade_level) === grade);
  const profilesView = params.get('view') === 'profiles';
  if (params.get('view') === 'saved-profiles' || profileRequested) return <>
    <Link className="button secondary" to="/workspace/students?view=profiles"><Icon name="back"/>{uiText('Learning profiles')}</Link>
    {renderProfiles(true)}
  </>;

  return <div className="teacher-class-dashboard educator-classroom">
    <header className="educator-classroom-heading">
      <div className="educator-classroom-identity">
        <span className="educator-classroom-emblem"><Icon name="users" size={30}/></span>
        <div>
          <p className="educator-classroom-eyebrow">{uiText('Manihala Elementary School')}</p>
          <h2>{uiText('Grade {0} student roster', [grade])}</h2>
          <div className="educator-classroom-meta">
            <span><Icon name="calendar" size={16}/>{uiText('School year 2026–2027')}</span>
          </div>
        </div>
      </div>
      <div className="actions">
        <TeacherStudentAccess grade={grade} roster={roster} records={value.records}/>
        <Link className="button secondary" to={profilesView ? '/workspace/students' : '/workspace/students?view=profiles'}>
          <Icon name={profilesView ? 'back' : 'user'}/>{uiText(profilesView ? 'Back to official roster' : 'Learning profiles')}
        </Link>
        {profilesView && <Link className="button secondary" to="/workspace/students?view=saved-profiles">
          <Icon name="user"/>{uiText('Manage saved profiles')}
        </Link>}
        <Link className="button" to="/workspace/home?view=class-activities">
          <Icon name="layers"/>{uiText('Class activities')}
        </Link>
      </div>
    </header>
    <SchoolMissionReport key={`${grade}:${profilesView}`} children={roster} records={value.records ?? []} grade={grade}
      educatorLayout rosterOnly onPractice={profilesView ? undefined : setPreview}
      onProfile={profilesView ? pupil => { reset(); setProfile(pupil); } : undefined}/>
    {preview && roster.some(child => child.id === preview.key) &&
      <PupilPracticePreview pupil={preview} materials={data.materials ?? []} onClose={() => setPreview(null)}/>}
    {profilesView && profile && roster.some(child => child.id === profile.key) &&
      <Modal title={profile.nickname} className="educator-class-dialog" onClose={() => { if (!action.busy) setProfile(null); }}>
        {review ? <RosterProfileConfirmation key={review.pupil.id} session={session}/> : <>
        <p>{uiText('Grade {0}', [grade])}</p>
        <h3>{uiText('Recorded reading profile')}</h3>
        <ReadingLevels rows={profile.levels} showMissing/>
        {profile.levels.some(row => row.data.source_title) && <ul>
          {[...new Set(profile.levels.map(row => row.data.source_title).filter(Boolean))]
            .map(source => <li key={source}>{source}</li>)}
        </ul>}
        {action.error && <Notice error>{action.error}</Notice>}
        <Button type="button" icon="graduation" disabled={action.busy}
          onClick={() => void start({ id: profile.key, nickname: profile.nickname })}
        >{uiText(action.busy ? 'Opening student view…' : 'Start student session')}</Button>
        </>}
      </Modal>}
  </div>;
}

export function TeacherReadingDashboard() {
  useUiLanguage();
  const { data, user } = useApp();
  const { value, loading, error, retry } = useManihalaReadingWorkspace();
  const grades = assignedGrades(user);
  const [selectedGrade, setGrade] = useState('');
  const [params] = useSearchParams();
  const officialRoster = value?.roster_source === 'school_list';
  const showingActivities = officialRoster && params.get('view') === 'class-activities';
  const showingAssessments = params.get('view') === 'assessments';
  const grade = value?.grade_level || selectedGrade || (grades.length === 1 ? grades[0] : '');
  const name = value?.name || user.name;
  const children = (value?.children ?? data.children).filter(child =>
    child.active && !child.is_demo && grades.includes(Number(child.grade_level)) &&
    (!grade || Number(child.grade_level) === Number(grade)));
  const records = value?.records ?? data.records ?? [];
  const readingLevels = readingLevelsByStudent(children, records);
  const assessed = children.filter(child => readingLevels.get(child.id)?.length).length;
  const coverage = children.length > 0 ? Math.round(assessed / children.length * 100) : 0;
  const childIds = new Set(children.map(child => child.id));
  const latestResult = (data.attempts ?? []).reduce((latest, attempt) => {
    if (!childIds.has(attempt.child_id) || !Number.isFinite(Date.parse(attempt.completed_at))) return latest;
    return !latest || Date.parse(attempt.completed_at) > Date.parse(latest) ? attempt.completed_at : latest;
  }, null);

  return <div className="teacher-class-dashboard educator-classroom teacher-reading-home dashboard-refresh">
    {grade && <div className="dashboard-context">
      <span><Icon name="graduation" size={17}/>{uiText('Grade {0}', [grade])}</span>
      {officialRoster && <span><Icon name="calendar" size={16}/>{uiText('School year 2026–2027')}</span>}
    </div>}
    <header className="dashboard-hero">
      <div className="dashboard-hero-lead">
        <div>
          <h2>{name ? uiText('Welcome, Ma’am/Sir {0}!', [name]) : uiText('Welcome back, educator')}</h2>
          <p>{uiText(showingActivities ? 'Classroom activities' : 'Classroom reading assessments')}</p>
          {!loading && !error && <ul className="dashboard-metrics">
            <li><Icon name="users" size={16}/>{uiText('{0} pupils', [children.length])}</li>
            {children.length > 0 && <li><Icon name="check" size={16}/>{uiText('{0}% assessed', [coverage])}</li>}
          </ul>}
        </div>
        <img className="dashboard-hero-art" src="/assets/landing-reading-garden-v1.webp" alt="" width="320" height="180"/>
      </div>
      <div className="dashboard-hero-actions">
        {!value && grades.length > 1 && <Select label="Class grade" value={grade} onChange={event => setGrade(event.target.value)}
          values={[[ '', 'All my grades' ], ...grades.map(level => [level, uiText('Grade {0}', [level])])]}/>}
        <TeacherStudentAccess grade={grade} roster={officialRoster ? children : undefined} records={records} dashboard/>
        <DashboardLink to="/workspace/students" title="Student roster" description="Find a pupil" icon="users" tone="neutral"/>
      </div>
    </header>
    <div className="dashboard-shortcut-grid">
      <DashboardLink to="/workspace/home?view=assessments" title="Reading assessments"
        description="Results by pupil" icon="book" tone="violet"/>
      {officialRoster && <DashboardLink to="/workspace/home?view=class-activities" title="Class activities"
        description="Assignments and results" icon="game" tone="teal"/>}
      <DashboardLink to="/workspace/resources" title="Learning resources"
        description="Lessons and teaching materials" icon="folder" tone="rose"/>
      <DashboardLink to={officialRoster ? '/workspace/students?view=profiles' : '/workspace/students'}
        title="Learning profiles" description="Reading levels and pupil records" icon="chart" tone="amber"/>
    </div>
    {(showingActivities || showingAssessments) && <div>
      <Link className="dashboard-return" to="/workspace/home"><Icon name="back" size={16}/>{uiText('Back to overview')}</Link>
    </div>}
    {loading ? <Loading/> : <>
      {error && <Notice error>{error} <Button variant="secondary" onClick={retry}>{uiText('Try again')}</Button></Notice>}
      {!error && (showingActivities ? <ManihalaClassActivities grade={grade} pupils={children}/> :
        <ClassReadingOverview key={`${grade}:${showingAssessments}`} children={children} records={records}
          attempts={data.attempts} dashboard={!showingAssessments}/>)}
      {!error && !showingActivities && !showingAssessments && latestResult && <section className="panel dashboard-recent">
        <div><h3>{uiText('Recent activity')}</h3><p>{uiText('Latest recorded activity')} · <time dateTime={latestResult}>
          {new Intl.DateTimeFormat('en-PH', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(latestResult))}
        </time></p></div><Icon name="calendar" size={22}/>
      </section>}
    </>}
  </div>;
}
