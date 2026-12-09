const PREFIX = "linguakids.mission-draft.v1.";
const MAX_AGE = 7 * 24 * 60 * 60 * 1000;

export function readMissionDraft(key) {
  if (!key) return null;
  try {
    const item = JSON.parse(localStorage.getItem(PREFIX + key));
    if (item?.savedAt > Date.now() - MAX_AGE) return item.progress;
    if (item) clearMissionDraft(key);
  } catch {
    // The reader also works when browser storage is disabled.
  }
  return null;
}

export function saveMissionDraft(key, progress) {
  if (!key) return;
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify({savedAt:Date.now(), progress}));
  } catch {
    // Finishing the activity remains possible without a local draft.
  }
}

export function clearMissionDraft(key) {
  if (!key) return;
  try { localStorage.removeItem(PREFIX + key); } catch {}
}
