import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import { TeacherReadingDashboard, TeacherStudentsPage } from './ManihalaReadingWorkspace';

const { context } = vi.hoisted(() => ({
  context: {
    data: { children: [], materials: [] },
    user: { id: 'adviser', role: 'educator', grade_levels: [2], registered_grade: 2 },
    repository: { rpc: vi.fn(), api: vi.fn() },
    openStudent: vi.fn(),
  },
}));
vi.mock('../context', () => ({ useApp: () => context }));
HTMLDialogElement.prototype.showModal ??= function () { this.setAttribute('open', ''); };
HTMLDialogElement.prototype.close ??= function () { this.removeAttribute('open'); };

function renderRoster(url, response) {
  context.repository.rpc.mockResolvedValue(response);
  return render(<MemoryRouter initialEntries={[url]}>
    <TeacherStudentsPage renderProfiles={official => <p>{official ? 'Class learning profiles' : 'Standard profiles'}</p>}/>
  </MemoryRouter>);
}

it('uses the adviser grade and official pupils despite a mismatched grade in the URL', async () => {
  renderRoster('/workspace/students?grade=6', {
    grade_level: 2, roster_source: 'school_list', records: [],
    children: [
      { id: 'official-2', nickname: 'Official learner', grade_level: 2, active: true },
      { id: 'other-6', nickname: 'Other grade learner', grade_level: 6, active: true },
      { id: 'inactive-2', nickname: 'Inactive learner', grade_level: 2, active: false },
    ],
  });
  await screen.findByRole('heading', { name: 'Grade 2 student roster' });
  expect(screen.getByRole('rowheader', { name: 'Official learner' })).toBeTruthy();
  expect(screen.queryByText('Other grade learner')).toBeNull();
  expect(screen.queryByText('Inactive learner')).toBeNull();
  expect(screen.queryByRole('combobox', { name: /grade/i })).toBeNull();
  expect(screen.queryByText('Standard profiles')).toBeNull();
});

it('uses the standard profile view for educators outside the official roster', async () => {
  renderRoster('/workspace/students', null);
  expect(await screen.findByText('Standard profiles')).toBeTruthy();
  expect(screen.queryByRole('heading', { name: /student roster/i })).toBeNull();
});

it('waits for adviser selection and confirmation before opening a saved profile', async () => {
  context.repository.api.mockReset().mockResolvedValueOnce({
    candidates: [{ id: 'legacy-fixture', nickname: 'Official Learner', active: true }],
  }).mockResolvedValueOnce({ child_id: 'legacy-fixture' });
  context.openStudent.mockClear();
  renderRoster('/workspace/students', {
    grade_level: 2, roster_source: 'school_list', records: [],
    children: [{ id: 'pupil-fixture', nickname: 'Official Learner', grade_level: 2, active: true }],
  });
  fireEvent.click(await screen.findByRole('button', { name: 'Open student view' }));
  fireEvent.click(screen.getByRole('radio', { name: 'Official Learner' }));
  fireEvent.click(screen.getByRole('button', { name: 'Start student session' }));
  const saved = await screen.findByRole('combobox', { name: 'Saved learning profile' });
  const confirm = screen.getByRole('button', { name: 'Confirm and open profile' });
  expect(confirm.disabled).toBe(true);
  expect(context.openStudent).not.toHaveBeenCalled();
  fireEvent.change(saved, { target: { value: 'legacy-fixture' } });
  expect(context.openStudent).not.toHaveBeenCalled();
  fireEvent.click(confirm);
  await waitFor(() => expect(context.openStudent).toHaveBeenCalledExactlyOnceWith('legacy-fixture'));
  expect(context.repository.api.mock.calls).toEqual([
    ['/v1/manihala/pupils/pupil-fixture/learning-profile', {}],
    ['/v1/manihala/pupils/pupil-fixture/learning-profile', { legacy_child_id: 'legacy-fixture' }],
  ]);
});

