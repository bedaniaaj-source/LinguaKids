import { useState } from 'react';
import { uiText, useUiLanguage } from '../i18n';
import { Button, Search, Select, Stats } from '../ui';
import { reportedMaterialVersion } from '../domain';
import { baselineRows } from '../reading-baselines';
import { latestQuizAnalytics } from './teacher-analytics';
import { mergeRecordedAttempts, quizPercent } from './teacher-progress';

export function readingLanguage(language) {
  return uiText(language === 'en' ? 'English' : language === 'fil' ? 'Filipino' : 'Language unspecified');
}

export function ReadingLevels({ rows = [], showMissing = false }) {
  return rows.length
    ? rows.map(({ id, data }) => <small className="reading-level-badge" key={id}
      data-reading-profile={/\bpasser\b/i.test(data.reading_profile) ? "passer" : undefined}>
      {readingLanguage(data.language)} · {uiText(data.reading_profile)}</small>)
    : showMissing && <small className="student-id">{uiText('No reading level on file')}</small>;
}

export function pupilNameMatches(name, query) {
  const normalize = value => value.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase();
  return normalize(query).trim().split(/\s+/).every(word => normalize(name).includes(word));
}

export function readingLevelsByStudent(children, records) {
  const levels = new Map();
  for (const row of baselineRows(records, children)) {
    if (!row.data.reading_profile) continue;
    const entries = levels.get(row.child.id) ?? [];
    if (!entries.some(entry => entry.data.language === row.data.language &&
        entry.data.reading_profile === row.data.reading_profile)) entries.push(row);
    levels.set(row.child.id, entries);
  }
  return levels;
}

export function schoolMissionRows(children, records, attempts) {
  const active = children.filter(child => child.active);
  const levels = readingLevelsByStudent(active, records);
  const byChild = new Map();
  const missionAttempts = mergeRecordedAttempts(attempts).filter(attempt =>
    (attempt.adventure_step_id || attempt.step_id) && attempt.assessment_type !== 'pending_online_scoring'
  );
  for (const attempt of missionAttempts) {
    const entries = byChild.get(attempt.child_id) ?? [];
    entries.push(attempt);
    byChild.set(attempt.child_id, entries);
  }
  return active.map(child => {
    const results = byChild.get(child.id) ?? [];
    const activities = new Set(results.map(attempt => attempt.adventure_step_id || attempt.step_id)).size;
    const latestQuiz = results.filter(attempt => attempt.activity_kind === 'quiz' && quizPercent(attempt) !== null)
      .sort((a, b) => String(b.completed_at).localeCompare(String(a.completed_at)) ||
        String(b.id ?? b.submission_id).localeCompare(String(a.id ?? a.submission_id)))[0];
    return { child, activities, latestQuiz, levels: levels.get(child.id) ?? [], results };
  });
}

export function schoolRosterRows(source) {
  const pupils = new Map();
  for (const level of source) {
    const pupil = pupils.get(level.pupil_key) ?? {
      key: level.pupil_key, nickname: level.name, grade: level.grade_level, childId: level.child_id, levels: [],
    };
    pupil.levels.push({ id: level.id, data: level });
    pupils.set(pupil.key, pupil);
  }
  return [...pupils.values()];
}

const readingBands = [
  ['CRLA', [/^(reading )?at grade level/i, /^transitioning/i, /^developing/i, /^high emerging/i, /^low emerging/i]],
  ['Phil-IRI', [/^independent/i, /^instructional/i, /^frustration/i]],
];

export function compareReadingLevels(a, b) {
  return a.below - b.below || a.band - b.band;
}

