import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../context';
import { dateText, reportedMaterialVersion } from '../domain';
import { assignedGrades } from '../grade-scope';
import { uiText, useUiLanguage } from '../i18n';
import { Button, Icon, Notice, Select } from '../ui';
import { DashboardLink } from '../dashboard-cards';
import { AdminPagination } from '../admin-workspace';
import { RecordedActivity } from '../recorded-activity';
import { useTeacherProgress } from './TeacherProgressContext';
import { ProgressLoadNotice } from './TeacherStudentProgress';
import { latestMissionQuiz, learnerProgress, mergeRecordedAttempts, quizPercent } from './teacher-progress';
import { TeacherStudentAccess } from './TeacherStudentAccess';
import { TeacherAnalytics } from './TeacherAnalytics';
import { ReadingLevels, SchoolMissionReport, schoolMissionRows } from './school-mission-report';
import './teacher-progress.css';

const attentionStates = ['quiz-retry', 'pending-scoring', 'reading-retry'];
const studentRecord = id => `/workspace/students?student=${encodeURIComponent(id)}`;

function MissionResults({ rows, loading, gradebook, missionScores, students }) {
  const [sort, setSort] = useState('attention');
  const [page, setPage] = useState(1);
  const pageSize = 4;
  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const byName = (a, b) => a.child.nickname.localeCompare(b.child.nickname);
  const byRecent = (a, b) => (Date.parse(b.summary.lastActivity) || 0) - (Date.parse(a.summary.lastActivity) || 0) || byName(a, b);
  const byAttention = (a, b) => Number(attentionStates.includes(b.summary.state)) - Number(attentionStates.includes(a.summary.state)) || byRecent(a, b);
  const visible = [...rows].sort({ attention: byAttention, name: byName, recent: byRecent }[sort])
    .slice((currentPage - 1) * pageSize, currentPage * pageSize);
  return (
    <section className="panel classroom-results" aria-labelledby="mission-results-title">
      <header className="dashboard-card-header">
        <div>
          <h3 id="mission-results-title">{uiText('Mission results')}</h3>
          <p>{uiText('See each learner’s current mission and latest graded mission quiz.')}</p>
        </div>
        <div className="actions">
          <Link className="button" to={missionScores}><Icon name="chart"/>{uiText('Review mission scores')}</Link>
          <Link className="button secondary" to={gradebook}><Icon name="table"/>{uiText('View gradebook')}</Link>
        </div>
      </header>
      {visible.length ? <>
        <div className="mission-results-tools">
          <Select label="Sort results" value={sort} onChange={event => { setSort(event.target.value); setPage(1); }}
            values={[['attention', 'Needs attention'], ['name', 'Student name'], ['recent', 'Last activity first']]}/>
          <Link to={students}>{uiText('View all students')} <span aria-hidden="true">→</span></Link>
        </div>
        <AdminPagination label="Mission result pages" page={currentPage} pageCount={pageCount} total={rows.length} pageSize={pageSize} onChange={setPage}/>
        <div className="mission-result-columns" aria-hidden="true">
          <span>{uiText('Student')}</span>
          <span>{uiText('Mission progress')}</span>
          <span>{uiText('Latest mission quiz')}</span>
        </div>
        <ul className="mission-result-list" role="list">
          {visible.map(({ child, learner, summary, result, levels }) => {
            const stage = summary.stage || (summary.state === 'completed'
              ? learner.adventure.stages.findLast(item => item.status === 'completed') : null);
            const attempt = result?.attempt;
            const passed = attempt && quizPercent(attempt) >= (learner.adventure.quiz_pass_percent ?? 80);
            const recorded = learner?.adventure?.quiz_pass_percent === 0;
            return (
              <li className="mission-result-row" key={child.id}>
                <Link className="mission-result-name" to={studentRecord(child.id)}>
                  <span className="mission-result-initial" aria-hidden="true">{child.nickname.slice(0, 1).toLocaleUpperCase()}</span>
                  <span><strong>{child.nickname}</strong><small>{uiText('Grade {0}', [child.grade_level])}</small><ReadingLevels rows={levels}/></span>
                  <Icon name="arrow" size={15}/>
                </Link>
                <div className="mission-result-stage">
                  {stage && <strong>{stage.title}</strong>}
                  <span className={`mission-status ${summary.state}`}>{uiText(loading && !learner ? 'Loading mission progress…' : summary.label)}</span>
                  {!!stage?.total && <>
                    <progress aria-label={uiText('Mission completion for {0}', [child.nickname])} value={stage.completed} max={stage.total}/>
                    <small>{uiText('{0} of {1} tasks done', [stage.completed, stage.total])}</small>
                  </>}
                </div>
                <div className="mission-result-score">
                  <span className="mission-result-mobile-label">{uiText('Latest mission quiz')}</span>
                  {attempt ? <>
                    <div className="mission-result-grade">
                      <strong>{attempt.correct_count}/{attempt.total_count}</strong>
                      <span className={`mission-status ${passed ? 'completed' : 'quiz-retry'}`}>{uiText(recorded ? 'Recorded' : passed ? 'Passed' : 'Needs another try')}</span>
                    </div>
                    <small>{result.stage.title} · v{reportedMaterialVersion(attempt)}</small>
                  </> : <small>{uiText(loading && !learner ? 'Loading results…' : !learner ? 'Progress unavailable' : 'No graded mission quiz yet')}</small>}
                </div>
              </li>
            );
          })}
        </ul>
      </> : <p className="dashboard-empty">{uiText('Add students to start monitoring mission progress.')}</p>}
    </section>
  );
}

