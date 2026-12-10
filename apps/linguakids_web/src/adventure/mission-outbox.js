const prefix = 'linguakids.mission-outbox.v1.';

export function readPendingMission(key) {
  if (!key) return null;
  try {
    return JSON.parse(localStorage.getItem(prefix + key));
  } catch {
    return null;
  }
}

export function savePendingMission(key, submission) {
  const pending = readPendingMission(key);
  if (pending) return pending.payload.p_submission_id === submission.payload.p_submission_id;
  localStorage.setItem(prefix + key, JSON.stringify(submission));
  return true;
}

export function removePendingMission(key, submissionId) {
  if (readPendingMission(key)?.payload.p_submission_id === submissionId) {
    localStorage.removeItem(prefix + key);
  }
}
