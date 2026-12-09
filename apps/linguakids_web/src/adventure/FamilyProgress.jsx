import {useStudentLanguage} from './student-language';
import {Select, Stats} from '../ui';
import {textSizes} from '../preferences';
import {uiText} from '../i18n';
import {StudentJourney} from './StudentJourney';

export function FamilyProgress({adventure,daily}){
  const {language,choose,scale,chooseScale}=useStudentLanguage();
  const missions=adventure.stages;
  const completed=missions.filter(mission=>mission.status==='completed').length;
  const next=missions.flatMap(mission=>mission.steps).find(step=>step.id===adventure.current_step_id);
  return <section className="family-progress">
    <Stats items={[
      ['Missions completed',`${completed}/${missions.length}`,'layers'],
      ['Today’s translation practice',daily? `${daily.completed}/10` : '—','translate'],
      ['Daily practice medals',daily?.earned_days ?? '—','star'],
    ]}/>
    {next&&<p><strong>{uiText('Next activity')}</strong> · {next.title}</p>}
    <h3>{uiText('Mission results')}</h3>
    <StudentJourney adventure={adventure} language={language} showSummary={false}/>
    <details>
      <summary>{uiText('Reading preferences')}</summary>
      <div className="form-stack">
        <Select label="Preferred language" value={language} onChange={event=>choose(event.target.value)} values={[['en','English'],['fil','Filipino']]}/>
        <Select label="Text size" value={scale} onChange={event=>chooseScale(Number(event.target.value))} values={textSizes}/>
        <small>{uiText('Saved on this device.')}</small>
      </div>
    </details>
  </section>;
}
