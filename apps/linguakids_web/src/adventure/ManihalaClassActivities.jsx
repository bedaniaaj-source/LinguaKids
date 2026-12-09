import { useEffect, useState } from 'react';
import { useApp } from '../context';
import { dateText, errorText } from '../domain';
import { uiText, useUiLanguage } from '../i18n';
import { MaterialReader } from '../reader';
import { Button, Empty, Field, Icon, Loading, Modal, Notice, Search, Select, Stats, useAction } from '../ui';
import { showWorkspaceSuccess, useWorkspaceConfirmation } from '../workspace-alerts';

const activityKinds = {
  lesson: ['Lesson', 'book'],
  story: ['Story', 'layers'],
  game: ['Game', 'game'],
  quiz: ['Quiz', 'check'],
};
const pupilPageSize = 8;
const dueDateFormatter = new Intl.DateTimeFormat('en-PH', { dateStyle: 'medium', timeZone: 'UTC' });

function AssignmentForm({ assignment, materials, onClose, onSave }) {
  const action = useAction();
  const [materialId, setMaterialId] = useState(assignment?.material_id ?? '');
  const [title, setTitle] = useState(assignment?.title ?? '');
  const [instructions, setInstructions] = useState(assignment?.instructions ?? '');
  const [dueDate, setDueDate] = useState(assignment?.due_date ?? '');
  const options = materials.map(material => [material.id, uiText('{0} · {1}', [uiText(activityKinds[material.kind][0]), material.title])]);
  if (assignment && !options.some(([value]) => value === materialId)) {
    options.unshift([assignment.material_id, assignment.title]);
  }
  const close = () => { if (!action.busy) onClose(); };
  const selectMaterial = event => {
    const selected = materials.find(material => material.id === event.target.value);
    setMaterialId(event.target.value);
    setTitle(selected?.title ?? '');
  };
  return <Modal title={uiText(assignment ? 'Edit class activity' : 'Assign a class activity')} onClose={close} className="educator-class-dialog">
    <form className="form-stack" onSubmit={event => {
      event.preventDefault();
      void action.run(async () => {
        await onSave({
          p_assignment_id: assignment?.id ?? null,
          p_material_id: materialId,
          p_title: title.trim(),
          p_instructions: instructions.trim(),
          p_due_date: dueDate || null,
        });
      });
    }}>
      <Select label="Published material" value={materialId} values={[['', 'Choose a material'], ...options]}
        onChange={selectMaterial} required disabled={Boolean(assignment) || action.busy} />
      <Field label="Activity title" value={title} onChange={event => setTitle(event.target.value)}
        maxLength={160} required disabled={action.busy} />
      <Field label="Instructions" hint="Optional instructions for the class">
        <textarea value={instructions} onChange={event => setInstructions(event.target.value)}
          maxLength={600} rows={3} disabled={action.busy} />
      </Field>
      <Field label="Due date" hint="Optional" type="date" value={dueDate} onChange={event => setDueDate(event.target.value)} disabled={action.busy} />
      <p>{uiText('This activity is assigned to every pupil on the official class roster.')}</p>
      {action.error && <Notice error>{action.error}</Notice>}
      <div className="modal-actions">
        <Button type="button" variant="secondary" onClick={close} disabled={action.busy}>{uiText('Cancel')}</Button>
        <Button type="submit" disabled={action.busy || !materialId || !title.trim()}>
          {uiText(action.busy ? 'Saving…' : 'Save activity')}
        </Button>
      </div>
    </form>
  </Modal>;
}

