import { uiText, useUiLanguage } from "./i18n";
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { useApp } from './context';
import { grades } from './domain';
import { Button, Icon, Loading, Notice, Select, Stats } from './ui';
import { ManihalaAdminActivityMonitor } from './adventure/ManihalaAdminActivityMonitor';
import { DashboardLink } from './dashboard-cards';
import { adviserAccountStatus, useManihalaReadingWorkspace } from './adventure/ManihalaReadingWorkspace';
import { readingLevelsByStudent, SchoolMissionReport, schoolRosterRows } from './adventure/school-mission-report';

export function AdminPagination({ page, pageCount, total, pageSize, onChange, onPageSizeChange, label = "Material pages" }) {
  useUiLanguage();
  if (!total || (pageCount <= 1 && (!onPageSizeChange || total <= 10))) return null;
  return <nav className="admin-pagination workspace-pagination" aria-label={uiText(label)}>
    <span role="status">{uiText("Showing {0}–{1} of {2}", [(page - 1) * pageSize + 1, Math.min(page * pageSize, total), total])}</span>
    {pageCount > 1 && <div className="pagination-buttons">
      <button type="button" className="button secondary" aria-label={uiText("Previous page")} disabled={page === 1} onClick={() => onChange(page - 1)}><Icon name="back" size={17}/></button>
      <label className="pagination-jump"><span>{uiText("Page")}</span><select aria-label={uiText("Jump to page")} value={page} onChange={event => onChange(Number(event.target.value))}>
        {Array.from({ length: pageCount }, (_, index) => <option key={index + 1}>{index + 1}</option>)}
      </select><span>{uiText("of {0}", [pageCount])}</span></label>
      <button type="button" className="button secondary" aria-label={uiText("Next page")} disabled={page === pageCount} onClick={() => onChange(page + 1)}><Icon name="arrow" size={17}/></button>
    </div>}
    {onPageSizeChange && <label>{uiText("Items per page")}<select value={pageSize} onChange={event=>onPageSizeChange(Number(event.target.value))}>
      {[10, 20, 40].map(size => <option key={size}>{size}</option>)}
    </select></label>}
  </nav>;
}

export function AdminSectionNav({ label, items, selected, parameter, grade }) {
  useUiLanguage();
  const { pathname } = useLocation();
  const ref = useRef(null);
  useEffect(() => {
    ref.current?.querySelector('[aria-current="page"]')?.scrollIntoView?.({block:'nearest',inline:'nearest',behavior:'instant'});
  }, [selected]);
  return <nav ref={ref} className="admin-section-nav" aria-label={label}>
    {items.map(([key, title]) => <Link key={key} to={`${pathname}?${new URLSearchParams({ [parameter]: key, ...(grade ? { grade } : {}) })}`}
      aria-current={selected === key ? 'page' : undefined}>{uiText(title)}</Link>)}
  </nav>;
}

function HomeLearningAnalytics() {
  const {repository, user} = useApp();
  const [result, setResult] = useState({loading:true});
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let current = true;
    setResult({loading:true});
    repository.rpc('admin_home_learning_analytics').then(value => {
      if (current) setResult({value});
    }).catch(() => {
      if (current) setResult({error:true});
    });
    return () => { current = false; };
  }, [repository, user?.id, revision]);
  const metrics = result.value;
  return <section className="panel" aria-labelledby="admin-home-learning-title">
    <header className="dashboard-card-header"><div>
      <h3 id="admin-home-learning-title">{uiText('Home learning analytics')}</h3>
      <p>{uiText('Combined totals for parent and guardian accounts.')}</p>
    </div></header>
    {result.loading && <Loading text="Loading home learning totals…"/>}
    {result.error && <Notice error>{uiText('Home learning totals are unavailable.')}
      {' '}<Button variant="secondary" onClick={() => setRevision(value => value + 1)}>{uiText('Try again')}</Button>
    </Notice>}
    {metrics && <Stats items={[
      ['Verified guardians',metrics.verified_guardians,'users'],
      ['Active home learners',metrics.active_learners,'book'],
      ['Learners with saved activities',metrics.learners_with_activity,'check'],
      ['Completed home missions',metrics.completed_missions,'layers'],
    ]}/>}
  </section>;
}

