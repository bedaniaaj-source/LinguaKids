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
import { quizPercent } from './teacher-progress';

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
  ['game', 'Game'],
  ['lesson', 'Lesson'],
  ['story', 'Story'],
  ['quiz', 'Quiz'],
];

export function recommendedPupilPractice(pupil, materials, attempts) {
  const currentLevels = new Map();
  const sortedLevels = [...pupil.levels].sort((a, b) =>
    String(b.data.assessment_date ?? '').localeCompare(String(a.data.assessment_date ?? '')));
  for (const {data} of sortedLevels) {
    if (!currentLevels.has(data.language)) currentLevels.set(data.language, data.reading_profile);
  }
  const pupilIds = new Set([pupil.key, pupil.childId].filter(Boolean));
  const quiz = attempts.filter(attempt => pupilIds.has(attempt.child_id) && attempt.activity_kind === 'quiz' &&
    quizPercent(attempt) !== null && Number.isFinite(Date.parse(attempt.completed_at)))
    .sort((a, b) => Date.parse(b.completed_at) - Date.parse(a.completed_at))[0];
  const scoresNeedPractice = quiz && quizPercent(quiz) < 75;
  const levels = [...currentLevels.values()];
  const needsWordPractice = levels.some(level =>
    /beginner|beginning|emerging|developing|frustration|non[- ]?passer|refresher/i.test(level));
  const needsGuidedPractice = levels.some(level => /transitioning|instructional|grades? below/i.test(level));
  const readyForStory = levels.length > 0 && levels.every(level =>
    /^(reading )?at grade level|^independent|^fluent/i.test(level));
  const kind = needsWordPractice ? 'game' : needsGuidedPractice || scoresNeedPractice ? 'lesson' :
    readyForStory ? 'story' : null;
  const preferred = kind === 'game' ? materials.find(item => item.kind === kind &&
    /match|word|salita|pares/i.test(item.title)) : undefined;
  return { suggestion: preferred ?? materials.find(item => item.kind === kind), quiz };
}

function PupilPracticePreview({ pupil, materials, attempts, onClose }) {
  const { repository } = useApp();
  const [material, setMaterial] = useState(null);
  const [classQuizzes, setClassQuizzes] = useState([]);
  useEffect(() => {
    let current = true;
    repository.rpc('manihala_classroom_activity_list').then(result => {
      if (!current) return;
      setClassQuizzes((result?.assignments ?? []).filter(row =>
        row.kind === 'quiz' && Number(row.grade_level) === pupil.grade
      ).flatMap(row => (row.progress ?? []).filter(attempt => attempt.pupil_id === pupil.key).map(attempt => ({
        ...attempt, child_id: pupil.key, activity_kind: 'quiz',
      }))));
    }).catch(() => {});
    return () => { current = false; };
  }, [repository, pupil.grade, pupil.key]);
  const eligible = learningShelf(materials).filter(item =>
    item.grade_level === pupil.grade && item.status === 'published');
  const {suggestion, quiz} = recommendedPupilPractice(pupil, eligible, [...attempts, ...classQuizzes]);
  const activities = practiceKinds.flatMap(([kind, label]) => {
    const item = eligible.find(entry => entry.kind === kind);
    return item ? [{ item, label }] : [];
  });
  if (material) return <MaterialReader key={material.id} material={material} previewOnly onClose={() => setMaterial(null)}/>;
  return <Modal title={uiText('Practice for {0}', [pupil.nickname])} onClose={onClose}>
    <p>{uiText('Grade {0} practice', [pupil.grade])}</p>
    <ReadingLevels rows={pupil.levels} showMissing/>
    {quiz && <p>{uiText('Latest scored quiz · {0}%', [Math.round(quizPercent(quiz))])}</p>}
    {suggestion && <div className="panel stack">
      <strong>{uiText('Recommended practice')}</strong>
      <Button type="button" variant="secondary" icon="eye" onClick={() => setMaterial(suggestion)}>
        {suggestion.title}
      </Button>
      <p>{uiText('Preview this recommendation or choose another activity below.')}</p>
    </div>}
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
    <Link className="dashboard-return" to="/workspace/students?view=profiles"><Icon name="back" size={16}/>{uiText('Learning profiles')}</Link>
    {renderProfiles(true)}
  </>;

  return <div className="teacher-class-dashboard educator-classroom educator-roster-page dashboard-refresh">
    <header className="dashboard-hero dashboard-page-hero">
      <div className="dashboard-hero-lead">
        <div>
          <h2>{uiText('Grade {0} student roster', [grade])}</h2>
          <p>{uiText('Manihala Elementary School')}</p>
          <div className="dashboard-context">
            <span><Icon name="calendar" size={16}/>{uiText('School year 2026–2027')}</span>
          </div>
        </div>
        <span className="dashboard-page-icon"><Icon name="users" size={28}/></span>
      </div>
      <div className="dashboard-hero-actions">
        <TeacherStudentAccess grade={grade} roster={roster} records={value.records} dashboard/>
        <DashboardLink to={profilesView ? '/workspace/students' : '/workspace/students?view=profiles'}
          title={profilesView ? 'Back to official roster' : 'Learning profiles'} icon={profilesView ? 'back' : 'user'} tone="amber"/>
        {profilesView && <DashboardLink to="/workspace/students?view=saved-profiles" title="Manage saved profiles" icon="user" tone="violet"/>}
        <DashboardLink to="/workspace/home?view=class-activities" title="Class activities" icon="layers" tone="teal"/>
      </div>
    </header>
    <SchoolMissionReport key={`${grade}:${profilesView}`} children={roster} records={value.records ?? []} grade={grade}
      educatorLayout rosterOnly onPractice={profilesView ? undefined : setPreview}
      onProfile={profilesView ? pupil => { reset(); setProfile(pupil); } : undefined}/>
    {preview && roster.some(child => child.id === preview.key) &&
      <PupilPracticePreview pupil={preview} materials={data.materials ?? []} attempts={data.attempts ?? []}
        onClose={() => setPreview(null)}/>}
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
        <Button type="button" variant="secondary" icon="eye" disabled={action.busy}
          onClick={() => { setPreview(profile); setProfile(null); }}>
          {uiText('Preview practice')}
        </Button>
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