function AssignmentProgress({ assignment, pupils, onClose, onOpen, busy, error }) {
  const [pupilId, setPupilId] = useState('');
  const [pupilQuery, setPupilQuery] = useState('');
  const [page, setPage] = useState(1);
  const progress = new Map((assignment.progress ?? []).map(record => [record.pupil_id, record]));
  const availablePupils = pupils.filter(pupil => !progress.has(pupil.id));
  const pupil = availablePupils.find(entry => entry.id === pupilId);
  const query = pupilQuery.trim().toLocaleLowerCase();
  const matching = pupils.filter(entry => entry.nickname.toLocaleLowerCase().includes(query));
  const pages = Math.max(1, Math.ceil(matching.length / pupilPageSize));
  const current = Math.min(page, pages);
  const close = () => { if (!busy) onClose(); };
  return <Modal title={assignment.title} onClose={close} wide className="educator-class-dialog">
    <div className="form-stack educator-pupil-progress">
      <div className="educator-assignment-meter">
        <strong>{uiText('{0} of {1} pupils completed', [assignment.completed_count, assignment.pupil_count])}</strong>
        <progress aria-label={uiText('Class progress')} value={assignment.completed_count} max={Math.max(1, assignment.pupil_count)}/>
      </div>
      {assignment.instructions && <p>{assignment.instructions}</p>}
      {!assignment.archived_at && <div className="educator-supervised-card">
        <Select label="Pupil for supervised activity" value={pupil?.id ?? ''}
          onChange={event => setPupilId(event.target.value)} disabled={busy || !availablePupils.length}
          values={[['', availablePupils.length ? 'Choose a pupil' : 'No pupils awaiting completion'],
            ...availablePupils.map(entry => [entry.id, entry.nickname])]} />
        {pupil && <p className="educator-selected-pupil">{uiText('Selected pupil · {0}', [pupil.nickname])}</p>}
        <div className="actions">
          <Button type="button" icon="play" aria-label={uiText('Start supervised activity')}
            disabled={!pupil || busy} onClick={() => onOpen(assignment, pupil)}>
            {uiText('Start activity')}
          </Button>
          <Button type="button" variant="secondary" icon="eye" disabled={busy} onClick={() => onOpen(assignment)}>
            {uiText('Preview activity')}
          </Button>
        </div>
      </div>}
      {busy && <Loading text="Opening activity…" />}
      {error && <Notice error>{error}</Notice>}
      <div className="educator-roster-toolbar">
        <Search label="Search pupils" placeholder="Search pupil name" value={pupilQuery}
          onChange={value => { setPupilQuery(value); setPage(1); }}/>
        <span role="status">{uiText('{0} of {1} pupils', [matching.length, pupils.length])}</span>
      </div>
      {matching.length ? <div className="table-wrap educator-roster-wrap educator-pupil-results">
        <table role="table">
          <thead><tr><th scope="col">{uiText('Student')}</th><th scope="col">{uiText('Status')}</th>
            <th scope="col">{uiText('Completed on')}</th><th scope="col">{uiText('Score')}</th></tr></thead>
          <tbody>{matching.slice((current - 1) * pupilPageSize, current * pupilPageSize).map(entry => {
            const result = progress.get(entry.id);
            return <tr key={entry.id} data-has-result={Boolean(result)}>
              <th scope="row">{entry.nickname}</th>
              <td><span className="educator-activity-status" data-completed={Boolean(result)}>
                {uiText(result ? 'Completed' : 'Pending')}
              </span></td>
              <td className="educator-result-detail"><span className="educator-mobile-label" aria-hidden="true">{uiText('Completed on')}</span>
                {result ? dateText(result.completed_at) : '—'}</td>
              <td className="educator-result-detail"><span className="educator-mobile-label" aria-hidden="true">{uiText('Score')}</span>
                {result?.total_count > 0 ? uiText('{0} / {1}', [result.correct_count, result.total_count]) : '—'}</td>
            </tr>;
          })}</tbody>
        </table>
      </div> : <p>{uiText(query ? 'No pupils match your search.' : 'No pupils are listed for this grade.')}</p>}
      {pages > 1 && <nav className="workspace-pagination" aria-label={uiText('Pupil pages')}>
        <span role="status">{uiText('Page {0} of {1}', [current, pages])}</span>
        <div className="actions">
          <Button type="button" variant="secondary" disabled={current === 1} onClick={() => setPage(current - 1)}>{uiText('Previous')}</Button>
          <Button type="button" variant="secondary" disabled={current === pages} onClick={() => setPage(current + 1)}>{uiText('Next')}</Button>
        </div>
      </nav>}
    </div>
  </Modal>;
}

