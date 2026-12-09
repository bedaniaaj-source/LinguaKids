import {DAILY_SENTENCES, dailyPracticeSummary, practiceDay} from './daily-translation';
import {previewWordReport} from './adventure/preview-words';
// Demonstration data belongs only to the explicitly labeled offline preview.
import {previewMissionTools} from './adventure/preview-missions';
import {missionGamePairs} from './adventure/mission-game-pairs';
import {classroomMissionExtension, homeCurriculum} from './adventure/home-curriculum';
import {quizQuestionSetRevision} from './domain';
import curriculum from './preview-curriculum.json';
import {defaultPreferences} from './preferences';
export function createPreviewRepository(config = {}) {
  const key = "linguakids.react.preview.v1",
    listeners = new Set();
  let role = sessionStorage.getItem("linguakids.react.preview-role");
  let homeGrade = Number(sessionStorage.getItem("linguakids.react.home-grade")) || 1;
  const makeUser = (r) => ({
    id: `preview-${r}`,
    name: r === "administrator" ? "Alex Administrator" : r === "parent" ? "Family preview" : "Teacher Alex",
    email: config.PREVIEW_EMAIL || "preview@example.test",
    role: r,
    status: "active",
    grade_levels: [1, 2, 3, 4, 5, 6],
    ...(r === "parent" ? {registered_grade: homeGrade, grade_levels: [homeGrade]} : {}),
  });
  const lesson = {
    id: "preview-lesson",
    title: "A little seed, a big discovery",
    kind: "lesson",
    grade_level: 1,
    learning_level: "beginner",
    version: 1,
    status: "published",
    summary: "Discover new words together in English and Filipino.",
    body: {
      english:
        "A little seed grows in the garden. We give it water and sunshine.",
      filipino:
        "Tumutubo ang maliit na buto sa hardin. Dinidiligan natin ito at binibigyan ng sikat ng araw.",
    },
  };
  const story = {
    ...lesson,
    id: "preview-story",
    kind: "story",
    title: "The reading garden",
    summary: "Follow Owl and Turtle on a reading adventure.",
    body: {
      pages: [
        {
          english: "Owl finds a book under the tree.",
          filipino: "Nakakita si Kuwago ng aklat sa ilalim ng puno.",
        },
        {
          english: "Turtle comes to read with a friend.",
          filipino: "Lumapit si Pagong upang magbasa kasama ang kaibigan.",
        },
        {
          english: "They share a new story together.",
          filipino: "Sabay silang nagbasa ng bagong kuwento.",
        },
      ],
    },
  };
  const dictionary = {
    ...lesson,
    id: "preview-words",
    kind: "dictionary",
    title: "Words from our garden",
    body: {
      pairs: [
        { en: "tree", fil: "puno" },
        { en: "book", fil: "aklat" },
        { en: "friend", fil: "kaibigan" },
      ],
    },
  };
  const quiz = {
    ...lesson,
    id: "preview-quiz",
    kind: "quiz",
    quiz_number: 1,
    title: "Words we discovered",
    body: {
      questions: [
        {
          id: "demo-question",
          prompt: "Which word means book?",
          options: [
            { id: "demo-a", text: "aklat" },
            { id: "demo-b", text: "puno" },
          ],
        },
      ],
    },
  };
  let data;
  try {
    data = JSON.parse(localStorage.getItem(key));
  } catch {}
  data ||= {
    materials: [
      lesson,
      story,
      dictionary,
      {
        ...dictionary,
        id: "preview-game",
        kind: "game",
        title: "Match our garden words",
      },
      quiz,
    ],
    records: [],
    children: [
      {
        id: "preview-child-1",
        adult_id: "preview-educator",
        nickname: "Mika",
        avatar_key: "owl",
        grade_level: 1,
        learning_level: "beginner",
        active: true,
        preferences: {},
      },
      {
        id: "preview-child-2",
        adult_id: "preview-educator",
        nickname: "Sam",
        avatar_key: "turtle",
        grade_level: 1,
        learning_level: "developing",
        active: true,
        preferences: {},
      },
    ],
    attempts: [],
    educators: [makeUser("educator")],
    models: [],
    favorites: [],
    reviews: [],
    model_evaluations: [],
    model_activations: [],
    active_model: null,
  };
  const persist = () => localStorage.setItem(key, JSON.stringify(data));
  // Keep cached starter paths and attempts while refreshing their built-in quiz content.
  const revisedQuizzes = new Map(curriculum.materials.filter(item => item.body.quiz_application_revision)
    .map(item => [item.id, item]));
  for (const saved of data.materials) {
    const revised = revisedQuizzes.get(saved.id);
    if (revised && !saved.owner_id && saved.version === revised.version &&
        (saved.body.quiz_application_revision ?? 0) < revised.body.quiz_application_revision) {
      saved.body = {...saved.body, questions: revised.body.questions,
        quiz_application_revision: revised.body.quiz_application_revision};
    }
  }
  const known = new Set(data.materials.map(item => item.id));
  const additionalMaterials = [1, 2, 3, 4, 5, 6].flatMap(grade => classroomMissionExtension(grade).materials);
  data.materials.push(...[...curriculum.materials,...additionalMaterials].filter(item => !known.has(item.id)));
  const missions=previewMissionTools(data,persist,homeCurriculum);
  const auth = () => ({
    session: role ? { user: { id: `preview-${role}` } } : null,
    recovery: false,
  });
  const emit = () => listeners.forEach((fn) => fn(auth()));
  function classroomSnapshot() {
    const {homeChildren, preview_missions, translationPractice, translationPracticeStarts, ...classroom} = data;
    return structuredClone({...classroom, attempts: data.attempts.filter(a => !homeChildren?.[a.child_id])});
  }
  async function rpc(name, p) {
    if (name === 'open_parent_learning_session' && role === 'parent') {
      const id = `preview-home-${homeGrade}`;
      const children = data.homeChildren ||= {};
      const child = children[id] ||= {
        id, adult_id: 'preview-parent', family: true, nickname: 'Explorer',
        grade_level: homeGrade, avatar_key: 'tarsier', active: true, preferences: {},
      };
      persist();
      return {token: `preview:${id}`, child};
    }
    if (role === 'parent') throw new Error('Use an educator account for classroom tools.');
    if (name === 'approve_adventure_reading') {
      const child = data.children.find(c => c.id === p.p_child_id);
      const step = child && missions.state(child).stages.flatMap(stage => stage.steps).find(item => item.id === p.p_step_id);
      if (!['educator','administrator'].includes(role) || step?.status !== 'needs_review' || !p.p_reason?.trim())
        throw new Error('Select a pending reading and enter your observation.');
      data.preview_missions.reviews[child.id+':'+step.id] = {reason:p.p_reason.trim(),date:new Date().toISOString()};
      persist();
      return;
    }
    if(name==='educator_adventure')return missions.path(p.p_grade);
    if(name==='educator_adventure_progress')return data.children.filter(c=>c.active&&c.grade_level===p.p_grade).map(c=>({child_id:c.id,nickname:c.nickname,adventure:missions.state(c),rewards:missions.rewards(c),quiz_attempts:data.attempts.filter(a=>a.child_id===c.id&&a.activity_kind==='quiz'&&a.adventure_step_id).map(a=>({...a,step_id:a.adventure_step_id}))}));
    if(name==='educator_reading_words')return previewWordReport(data, p, makeUser(role).id);
    if(name==='educator_reading_review')return {parts:[]};
    if(name==='save_adventure')return missions.save(p);
    if(name==='educator_placement')return {placement:data.preview_missions.placements[p.p_child_id]||null,has_started:missions.started(p.p_child_id),adventure:missions.state(data.children.find(c=>c.id===p.p_child_id))};
    if (name === "workspace_snapshot") return classroomSnapshot();
    if (name === "learning_material_editor")
      return structuredClone(data.materials.find((m) => m.id === p.p_id));
    if (name === "open_child_session")
      return {
        token: `preview:${p.p_child_id}`,
        child: data.children.find((c) => c.id === p.p_child_id),
      };
    if (
      name === "record_account_event" ||
      name === "claim_initial_administrator"
    )
      return;
    if (name === "set_material_favorite") {
      data.favorites = p.p_saved
        ? [...new Set([...data.favorites, p.p_id])]
        : data.favorites.filter((id) => id !== p.p_id);
      persist();
      return;
    }
    if (
      [
        "save_learning_material",
        "save_workspace_record",
        "save_child_profile",
      ].includes(name)
    ) {
      const collection =
          name === "save_learning_material"
            ? "materials"
            : name === "save_child_profile"
              ? "children"
              : "records",
        old = data[collection].find((r) => r.id === p.p_id),
        id = p.p_id || crypto.randomUUID();
      const value = {
        ...old,
        ...p.p_data,
        id,
        owner_id: old?.owner_id || `preview-${role}`,
        updated_at: new Date().toISOString(),
        version: (old?.version || 0) + 1,
      };
      if (collection === "children")
        value.adult_id = old?.adult_id || `preview-${role}`;
      if (
        collection === "materials" &&
        value.kind === "quiz" &&
        !value.quiz_number
      )
        value.quiz_number =
          data.materials.filter((m) => m.kind === "quiz").length + 1;
      data[collection] = [
        ...data[collection].filter((r) => r.id !== id),
        value,
      ];
      persist();
      return id;
    }
    if (name === "review_learning_material") {
      data.materials.find((m) => m.id === p.p_id).status = p.p_decision;
      persist();
      return;
    }
    if (name === "admin_update_educator") {
      data.educators.find((u) => u.id === p.p_id).status = p.p_status;
      persist();
      return;
    }
    throw new Error("This operation requires the connected app.");
  }
  async function studentRpc(name, p, token, gamePairs) {
    const id = token.replace("preview:", ""),
      child = data.homeChildren?.[id] || data.children.find((c) => c.id === id);
    if (!child) throw new Error("Reopen the preview profile.");
    const available = missions.materialsFor(child);
    if (name === 'student_translation_daily') {
      const day = practiceDay();
      const daily = data.translationPractice ||= {};
      const days = daily[id] ||= {};
      const completed = days[day]?.completed ?? 0;
      const starts = data.translationPracticeStarts ||= {};
      const isNewStart = !starts[id];
      if (isNewStart) {
        const previousDay = Object.keys(days).sort()[0];
        starts[id] = {first_day: previousDay ?? day, sequence_start_day: previousDay ? null : day};
      }
      const version = p.p_exercise_version ?? 1;
      const advancing = p.p_day === day && completed < DAILY_SENTENCES && p.p_position === completed + 1 &&
        [1, 2].includes(version) && (!completed || version === (days[day].exercise_version ?? 1));
      if (advancing) {
        const existing = days[day];
        days[day] = {
          grade_level: existing?.grade_level ?? child.grade_level, completed: p.p_position,
          exercise_version: version,
          exercise_sequence_start_day: existing && Object.hasOwn(existing, 'exercise_sequence_start_day')
            ? existing.exercise_sequence_start_day : starts[id].sequence_start_day,
        };
      }
      if (isNewStart || advancing) persist();
      return {...dailyPracticeSummary(days, day, child.grade_level, starts[id].sequence_start_day), ...starts[id]};
    }
    if (name === "close_child_session") return;
    if(name==='student_complete_tutorial')return missions.completeTutorial(child);
    if(name==='student_choose_adventure_start')throw new Error('New learners start with the tutorial.');
    if(name==='student_adventure_state')return {...await studentRpc('student_learning_state',{},token),adventure:missions.state(child),rewards:missions.rewards(child,true),distinct_game_rounds:true,...(child.family ? {home_curriculum:true} : {})};
    if(name==='student_mission_rewards')return missions.rewards(child,true);
    if(name==='student_adventure_complete'){
      const adventure = missions.state(child);
      const stage = adventure.stages.find(stage => stage.steps.some(step => step.id === p.p_step_id));
      const step = stage?.steps.find(step => step.id === p.p_step_id);
      const previous = data.attempts.find(attempt => attempt.child_id === id && attempt.submission_id === p.p_submission_id);
      if (previous) {
        if (previous.adventure_step_id !== p.p_step_id) throw new Error('This submission belongs to a different activity.');
        return {...previous, adventure_passed:previous.activity_kind !== 'quiz' || previous.correct_count * 100 >= previous.total_count * adventure.quiz_pass_percent, adventure};
      }
      if(adventure.tutorial_status==='required')throw new Error('Finish the tutorial before starting a classroom activity.');
      if(p.p_revision!==adventure.revision||!step||step.id!==adventure.current_step_id)throw new Error('Finish the current mission activity first.');
      if (step.kind === 'story') {
        const body = available.find(item => item.id === step.material_id && item.version === step.material_version)?.body;
        const count = body?.pages?.length || 1;
        const visited = p.p_answers?._visited_pages;
        if (!Array.isArray(visited) || visited.length !== count ||
            Array.from({length: count}, (_, index) => index).some(index => !visited.includes(index))) {
          throw new Error('Visit every story page before finishing.');
        }
      }
      const pairs = step.kind === 'game' ? missionGamePairs(
        available.find(item => item.id === step.material_id && item.version === step.material_version)?.body.pairs || [],
        stage.steps, step,
      ) : undefined;
      const result = await studentRpc('student_complete_material', {
        ...p, p_material_id: step.material_id, p_version: step.material_version,
      }, token, pairs);
      result.adventure_step_id = step.id;
      persist();
      return {...result, adventure_passed: step.kind !== 'quiz' ||
        result.correct_count * 100 >= result.total_count * 80, adventure: missions.state(child)};
    }
    if (name === "student_learning_state")
      return {
        child,
        materials: structuredClone(available),
        attempts: data.attempts.filter((a) => a.child_id === id),
        stars: data.attempts
          .filter((a) => a.child_id === id)
          .reduce((n, a) => n + a.stars, 0),
        badges: [],
        saved_vocabulary: [],
      };
    if (name === "student_save_vocabulary") return;
    if (name === "student_complete_material") {
      const existing = data.attempts.find(
        (a) => a.child_id === id && a.submission_id === p.p_submission_id,
      );
      if (existing) return existing;
      const m = available.find((m) => m.id === p.p_material_id);
      if (!m || m.version !== p.p_version) throw new Error('This activity is not available for your profile.');
      const questions = m.body.questions || [];
      const total = m.kind === "quiz" ? questions.length : gamePairs?.length ?? 1;
      if (gamePairs && (!total || !gamePairs.every(pair => p.p_answers?.[pair.en] === pair.fil))) {
        throw new Error('Finish each word pair.');
      }
      const questionResponses = m.kind === 'quiz' ? questions.map(q=>({
        question_id:q.id,
        correct:p.p_answers[q.id]===(q.correct_option_id || 'demo-a'),
      })) : null;
      const correct = questionResponses ? questionResponses.filter(q=>q.correct).length : total;
      const attempt = {
        id: crypto.randomUUID(),
        submission_id: p.p_submission_id,
        child_id: id,
        material_id: m.id,
        material_version: m.version,
        material_title: m.title,
        grade_level: m.grade_level,
        quiz_number: m.quiz_number,
        activity_kind: m.kind,
        correct_count: correct,
        total_count: total,
        ...(questionResponses&&{question_responses:questionResponses,
          quiz_application_revision:quizQuestionSetRevision(m)}),
        stars: correct === total ? 3 : 1,
        completed_at: new Date().toISOString(),
      };
      data.attempts.push(attempt);
      persist();
      return attempt;
    }
    throw new Error("Use the connected app for this operation.");
  }
  return {
    preview: true,
    config: {},
    rpc,
    studentRpc,
    initialize: async () => auth(),
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    profile: async () => (role ? makeUser(role) : null),
    enterPreview: async (r, grade = 1) => {
      if (r === 'parent') {
        homeGrade = [1, 2, 3, 4, 5, 6].includes(grade) ? grade : 1;
        sessionStorage.setItem("linguakids.react.home-grade", String(homeGrade));
      }
      role = r;
      sessionStorage.setItem("linguakids.react.preview-role", r);
      emit();
    },
    signOut: async () => {
      role = null;
      sessionStorage.removeItem("linguakids.react.preview-role");
      emit();
    },
    signIn: async () => {
      throw new Error(
        "Preview does not accept account passwords. Use the connected app.",
      );
    },
    snapshot: async () => classroomSnapshot(),
    preferences: async id => data.preview_preferences?.[id] ?? defaultPreferences,
    savePreferences: async (id, values) => {
      data.preview_preferences ??= {};
      data.preview_preferences[id] = values;
      persist();
      return values;
    },
    api: async (path, body) => {
      if (path === '/v1/ai/history') return data.translationHistory || [];
      const translation = ['/v1/translation','/v1/student-translation'].includes(path);
      if (translation) {
        const response = await fetch('/local-ai/translate', {
          method:'POST', headers:{'Content-Type':'application/json'},
          body:JSON.stringify({text:body.text,source_language:body.source_language,
            target_language:body.target_language,model_version:'helsinki-opus-mt-pretrained-v1'})
        });
        const result = await response.json().catch(()=>({}));
        if (!response.ok || typeof result.translation !== 'string') {
          throw new Error(typeof result.detail === 'string' ? result.detail :
            'Translation is unavailable on this preview. Open the local preview with the translation service running.');
        }
        if (body.save_history) {
          (data.translationHistory ||= []).unshift({id:crypto.randomUUID(),source_text:body.text,
            translation:result.translation,model_version:'helsinki-opus-mt-pretrained-v1',created_at:new Date().toISOString()});
          persist();
        }
        return result;
      }
      if(!body&&path.startsWith('/v1/offline/recordings?'))return {items:[],next_offset:null};
      if (!body && ["/v1/ai/jobs", "/v1/ai/history"].includes(path)) return [];
      throw new Error(
        "Live translation and training are available only in the connected app.",
      );
    },
    loadTable: async () => [],
    saveTable: async () => {
      throw new Error("Use the connected app to edit this library.");
    },
  };
}
