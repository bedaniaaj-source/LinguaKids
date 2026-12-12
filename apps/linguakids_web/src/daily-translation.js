import bank from './translation-practice-bank.json';
import expansion from './translation-practice-expansion.json';
import {checkTranslation, dailyTranslationModel, normalizeTranslation, translationExercise} from './translation-checker';

export const DAILY_SENTENCES = 10;
export const SCHOOL_DAY_MS = 86_400_000;
export const MANILA_OFFSET_MS = 8 * 3_600_000;
const firstPracticeDay = Date.UTC(2026, 10, 30);
const contextNotes = {
  'My bag is heavy.': [
    '“A light bag” describes weight. In Filipino, that is “magaan na bag.”',
    'Ang “a light bag” ay tungkol sa timbang. Ang salin nito ay “magaan na bag.”',
  ],
  'Dad turned off the light before going out.': [
    'Here, “light” means “ilaw.” “Turn on the light” is “Buksan ang ilaw.”',
    'Sa pangungusap na ito, “ilaw” ang “light.” Ang “turn on the light” ay “Buksan ang ilaw.”',
  ],
};

const spellingVariants = {
  anunsyo: 'anunsiyo',
  diksyonaryo: 'diksiyonaryo',
  diksyunaryo: 'diksiyonaryo',
  eskwelahan: 'eskuwelahan',
  kaniyang: 'kanyang',
  kuwaderno: 'kwaderno',
  kuwento: 'kwento',
  lamesa: 'mesa',
  pwede: 'puwede',
  survey: 'sarbey',
};

function canonicalAnswer(text) {
  return normalizeTranslation(text).split(' ').map(word =>
    Object.hasOwn(spellingVariants, word) ? spellingVariants[word] : word).join(' ');
}

function* acceptedForms(reference) {
  const canonical = canonicalAnswer(reference);
  yield canonical;

  // Move only the marked topic of a trusted answer. Sorting a student's words
  // would also make reversed roles, places, or causes look identical.
  const parts = canonical.split(' ang ');
  if (parts.length !== 2) return;
  const [predicate, topic] = parts;
  if (predicate.startsWith('nasa ') || predicate === 'nakikita ko') {
    yield `ang ${topic} ay ${predicate}`;
    yield `${topic} ang ${predicate}`;
  }
  if (predicate === 'nakikita ko') {
    yield `ang nakikita ko ay ${topic}`;
    yield `${topic} ang aking nakikita`;
  }
}

export function practiceDay(now = Date.now()) {
  return new Date(now + MANILA_OFFSET_MS).toISOString().slice(0, 10);
}

export function practiceDayNumber(day, firstDay) {
  const elapsed = (Date.parse(day) - Date.parse(firstDay)) / SCHOOL_DAY_MS;
  return Number.isInteger(elapsed) && elapsed >= 0 ? elapsed + 1 : null;
}

export function dailyExercises(grade, day, sequenceStartDay, version = 1) {
  const exercise = ([prompt, reference, ...alternates]) =>
    ({prompt, reference, alternates, hints: dailyTranslationModel(prompt)?.hints, contextNote: contextNotes[prompt]});
  const legacy = [translationExercise(grade), ...bank[grade].map(exercise)];
  const items = version === 2 ? [...legacy, ...expansion[grade].map(exercise)] : legacy;
  const dayNumber = practiceDayNumber(day, sequenceStartDay);
  const dayIndex = dayNumber !== null
    ? dayNumber - 1
    : Math.round((Date.parse(day) - firstPracticeDay) / SCHOOL_DAY_MS);
  const offset = ((dayIndex * DAILY_SENTENCES) % items.length + items.length) % items.length;
  return Array.from({length: DAILY_SENTENCES}, (_, index) => items[(offset + index) % items.length]);
}

export function practiceFeedback(exercise, answer) {
  const normalized = canonicalAnswer(answer);
  const approved = exercise.approved ?? [exercise.reference, ...exercise.alternates];
  if (approved.some(sample => Array.from(acceptedForms(sample)).includes(normalized))) return 'complete';
  if (exercise.terms) return checkTranslation(exercise, answer);

  const trained = dailyTranslationModel(exercise.prompt);
  if (!trained) return 'unclear';
  const result = checkTranslation(trained, answer);
  return result === 'complete' ? 'unclear' : result;
}

export function dailyPracticeSummary(days, day, grade, sequenceStartDay) {
  const recent = Object.keys(days).filter(date => days[date].completed === DAILY_SENTENCES).sort().reverse();
  const current = days[day];
  return {
    day,
    grade_level: current?.grade_level ?? grade,
    completed: current?.completed ?? 0,
    exercise_version: current ? current.exercise_version ?? 1 : 2,
    exercise_sequence_start_day: current && Object.hasOwn(current, 'exercise_sequence_start_day')
      ? current.exercise_sequence_start_day : sequenceStartDay,
    earned_days: recent.length,
    recent_days: recent.slice(0, 7),
  };
}
