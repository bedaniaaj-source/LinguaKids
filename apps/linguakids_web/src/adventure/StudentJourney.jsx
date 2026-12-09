import { Button } from '../ui';
import { missionQuizScores, missionScoreTotal } from './teacher-progress';
import './mission-scores.css';

export function StudentJourney({ adventure, language, onContinue, onTutorial, showSummary = true }) {
  const t = (english,filipino) => language === 'en' ? english : filipino;
  const tutorial = adventure.tutorial_status === 'required';
  const stages = adventure.stages
    .map((stage,index) => ({stage,number:index+(adventure.tutorial_status ? 2 : 1)}))
    .filter(({stage})=>stage.status!=='not-assigned');
  const finished = stages.filter(({stage})=>stage.status==='completed').length;
  const current = stages.flatMap(({stage})=>stage.steps).find(step=>step.id===adventure.current_step_id);
  const pending = current?.status === 'pending_online_scoring';
  const status = {
    completed:t('Completed','Tapos'), active:t('In progress','Kasalukuyan'), locked:t('Locked','Naka-lock'),
  };
  return <div className="student-journey-summary">
    {showSummary && <div className="student-journey-overview">
      <div>
        <strong>{finished}/{stages.length} {t('missions finished','natapos na misyon')}</strong>
        <small>{tutorial ? t('Start with the tutorial.','Simulan ang gabay.') : pending ? t('Waiting for your quiz score.','Hinihintay ang resulta ng pagsusulit.') : current?.title}</small>
      </div>
      {tutorial && onTutorial && <Button type="button" onClick={onTutorial}>{t('Start tutorial','Simulan ang gabay')}</Button>}
      {!tutorial && current && !pending && onContinue && <Button type="button" onClick={()=>onContinue(current)}>{t('Continue mission','Ituloy ang misyon')}</Button>}
    </div>}
    {stages.length ? <ol className="student-journey-list">
      {stages.map(({stage,number})=>{
        const quizzes = missionQuizScores(stage);
        const score = missionScoreTotal(quizzes);
        return <li key={stage.id} data-state={stage.status}>
          <div><small>{t('Mission','Misyon')} {number}</small><strong>{stage.title}</strong></div>
          <small>{status[stage.status]} · {stage.completed}/{stage.total}</small>
          {score.graded > 0 && <span className="student-journey-score">
            {t('Quiz score','Iskor sa pagsusulit')} {score.correct}/{score.total}
            {' · '}{Math.round(100 * score.correct / score.total)}%
            {score.graded < quizzes.length && <small> · {score.graded}/{quizzes.length} {t('quizzes graded','may iskor na pagsusulit')}</small>}
          </span>}
          {score.graded === 0 && quizzes.some(quiz=>quiz.pending) &&
            <small className="student-journey-score">{t('Quiz score pending','Hinihintay ang iskor')}</small>}
          {quizzes.length > 0 && score.graded === 0 && !quizzes.some(quiz=>quiz.pending) &&
            <small className="student-journey-score">{t('No quiz score yet','Wala pang iskor sa pagsusulit')}</small>}
        </li>;
      })}
    </ol> : <p>{t('Your missions will appear here when they are ready.','Lalabas dito ang mga misyon kapag handa na.')}</p>}
  </div>;
}
