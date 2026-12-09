import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeAll, expect, it } from 'vitest';
import { ClassReadingOverview } from './ClassReadingOverview';
import { SchoolMissionReport, schoolMissionRows } from './school-mission-report';

beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function() { this.open = true; };
  HTMLDialogElement.prototype.close ??= function() { this.open = false; };
});

const children = [
  { id: 'active', nickname: 'Sample Student', grade_level: 1, active: true },
  { id: 'archived', nickname: 'Archived Student', grade_level: 1, active: false },
];
const data = { child_id: 'active', language: 'fil', reading_profile: 'Developing' };
const records = [{ id: 'reading', kind: 'school_reading_profile', data }];
const graded = {
  id: 'quiz-score', child_id: 'active', completed_at: '2026-12-02T02:00:00Z',
  activity_kind: 'quiz', adventure_step_id: 'mission-quiz', material_title: 'Mission quiz',
  material_id: 'quiz', material_version: 1, correct_count: 0, total_count: 5,
};

it('shares real mission scores and reading levels for active learners', () => {
  const attempts = [
    graded,
    { ...graded, id: 'older', completed_at: '2026-12-01T02:00:00Z', correct_count: 5 },
    { ...graded, id: 'archived-score', child_id: 'archived' },
    { ...graded, id: 'loose-quiz', adventure_step_id: undefined },
    { ...graded, id: 'queued', adventure_step_id: 'pending', assessment_type: 'pending_online_scoring' },
  ];
  const rows = schoolMissionRows(children, records, attempts);
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ activities: 1, latestQuiz: graded, levels: [{ data }] });
});

