import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AdminPagination } from '../admin-workspace';
import { useApp } from '../context';
import { csvText, dateText, download, reportedMaterialVersion } from '../domain';
import { assignedGrades } from '../grade-scope';
import { uiText, useUiLanguage } from '../i18n';
import { Button, Empty, Search, Select, Stats } from '../ui';
import { useTeacherProgress } from './TeacherProgressContext';
import { ProgressLoadNotice } from './TeacherStudentProgress';
import { mergeRecordedAttempts, missionQuizScores, missionScoreTotal } from './teacher-progress';
import './mission-scores.css';

const missionStatus = {completed: 'Completed', active: 'In progress', locked: 'Locked', 'not-assigned': 'Not assigned'};
const scoreText = score => score?.total ? `${score.correct}/${score.total}` : '—';

export function TeacherMissionScores() {
  useUiLanguage();
  const { data, user } = useApp();
  const progress = useTeacherProgress();
  const allowed = assignedGrades(user);
  const [params, setParams] = useSearchParams();
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const requestedGrade = Number(params.get('grade'));
  const grade = allowed.includes(requestedGrade) ? requestedGrade :
    allowed.find(value => data.children.some(child => child.active && Number(child.grade_level) === value)) ?? allowed[0];
  const roster = data.children.filter(child => child.active && Number(child.grade_level) === grade)
    .sort((a,b) => a.nickname.localeCompare(b.nickname));
  const missions = new Map();
  for (const child of roster) {
    const adventure = progress.byChild.get(child.id)?.adventure;
    adventure?.stages.forEach((stage,index) => {
      if (!missions.has(stage.id)) missions.set(stage.id,{
        id:stage.id,title:stage.title,number:index+(adventure.tutorial_status ? 2 : 1),
      });
    });
  }
  const selected = missions.get(params.get('mission')) ?? missions.values().next().value;
  const rows = selected ? roster.map(child => {
    const learner = progress.byChild.get(child.id);
    const stage = learner?.adventure?.stages.find(item => item.id === selected.id);
    const attempts = mergeRecordedAttempts(data.attempts.filter(attempt => attempt.child_id === child.id), learner?.quiz_attempts || []);
    const quizzes = stage?.status !== 'not-assigned' && stage ? missionQuizScores(stage, attempts) : [];
    const total = missionScoreTotal(quizzes);
    const status = stage ? missionStatus[stage.status] : learner ? 'Not assigned' : 'Progress unavailable';
    return {child, stage, quizzes, total, status};
  }) : [];
  const matching = rows.filter(row => row.child.nickname.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  const pageSize = 10;
  const pages = Math.max(1,Math.ceil(matching.length / pageSize));
  const current = Math.min(page,pages);
  const paged = matching.slice((current-1)*pageSize,current*pageSize);
  const scored = rows.filter(row => row.total.graded > 0).length;
  const completed = rows.filter(row => row.stage?.status === 'completed').length;

  function update(key, value) {
    const next = new URLSearchParams(params);
    next.set(key,value);
    if (key === 'grade') next.delete('mission');
    setParams(next,{replace:true});
    setPage(1);
  }

  function exportScores() {
    const fields = ['Student','Grade','Mission','Mission status','Completed tasks','Assigned tasks','Quiz','Quiz version','Result status','Correct','Total','Submitted'];
    const body = matching.flatMap(({child,stage,status,quizzes}) => {
      const prefix = [child.nickname,child.grade_level,selected.title,status,stage?.completed ?? '',stage?.total ?? ''];
      if (!quizzes.length) return [[...prefix,'','','', '', '', '']];
      return quizzes.map(({step,score,pending,attempt}) => [
        ...prefix,step.title,attempt ? reportedMaterialVersion(attempt) : step.material_version,
        score ? 'Scored' : pending ? 'Awaiting online scoring' : 'No score yet',
        score?.correct ?? '',score?.total ?? '',attempt?.completed_at ?? '',
      ]);
    });
    download(`linguakids-grade-${grade}-mission-${selected.number}.csv`,csvText([fields,...body]),'text/csv;charset=utf-8');
  }

  return <div className="mission-score-report">
    <div className="page-intro">
      <div><h2>{uiText('Mission scores')}</h2><p>{uiText('Pick a mission to review quiz scores and completed tasks for your class.')}</p></div>
      <Button type="button" icon="download" disabled={!matching.length} onClick={exportScores}>{uiText('Export mission scores')}</Button>
    </div>
    <section className="panel mission-score-filter" aria-label={uiText('Mission score filters')}>
      <Select label="Grade filter" value={grade ?? ''} disabled={!allowed.length}
        values={allowed.length ? allowed.map(value => [value,uiText('Grade {0}',[value])]) : [['','No assigned grade']]}
        onChange={event=>update('grade',event.target.value)}/>
      <Select label="Mission" value={selected?.id ?? ''} disabled={!missions.size}
        values={missions.size ? [...missions.values()].map(item => [item.id,uiText('Mission {0} · {1}',[item.number,item.title])]) : [['','No missions available']]}
        onChange={event=>update('mission',event.target.value)}/>
      <Search value={query} label="Search students" onChange={value=>{setQuery(value);setPage(1);}}/>
    </section>
    <ProgressLoadNotice/>
    {selected ? <>
      <Stats items={[['Students',rows.length,'users'],['Mission completed',completed,'check'],['Students with quiz scores',scored,'chart']]}/>
      <section className="panel mission-score-roster" aria-label={uiText('Student scores by mission')}>
        <header><h3>{selected.title}</h3><p>{uiText('Expand a learner’s quiz scores to see each result and its version.')}</p></header>
        {paged.length ? <table className="mission-score-table" role="table">
          <thead role="rowgroup"><tr role="row">
            {['Student','Mission status','Tasks completed','Quiz score'].map(label=><th scope="col" role="columnheader" key={label}>{uiText(label)}</th>)}
          </tr></thead>
          <tbody role="rowgroup">{paged.map(({child,stage,status,total,quizzes})=><tr role="row" key={child.id}>
            <th scope="row" role="rowheader"><Link to={`/workspace/students?student=${encodeURIComponent(child.id)}`}>{child.nickname}</Link></th>
            <td role="cell" data-label={uiText('Mission status')}><span className={`mission-status ${stage?.status || 'unavailable'}`}>{uiText(status)}</span></td>
            <td role="cell" data-label={uiText('Tasks completed')}>{stage?.total > 0 ? `${stage.completed}/${stage.total}` : '—'}</td>
            <td role="cell" data-label={uiText('Quiz score')}>
              {quizzes.length ? <details className="mission-score-detail">
                <summary>
                  <strong>{total.graded ? scoreText(total) : uiText(quizzes.some(quiz=>quiz.pending) ? 'Awaiting online scoring' : 'No score yet')}</strong>
                  {total.graded > 0 && total.graded < quizzes.length && <small>{uiText('{0} of {1} quizzes graded',[total.graded,quizzes.length])}</small>}
                </summary>
                <ul>{quizzes.map(({step,score,pending,attempt})=><li key={step.id}>
                  <span>{step.title}<small>v{attempt ? reportedMaterialVersion(attempt) : step.material_version}{attempt?.completed_at ? ` · ${dateText(attempt.completed_at)}` : ''}</small></span>
                  <strong>{score ? scoreText(score) : uiText(pending ? 'Awaiting online scoring' : 'No score yet')}</strong>
                </li>)}</ul>
              </details> : '—'}
            </td>
          </tr>)}</tbody>
        </table> : <Empty title={uiText('No students match your search')}/>}
        <AdminPagination label="Mission score pages" page={current} pageCount={pages} total={matching.length} pageSize={pageSize} onChange={setPage}/>
      </section>
    </> : <Empty title={uiText(!roster.length ? 'No active students in this grade' : progress.loading ? 'Loading mission progress…' : 'No mission records available for this grade')}/>}
  </div>;
}