function useGradeFilter() {
  const [params, setParams] = useSearchParams();
  const grade = grades.includes(Number(params.get('grade'))) ? params.get('grade') : '';
  function changeGrade(event) {
    const next = new URLSearchParams(params);
    if (event.target.value) next.set('grade', event.target.value);
    else next.delete('grade');
    setParams(next, { replace: true });
  }
  return { grade, changeGrade };
}

function schoolReportUrl(report, grade) {
  const query = new URLSearchParams({ view: 'participation', report });
  if (grade) query.set('grade', grade);
  return '/workspace/reports?' + query;
}

function SchoolGradeSummary({ rows, hosted }) {
  const pupilsLabel = hosted ? 'Pupils on school list' : 'Active students';
  return <section className="panel dashboard-grade-card school-grade-summary" aria-labelledby="school-grade-summary-title">
    <header className="dashboard-card-header">
      <div>
        <h3 id="school-grade-summary-title">{uiText('School grades')}</h3>
        <p>{uiText('Open a grade to review its reading records.')}</p>
      </div>
      <span className="dashboard-chart-icon"><Icon name="chart"/></span>
    </header>
    <table role="table" aria-labelledby="school-grade-summary-title">
      <thead><tr>
        <th scope="col">{uiText('Grade')}</th>
        {hosted && <th scope="col">{uiText('Adviser')}</th>}
        <th scope="col">{uiText(pupilsLabel)}</th>
        <th scope="col">{uiText('Reading assessment coverage')}</th>
      </tr></thead>
      <tbody>{rows.map(({ level, adviser, pupils, total, assessed, imported }) => {
        const status = adviser && adviserAccountStatus(adviser);
        return <tr key={level}>
          <th scope="row">
            <Link className="school-grade-link" to={schoolReportUrl('school', level)}
              aria-label={uiText('Grade {0} reading report', [level])}>
              {uiText('Grade {0}', [level])}<Icon name="arrow" size={15}/>
            </Link>
          </th>
          {hosted && <td className="school-adviser">
            <span className="school-grade-mobile-label">{uiText('Adviser')}</span>
            {status ? <><strong>{adviser.name}</strong>
              <small className="school-grade-status" data-tone={status.tone}>{uiText(status.label)}</small></>
              : <span>—</span>}
          </td>}
          <td><span className="school-grade-mobile-label">{uiText(pupilsLabel)}</span><strong>{pupils ?? '—'}</strong></td>
          <td className="school-grade-coverage">
            <span className="school-grade-mobile-label">{uiText('Reading assessment coverage')}</span>
            {total ? <>
              <div><strong>{assessed}/{total}</strong>
                <small>{uiText(imported ? 'School reading roster' : 'Active classroom profiles')}</small></div>
              <progress aria-label={uiText('Grade {0} assessment coverage', [level])} value={assessed} max={total}/>
            </> : <span>{uiText('No reading records')}</span>}
          </td>
        </tr>;
      })}</tbody>
    </table>
  </section>;
}

