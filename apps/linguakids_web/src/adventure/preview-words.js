export function observePreviewWords(data, childId, result) {
  if (result.recognition_status !== 'recognized' || result.word_results?.length !== result.expected_word_count) return;
  const observations = (data.wordChecks ||= {});
  const latest = (observations[childId] ||= {});
  const flags = new Map();
  for (const item of result.word_results || []) {
    if (typeof item.word !== 'string' || typeof item.correct !== 'boolean') continue;
    const word = item.word.normalize('NFKC').toLowerCase().replaceAll('’', "'");
    if (!/^[\p{L}\p{N}]+(?:'[\p{L}\p{N}]+)*$/u.test(word)) continue;
    flags.set(word, flags.get(word) || !item.correct);
  }
  for (const [word, flagged] of flags) {
    Object.defineProperty(latest, word, {value: flagged, enumerable:true, configurable:true, writable:true});
  }
}

export function previewWordReport(data, query, teacherId) {
  const words = new Map();
  for (const child of data.children.filter(c=>c.active && c.grade_level===query.p_grade && c.adult_id===teacherId)) {
    for (const [word, flagged] of Object.entries(data.wordChecks?.[child.id] || {})) {
      if (!word.includes((query.p_search || '').trim().toLowerCase())) continue;
      const row = words.get(word) || {word, tested:0, students:[]};
      row.tested++;
      if (flagged) row.students.push({id:child.id,nickname:child.nickname});
      words.set(word,row);
    }
  }
  const rows = [...words.values()].filter(row=>row.students.length && !query.p_confirmed_only)
    .map(row=>({...row, affected:row.students.length, percentage:100*row.students.length/row.tested}))
    .sort((a,b)=>b.affected-a.affected || a.word.localeCompare(b.word));
  const offset=query.p_offset || 0;
  return {rows:rows.slice(offset,offset+20),total:rows.length};
}
