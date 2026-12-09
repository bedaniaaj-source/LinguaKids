import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../context';
import { dateText, errorText, grades } from '../domain';
import { uiText, useUiLanguage } from '../i18n';
import { Badge, Button, Empty, Icon, Loading, Modal, Notice, Select, Stats } from '../ui';
import { showWorkspaceSuccess } from '../workspace-alerts';

const activityKinds = {
  lesson: 'Lesson',
  story: 'Story',
  game: 'Game',
  quiz: 'Quiz',
  activity: 'Activity',
  worksheet: 'Worksheet',
};

function useActivityMonitor() {
  const { repository, user } = useApp();
  const [state, setState] = useState({ loading: true, value: null, error: '' });
  const refresh = useRef(null);

  useEffect(() => {
    let active = true;
    let inFlight = false;
    let seenEvents;

    async function sync() {
      if (inFlight || document.hidden) return;
      inFlight = true;
      setState(current => ({ ...current, loading: true, error: '' }));
      try {
        const value = await repository.rpc('manihala_classroom_activity_list');
        if (!active) return;
        const events = value?.latest_events ?? [];
        if (seenEvents) {
          const news = events.filter(event => !seenEvents.has(event.id));
          if (news.length) {
            const newest = news[0];
            const label = newest.kind === 'completed' ? 'Activity completed' : 'New classroom assignment';
            showWorkspaceSuccess(news.length === 1
              ? uiText('{0} · Grade {1}', [uiText(label), newest.grade_level])
              : uiText('{0} new classroom updates', [news.length]));
          }
        }
        seenEvents ??= new Set();
        for (const event of events) seenEvents.add(event.id);
        setState({ loading: false, value, error: '' });
      } catch (error) {
        if (active) setState(current => ({ ...current, loading: false, error: errorText(error) }));
      } finally {
        inFlight = false;
      }
    }

    refresh.current = sync;
    void sync();
    const poll = window.setInterval(sync, 30_000);
    document.addEventListener('visibilitychange', sync);
    return () => {
      active = false;
      refresh.current = null;
      window.clearInterval(poll);
      document.removeEventListener('visibilitychange', sync);
    };
  }, [repository, user?.id]);

  return { ...state, reload: () => refresh.current?.() };
}

function AssignmentDetails({ assignment, pupils, onClose }) {
  const [page, setPage] = useState(1);
  const pageSize = 10;
  const classPupils = pupils.filter(pupil => Number(pupil.grade_level) === Number(assignment.grade_level));
  const pages = Math.max(1, Math.ceil(classPupils.length / pageSize));
  const current = Math.min(page, pages);
  const progress = new Map((assignment.progress ?? []).map(result => [result.pupil_id, result]));
  const showsScore = assignment.kind === 'quiz' || [...progress.values()].some(result => result.total_count > 0);
  const columns = ['Student', 'Status', 'Completed on', ...(showsScore ? [assignment.kind === 'quiz' ? 'Quiz score' : 'Activity score'] : [])];
  return <Modal title={assignment.title} onClose={onClose} wide>
    <p>{uiText('Grade {0}', [assignment.grade_level])} · {uiText(activityKinds[assignment.kind] ?? 'Activity')}</p>
    {assignment.instructions && <p>{assignment.instructions}</p>}
    <div className="table-wrap"><table>
      <thead><tr>
        {columns.map(label => <th scope="col" key={label}>{uiText(label)}</th>)}
      </tr></thead>
      <tbody>{classPupils.slice((current - 1) * pageSize, current * pageSize).map(pupil => {
        const result = progress.get(pupil.id);
        return <tr key={pupil.id}>
          <th scope="row">{pupil.nickname}</th>
          <td>{uiText(result?.completed_at ? 'Completed' : 'Awaiting completion')}</td>
          <td>{dateText(result?.completed_at)}</td>
          {showsScore && <td>{result?.total_count > 0 ? `${result.correct_count}/${result.total_count}` : '—'}</td>}
        </tr>;
      })}</tbody>
    </table></div>
    {pages > 1 && <nav className="workspace-pagination" aria-label={uiText('Pupil pages')}>
      <span>{uiText('Page {0} of {1}', [current, pages])}</span>
      <div className="actions">
        <Button type="button" variant="secondary" disabled={current === 1} onClick={() => setPage(current - 1)}>{uiText('Previous')}</Button>
        <Button type="button" variant="secondary" disabled={current === pages} onClick={() => setPage(current + 1)}>{uiText('Next')}</Button>
      </div>
    </nav>}
  </Modal>;
}

function RecentActivityUpdates({ events }) {
  return <section>
    <div className="section-heading"><h3>{uiText('Recent classroom updates')}</h3></div>
    {events.length ? <ul className="stack">{events.slice(0, 5).map(event => <li key={event.id}>
      <strong>{uiText('Grade {0}', [event.grade_level])}</strong> · {event.kind === 'completed'
        ? uiText('{0} completed {1}', [event.pupil_name || uiText('A pupil'), event.activity_title])
        : uiText('Assigned {0}', [event.activity_title])}
      {' · '}<small>{dateText(event.occurred_at)}</small>
    </li>)}</ul> : <p>{uiText('No classroom updates yet.')}</p>}
  </section>;
}

