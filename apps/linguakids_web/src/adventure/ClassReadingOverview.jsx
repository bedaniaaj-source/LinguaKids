import { useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { uiText, useUiLanguage } from '../i18n';
import { baselineRows } from '../reading-baselines';
import { Button, Icon, Modal, Search, Select } from '../ui';
import { compareReadingLevels, pupilNameMatches, ReadingLevels, readingLanguage, readingRankings, missionRankings, schoolMissionRows } from './school-mission-report';

const pageSize = 10;
const colors = ['#4338ca', '#0f766e', '#b45309', '#0369a1', '#a21caf', '#be123c', '#475569'];
const dashboardColors = ['#268775', '#4b79bc', '#ce8e20', '#db703e', '#cf5667', '#795cad', '#53657c'];
const languageOrder = { en: 0, fil: 1 };
const byName = (a, b) => a.nickname.localeCompare(b.nickname, undefined, { sensitivity: 'base' });
const isComparable = row => row?.band < Number.MAX_SAFE_INTEGER;
const profileKey = level => level.trim().toLowerCase();

function assessmentResults(pupils) {
  return readingRankings(pupils, true).map(group => {
    const results = new Map();
    const conflicts = new Set();
    for (const row of group.rows) {
      const previous = results.get(row.pupilKey);
      if (previous && profileKey(previous.level) !== profileKey(row.level)) conflicts.add(row.pupilKey);
      else if (!previous) results.set(row.pupilKey, row);
    }
    for (const pupil of conflicts) results.delete(pupil);
    return { ...group, results, conflicts: conflicts.size };
  }).sort((a, b) => a.grade - b.grade || (languageOrder[a.language] ?? 2) - (languageOrder[b.language] ?? 2));
}

function ReadingCharts({ assessment, pupilCount, locale, dashboard }) {
  const id = useId();
  const rows = assessment ? [...assessment.results.values()] : [];
  const counts = new Map();
  for (const row of rows) {
    const key = profileKey(row.level);
    const entry = counts.get(key) ?? { ...row, count: 0 };
    entry.count++;
    counts.set(key, entry);
  }
  const levels = [...counts.values()];
  const percent = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 });
  let start = 0;
  const slices = levels.map((level, index) => {
    const palette = dashboard ? dashboardColors : colors;
    const color = palette[index % palette.length];
    const end = start + level.count / rows.length * 100;
    const slice = { ...level, color, arc: `${color} ${start}% ${end}%` };
    start = end;
    return slice;
  });
  const ordered = slices.filter(isComparable);
  const rankedTotal = ordered.reduce((sum, { count }) => sum + count, 0);

  return <div className="class-reading-charts">
    <section className="panel class-reading-chart" aria-labelledby={id + '-distribution'}>
      <h3 id={id + '-distribution'}>{uiText('Reading profile distribution')}</h3>
      <p>{uiText('{0} of {1} pupils with a result', [rows.length, pupilCount])}</p>
      {assessment?.conflicts > 0 && <p>{uiText('Pupils with conflicting levels in this assessment: {0}', [assessment.conflicts])}</p>}
      {slices.length > 0 && <div className="class-reading-distribution">
        {dashboard ? <div className="dashboard-reading-bar" aria-hidden="true">
          {slices.map(slice => <span key={slice.level} style={{ backgroundColor: slice.color, flex: slice.count }}/>)}
        </div> : <div className="class-reading-pie" aria-hidden="true"
          style={{ background: `conic-gradient(${slices.map(slice => slice.arc).join(', ')})` }}><span>{rows.length}</span></div>}
        <ul className="class-reading-legend">
          {slices.map(({ level, color, count }) => <li key={level}>
            <span className="class-reading-swatch" style={{ backgroundColor: color }} aria-hidden="true"/>
            <span>{uiText(level)}</span><strong>{`${count} (${percent.format(count / rows.length)})`}</strong>
          </li>)}
        </ul>
      </div>}
      {!slices.length && <p>{uiText('No reading levels on file for this selection.')}</p>}
    </section>
    <section className="panel class-reading-chart" aria-labelledby={id + '-proficiency'}>
      <h3 id={id + '-proficiency'}>{uiText('Proficiency by level')}</h3>
      <p>{uiText('Pupils at each level or higher in the selected assessment.')}</p>
      {ordered.length ? <ul className="class-reading-bars">
        {ordered.map(entry => {
          const total = ordered.reduce((sum, level) => sum + (compareReadingLevels(level, entry) <= 0 ? level.count : 0), 0);
          const label = uiText('{0} or higher', [uiText(entry.level)]);
          return <li key={entry.level}>
            <div><span>{label}</span><strong>{total} / {rankedTotal}</strong></div>
            <meter aria-label={label} min={0} max={rankedTotal} value={total} style={{ '--reading-bar': entry.color }}/>
          </li>;
        })}
      </ul> : <p>{uiText('No comparable reading levels for this assessment.')}</p>}
    </section>
  </div>;
}

