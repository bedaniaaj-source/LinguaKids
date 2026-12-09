import { vi } from 'vitest';
import { splitReadingText } from '../reading-parts';

// Supply a recognized recording response at the inference boundary. The repository
// must still attach evidence to every real page and part of the current story.
export async function checkStoryParts(repository, token, state) {
  const step = state.adventure.stages.flatMap(stage => stage.steps)
    .find(item => item.id === state.adventure.current_step_id);
  const material = state.materials.find(item => item.id === step.material_id);
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, {body}) => {
    const words = body.get('expected_text').trim().split(/\s+/);
    return Response.json({ recognition_status: 'recognized', speech_detected: true,
      expected_word_count: words.length, matched_words: words, extra_words: [] });
  });
  try {
    for (const [page, passage] of material.body.pages.entries()) {
      for (const [part, expected] of splitReadingText(passage.english, true).entries()) {
        const body = new FormData();
        for (const [key, value] of Object.entries({ language: 'en', student_token: token,
          adventure_step_id: step.id, page_index: page, part_index: part, expected_text: expected })) {
          body.set(key, String(value));
        }
        await repository.api('/v1/ai/student-reading', body, { student: true });
      }
    }
  } finally { fetch.mockRestore(); }
}