export function ManihalaAdminActivityMonitor({ compact = false, initialGrade }) {
  useUiLanguage();
  const { value, loading, error, reload } = useActivityMonitor();
  const [grade, setGrade] = useState(() => grades.includes(Number(initialGrade)) ? Number(initialGrade) : 1);
  const [showArchived, setShowArchived] = useState(false);
  const [selected, setSelected] = useState(null);
  const assignments = value?.assignments ?? [];
  const pupils = value?.pupils ?? [];
  const active = assignments.filter(assignment => !assignment.archived_at);
  const visible = (showArchived ? assignments : active).filter(assignment => Number(assignment.grade_level) === grade);
  const selectedAssignment = assignments.find(assignment => assignment.id === selected);
  const summary = grades.map(level => {
    const activities = active.filter(assignment => Number(assignment.grade_level) === level);
    return {
      level,
      pupils: pupils.filter(pupil => Number(pupil.grade_level) === level).length,
      activities: activities.length,
      completed: activities.reduce((sum, assignment) => sum + (Number(assignment.completed_count) || 0), 0),
    };
  });
  return <section id="manihala-class-activity-monitor" className="panel manihala-admin-activities">
    <div className="section-heading">
      <div>
        <h2>{uiText('Manihala classroom activities')}</h2>
        <p>{uiText('Monitor assignments and recorded completions across Grades 1–6.')}</p>
      </div>
      <div className="actions">
        {compact && <Link className="button secondary" to={'/workspace/reports?view=class-activities' + (initialGrade ? '&grade=' + initialGrade : '')}>
          <Icon name="chart"/>{uiText('Class activities')}
        </Link>}
        <Button type="button" icon="refresh" variant="secondary" disabled={loading} onClick={reload}>{uiText('Refresh')}</Button>
      </div>
    </div>
    {loading && !value && <Loading text="Loading classroom activities…"/>}
    {error && <Notice error>{error}</Notice>}
    {!loading && !error && !value && <Empty title="Classroom activities are unavailable."/>}
    {value && <>
      <Stats items={[
        ['Pupils on school list', pupils.length, 'users'],
        ['Active assignments', active.length, 'book'],
        ['Recorded completions', summary.reduce((sum, row) => sum + row.completed, 0), 'check'],
      ]}/>
      {!compact && <>
      <div className="table-wrap"><table>
        <thead><tr>{['Grade', 'Pupils', 'Active assignments', 'Recorded completions'].map(label =>
          <th scope="col" key={label}>{uiText(label)}</th>)}</tr></thead>
        <tbody>{summary.map(row => <tr key={row.level}>
          <th scope="row"><Button type="button" variant={grade === row.level ? undefined : "secondary"} aria-pressed={grade === row.level}
            onClick={() => setGrade(row.level)}>{uiText('Grade {0}', [row.level])}</Button></th>
          <td>{row.pupils}</td><td>{row.activities}</td><td>{row.completed}</td>
        </tr>)}</tbody>
      </table></div>
      <div className="section-heading">
        <h3>{uiText('Grade {0} assignments', [grade])}</h3>
        <Select label="Assignment status" value={showArchived ? 'all' : 'active'} onChange={event => setShowArchived(event.target.value === 'all')}
          values={[[ 'active', 'Active only' ], [ 'all', 'Include archived' ]]}/>
      </div>
      {visible.length ? <div className="table-wrap"><table>
        <thead><tr>{['Activity', 'Type', 'Status', 'Class progress', 'Details'].map(label =>
          <th scope="col" key={label}>{uiText(label)}</th>)}</tr></thead>
        <tbody>{visible.map(assignment => <tr key={assignment.id}>
          <th scope="row">{assignment.title}</th>
          <td>{uiText(activityKinds[assignment.kind] ?? 'Activity')}</td>
          <td><Badge>{uiText(assignment.archived_at ? 'Archived' : 'Assigned')}</Badge></td>
          <td>{uiText('{0}/{1} completed', [assignment.completed_count, assignment.pupil_count])}</td>
          <td><Button type="button" variant="secondary" aria-label={uiText('View progress for {0}', [assignment.title])}
            onClick={() => setSelected(assignment.id)}>{uiText('View progress')}</Button></td>
        </tr>)}</tbody>
      </table></div> : <Empty title="No assignments in this grade."/>}
      </>}
      <RecentActivityUpdates events={value.latest_events ?? []}/>
      {selectedAssignment && <AssignmentDetails key={selectedAssignment.id} assignment={selectedAssignment} pupils={pupils} onClose={() => setSelected(null)}/>}
    </>}
  </section>;
}