export function TeacherHome() {
  useUiLanguage();
  const { data, user } = useApp();
  const progress = useTeacherProgress();
  const loading = progress.loading || !progress.updatedAt;
  const grades = assignedGrades(user);
  const [grade, setGrade] = useState(grades.length === 1 ? String(grades[0]) : '');
  const [analytics, showAnalytics] = useState(false);
  const forGrade = path => grade ? `${path}${path.includes('?') ? '&' : '?'}grade=${grade}` : path;
  const children = data.children.filter(child => child.active && grades.includes(Number(child.grade_level)) && (!grade || Number(child.grade_level) === Number(grade)));
  const allAttempts = mergeRecordedAttempts(data.attempts, progress.learners.flatMap(learner => learner.quiz_attempts || []));
  const byStudent = new Map();
  for (const attempt of allAttempts) {
    if (!byStudent.has(attempt.child_id)) byStudent.set(attempt.child_id, []);
    byStudent.get(attempt.child_id).push(attempt);
  }
  const childrenById = new Map(children.map(child => [child.id, child]));
  const rows = schoolMissionRows(children, data.records, allAttempts).map(({ child, levels }) => {
    const learner = progress.byChild.get(child.id);
    const attempts = byStudent.get(child.id) || [];
    return { child, levels, learner, summary: learnerProgress(learner, attempts), result: latestMissionQuiz(learner, attempts) };
  });
  const known = rows.filter(row => row.learner);
  const attention = known.filter(row => attentionStates.includes(row.summary.state));
  const count = predicate => known.length ? known.filter(predicate).length : children.length ? '—' : 0;
  const metrics = [
    ['Active students', children.length, 'users', '/workspace/students?profile=active'],
    ['In progress', count(row => row.summary.state === 'in-progress'), 'layers', '/workspace/students?profile=active&mission=in-progress'],
    ['Needs attention', children.length && !known.length ? '—' : attention.length, 'bell', '/workspace/students?profile=active&mission=needs-attention'],
    ['Finished all assigned missions', count(row => row.summary.state === 'completed'), 'check', '/workspace/students?profile=active&mission=completed'],
  ];
  const recent = allAttempts
    .filter(attempt => childrenById.has(attempt.child_id) && attempt.assessment_type !== 'pending_online_scoring')
    .sort((a, b) => Date.parse(b.completed_at) - Date.parse(a.completed_at)).slice(0, 5);
  const classGrades = (grade ? [Number(grade)] : grades).filter(value => children.some(child => Number(child.grade_level) === value));
  const announcements = data.records.filter(record => record.kind === 'announcement' && record.status === 'published');
  const gradebook = forGrade('/workspace/reports');
  const students = forGrade('/workspace/students?profile=active');
  const name = user.name?.trim();

  return (
    <div className="teacher-class-dashboard dashboard-refresh">
      <header className="dashboard-hero">
        <div className="dashboard-hero-lead">
          <div>
            <h2>{name ? uiText('Welcome, Ma’am/Sir {0}!', [name]) : uiText('Welcome back, educator')}</h2>
            <p>{uiText('Track mission progress and see who needs help in your class.')}</p>
          </div>
          <img className="dashboard-hero-art" src="/assets/landing-reading-garden-v1.webp" alt="" width="320" height="180"/>
        </div>
        <div className="dashboard-hero-actions">
          <TeacherStudentAccess grade={grade} dashboard/>
          <DashboardLink to={students} title="Student roster" description="Find a pupil" icon="users" tone="neutral"/>
        </div>
      </header>
      <div className="dashboard-controls">
          <Select label="Class grade" value={grade} onChange={event => setGrade(event.target.value)}
            values={grades.length === 1 ? grades.map(g => [String(g), `Grade ${g}`]) : [['', 'All my grades'], ...grades.map(g => [String(g), `Grade ${g}`])]}/>
          <Button type="button" variant={analytics ? 'secondary' : undefined} icon={analytics ? 'back' : 'chart'}
            onClick={() => showAnalytics(!analytics)}>{uiText(analytics ? 'Back to mission results' : 'Class analytics')}</Button>
      </div>

      <div className="teacher-class-metrics">
        {metrics.map(([label, value, icon, href]) => (
          <Link key={label} to={forGrade(href)}>
            <span className="teacher-metric-icon"><Icon name={icon}/></span>
            <div><strong>{value}</strong><span>{uiText(label)}</span></div>
          </Link>
        ))}
      </div>

      {!!progress.updatedAt && known.length < children.length &&
        <Notice>{uiText('Progress loaded for {0} of {1} students. Missing records are not counted as zero progress.', [known.length, children.length])}</Notice>}
      {!analytics && <div className="adult-dashboard-grid">
        <MissionResults key={grade} rows={rows} loading={loading} gradebook={gradebook}
          missionScores={forGrade('/workspace/reports?view=mission-scores')} students={students}/>
        <div className="dashboard-side">
          <RecordedActivity attempts={allAttempts.filter(attempt => childrenById.has(attempt.child_id))}/>
          <section className="panel dashboard-grade-card">
            <header className="dashboard-card-header">
              <div><h3>{uiText('Mission completion by grade')}</h3><p>{uiText('Completed tasks in the assigned sequence')}</p></div>
              <span className="dashboard-chart-icon"><Icon name="chart"/></span>
            </header>
            <div className="teacher-grade-progress">
              {classGrades.map(value => {
                const gradeRows = rows.filter(row => Number(row.child.grade_level) === value);
                const done = gradeRows.reduce((sum, row) => sum + row.summary.completed, 0);
                const total = gradeRows.reduce((sum, row) => sum + row.summary.total, 0);
                const available = gradeRows.every(row => row.learner) && total > 0;
                return <div key={value}>
                  <div><strong>{uiText('Grade {0}', [value])}</strong><span>{available ? `${done}/${total} ${uiText('tasks')}` : uiText(loading ? 'Loading mission progress…' : 'Progress unavailable')}</span></div>
                  {available && <progress aria-label={uiText('Grade {0} task completion', [value])} max={total} value={done}/>}
                </div>;
              })}
              {!classGrades.length && <p className="dashboard-empty">{uiText('Add students to start monitoring mission progress.')}</p>}
            </div>
          </section>
          <section className="panel dashboard-shortcuts">
            <header className="dashboard-card-header"><h3>{uiText('Classroom shortcuts')}</h3></header>
            <nav className="teacher-home-actions" aria-label={uiText('Classroom shortcuts')}>
              <Link className="button secondary" to={forGrade('/workspace/students')}><Icon name="users"/>{uiText('Students & missions')}</Link>
              <Link className="button secondary" to={forGrade('/workspace/journey?view=levels')}><Icon name="layers"/>{uiText('Arrange grade missions')}</Link>
            </nav>
          </section>
        </div>
      </div>}
      <ProgressLoadNotice/>

      {analytics && <>
      <div className="class-analytics-target">
        <TeacherAnalytics rows={rows} attempts={allAttempts} grade={grade}/>
        <SchoolMissionReport key={grade} children={children} records={data.records} attempts={allAttempts} grade={grade}/>
      </div>

      <section className="panel teacher-recent-activity">
        <header className="dashboard-card-header">
          <div><h3>{uiText('Recent learning activity')}</h3><p>{uiText('Latest saved results for the selected grade')}</p></div>
        </header>
        {recent.length ? <div className="table-wrap"><table>
          <thead><tr>{['Student', 'Activity', 'Result', 'Recorded'].map(label => <th key={label} scope="col">{uiText(label)}</th>)}</tr></thead>
          <tbody>{recent.map(attempt => <tr key={attempt.submission_id || attempt.id}>
            <td><Link to={studentRecord(attempt.child_id)}>{childrenById.get(attempt.child_id).nickname}</Link></td>
            <td>{attempt.material_title}<small className="student-id">{uiText(attempt.activity_kind || 'Activity')} · v{reportedMaterialVersion(attempt)}</small></td>
            <td>{attempt.activity_kind === 'quiz' && quizPercent(attempt) !== null ? `${attempt.correct_count}/${attempt.total_count}` : uiText('Completed task')}</td>
            <td>{dateText(attempt.completed_at)}</td>
          </tr>)}</tbody>
        </table></div> : <p className="dashboard-empty">{uiText('No recorded activities for this selection yet.')}</p>}
      </section>
      </>}
      {announcements.length > 0 && <details className="panel teacher-help">
        <summary>{uiText('Announcements')} ({announcements.length})</summary>
        {announcements.map(record => <Notice key={record.id}><strong>{record.title}</strong><br/>{record.data.details}</Notice>)}
      </details>}
    </div>
  );
}
