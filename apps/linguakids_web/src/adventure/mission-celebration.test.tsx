import React from 'react';
import {fireEvent,render,screen,within} from '@testing-library/react';
import {expect,it,vi} from 'vitest';
import {MissionCelebration} from './StudentRewards';

it('shows only the supplied result, reward, and unlocked mission details',()=>{
  const next=vi.fn(),practice=vi.fn();
  const {container}=render(<MissionCelebration
    badges={[{id:'first',title:'Forest discovery',grade_level:1,difficulty:'beginner',
      awarded_at:'2026-11-27',verification:'local_pending_verification'}]}
    quizScore={{correct:4,total:5}} starsEarned={0} nextMission="Follow the river"
    connection="offline-collection" reducedMotion onContinue={next} onReplay={practice}/>);
  const results=container.querySelector('dl')!;
  expect(within(results).getByText('Quiz score').nextElementSibling?.textContent).toBe('4 / 5');
  expect(within(results).getByText('Stars earned').nextElementSibling?.textContent).toContain('0');
  expect(screen.getByText('Forest discovery')).toBeTruthy();
  expect(screen.getByText(/awaiting verification/)).toBeTruthy();
  expect(screen.getByText('Follow the river')).toBeTruthy();
  expect(screen.getByText('Offline collection')).toBeTruthy();
  expect(container.querySelector('.mission-celebration')?.getAttribute('data-reduced-motion')).toBe('true');
  fireEvent.click(screen.getByRole('button',{name:'Start next mission'}));
  fireEvent.click(screen.getByRole('button',{name:'Replay for practice'}));
  expect(next).toHaveBeenCalledTimes(1);
  expect(practice).toHaveBeenCalledTimes(1);
});

it('keeps the legacy badge-only celebration usable without inventing a score or next mission',()=>{
  render(<MissionCelebration badges={[]}/>);
  expect(screen.getByRole('heading',{name:'Mission complete!'})).toBeTruthy();
  expect(screen.queryByText('Quiz score')).toBeNull();
  expect(screen.queryByText('Stars earned')).toBeNull();
  expect(screen.queryByText('Next mission unlocked')).toBeNull();
  expect(screen.queryByRole('button')).toBeNull();
});