export function AdminOverview() {
  useUiLanguage();
  const { data, repository } = useApp();
  const hosted = !repository.preview && !repository.collection;
  const { value, loading, error, retry } = useManihalaReadingWorkspace(hosted);
  const { grade, changeGrade } = useGradeFilter();
  const matchesGrade = row => !grade || Number(row.grade_level) === Number(grade);
  const advisers = value?.advisers?.filter(matchesGrade);
  const adviserDirectory = '/workspace/educators' + (grade ? '?grade=' + grade : '');
  const verifiedAdvisers = advisers?.filter(adviser => adviser.verified && adviser.status === 'active').length;
  const educatorTotal = hosted ? verifiedAdvisers :
    data.educators.filter(account => account.role === 'educator' && account.account_kind !== 'review' &&
      account.status === 'active' && (!grade || account.grade_levels?.includes(Number(grade)))).length;
  const adviserSummary = advisers ? uiText('{0} of {1} grade advisers verified', [verifiedAdvisers, advisers.length]) :
    error ? uiText('Adviser records unavailable') : uiText('Loading adviser records…');
  const submitted = data.materials.filter(material => matchesGrade(material) && material.status === 'submitted').length;
  const published = data.materials.filter(material => matchesGrade(material) && material.status === 'published').length;
  const active = data.children.filter(child => child.active && !child.is_demo && matchesGrade(child));
  const importedRoster = schoolRosterRows((data.manihala_reading_roster ?? []).filter(matchesGrade));
  const levelsByChild = readingLevelsByStudent(active, data.records ?? []);
  const gradeRows = grades.filter(level => !grade || level === Number(grade)).map(level => {
    const children = active.filter(child => Number(child.grade_level) === level);
    const roster = importedRoster.filter(pupil => Number(pupil.grade) === level);
    const adviser = advisers?.find(row => Number(row.grade_level) === level);
    return {
      level, adviser, pupils: hosted ? adviser?.school_roll_count : children.length,
      total: roster.length || children.length,
      assessed: roster.length
        ? roster.filter(pupil => pupil.levels.some(level => level.data.reading_profile?.trim())).length
        : children.filter(child => levelsByChild.get(child.id)?.some(level => level.data.reading_profile?.trim())).length,
      imported: roster.length > 0,
    };
  });
  return <div className="admin-overview admin-school-home dashboard-refresh">
    <header className="dashboard-hero dashboard-admin-hero">
      <div className="dashboard-hero-lead">
        <div>
          <h2>{uiText("Administration at a glance")}</h2>
          <p>{uiText(hosted ? 'Manihala Elementary School' : 'School overview')}</p>
        </div>
        <div className="actions admin-overview-actions">
          <Select label="Grade filter" value={grade} onChange={changeGrade}
            values={ [['','All grades'],...grades.map(level=>[level,uiText('Grade {0}', [level])])] }/>
        </div>
      </div>
    </header>
    <Stats items={[
      [hosted ? 'Verified Manihala advisers' : 'Active educators', educatorTotal, 'users'], ['For content review', submitted, 'check'],
      ['Published materials', published, 'book'], ['Active students', active.length, 'users'],
    ]}/>
    <div className="dashboard-shortcut-grid">
      <DashboardLink to={adviserDirectory} title="Educators" description="Adviser accounts by grade" icon="users" tone="violet"/>
      <DashboardLink to={schoolReportUrl('reading', grade)} title="Reading analytics"
        description="Assessment coverage and reading levels" icon="chart" tone="teal"/>
      <DashboardLink to={'/workspace/resources?status=submitted' + (grade ? '&grade=' + grade : '')}
        title="Content review" description="Review teaching materials" icon="folder" tone="rose"/>
      <DashboardLink to="/workspace/audit" title="Audit logs" description="Account and system activity" icon="shield" tone="amber"/>
    </div>
    {hosted && error && <Notice error>{uiText('Adviser records unavailable')} <Button variant="secondary" onClick={retry}>{uiText('Try again')}</Button></Notice>}
    <div className="adult-dashboard-grid">
    <div className="dashboard-main-cards">
    <SchoolGradeSummary rows={gradeRows} hosted={hosted}/>
    </div>
    <div className="dashboard-side">
    <section className="panel school-report-shortcuts">
      <header className="dashboard-card-header"><h3>{uiText('Reports')}</h3></header>
      <Link to={schoolReportUrl('school', grade)}><Icon name="users"/>{uiText('School participation')}<Icon name="arrow" size={15}/></Link>
      <Link to={schoolReportUrl('reading-rankings', grade)}><Icon name="chart"/>{uiText('Reading rankings')}<Icon name="arrow" size={15}/></Link>
    </section>
    <section className="panel admin-review-panel">
      <header className="dashboard-card-header"><h3>{uiText("Review & access")}</h3></header>
      <Link className="admin-task-row" to={'/workspace/resources?status=submitted' + (grade ? '&grade=' + grade : '')}>
        <span className="admin-task-icon"><Icon name="check"/></span>
        <span><strong>{uiText("Submitted teaching materials")}</strong><small>{submitted ? uiText('Ready for your content review') : uiText('No materials waiting for review')}</small></span>
        <span className="admin-task-count">{submitted}</span><Icon name="arrow" size={18}/>
      </Link>
      <Link className="admin-task-row" to={adviserDirectory}>
        <span className="admin-task-icon"><Icon name="users"/></span>
        <span>
          <strong>{uiText(hosted ? 'Manihala grade advisers' : 'Educator access')}</strong>
          <small aria-busy={hosted && loading || undefined}>
            {hosted ? adviserSummary : uiText('{0} active educators', [educatorTotal])}
          </small>
        </span><Icon name="arrow" size={18}/>
      </Link>
    </section>
    </div>
    </div>
    {hosted && <ManihalaAdminActivityMonitor compact initialGrade={grade}/>}
    {hosted && <HomeLearningAnalytics/>}
    <section className="panel admin-shortcuts-panel" aria-label={uiText("Administration shortcuts")}>
      <header className="dashboard-card-header"><h3>{uiText("Administration tools")}</h3></header>
      <div className="admin-destination-grid">
      {[
        ['ai', 'AI workspace', 'Datasets, training runs, packages, and model review.', 'spark'],
        ['announcements', 'Announcements', 'Manage updates for your teaching community.', 'bell'],
      ].map(([page, title, description, icon]) => <Link className="admin-destination" key={page} to={`/workspace/${page}`}>
        <Icon name={icon}/><span><strong>{uiText(title)}</strong><small>{uiText(description)}</small></span><Icon name="arrow" size={17}/>
      </Link>)}
      </div>
    </section>
  </div>;
}