export function readingRankings(pupils, includeOther = false) {
  const cohorts = new Map();
  for (const pupil of pupils) {
    for (const { id, data } of pupil.levels) {
      const level = data.reading_profile.trim();
      const scheme = readingBands.find(([, bands]) => bands.some(pattern => pattern.test(level)));
      if ((!scheme || !data.source_title) && !includeOther) continue;
      const placement = [/^beginner|^beginning/i];
      const placementBand = placement.findIndex(pattern => pattern.test(level));
      const screening = /\bGST\b/i.test(level);
      const kind = scheme?.[0] ?? (screening ? 'GST' : placementBand >= 0 ? 'Reading placement' : 'Other assessment');
      const band = scheme ? scheme[1].findIndex(pattern => pattern.test(level)) :
        /\bGST\s+Passer\b/i.test(level) ? 0 : /\bGST\s+Non[- ]?Passer\b/i.test(level) ? 1 :
          placementBand >= 0 ? placementBand : Number.MAX_SAFE_INTEGER;
      const below = Number(level.match(/(\d+)\s+grades? below/i)?.[1] ?? 0);
      const source = data.source_title || 'Reading assessment';
      const key = JSON.stringify([pupil.grade, data.language, source, data.assessment_date, kind]);
      const title = data.assessment_date ? `${source} · ${data.assessment_date}` : source;
      const group = cohorts.get(key) ?? { key, grade: pupil.grade, title, language: data.language, kind, rows: [] };
      group.rows.push({ key: id, pupilKey: pupil.key, nickname: pupil.nickname, level, band, below, data });
      cohorts.set(key, group);
    }
  }
  return [...cohorts.values()].sort((a, b) => a.grade - b.grade || a.title.localeCompare(b.title)).map(group => {
    const rows = group.rows.sort((a, b) => compareReadingLevels(a, b) || a.nickname.localeCompare(b.nickname));
    let place = 0;
    return { ...group, rows: rows.map((row, index) => {
      if (index === 0 || row.band !== rows[index - 1].band || row.below !== rows[index - 1].below) place = index + 1;
      return { ...row, place };
    }) };
  });
}

export function missionRankings(results) {
  const groups = new Map();
  for (const { child, results: attempts, levels } of results) {
    for (const attempt of attempts) {
      const percent = quizPercent(attempt);
      if (attempt.activity_kind !== 'quiz' || !attempt.material_id ||
          percent === null || !Number.isFinite(percent) || percent < 0 || percent > 100) continue;
      const grade = Number(child.grade_level);
      const step = attempt.adventure_step_id || attempt.step_id;
      const version = reportedMaterialVersion(attempt);
      const key = JSON.stringify([grade, attempt.stage_id, step, attempt.material_id, version]);
      const group = groups.get(key) ?? { key, grade, version, title: attempt.material_title || 'Mission quiz', byChild: new Map() };
      const previous = group.byChild.get(child.id)?.attempt;
      const date = String(attempt.completed_at ?? '');
      const previousDate = String(previous?.completed_at ?? '');
      if (!previous || date > previousDate ||
          (date === previousDate && String(attempt.id ?? attempt.submission_id) > String(previous.id ?? previous.submission_id))) {
        group.byChild.set(child.id, { child, levels, attempt, percent });
      }
      groups.set(key, group);
    }
  }
  return [...groups.values()]
    .sort((a, b) => a.grade - b.grade || a.title.localeCompare(b.title) || a.version - b.version)
    .map(group => {
      let place = 0;
      const rows = [...group.byChild.values()]
        .sort((a, b) => b.percent - a.percent || a.child.nickname.localeCompare(b.child.nickname));
      return { ...group, rows: rows.map((row, index) => {
        if (index === 0 || row.percent !== rows[index - 1].percent) place = index + 1;
        return { ...row, place };
      }) };
    });
}

function readingLevelCounts(levels) {
  const groups = new Map();
  for (const { data } of levels) {
    const key = JSON.stringify([data.language, data.reading_profile]);
    const entry = groups.get(key) ?? { key, language: data.language, level: data.reading_profile, count: 0 };
    entry.count++;
    groups.set(key, entry);
  }
  return [...groups.values()].sort((a, b) => b.count - a.count || a.level.localeCompare(b.level));
}

