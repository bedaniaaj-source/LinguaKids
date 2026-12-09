import { wordGardenCollection } from './classroom-materials';
import { lessonExercises } from './lesson-exercises';
import { classroomStories } from './classroom-stories';
import { materialTitle, safeWebUrl, worksheetHtml } from './domain';

const stages = ['Teach the concept', 'Model an example', 'Guided practice', 'Discuss the work'];
const lessonSteps = [
  'Read the explanation aloud. Ask pupils to restate the idea in their own words and listen for misunderstandings.',
  'Work through the example on the board. Say what you notice at each step and ask pupils to point out the clue that helped.',
  'Ask pupils to try the task individually first, then compare their response with a partner. Invite a pair to explain how they worked it out.',
  'Discuss the model response. Ask pupils to correct or expand their own work and explain what they changed.',
];

const exitPrompts = [
  'Draw or point to one example from the lesson. Say the word or idea aloud and explain it with a short phrase.',
  'Give a new example of today’s idea. Read or say it to a partner and tell why it fits.',
  'Write one example of today’s idea and one sentence explaining the clue or rule you used.',
  'Create a different example. Show where the lesson’s rule or reading strategy applies and explain your reasoning.',
  'Use the lesson’s strategy in a short new text of your own. Underline the example and explain how it supports your meaning.',
  'Apply today’s strategy to a new example. Explain your reasoning with specific evidence, then revise your response after a partner’s feedback.',
];

const readingTasks = [
  ['Who is in the story? Where does it happen?', 'Draw what happened at the end. Tell a partner what the character did first.'],
  ['What problem or question started the story? How did the characters respond?', 'Retell the beginning, middle, and ending in order using three pictures or sentences.'],
  ['What did a character do when the problem appeared? Which detail tells you?', 'Write a short retelling that shows how the character’s actions led to the ending.'],
  ['What causes the main event? Which detail best explains the ending?', 'Explain how one choice changes what happens next. Support your answer with a detail from the story.'],
  ['What can you infer about a character’s thinking? Find two details to support your inference.', 'Write a different ending that still fits the evidence. Explain how it follows from an earlier event.'],
  ['What changes between the beginning and the ending? Use two details to explain why.', 'Compare two possible responses to the problem. Explain which response best fits the text.'],
];

function passages(body) {
  return (body.pages?.length ? body.pages : [body]).filter(page => page.english || page.filipino);
}

function withoutHeading(page) {
  const trim = (text) => text?.replace(/^[^:.!?]{1,27}:\s+/, '');
  return { english: trim(page.english), filipino: trim(page.filipino) };
}

function storyEdition(material) {
  const topic = material.body?.unit_title;
  return material.kind === 'story' && !material.owner_id && material.version === 1 && material.body?.mission_starter &&
    Object.hasOwn(classroomStories, topic) ? classroomStories[topic] : null;
}

export function teachingTitle(material) {
  return storyEdition(material)?.[0] || materialTitle(material);
}

export function teachingQuizPassage(material, materials = []) {
  if (material.kind !== 'quiz') return undefined;
  const body = material.body || {};
  return materials.find(item => {
    if (item.kind !== 'story' || item.grade_level !== material.grade_level) return false;
    if (body.meaning_detective) {
      return item.id === body.meaning_detective.story_id && item.version === body.meaning_detective.story_version;
    }
    return !material.owner_id && !item.owner_id && item.body?.mission_starter?.quiz_id === material.id;
  });
}

