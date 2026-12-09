// Reader and demo scoring must use the same targets for a shared mission game.
export function missionGamePairs(pairs, steps, step) {
  if (pairs.length < 2 || !steps || !step ||
      new Set(pairs.map(pair => pair.en)).size !== pairs.length) return pairs;
  const otherMode = step.mode === 'word-builder' ? 'matching'
    : step.mode === 'matching' ? 'word-builder' : null;
  if (!otherMode || !steps.some(item => item.kind === 'game' &&
      item.mode === otherMode && item.material_id === step.material_id &&
      item.material_version === step.material_version)) return pairs;

  const boundary = Math.ceil(pairs.length / 2);
  return step.mode === 'word-builder' ? pairs.slice(0, boundary) : pairs.slice(boundary);
}