function PupilReadingRecord({ pupil, scores, onClose }) {
  return <Modal title={pupil.nickname} className="educator-class-dialog pupil-record-dialog" onClose={onClose}>
    <p>{uiText('Grade {0}', [pupil.grade])}</p>
    <section>
      <h3>{uiText('Recorded reading profile')}</h3>
      <ReadingLevels rows={pupil.levels} showMissing/>
    </section>
    <section>
      <h3>{uiText('Mission quiz scores')}</h3>
      {scores.length ? <ul className="pupil-quiz-scores">
        {scores.map(group => {
          const { attempt, percent } = group.rows[0];
          return <li key={group.key}>
            <span><strong>{uiText(group.title)}</strong><small>v{group.version}</small></span>
            <span>{attempt.correct_count}/{attempt.total_count} · {Math.round(percent)}%</span>
          </li>;
        })}
      </ul> : <p>{uiText('No graded mission quiz yet')}</p>}
    </section>
  </Modal>;
}

export function ClassReadingOverview({ children, records, attempts = [], dashboard = false }) {
  const locale = useUiLanguage();
  const id = useId();
  const [view, setView] = useState(dashboard ? 'analytics' : 'roster');
  const [sort, setSort] = useState('name');
  const [assessmentKey, setAssessmentKey] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [pupilId, setPupilId] = useState(null);
  const pupilsById = new Map(children.map(child => [child.id, {
    key: child.id, nickname: child.nickname, grade: Number(child.grade_level), levels: [],
  }]));
  for (const record of baselineRows(records, children)) {
    if (record.data.reading_profile?.trim()) pupilsById.get(record.child.id).levels.push(record);
  }
  const pupils = [...pupilsById.values()];
  const assessedPupils = pupils.filter(pupil => pupil.levels.length > 0).length;
  const selectedPupil = pupilsById.get(pupilId);
  const scores = selectedPupil ? missionRankings(schoolMissionRows(
    children.filter(child => child.id === pupilId), [], attempts.filter(attempt => attempt.child_id === pupilId),
  )) : [];
  const assessments = assessmentResults(pupils);
  const assessment = assessments.find(item => item.key === assessmentKey) ?? assessments[0];
  const multipleGrades = new Set(assessments.map(group => group.grade)).size > 1;
  const assessmentLabels = assessments.map(group => [
    ...(multipleGrades ? [uiText('Grade {0}', [group.grade])] : []), readingLanguage(group.language), uiText(group.kind),
  ].join(' · '));
  const ranked = sort === 'proficiency' && assessment;
  const rows = pupils.filter(pupil => pupilNameMatches(pupil.nickname, query)).sort((a, b) => {
    if (ranked) {
      const first = assessment.results.get(a.key);
      const second = assessment.results.get(b.key);
      if (isComparable(first) && isComparable(second)) return compareReadingLevels(first, second) || byName(a, b);
      if (isComparable(first) !== isComparable(second)) return isComparable(first) ? -1 : 1;
    }
    return byName(a, b);
  });
  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
  const currentPage = Math.min(page, pageCount);

  return <div className="class-reading-overview" data-dashboard={dashboard || undefined}>
    {!dashboard && <div className="class-reading-view" role="group" aria-label={uiText('Report view')}>
      <Button type="button" variant="secondary" icon="users" aria-pressed={view === 'roster'}
        aria-controls={id + '-roster-panel'} onClick={() => setView('roster')}>{uiText('Pupil roster')}</Button>
      <Button type="button" variant="secondary" icon="chart" aria-pressed={view === 'analytics'}
        aria-controls={id + '-analytics-panel'} onClick={() => setView('analytics')}>{uiText('Reading analytics')}</Button>
    </div>}
    <div className="class-reading-columns" data-view={view}>
      <section className="panel educator-reading-report" id={id + '-roster-panel'} aria-labelledby={id + '-roster'}>
        <header className="class-reading-roster-heading">
          <h2 id={id + '-roster'}>{uiText('Class reading profiles')}</h2>
          <dl className="class-reading-summary">
            <div><dt>{uiText('Pupils in class')}</dt><dd>{pupils.length}</dd></div>
            <div><dt>{uiText('Pupils with reading levels')}</dt><dd>{assessedPupils}</dd></div>
          </dl>
        </header>
        <div className="educator-roster-toolbar class-reading-toolbar">
          <Search label="Search pupils" placeholder="Search pupils" value={query}
            onChange={value => { setQuery(value); setPage(1); }}/>
          <Select label="Sort pupils" value={ranked ? sort : 'name'} onChange={event => { setSort(event.target.value); setPage(1); }}
            values={assessment ? [['name', 'A–Z'], ['proficiency', 'Proficiency']] : [['name', 'A–Z']]}/>
        </div>
        <p className={query.trim() ? 'class-reading-sort-note' : 'sr-only'} role="status">
          {uiText('{0} of {1} pupils', [rows.length, pupils.length])}
        </p>
        {ranked && <p className="class-reading-sort-note">{uiText('Pupils with a comparable level in this assessment appear first.')}</p>}
        {rows.length ? <div className="table-wrap educator-roster-wrap">
          <table role="table" aria-labelledby={id + '-roster'}>
            <thead><tr><th scope="col">{uiText('Student')}</th><th scope="col">{uiText('Recorded reading profile')}</th></tr></thead>
            <tbody>{rows.slice((currentPage - 1) * pageSize, currentPage * pageSize).map(pupil => {
              const selected = ranked && assessment.results.get(pupil.key);
              const levels = selected ? pupil.levels.filter(level => level.id === selected.key) :
                pupil.levels.filter((level, index, all) => all.findIndex(entry =>
                  entry.data.language === level.data.language && profileKey(entry.data.reading_profile) === profileKey(level.data.reading_profile)) === index);
              return <tr key={pupil.key}><th scope="row"><button type="button" className="pupil-record-button" aria-haspopup="dialog"
                onClick={() => setPupilId(pupil.key)}>{pupil.nickname}<Icon name="arrow" size={15}/></button></th>
                <td><ReadingLevels rows={levels} showMissing/></td></tr>;
            })}</tbody>
          </table>
        </div> : <p>{uiText(query.trim() ? 'No pupils match your search.' : 'No pupils are listed for this grade.')}</p>}
        {pageCount > 1 && <nav className="workspace-pagination" aria-label={uiText('Pupil pages')}>
          <span role="status">{uiText('Page {0} of {1}', [currentPage, pageCount])}</span>
          <div className="actions">
            <Button type="button" variant="secondary" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}>{uiText('Previous')}</Button>
            <Button type="button" variant="secondary" disabled={currentPage === pageCount} onClick={() => setPage(currentPage + 1)}>{uiText('Next')}</Button>
          </div>
        </nav>}
      </section>
      <aside className="class-reading-analytics" id={id + '-analytics-panel'} aria-labelledby={id + '-analytics'}>
        <div className="dashboard-section-heading">
          <h2 id={id + '-analytics'}>{uiText('Reading analytics')}</h2>
          {dashboard && <Link to="/workspace/home?view=assessments">{uiText('View full report')}<Icon name="arrow" size={16}/></Link>}
        </div>
        {assessment && <div className="class-reading-assessment">
          <Select label="Reading assessment" value={assessment.key} aria-describedby={id + '-source'}
            onChange={event => { setAssessmentKey(event.target.value); setPage(1); }}
            values={assessments.map((group, index) => {
              const label = assessmentLabels[index];
              return [group.key, assessmentLabels.indexOf(label) === assessmentLabels.lastIndexOf(label)
                ? label : `${label} · ${uiText(group.title)}`];
            })}/>
          <p id={id + '-source'}>{uiText(assessment.title)}</p>
        </div>}
        <ReadingCharts assessment={assessment} pupilCount={pupils.filter(pupil => !assessment || pupil.grade === assessment.grade).length}
          locale={locale === 'fil' ? 'fil-PH' : 'en-PH'} dashboard={dashboard}/>
      </aside>
    </div>
    {selectedPupil && <PupilReadingRecord pupil={selectedPupil} scores={scores} onClose={() => setPupilId(null)}/>}
  </div>;
}