export function AdminParticipation() {
  useUiLanguage();
  const { data } = useApp();
  const [params] = useSearchParams();
  const { grade, changeGrade } = useGradeFilter();
  const activeChildren = data.children.filter(child => child.active && !child.is_demo && (!grade || Number(child.grade_level) === Number(grade)));
  const childIds = new Set(activeChildren.map(child => child.id));
  const recordedMissions = (data.attempts ?? []).filter(attempt =>
    childIds.has(attempt.child_id) && (attempt.adventure_step_id || attempt.step_id) &&
    attempt.assessment_type !== 'pending_online_scoring');
  const requestedReport = params.get('report');
  const reports = ['school', 'reading', 'reading-rankings', ...(recordedMissions.length ? ['results'] : [])];
  const initialReport = reports.includes(requestedReport) ? requestedReport : 'school';
  return <>
    <div className="page-intro"><div><h2>{uiText("School reading assessments")}</h2><p>{uiText("Review classroom reading results by grade and assessment language.")}</p></div>
      <div className="actions">
        <Select label="Grade filter" value={grade} onChange={changeGrade} values={ [['','All grades'],...grades.map(level=>[level,`Grade ${level}`])] }/>
        <Link className="button secondary" to={'/workspace/educators' + (grade ? '?grade=' + grade : '')}><Icon name="users"/>{uiText("Teacher accounts")}</Link>
      </div>
    </div>
    <SchoolMissionReport key={`${grade}:${initialReport}`} initialView={initialReport} children={activeChildren} records={data.records}
      attempts={recordedMissions.length ? recordedMissions : undefined}
      grade={grade} importedRoster={data.manihala_reading_roster ?? null}/>
  </>;
}
