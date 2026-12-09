import {uiText} from '../i18n';
import {Field} from '../ui';

const oralFields = [
  ['words_attempted', 'Words attempted', 1, 1000],
  ['miscues', 'Reading errors counted by the teacher', 0, 1000],
  ['seconds', 'Reading time in seconds', 1, 1800],
];
const comprehensionFields = [
  ['comprehension_correct', 'Comprehension answers correct', 0, 20],
  ['comprehension_total', 'Comprehension questions asked', 1, 20],
];

export function readObservation(form) {
  const passage=String(form.get('observation_passage')||'').trim();
  const values=[...oralFields,...comprehensionFields].flatMap(([key,,min,max])=>{
    const raw=String(form.get(key)||'').trim();
    if(!raw)return [];
    const count=Number(raw);
    if(!Number.isInteger(count)||count<min||count>max){
      throw new Error(uiText('Use whole numbers in the allowed range for observed reading.'));
    }
    return [[key,count]];
  });
  if(!passage&&!values.length)return undefined;
  const value=Object.fromEntries(values);
  const oralCount=oralFields.filter(([key])=>Object.hasOwn(value,key)).length;
  const comprehensionCount=comprehensionFields.filter(([key])=>Object.hasOwn(value,key)).length;
  if(!passage)throw new Error(uiText('Enter the passage title or assessment form.'));
  if((oralCount!==0&&oralCount!==oralFields.length)||(comprehensionCount!==0&&comprehensionCount!==comprehensionFields.length)||!values.length){
    throw new Error(uiText('Complete all oral reading counts or both comprehension counts.'));
  }
  if(value.miscues>value.words_attempted||value.comprehension_correct>value.comprehension_total){
    throw new Error(uiText('Errors and correct answers cannot be greater than their totals.'));
  }
  return {passage,...value};
}

export function ReadingObservationFields() {
  const fields=items=>items.map(([name,label,min,max])=><Field key={name} name={name} label={label} type="number" min={min} max={max} step={1}/>);
  return <details className="panel reading-observation">
    <summary>{uiText('Add observed reading measures (optional)')}</summary>
    <p>{uiText('Use your own counts from the same passage. Fill in all the fields for each measure you recorded.')}</p>
    <Field name="observation_passage" label="Passage title or assessment form" maxLength={120}/>
    <fieldset><legend>{uiText('Oral reading')}</legend>{fields(oralFields)}</fieldset>
    <fieldset><legend>{uiText('Comprehension')}</legend>{fields(comprehensionFields)}</fieldset>
  </details>;
}

export function ReadingObservationHistory({records}) {
  const recent=records.filter(row=>row.data.observation).slice(0,5);
  if(!recent.length)return null;
  return <details className="panel reading-observation" open>
    <summary>{uiText('Teacher-observed reading')}</summary>
    <p>{uiText('Compare results from similar passages and assessment conditions. Comprehension and oral reading are shown separately.')}</p>
    <ul className="reading-observation-history">{recent.map(({id,data})=>{
      const evidence=data.observation;
      const correct=evidence.words_attempted-evidence.miscues;
      const accuracy=Math.round(1000*correct/evidence.words_attempted)/10;
      const pace=Math.round(60*correct/evidence.seconds);
      return <li key={id}>
        <strong>{evidence.passage}</strong>
        <small>{data.assessment_date} · {data.source_title}</small>
        <div className="reading-observation-measures">
          {Number.isFinite(accuracy)&&<span>{uiText('{0}% word accuracy ({1}/{2})',[accuracy,correct,evidence.words_attempted])}</span>}
          {Number.isFinite(pace)&&<span>{uiText('{0} correct words per minute',[pace])}</span>}
          {evidence.comprehension_total>0&&<span>{uiText('Comprehension {0}/{1}',[evidence.comprehension_correct,evidence.comprehension_total])}</span>}
        </div>
      </li>;
    })}</ul>
  </details>;
}