export function ManihalaClassActivities({ grade, pupils = [] }) {
  useUiLanguage();
  const { repository } = useApp();
  const [workspace, setWorkspace] = useState(null);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [tab, setTab] = useState('active');
  const [kind, setKind] = useState('');
  const [activityQuery, setActivityQuery] = useState('');
  const [editor, setEditor] = useState(null);
  const [assignmentId, setAssignmentId] = useState(null);
  const [reader, setReader] = useState(null);
  const openActivity = useAction();
  const archiveAction = useAction();
  const confirm = useWorkspaceConfirmation();
  const gradeNumber = Number(grade);
  const reload = () => setRevision(value => value + 1);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError('');
    repository.rpc('manihala_classroom_activity_list').then(result => {
      if (!cancelled) setWorkspace(result ?? { assignments: [] });
    }).catch(error => {
      if (!cancelled) setLoadError(errorText(error));
    }).finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => { cancelled = true; };
  }, [repository, gradeNumber, revision]);

  const assignments = (workspace?.assignments ?? []).filter(row => Number(row.grade_level) === gradeNumber);
  const materials = (workspace?.materials ?? []).filter(row =>
    Number(row.grade_level) === gradeNumber && Object.hasOwn(activityKinds, row.kind));
  const roster = (workspace?.pupils ?? pupils).filter(pupil => Number(pupil.grade_level) === gradeNumber);
  const active = assignments.filter(row => !row.archived_at);
  const archived = assignments.filter(row => row.archived_at);
  const tabRows = tab === 'active' ? active : archived;
  const query = activityQuery.trim().toLocaleLowerCase();
  const visible = tabRows.filter(row => (!kind || row.kind === kind) && row.title.toLocaleLowerCase().includes(query));
  const selected = assignments.find(row => row.id === assignmentId);
  const completed = active.reduce((total, row) => total + row.completed_count, 0);
  const assigned = active.reduce((total, row) => total + row.pupil_count, 0);

  async function save(params) {
    await repository.rpc('manihala_classroom_activity_save', { ...params, p_grade: gradeNumber });
    setEditor(null);
    setTab('active');
    reload();
    showWorkspaceSuccess(uiText('Class activity saved'));
  }

  async function archive(assignment) {
    await archiveAction.run(async () => {
      const result = await confirm({
        icon: 'warning',
        titleText: uiText('Archive this activity?'),
        text: uiText('Pupils can no longer submit this activity. Completed work stays in the reports.'),
        confirmButtonText: uiText('Archive'),
      });
      if (!result.isConfirmed) return;
      await repository.rpc('manihala_classroom_activity_archive', { p_assignment_id: assignment.id });
      reload();
      showWorkspaceSuccess(uiText('Class activity archived'));
    });
  }

  async function open(assignment, pupil = null) {
    await openActivity.run(async () => {
      const material = await repository.rpc('manihala_classroom_activity_material', { p_assignment_id: assignment.id });
      if (!material?.body) throw new Error(uiText('This activity could not be opened. Refresh the list and try again.'));
      setReader({ material, pupil, assignment });
    });
  }

  async function submit(answers) {
    const result = await repository.rpc('manihala_classroom_activity_submit', {
      p_assignment_id: reader.assignment.id,
      p_pupil_id: reader.pupil.id,
      p_assignment_revision: reader.material.assignment_revision,
      p_answers: answers,
    });
    reload();
    return result;
  }

  return <section className="panel educator-assignment-panel" id="class-activities">
    <div className="section-heading educator-assignment-heading">
      <div><h2>{uiText('Grade {0} class activities', [gradeNumber])}</h2>
        <p>{uiText('Assign work and review pupil progress.')}</p></div>
      <div className="actions">
        <Button type="button" variant="secondary" icon="refresh" disabled={loading} onClick={reload}>
          {uiText('Refresh')}
        </Button>
        <Button type="button" icon="plus" disabled={!materials.length || loading}
          onClick={() => setEditor({})}>{uiText('Assign activity')}</Button>
      </div>
    </div>
    {loading && !workspace && <Loading text="Loading class activities…" />}
    {loadError && <Notice error>{loadError}</Notice>}
    {archiveAction.error && <Notice error>{archiveAction.error}</Notice>}
    {workspace && <>
      <Stats items={[
        ['Active assignments', active.length, 'book'],
        ['Completed activities', completed, 'check'],
        ['Pending activities', assigned - completed, 'calendar'],
      ]} />
      <div className="educator-assignment-controls">
        <div className="educator-assignment-status" role="group" aria-label={uiText('Activity status')}>
          {[['active', 'Active', active.length], ['archived', 'Archived', archived.length]].map(([key, label, count]) =>
            <Button key={key} type="button" variant="ghost" aria-pressed={key === tab} onClick={() => setTab(key)}>
              {uiText(label)} <span aria-hidden="true">{count}</span>
            </Button>)}
        </div>
        <div className="educator-assignment-filters">
          <Search label="Search activities" placeholder="Find activity" value={activityQuery} onChange={setActivityQuery}/>
          <Select label="Activity type" value={kind} onChange={event => setKind(event.target.value)}
            values={[[ '', 'All types' ], ...Object.entries(activityKinds).map(([key, [label]]) => [key, label])]}/>
        </div>
      </div>
      {visible.length ? <div className="table-wrap educator-roster-wrap educator-assignment-list">
        <table role="table">
          <thead><tr>{['Activity', 'Class progress', 'Actions']
            .map(label => <th key={label} scope="col">{uiText(label)}</th>)}</tr></thead>
          <tbody>{visible.map(row => {
            const [label, icon] = activityKinds[row.kind] ?? ['Activity', 'folder'];
            return <tr key={row.id}>
              <th scope="row">
                <div className="educator-assignment-title">
                  <span className="educator-assignment-icon" data-kind={row.kind}><Icon name={icon}/></span>
                  <div>
                    <strong>{row.title}</strong>
                    <small>{uiText(label)}{' · '}{row.due_date ?
                      uiText('Due {0}', [dueDateFormatter.format(new Date(row.due_date))]) : uiText('No due date')}</small>
                  </div>
                </div>
              </th>
              <td><div className="educator-assignment-meter">
                <span>{uiText('{0}/{1} completed', [row.completed_count, row.pupil_count])}</span>
                <progress aria-label={uiText('Progress for {0}', [row.title])} value={row.completed_count}
                  max={Math.max(1, row.pupil_count)}/>
              </div></td>
              <td><div className="educator-row-actions">
                <Button type="button" variant="secondary" icon="chart" aria-label={uiText('View progress for {0}', [row.title])}
                  onClick={() => { openActivity.setError(''); setAssignmentId(row.id); }}>{uiText('View progress')}</Button>
                {!row.archived_at && <>
                  <Button type="button" variant="ghost" icon="edit" aria-label={uiText('Edit {0}', [row.title])}
                    disabled={archiveAction.busy} onClick={() => setEditor({ assignment: row })}>{uiText('Edit')}</Button>
                  <Button type="button" variant="ghost" icon="folder" aria-label={uiText('Archive {0}', [row.title])}
                    disabled={archiveAction.busy} onClick={() => archive(row)}>{uiText('Archive')}</Button>
                </>}
              </div></td>
            </tr>;
          })}</tbody>
        </table>
      </div> : tabRows.length ? <Empty title="No activities match your filters.">
        <Button type="button" variant="secondary" onClick={() => { setActivityQuery(''); setKind(''); }}>{uiText('Clear filters')}</Button>
      </Empty> : <Empty title={tab === 'active' ? 'No active class activities' : 'No archived class activities'}>
        {uiText(tab === 'active' ? 'Choose a published material to give the class its next activity.' : 'Archived activities will appear here.')}
      </Empty>}
    </>}
    {editor && <AssignmentForm assignment={editor.assignment} materials={materials} onSave={save} onClose={() => setEditor(null)} />}
    {selected && !reader && <AssignmentProgress assignment={selected} pupils={roster} onOpen={open}
      busy={openActivity.busy} error={openActivity.error} onClose={() => setAssignmentId(null)} />}
    {reader && <MaterialReader material={reader.material} onClose={() => setReader(null)}
      student={Boolean(reader.pupil)} previewOnly={!reader.pupil}
      classroomSession={reader.pupil ? { pupil: reader.pupil.nickname, instructions: reader.assignment.instructions } : undefined}
      onComplete={reader.pupil ? submit : undefined} />}
  </section>;
}