it('shows class reading charts and sorts the full roster within the selected assessment', async () => {
  const pupil = (id, nickname, grade_level = 2, active = true) => ({ id, nickname, grade_level, active });
  const result = (id, child_id, language, reading_profile, source_title) => ({
    id, kind: 'school_reading_profile',
    data: { child_id, language, reading_profile, source_title },
  });
  context.repository.rpc.mockResolvedValue({
    grade_level: 2, roster_source: 'school_list',
    children: [
      pupil('z', 'Zara Pupil'), pupil('a', 'Ana Pupil'), pupil('b', 'Bea Pupil'), pupil('c', 'Cam Pupil'),
      pupil('other', 'Other Grade Pupil', 6), pupil('archived', 'Archived Pupil', 2, false),
    ],
    records: [
      result('one', 'z', 'en', 'Independent', 'School Phil-IRI'),
      result('repeat', 'z', 'en', 'Independent', 'School Phil-IRI'),
      result('two', 'a', 'en', 'Frustration', 'School Phil-IRI'),
      result('three', 'b', 'en', 'Instructional', 'School Phil-IRI'),
      result('four', 'a', 'fil', 'Reading at Grade Level', 'Class CRLA'),
      result('five', 'z', 'fil', 'Developing Reader', 'Class CRLA'),
      result('other-result', 'other', 'en', 'Independent', 'School Phil-IRI'),
      result('archived-result', 'archived', 'en', 'Independent', 'School Phil-IRI'),
    ],
  });
  render(<MemoryRouter initialEntries={['/workspace/home?grade=6']}><TeacherReadingDashboard/></MemoryRouter>);
  const distribution = within(await screen.findByRole('region', { name: 'Reading profile distribution' }));
  const proficiency = within(screen.getByRole('region', { name: 'Proficiency by level' }));
  const names = () => within(screen.getByRole('table', { name: 'Class reading profiles' }))
    .getAllByRole('rowheader').map(row => row.textContent);
  expect(names()).toEqual(['Ana Pupil', 'Bea Pupil', 'Cam Pupil', 'Zara Pupil']);
  expect(screen.getByText('English · Independent')).toBeTruthy();
  expect(screen.getByText('Filipino · Developing Reader')).toBeTruthy();
  expect(screen.getByText('No reading level on file')).toBeTruthy();
  expect(screen.queryByText('Awaiting assessment')).toBeNull();
  expect(screen.queryByRole('button', { name: /practice activities for/i })).toBeNull();
  expect(distribution.getByText('3 of 4 pupils with a result')).toBeTruthy();
  expect(distribution.getAllByText('1 (33.3%)')).toHaveLength(3);
  expect(proficiency.getByRole('meter', { name: 'Instructional or higher' }).value).toBe(2);

  const sort = screen.getByRole('combobox', { name: 'Sort pupils' });
  fireEvent.change(sort, { target: { value: 'proficiency' } });
  expect(names()).toEqual(['Zara Pupil', 'Bea Pupil', 'Ana Pupil', 'Cam Pupil']);
  const assessment = screen.getByRole('combobox', { name: 'Reading assessment' });
  const filipino = within(assessment).getByRole('option', { name: 'Filipino · CRLA' });
  fireEvent.change(assessment, { target: { value: filipino.value } });
  expect(screen.getByText('Class CRLA')).toBeTruthy();
  expect(names()).toEqual(['Ana Pupil', 'Zara Pupil', 'Bea Pupil', 'Cam Pupil']);
  expect(distribution.getByText('2 of 4 pupils with a result')).toBeTruthy();
  fireEvent.change(screen.getByRole('searchbox', { name: 'Search pupils' }), { target: { value: '  bea ' } });
  expect(names()).toEqual(['Bea Pupil']);
  expect(distribution.getByText('2 of 4 pupils with a result')).toBeTruthy();
});