it('orders the actual reading profiles within the same assessment without making quiz scores', () => {
  const importedRoster = [
    { ...data, id: 'import-a', pupil_key: 'source-a', name: 'Imported Learner A', grade_level: 1, child_id: null, source_title: 'Filipino assessment' },
    { ...data, id: 'import-b', pupil_key: 'source-b', name: 'Imported Learner B', grade_level: 1, child_id: null, source_title: 'Filipino assessment', reading_profile: 'Reading at Grade Level' },
    { ...data, id: 'import-c', pupil_key: 'source-c', name: 'Imported Learner C', grade_level: 1, child_id: null, source_title: 'Screening assessment', reading_profile: 'GST Passer' },
  ];
  render(<SchoolMissionReport children={children} records={records} attempts={[graded]} grade="1" importedRoster={importedRoster}/>);
  expect(within(screen.getByRole('table')).getByText('0/5')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Reading rankings' }));
  const ranking = within(screen.getByRole('table'));
  expect(ranking.getAllByRole('rowheader').map(cell => cell.textContent)).toEqual(['Imported Learner B', 'Imported Learner A']);
  expect(ranking.queryByText(/^[0-9]+\/[0-9]+$/)).toBeNull();
  expect(screen.queryByRole('button', { name: 'Sample analytics' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Imported school roster' }));
  expect(screen.getAllByText('Pending roster match')).toHaveLength(3);
});

it('ranks the latest recorded attempt within a grade and quiz version', () => {
  const roster = [
    ...children,
    { id: 'peer', nickname: 'Same Grade Learner', grade_level: 1, active: true },
    { id: 'different-grade', nickname: 'Other Grade Learner', grade_level: 2, active: true },
    { id: 'no-result', nickname: 'Reading Baseline Only', grade_level: 1, active: true },
  ];
  const attempts = [
    { ...graded, id: 'older-high', correct_count: 5, completed_at: '2026-12-01T02:00:00Z' },
    { ...graded, correct_count: 3 },
    { ...graded, id: 'peer', child_id: 'peer', correct_count: 3 },
    { ...graded, id: 'archived', child_id: 'archived', correct_count: 5 },
    { ...graded, id: 'different-grade', child_id: 'different-grade', correct_count: 5 },
    { ...graded, id: 'different-version', material_version: 2, correct_count: 5 },
  ];
  render(<SchoolMissionReport children={roster} records={records} attempts={attempts}/>);
  fireEvent.click(screen.getByRole('button', { name: 'Mission rankings' }));
  const choices = screen.getByRole('combobox', { name: 'Ranked mission quiz' });
  expect(within(choices).getAllByRole('option')).toHaveLength(3);
  const ranking = within(screen.getByRole('table'));
  expect(ranking.getAllByRole('cell', { name: '1', exact: true })).toHaveLength(2);
  expect(ranking.getAllByText('3/5')).toHaveLength(2);
  expect(ranking.queryByText('5/5')).toBeNull();
  for (const name of ['Archived Student', 'Other Grade Learner', 'Reading Baseline Only']) {
    expect(ranking.queryByText(name)).toBeNull();
  }
});

it('shows saved reading-assessment totals alongside the recorded mission counts', () => {
  const early = { id: 'no-mission', nickname: 'Alphabetically first', grade_level: 1, active: true };
  const importedRoster = [
    { ...data, id: 'folio', pupil_key: 'unlinked', name: 'Imported Reader', grade_level: 1, child_id: null },
  ];
  render(<SchoolMissionReport children={[early, ...children]} records={records} attempts={[graded]} grade="1" importedRoster={importedRoster}/>);
  expect(screen.getByText('Pupils with reading levels', { exact: true })).toBeTruthy();
  const rows = within(screen.getByRole('table')).getAllByRole('row');
  expect(within(rows[1]).getByText('Sample Student')).toBeTruthy();
  expect(within(rows[2]).getByText('No saved activities')).toBeTruthy();
  expect(screen.getByText(/1 imported pupil needs a classroom link/)).toBeTruthy();
});

it('counts reading participation once per pupil and includes pupils without assessment results', () => {
  const importedRoster = [
    { ...data, id: 'english', pupil_key: 'one-pupil', name: 'School Reader', grade_level: 1, language: 'en' },
    { ...data, id: 'filipino', pupil_key: 'one-pupil', name: 'School Reader', grade_level: 1, language: 'fil' },
  ];
  const extra = { id: 'no-reading', nickname: 'Classroom Learner', grade_level: 1, active: true };
  render(<SchoolMissionReport children={[...children, extra]} records={records} attempts={[]} importedRoster={importedRoster} initialView="school"/>);
  const metric = name => within(screen.getByText(name, { exact: true }).closest('.stat')).getByRole('strong').textContent;
  expect(metric('Pupils with assessment evidence')).toBe('1');
  expect(metric('Reading assessment records')).toBe('2');
  expect(screen.getByText('Reading assessment recorded')).toBeTruthy();
  fireEvent.change(screen.getByRole('combobox', { name: 'Pupil roster' }), { target: { value: 'classroom' } });
  expect(metric('Pupils on selected roster')).toBe('2');
  expect(metric('Pupils without an assessment on file')).toBe('1');
  expect(screen.getByText('Result not supplied')).toBeTruthy();
});

it('opens an individual record with saved mission scores and keeps queued attempts out', () => {
  render(<ClassReadingOverview children={[children[0]]} records={records} attempts={[
    graded,
    { ...graded, id: 'queued', material_id: 'queued', assessment_type: 'pending_online_scoring', material_title: 'Queued quiz' },
    { ...graded, id: 'other', child_id: 'archived', material_id: 'other', material_title: 'Other pupil' },
  ]}/>);
  fireEvent.click(screen.getByRole('button', { name: 'Sample Student' }));
  const record = within(screen.getByRole('dialog', { name: 'Sample Student' }));
  expect(record.getByText('Filipino · Developing')).toBeTruthy();
  expect(record.getByText('0/5 · 0%')).toBeTruthy();
  expect(record.queryByText('Queued quiz')).toBeNull();
  expect(record.queryByText('Other pupil')).toBeNull();
});
