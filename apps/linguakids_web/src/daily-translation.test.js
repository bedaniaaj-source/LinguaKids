import {expect, it} from 'vitest';
import {dailyExercises, practiceDay, practiceDayNumber, practiceFeedback} from './daily-translation';

it('starts the same Day 1 exercises on each learner’s first visit', () => {
  const standard = dailyExercises(3, '2026-11-30');
  expect(dailyExercises(3, '2026-12-09', '2026-12-09')).toEqual(standard);
  expect(dailyExercises(3, '2026-12-10', '2026-12-09')).toEqual(dailyExercises(3, '2026-12-01'));
  expect(practiceDayNumber('2026-12-09', '2026-12-09')).toBe(1);
  expect(practiceDayNumber('2026-12-10', '2026-12-09')).toBe(2);
  expect(practiceDayNumber('2026-12-10', undefined)).toBeNull();
});

it('rotates ten distinct exercises daily for each grade and accepts the reference translations', () => {
  for (let grade = 1; grade <= 6; grade++) {
    const today = dailyExercises(grade, '2026-11-30');
    const tomorrow = dailyExercises(grade, '2026-12-01');
    expect(new Set(today.map(item => item.prompt)).size).toBe(10);
    expect(new Set(tomorrow.map(item => item.prompt)).size).toBe(10);
    expect(today.every(item => !tomorrow.some(next => item.prompt === next.prompt))).toBe(true);
    expect(today.every(item => practiceFeedback(item, item.reference) === 'complete')).toBe(true);
  }
});

it('offers six disjoint daily sets per grade and accepts multiple authored translations', () => {
  for (let grade = 1; grade <= 6; grade++) {
    const prompts = new Set();
    for (let offset = 0; offset < 6; offset++) {
      const day = `2026-12-${String(10 + offset).padStart(2, '0')}`;
      const exercises = dailyExercises(grade, day, '2026-12-10', 2);
      expect(exercises).toHaveLength(10);
      for (const exercise of exercises) {
        expect(prompts.has(exercise.prompt), exercise.prompt).toBe(false);
        prompts.add(exercise.prompt);
        const answers = exercise.approved ?? [exercise.reference, ...exercise.alternates];
        expect(answers.length, exercise.prompt).toBeGreaterThan(1);
        for (const answer of answers) {
          expect(practiceFeedback(exercise, answer), `${exercise.prompt} → ${answer}`).toBe('complete');
        }
        expect(practiceFeedback(exercise, 'Binasa niya ang isang lumang mapa bago matulog.'), exercise.prompt).not.toBe('complete');
      }
    }
    expect(prompts.size).toBe(60);
  }
});

it('keeps the exact legacy prompts when resuming a saved third-day practice', () => {
  const prompts = version => dailyExercises(1, '2026-12-12', '2026-12-10', version).map(item => item.prompt);
  expect(prompts(1)).toEqual([
    'The frog can jump.', 'We read at school.', 'The map is under the table.', 'I see a red bag.',
    'The cat is on the mat.', 'A little bug is on the leaf.', 'Ben has a blue cap.', 'The sun is up.',
    'The dog can run.', 'I have one pencil.',
  ]);
  expect(prompts(2).slice(0, 2)).toEqual(prompts(1).slice(0, 2));
  expect(prompts(2)[2]).not.toBe(prompts(1)[2]);
});

it('rolls over at midnight in Manila and withholds a verdict for unknown phrasing', () => {
  expect(practiceDay(Date.parse('2026-11-30T15:59:59Z'))).toBe('2026-11-30');
  expect(practiceDay(Date.parse('2026-11-30T16:00:00Z'))).toBe('2026-12-01');
  const exercise = dailyExercises(1, '2026-11-30')[1];
  expect(practiceFeedback(exercise, 'NAKIKITA KO ANG PULANG BAG!')).toBe('complete');
  expect(practiceFeedback(exercise, 'Magandang umaga sa lahat.')).toBe('unclear');
});

it('accepts every authored alternative across the daily rotation', () => {
  for (let grade = 1; grade <= 6; grade++) {
    const exercises = new Map();
    for (let date = 1; date <= 11; date++) {
      for (const exercise of dailyExercises(grade, `2026-12-${String(date).padStart(2, '0')}`)) {
        exercises.set(exercise.prompt, exercise);
      }
    }
    expect(exercises.size).toBe(22);
    for (const exercise of exercises.values()) {
      const variants = exercise.approved ?? [exercise.reference, ...exercise.alternates];
      expect(variants.length).toBeGreaterThan(1);
      for (const variant of variants) {
        expect(practiceFeedback(exercise, variant), `${exercise.prompt} → ${variant}`).toBe('complete');
      }
    }
  }
});

it.each([
  ['pulang bag ang nakikita ko', 'complete'],
  ['Ang bag na pula ay nakikita ko.', 'complete'],
  ['Ang nakikita ko ay pulang supot.', 'complete'],
  ['Isang pulang bag ang aking nakikita.', 'complete'],
  ['Pulang bag ang nakikita mo.', 'changed'],
  ['Nakikita ko ang asul na bag.', 'changed'],
  ['Hindi ko nakikita ang pulang bag.', 'changed'],
  ['Nakikita ko ang dalawang pulang bag.', 'changed'],
  ['Nakikita ko ang bag.', 'missing'],
  ['Pulang sapatos ang nakikita ko.', 'changed'],
])('checks meaning for “%s”', (answer, verdict) => {
  const exercise = dailyExercises(1, '2026-11-30')[1];
  expect(exercise.prompt).toBe('I see a red bag.');
  expect(practiceFeedback(exercise, answer)).toBe(verdict);
});

it.each([
  [2, 1, 'Nilalagay ni Ana sa tabi ng bag ang kanyang kwaderno.', 'Nilalagay ni Ana sa tabi ng kwaderno ang kanyang bag.'],
  [3, 2, 'Hindi nagdala si Ben ng pula niyang payong.', 'Nagdala si Ben ng pula niyang payong.'],
  [4, 2, 'Diniligan namin ang mga punla kasi tuyo ang lupa.', 'Tuyo ang lupa kasi diniligan namin ang mga punla.'],
  [5, 1, 'Dumaan ang mga estudyante sa mas mahabang daan kasi madulas ang tulay.',
    'Madulas ang tulay kasi dumaan ang mga estudyante sa mas mahabang daan.'],
  [6, 2, 'Mukhang kapani-paniwala ang pahayag, ngunit walang ebidensiyang iniharap ang manunulat upang suportahan ito.',
    'Mukhang kapani-paniwala ang pahayag, at may ebidensiyang iniharap ang manunulat upang suportahan ito.'],
])('recognizes equivalent phrasing and withholds credit for meaning changes in Grade %i', (grade, position, correct, changed) => {
  const exercise = dailyExercises(grade, '2026-11-30')[position];
  expect(practiceFeedback(exercise, correct)).toBe('complete');
  expect(practiceFeedback(exercise, changed)).not.toBe('complete');
});