export function teachingDocument(material, relatedStory) {
  const body = material.body || {};
  const grade = Math.max(1, Math.min(6, Number(material.grade_level) || 1));
  const topic = body.unit_title || materialTitle(material);
  const pages = passages(body);
  const pairList = body.pairs || [];
  const base = { title: teachingTitle(material), grade, version: material.version || 1 };
  switch (material.kind) {
    case 'lesson': {
      const sourced = body.collection === 'deped-topic-lessons-v1';
      const exercise = sourced && Object.hasOwn(lessonExercises, topic) ? lessonExercises[topic] : null;
      return { ...base, label: 'Lesson module', duration: sourced ? '25–35 minutes' : '20–30 minutes', sections: [
        { title: 'Learning objectives', items: [
          exercise?.[0] || `Explain the main idea of “${topic}” in your own words or with an example.`,
          'Use the example to solve a similar task and explain the clue or rule you used.',
        ] },
        { title: 'Materials and warm-up', text: 'Prepare the lesson text, a board, and paper. Before reading, show the title and ask pupils to share one example or question about the topic. Record two responses to revisit at the end.' },
        ...pages.map((page, index) => ({
          title: page.title || (sourced ? stages[index] : index === 0 ? 'Read and model' : `Lesson section ${index + 1}`),
          pages: [sourced ? withoutHeading(page) : page],
          text: sourced ? lessonSteps[index] : lessonSteps[Math.min(index, 3)],
        })),
        { title: 'Independent practice', text: exercise?.[1] || exitPrompts[grade - 1], responseLines: 3 },
        { title: 'Check for understanding', items: [
          exercise?.[2] || 'Check that each response uses the lesson’s idea correctly and includes an example or explanation.',
          'If pupils can name the idea but cannot apply it, model one new example together, then have them try another on their own.',
        ] },
      ] };
    }
    case 'story': {
      const edition = storyEdition(material);
      const [discussion, response] = readingTasks[grade - 1];
      return { ...base, label: 'Bilingual story', duration: grade <= 2 ? '15–20 minutes' : '20–25 minutes', sections: [
        { title: 'Before reading', text: 'Read the title together and predict what might happen. After reading, revisit the prediction and identify a detail that supports or changes it.' },
        { title: 'Read the story', pages: edition ? [
          { english: edition[1], filipino: edition[2] },
          ...pages.slice(0, topic === 'Reality and fantasy in stories' ? 1 : pages.length),
          { english: edition[3], filipino: edition[4] },
        ] : pages },
        { title: 'Discuss the story', text: discussion },
        { title: 'Respond to the story', text: response, responseLines: 4 },
      ] };
    }
    case 'game': {
      const garden = body.collection === wordGardenCollection;
      return { ...base, label: garden ? 'Word Garden activity' : 'Classroom activity & game', duration: '15–20 minutes', sections: [
        { title: 'Learning goal', text: 'Connect English and Filipino words by meaning and use them in a new example.' },
        { title: 'Prepare the activity', text: garden
          ? 'Make letter tiles from strips of paper and write the Filipino clues on cards. Arrange pupils in pairs and model how to build an English word one letter at a time.'
          : 'Give each pair paper and a pencil. Write the words below on the board, or copy each column onto separate cards. Model how to use one word in a sentence.' },
        { title: 'How to play', ordered: true, items: garden ? [
          'One pupil reads a Filipino clue. The partner chooses letter tiles and builds the English word.',
          'Read the completed word together and check it against the word bank. Use the word in a short sentence or point to an example.',
          'Trade roles. Set aside any misspelled word and try it once more at the end.',
        ] : [
          'One pupil reads an English word. Their partner says or selects its Filipino match.',
          'Before confirming the match, the partner gives a clue, a drawing, or a short sentence that shows its meaning.',
          'Switch roles after each turn. Keep a pile of words to revisit and try those words once more at the end.',
        ] },
        { title: 'Word bank', pairs: pairList },
        { title: 'Follow-up', text: grade <= 3
          ? 'Choose two words and draw or act out their meanings. Ask your partner to name each in English and Filipino.'
          : 'Use two words in original sentences that show their meaning. Trade sentences with a partner and explain which clue made each word understandable.', responseLines: 3 },
      ] };
    }
    case 'quiz':
      return { ...base, label: 'Quiz & worksheet', duration: '15–20 minutes', sections: [
        { title: 'Instructions', text: 'Read each question and circle one answer. Use the reading passage for questions that ask about the text. Complete the written response after the multiple-choice items.' },
        ...(relatedStory && passages(relatedStory.body || {}).length
          ? [{ title: 'Reading passage for the quiz', pages: passages(relatedStory.body || {}) }] : []),
        { title: 'Questions', questions: body.questions || [] },
        { title: 'Written response', text: grade <= 2
          ? 'Choose one question. Draw or say what helped you choose your answer.'
          : 'Choose one question. Write its number and explain your answer using a specific detail or rule.', responseLines: 3 },
      ], teacherNote: 'Use the number of correct answers out of the printed question count for the multiple-choice score. Review the written response for relevant evidence or a clear explanation.' };
    default:
      return { ...base, label: 'Vocabulary reference', duration: '10–15 minutes', sections: [
        { title: 'Use the reference', text: 'Read the word in both languages. Say what it means in your own words, then use it in a sentence or show its meaning with a drawing.' },
        ...(pairList.length ? [{ title: 'Word bank', pairs: pairList }] : []),
        ...(pages.length ? [{ title: 'Vocabulary text', pages }] : []),
        { title: 'Practice', text: 'Choose one word from the reference. Write or say a new sentence with that word and underline or point out the clue that shows its meaning.', responseLines: 3 },
      ] };
  }
}

export function printableTeachingMaterial(material, document) {
  const body = material.body || {};
  return worksheetHtml(material, {
    ...document,
    source: body.source?.basis === 'portal_topic_reference' && safeWebUrl(body.source.url) ? body.source : null,
  });
}