export function SchoolMissionReport({ children, records, attempts, grade, importedRoster = null, initialView,
  onPractice, onProfile, educatorLayout = false, rosterOnly = false }) {
  useUiLanguage();
  const includesMissionResults = Array.isArray(attempts);
  const [view, setView] = useState(initialView ?? (includesMissionResults ? 'results' : 'school'));
  const [page, setPage] = useState(1);
  const [pupilQuery, setPupilQuery] = useState('');
  const [rankedQuiz, setRankedQuiz] = useState('');
  const [readingCohort, setReadingCohort] = useState('');
  const [schoolSource, setSchoolSource] = useState('imported');
  const results = schoolMissionRows(children, records, attempts ?? []).sort((a, b) =>
    b.activities - a.activities || a.child.nickname.localeCompare(b.child.nickname)
  );
  const roster = importedRoster && schoolRosterRows(importedRoster.filter(row => !grade || Number(grade) === row.grade_level));
  const unlinkedPupils = roster?.filter(row => !row.childId).length ?? 0;
  const classroomPupils = results.map(({ child, levels }) => ({
    key: child.id, nickname: child.nickname, grade: Number(child.grade_level), levels,
  }));
  const pupils = roster?.length ? roster : classroomPupils;
  const showImported = Boolean(roster?.length && schoolSource === 'imported');
  const schoolPupils = [...(showImported ? roster : classroomPupils)];
  if (educatorLayout) schoolPupils.sort((a, b) => a.nickname.localeCompare(b.nickname, undefined, { sensitivity: 'base' }));
  const assessed = schoolPupils.filter(pupil => pupil.levels.length);
  const levels = pupils.flatMap(row => row.levels);
  const pupilsWithLevels = pupils.filter(row => row.levels.length).length;
  const baselineCounts = readingLevelCounts(levels);
  const rankingGroups = view === 'rankings' ? missionRankings(results) : [];
  const rankedGroup = rankingGroups.find(group => group.key === rankedQuiz) ?? rankingGroups[0];
  const pupilAnalytics = educatorLayout && view === 'reading';
  const readingGroups = view === 'reading-rankings' || pupilAnalytics ? readingRankings(pupils, pupilAnalytics) : [];
  const readingGroup = readingGroups.find(group => group.key === readingCohort) ?? readingGroups[0];
  const scores = latestQuizAnalytics(results.flatMap(row => row.results), new Set(results.map(row => row.child.id)));
  const reportItems = {
    results, roster: roster ?? [], school: schoolPupils, reading: pupilAnalytics ? readingGroup?.rows ?? [] : baselineCounts,
    rankings: rankedGroup?.rows ?? [],
    'reading-rankings': readingGroup?.rows ?? [],
  };
  const pupilSearch = educatorLayout && (view === 'school' || pupilAnalytics);
  const isRoster = view === 'school' && educatorLayout;
  const term = pupilQuery.trim();
  const items = pupilSearch && term
    ? reportItems[view].filter(pupil => pupilNameMatches(pupil.nickname, term))
    : reportItems[view];
  const pages = Math.max(1, Math.ceil(items.length / 10));
  const current = Math.min(page, pages);
  const visible = items.slice((current - 1) * 10, current * 10);
  const columns = {
    'reading-rankings': ['Rank', 'Student', 'Recorded reading level'],
    reading: pupilAnalytics ? ['Student', 'Recorded reading profile'] : ['Reading level', 'Reading assessment records'],
    rankings: ['Rank', 'Student', 'Latest mission quiz'],
    school: ['Student', ...(!educatorLayout ? ['Grade', 'Classroom participation evidence'] : []), 'Recorded reading result',
      ...(onPractice || onProfile ? [onProfile ? 'Learning profile' : 'Practice activities'] : [])],
    roster: ['Student', 'Grade', 'Reading levels', 'Classroom link'],
    results: ['Student', 'Grade', 'Saved mission activities', 'Latest mission quiz'],
  };
  const emptyTitle = view === 'results' ? 'No active students in this selection.' :
    view === 'school' ? (pupilSearch && term ? 'No pupils match your search.' : 'No pupils are listed for this grade.') :
    view === 'rankings' ? 'Rankings will appear when students have scored mission quizzes.' :
    view === 'reading-rankings' ? 'No comparable reading assessment records for this selection.' :
    pupilAnalytics && term ? 'No pupils match your search.' : 'No reading levels on file for this selection.';
  return <section className={educatorLayout ? "panel school-mission-report educator-reading-report" : "panel school-mission-report"}>
    <div className="section-heading"><h2>{uiText(onProfile ? 'Learning profiles' : rosterOnly ? 'Official class list' : includesMissionResults ? 'Mission results and reading levels' :
      educatorLayout ? 'Class reading records' : 'Reading levels and assessment coverage')}</h2></div>
    {!rosterOnly && <div className={educatorLayout ? "actions educator-reading-tabs" : "actions"} role="group" aria-label={uiText('Report view')}>
      {[['school', educatorLayout ? 'Pupil roster' : 'School participation'], ...(includesMissionResults ? [['results', 'Actual mission results']] : []),
        ...(roster ? [['roster', 'Imported school roster']] : []), ['reading', 'Reading analytics'],
        ['reading-rankings', 'Reading rankings'], ...(includesMissionResults ? [['rankings', 'Mission rankings']] : [])].map(([key, label]) =>
        <Button key={key} type="button" variant={key === view ? undefined : 'secondary'} aria-pressed={key === view}
          onClick={() => { setView(key); setPage(1); }}>{uiText(label)}</Button>)}
    </div>}
    {view === 'school' && <>
      {!educatorLayout && <p>{uiText('English and Filipino reading assessments provide evidence of school participation. The table uses the assessment results supplied by the school.')}</p>}
      {!!roster?.length && <Select label="Pupil roster" value={schoolSource} onChange={event => {
        setSchoolSource(event.target.value);
        setPage(1);
      }} values={[[ 'imported', 'Imported school roster' ], [ 'classroom', 'Active classroom profiles' ]]}/>}
      <Stats items={[
        [educatorLayout ? 'Pupils in class' : 'Pupils on selected roster', schoolPupils.length, 'users'],
        [educatorLayout ? 'Assessed pupils' : 'Pupils with assessment evidence', assessed.length, 'check'],
        ...(!educatorLayout ? [['Reading assessment records', assessed.reduce((total, pupil) => total + pupil.levels.length, 0), 'book']] : []),
        [educatorLayout ? 'Awaiting assessment' : 'Pupils without an assessment on file', schoolPupils.length - assessed.length, 'chart'],
      ]}/>
      {!educatorLayout && <div className="grade-chart">
        {[...new Set(schoolPupils.map(pupil => Number(pupil.grade)))].sort((a, b) => a - b).map(level => {
          const size = schoolPupils.filter(pupil => Number(pupil.grade) === level).length;
          const count = assessed.filter(pupil => Number(pupil.grade) === level).length;
          return <div key={level}>
            <span>{uiText('Grade {0}', [level])}</span>
            <progress aria-label={uiText('Grade {0} assessment coverage', [level])} max={size} value={count}/>
            <strong>{count}/{size}</strong>
          </div>;
        })}
      </div>}
    </>}
    {view === 'results' && <Stats items={[
      ['Students with mission activity', results.filter(row => row.activities).length, 'users'],
      ['Saved mission activities', results.reduce((sum, row) => sum + row.activities, 0), 'check'],
      ['Average latest mission quiz score', scores.average === null ? '—' : `${Math.round(scores.average)}%`, 'chart'],
      ['Pupils with reading levels', pupilsWithLevels, 'book'],
    ]}/>}
    {unlinkedPupils > 0 && (view === 'results' || view === 'roster') && <p>
      {uiText(unlinkedPupils === 1
        ? '1 imported pupil needs a classroom link. Their recorded levels are available in the imported school roster.'
        : '{0} imported pupils need classroom links. Their recorded levels are available in the imported school roster.', [unlinkedPupils])}
    </p>}
    {view === 'roster' && <p>{uiText('{0} pupils in the imported Manihala roster for this selection.', [roster.length])}</p>}
    {view === 'reading' && <>
      <p>{uiText(pupilAnalytics ? 'Pupils are ordered by recorded reading level within the selected assessment.' :
        'Reading assessments by language and level, using the categories in the school records.')}</p>
      <Stats items={[
        ['Pupils with reading levels', pupilsWithLevels, 'users'],
        ['Reading assessment records', levels.length, 'book'],
      ]}/>
    </>}
    {view === 'rankings' && <>
      <p>{uiText('Ranks compare the latest scored attempt for the same mission quiz, version, and grade. Equal scores share a rank.')}</p>
      {rankedGroup && <Select label="Ranked mission quiz" value={rankedGroup.key} onChange={event => {
        setRankedQuiz(event.target.value);
        setPage(1);
      }} values={rankingGroups.map(group => [group.key,
        uiText('Grade {0} · {1} · version {2}', [group.grade, group.title, group.version])])}/>}
    </>}
    {(view === 'reading-rankings' || pupilAnalytics) && <>
      {!pupilAnalytics && <p>{uiText('Reading ranks use the same grade, language, and assessment. Pupils at the same reading level share a rank.')}</p>}
      {readingGroup && <Select label="Reading assessment" value={readingGroup.key} onChange={event => {
        setReadingCohort(event.target.value);
        setPage(1);
      }} values={readingGroups.map(group => [group.key,
        uiText('Grade {0} · {1} · {2} · {3}', [group.grade, readingLanguage(group.language), group.title, group.kind])])}/>}
    </>}
    {pupilSearch && <div className="educator-roster-toolbar">
      <Search label="Search pupils" placeholder="Search pupil name" value={pupilQuery}
        onChange={query => { setPupilQuery(query); setPage(1); }}/>
      <span role="status">{uiText('{0} of {1} pupils', [items.length, reportItems[view].length])}</span>
    </div>}
    {visible.length ? <>
      <div className={isRoster ? "table-wrap educator-roster-wrap" : "table-wrap"}>
      <table role={pupilSearch ? "table" : undefined}>
        <thead><tr>{columns[view].map(label => <th key={label} scope="col">{uiText(label)}</th>)}</tr></thead>
        <tbody>{view === 'school' ? visible.map(row => <tr key={row.key}>
          <th scope="row">{row.nickname}</th>
          {!educatorLayout && <><td>{row.grade}</td>
            <td>{uiText(row.levels.length ? 'Reading assessment recorded' : 'Individual record unavailable')}</td></>}
          <td>{row.levels.length ? <ReadingLevels rows={row.levels}/> :
            uiText(educatorLayout ? 'Awaiting assessment' : 'Result not supplied')}</td>
          {onPractice && <td><Button type="button" variant="secondary" icon={educatorLayout ? "eye" : undefined}
            aria-label={uiText('Practice activities for {0}', [row.nickname])}
            onClick={() => onPractice(row)}>{uiText(educatorLayout ? 'Preview practice' : 'Open practice')}</Button></td>}
          {onProfile && <td><Button type="button" variant="secondary" icon="user"
            aria-label={uiText('View learning profile for {0}', [row.nickname])}
            onClick={() => onProfile(row)}>{uiText('View learning profile')}</Button></td>}
        </tr>) : view === 'reading-rankings' ? visible.map(row => <tr key={row.key}>
          <td>{row.place}</td>
          <th scope="row">{row.nickname}</th>
          <td>{uiText(row.level)}</td>
        </tr>) : pupilAnalytics ? visible.map(row => <tr key={row.key}>
          <th scope="row">{row.nickname}</th>
          <td><ReadingLevels rows={[{ id: row.key, data: row.data }]}/></td>
        </tr>) : view === 'reading' ? visible.map(row => <tr key={row.key}>
          <th scope="row">{uiText(row.level)}<small className="student-id">{readingLanguage(row.language)}</small></th>
          <td>{row.count}</td>
        </tr>) : view === 'rankings' ? visible.map(row => <tr key={row.child.id}>
          <td>{row.place}</td>
          <th scope="row">{row.child.nickname}<ReadingLevels rows={row.levels}/></th>
          <td>{row.attempt.correct_count}/{row.attempt.total_count}<small className="student-id">{Math.round(row.percent)}%</small></td>
        </tr>) : view === 'roster' ? visible.map(row => <tr key={row.key}>
          <th scope="row">{row.nickname}</th><td>{row.grade}</td><td><ReadingLevels rows={row.levels}/></td>
          <td>{uiText(row.childId ? 'Linked' : 'Pending roster match')}</td>
        </tr>) : visible.map(row => <tr key={row.child.id}>
          <th scope="row">{row.child.nickname}<ReadingLevels rows={row.levels}/>
            {!row.levels.length && <small className="student-id">{uiText('No linked reading level')}</small>}
          </th>
          <td>{row.child.grade_level}</td><td>{row.activities || uiText('No saved activities')}</td>
          <td>{row.latestQuiz ? <>{row.latestQuiz.correct_count}/{row.latestQuiz.total_count}
            <small className="student-id">{row.latestQuiz.material_title}</small></> : uiText('No quiz yet')}</td>
        </tr>)}</tbody>
      </table></div>
      {pages > 1 && <nav className="workspace-pagination" aria-label={uiText(pupilSearch ? 'Pupil pages' : 'Mission report pages')}>
        <span role="status">{uiText('Page {0} of {1}', [current, pages])}</span>
        <div className="actions">
          <Button type="button" variant="secondary" disabled={current === 1} onClick={() => setPage(current - 1)}>{uiText('Previous')}</Button>
          <Button type="button" variant="secondary" disabled={current === pages} onClick={() => setPage(current + 1)}>{uiText('Next')}</Button>
        </div>
      </nav>}
    </> : <p>{uiText(emptyTitle)}</p>}
  </section>;
}
