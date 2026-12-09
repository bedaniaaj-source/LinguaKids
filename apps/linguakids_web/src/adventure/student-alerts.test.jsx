import {act, render, waitFor} from '@testing-library/react';
import {beforeEach, expect, it, vi} from 'vitest';
import {DailyPracticeReminder} from './student-alerts';

const alert = vi.hoisted(() => ({
  fire: vi.fn(), isVisible: vi.fn(() => false), getPopup: vi.fn(), close: vi.fn(),
}));
vi.mock('sweetalert2', () => ({default: alert}));

const dayOne = {day: '2026-12-01', first_day: '2026-12-01', completed: 0};
const first = {learnerId: 'sample', progress: dayOne, enabled: true, language: 'en'};
beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  alert.fire.mockResolvedValue({isConfirmed: false});
});

it('shows Day 1 right away, remembers Later across reloads, and shows Day 2 on the next Manila date', async () => {
  const onStart = vi.fn();
  const initial = render(<DailyPracticeReminder {...first} onStart={onStart}/>);
  await waitFor(() => expect(alert.fire).toHaveBeenCalledTimes(1));
  expect(alert.fire).toHaveBeenCalledWith(expect.objectContaining({titleText: 'Daily translation · Day 1'}));
  initial.unmount();
  const reopened = render(<DailyPracticeReminder {...first} onStart={onStart}/>);
  await act(async () => {});
  expect(alert.fire).toHaveBeenCalledTimes(1);
  alert.fire.mockResolvedValue({isConfirmed: true});
  reopened.rerender(<DailyPracticeReminder {...first} onStart={onStart}
    progress={{...dayOne, day: '2026-12-02'}}/>);
  await waitFor(() => expect(onStart).toHaveBeenCalledTimes(1));
  expect(alert.fire).toHaveBeenLastCalledWith(expect.objectContaining({titleText: 'Daily translation · Day 2'}));
});

it('skips the reminder when the student has completed all ten sentences', async () => {
  render(<DailyPracticeReminder {...first} progress={{...dayOne, completed: 10}} onStart={vi.fn()}/>);
  await act(async () => {});
  expect(alert.fire).not.toHaveBeenCalled();
});
