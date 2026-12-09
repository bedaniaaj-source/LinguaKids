import {useEffect,useState} from 'react';
import {Link} from 'react-router-dom';
import {useApp} from '../context';
import {uiText,useUiLanguage} from '../i18n';
import {Button,Field,Notice} from '../ui';
import {RecordEditor} from '../editors';
import './teacher-reading-words.css';

const PAGE_SIZE = 20;

export function TeacherReadingWords({grade}) {
  const language = useUiLanguage();
  const {repository,refresh:refreshWorkspace} = useApp();
  const [draft,setDraft] = useState('');
  const [search,setSearch] = useState('');
  const [offset,setOffset] = useState(0);
  const [refresh,setRefresh] = useState(0);
  const [report,setReport] = useState(null);
  const [error,setError] = useState('');
  const [practicePlan,setPracticePlan] = useState(null);
  const [planNotice,setPlanNotice] = useState(false);
  const countFormat = new Intl.NumberFormat(language === 'fil' ? 'fil-PH' : 'en-PH');
  const percentFormat = new Intl.NumberFormat(language === 'fil' ? 'fil-PH' : 'en-PH', {style:'percent', maximumFractionDigits:1});

  useEffect(() => {
    let active = true;
    setReport(null);
    setError('');
    repository.rpc('educator_reading_words', {
      p_grade:grade, p_search:search, p_offset:offset, p_confirmed_only:false,
    }).then(result => {
      if (!active) return;
      if (!result || !Array.isArray(result.rows)) throw new Error(uiText('Word results could not be loaded.'));
      if (offset > 0 && offset >= result.total) {
        setOffset(Math.max(0,Math.floor((result.total-1)/PAGE_SIZE)*PAGE_SIZE));
        return;
      }
      setReport(result);
    }).catch(reason => {
      if (active) setError(reason.message || uiText('Word results could not be loaded.'));
    });
    return () => {active = false;};
  }, [repository,grade,search,offset,refresh]);

  function draftPracticePlan(word) {
    setPlanNotice(false);
    setPracticePlan({
      title:uiText('Five-minute word practice: {0}',[word]),status:'draft',
      data:{grade_level:grade,material_ids:[],details:[
        uiText('1 min · Say “{0}” clearly. Let learners listen and echo it together.',[word]),
        uiText('2 min · Find “{0}” in the story and read the full line with a partner.',[word]),
        uiText('2 min · Let each learner reread the line. Record what you heard and choose who needs another check.'),
      ].join('\n')},
    });
  }

  return <section className="panel reading-words" aria-label={uiText('Words to practice')}>
    <h3>{uiText('Words to practice')}</h3>
    <p>{uiText('See which English story words to practice. Only clear recordings count.')}</p>
    <form className="reading-word-filters" data-collection-draft="ignore" onSubmit={event => {
      event.preventDefault();
      setOffset(0);
      setSearch(draft.trim());
    }}>
      <Field label="Find a word" type="search" maxLength={80} value={draft} onChange={event => setDraft(event.target.value)}/>
      <Button type="submit" variant="secondary">{uiText('Search')}</Button>
      <Button type="button" variant="secondary" onClick={() => setRefresh(value => value+1)}>{uiText('Refresh word report')}</Button>
    </form>
    <p className="reading-word-note">{uiText('Each student counts once per word. Percentages use students with a usable check for that word.')}</p>
    {error && <Notice error>{error}</Notice>}
    {planNotice && <Notice>{uiText('Practice plan saved.')} <Link to="/workspace/plans">{uiText('Teaching plans')}</Link></Notice>}
    {!report && !error && <p role="status">{uiText('Loading word results…')}</p>}
    {report?.rows.length === 0 && <Notice>{uiText(search ? 'No flagged words match your search.' : 'No words currently flagged. Results appear after new English story checks.')}</Notice>}
    <div className="reading-word-list">
      {report?.rows.map(row => <article key={row.word} className="reading-word">
        <div className="reading-word-heading">
          <h4>{row.word}</h4>
          <strong>{percentFormat.format(row.percentage/100)}</strong>
        </div>
        <p>{uiText('{0} of {1} students flagged for practice',
          [countFormat.format(row.affected),countFormat.format(row.tested)])}</p>
        <details>
          <summary>{uiText('Student names')} ({countFormat.format(row.affected)})</summary>
          <ul className="reading-word-students">
            {row.students.map(student => <li key={student.id}>
              <div>
                <Link to={`/workspace/students?student=${encodeURIComponent(student.id)}&tab=progress`}>{student.nickname}</Link>
                <small>{uiText(student.confirmed ? 'Teacher confirmed' : 'AI flagged')}</small>
              </div>
            </li>)}
          </ul>
        </details>
        <Button type="button" variant="secondary" onClick={()=>draftPracticePlan(row.word)}>
          {uiText('Draft a five-minute practice plan')}
        </Button>
      </article>)}
    </div>
    {report?.total > PAGE_SIZE && <nav className="reading-word-pages actions" aria-label={uiText('Word report pages')}>
      <Button type="button" variant="secondary" disabled={offset===0} onClick={() => setOffset(value => value-PAGE_SIZE)}>{uiText('Previous')}</Button>
      <span>{uiText('Page {0} of {1}',[offset/PAGE_SIZE+1,Math.ceil(report.total/PAGE_SIZE)])}</span>
      <Button type="button" variant="secondary" disabled={offset+PAGE_SIZE>=report.total} onClick={() => setOffset(value => value+PAGE_SIZE)}>{uiText('Next')}</Button>
    </nav>}
    {practicePlan && <RecordEditor kind="plan" initial={practicePlan}
      onClose={()=>setPracticePlan(null)}
      onSaved={async()=>{setPlanNotice(true);setPracticePlan(null);await refreshWorkspace();}}/>}
  </section>;
}
