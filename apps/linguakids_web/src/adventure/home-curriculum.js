import units from './home-curriculum.json';
import extensions from '../../../../content/missions/grade-mission-extensions.json';
import guardianMissions from '../../../../content/missions/guardian-mission-expansion.json';

// The preview uses sample keys. Hosted missions are graded by the server.
function previewCourse(units, track, revision) {
  const materials = [];
  const stages = units.map((unit, index) => {
    const {grade, id, title, focus, lesson, story, pairs, questions, skills} = unit;
    const stageId = `${track}-${grade}-${id}`;
    const difficulty = track === 'classroom' || index >= 2 ? 'advanced' : index === 0 ? 'beginner' : 'intermediate';
    const quiz = questions.map(([prompt, ...choices], i) => ({
      id: `q${i + 1}`,
      prompt,
      options: choices.map((_, choice) => {
        const position = (choice + i + index) % choices.length;
        return {id: `a${position + 1}`, text: choices[position]};
      }),
      correct_option_id: 'a1',
    }));
    const steps = [
      ['lesson', 'read', 'Explore', {english: lesson[0], filipino: lesson[1]}],
      ['story', 'read', 'Read', {pages: story.map(([english, filipino]) => ({english, filipino}))}],
      ['game', 'word-builder', 'Word Garden', {pairs: pairs.map(([en, fil]) => ({en, fil}))}],
      ['game', 'matching', 'Match'],
      ['quiz', 'read', 'Quiz', {questions: quiz, meaning_detective: {
        story_id: `${stageId}-story`, story_version: 1,
        skills: {q1: skills?.[0] ?? (grade <= 2 ? 'detail' : 'inference'),
          q2: skills?.[1] ?? (grade <= 2 ? 'detail' : 'evidence')},
      }}],
    ].map(([kind, mode, label, body]) => {
      const materialId = `${stageId}-${kind}`;
      if (body) materials.push({
        id: materialId, kind, title: `${title} · ${label}`, grade_level: grade,
        version: 1, status: track === 'home' ? 'classroom' : 'published',
        learning_level: track === 'home' ? 'beginner' : 'independent', body,
      });
      return {
        id: `${materialId}:1:${mode}`, material_id: materialId, material_version: 1,
        title: materials.at(-1).title, kind, ...(kind === 'game' ? {mode} : {}),
      };
    });
    return {id: stageId, title, subtitle: focus, difficulty, steps};
  });
  return {revision, quiz_pass_percent: 80, stages, materials};
}

export function homeCurriculum(grade) {
  const familyUnits = [...units, ...extensions.filter(unit => unit.track === 'home'), ...guardianMissions];
  return previewCourse(familyUnits.filter(unit => unit.grade === grade), 'home', 3);
}

export function classroomMissionExtension(grade) {
  return previewCourse(extensions.filter(unit => unit.track === 'classroom' && unit.grade === grade), 'classroom', 2);
}
