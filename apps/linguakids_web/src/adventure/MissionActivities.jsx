import {useEffect,useId,useRef,useState} from 'react';
import {LessonArt} from '../lesson-art';
import {ListenButton} from '../listen-button';
import {Select} from '../ui';
import {uiText,useUiLanguage} from '../i18n';
import {speak} from '../speech';
import {WordGameFeedback} from '../word-game-feedback';

function slideText(text){
  const prefix=text.match(/^([^:\n]{3,40}):\s+/);
  return prefix?{heading:prefix[1],body:text.slice(prefix[0].length)}:{heading:'',body:text};
}

function WordPreview({pairs}){
  const [revealed,setRevealed]=useState({});
  return <section className="mission-word-preview">
    <h3>{uiText('Explore the game words')}</h3>
    <p>{uiText('Tap a card to reveal its Filipino meaning.')}</p>
    <div className="mission-word-cards">
      {pairs.map(pair=><button type="button" key={pair.en}
        aria-pressed={!!revealed[pair.en]} onClick={()=>setRevealed(current=>({...current,[pair.en]:!current[pair.en]}))}>
        <strong lang="en">{pair.en}</strong>
        {revealed[pair.en]&&<span lang="fil">{pair.fil}</span>}
      </button>)}
    </div>
  </section>;
}

const shortWords = new Set(('the and are can you see say this that them they then was were for from with have has made '+
  'not now one what when how your these there will does dito dyan doon dahil niya siya nito kung isang lang '+
  'mga ang ito iyon may ano para kaya nang bago saka sila natin nila sinasabi').split(' '));

const gardenChallenges = {
  en: [
    ['Which words help tell what a thing looks like?', 'describing words', 'action words', 'names of people'],
    ['A tomato is ripe. Which word describes the tomato?', 'ripe', 'tomato', 'is'],
    ['“The spotted frog sits.” Which word tells what the frog looks like?', 'spotted', 'frog', 'sits'],
    ['Which label helps your partner find the small item?', 'the small stone', 'the stone', 'the large stone'],
  ],
  fil: [
    ['Aling mga salita ang nagsasabi ng hitsura ng isang bagay?', 'mga salitang naglalarawan', 'mga salitang nagsasabi ng kilos', 'mga pangalan ng tao'],
    ['Hinog ang kamatis. Aling salita ang naglalarawan sa kamatis?', 'hinog', 'kamatis', 'ang'],
    ['“Nakaupo ang batik-batik na palaka.” Aling salita ang nagsasabi ng hitsura ng palaka?', 'batik-batik', 'palaka', 'nakaupo'],
    ['Aling label ang makatutulong sa kasama mong hanapin ang maliit na bagay?', 'ang maliit na bato', 'ang bato', 'ang malaking bato'],
  ],
};

export function exploreChallenge(page, language, pairs, index, grade, earlierAnswers = [], unitTitle) {
  const code = language === 'fil' ? 'fil' : 'en';
  const challenge = unitTitle === 'Colors in the garden' && gardenChallenges[code][index];
  if (challenge) {
    const [prompt, answer, ...choices] = challenge;
    choices.splice((index+1) % (choices.length+1), 0, answer);
    return {code, answer, prompt, sentence: prompt, choices, application: true};
  }
  const passage = page?.[code === 'en' ? 'english' : 'filipino']?.trim();
  if (!passage) return null;
  const body = slideText(passage).body;
  const sentences = body.match(/[^.!?]+[.!?]*/gu) ?? [];
  const words = text => text.match(/[\p{L}\p{M}]+(?:['’\-][\p{L}\p{M}]+)*/gu) ?? [];
  const term = word => word.toLocaleLowerCase(code);
  const available = new Map(words(body).filter(word => word.length >= 3).map(word => [term(word), word]));
  const vocabulary = pairs.map(pair => pair[code]).filter(word => word && words(word).length === 1);
  const excluded = new Set([...vocabulary.map(term), ...earlierAnswers]);
  const meaningful = [...available.values()].filter(word=>!shortWords.has(term(word)));
  const fresh = meaningful.filter(word=>!excluded.has(term(word)));
  const eligible = fresh.length ? fresh : meaningful.filter(word=>!earlierAnswers.includes(term(word)));
  const selected = (eligible.length ? eligible : meaningful.length ? meaningful : [...available.values()])[0];
  if (!selected) return null;
  const answer = term(selected);
  const sentence = sentences.find(line => words(line).some(word => term(word) === answer))?.trim();
  if (!sentence) return null;
  const alternativeWords = [...meaningful, ...vocabulary, ...available.values()];
  const alternatives = [...new Set(alternativeWords.map(term))].filter(word => word !== answer)
    .slice(0, grade === 1 ? 2 : 3);
  if (!alternatives.length) return null;
  const choices = [...alternatives];
  choices.splice((index+1)% (choices.length+1), 0, answer);
  const prompt = sentence.replace(/[\p{L}\p{M}]+(?:['’\-][\p{L}\p{M}]+)*/gu,
    word => term(word) === answer ? '____' : word);
  return {code, answer, prompt, sentence, choices, sound: index % 2 === 1};
}

export function MissionWordChallenge({challenge, solved, onSolve, language, story = false}) {
  const [missed, setMissed] = useState('');
  const {answer, choices, code, prompt, sentence, application} = challenge;
  const sound = challenge.sound && !story;
  const fil = language === 'fil';
  return <section className="mission-explore-round" aria-label={story ? (fil?'Hanapin ang pahiwatig':'Find the Story Clue') :
    (fil?'Laro sa aralin':'Lesson game')}>
    <div className="mission-explore-title">
      <h3>{story ? (fil?'Nawawalang salita sa kuwento':'Missing word in the story') : application ? (fil?'Subukan Mo':'Try It') :
        sound ? (fil?'Hula sa Tunog':'Sound Scout') : (fil?'Nawawalang Salita':'Missing Word')}</h3>
      {sound&&<ListenButton text={answer} language={code}>{fil?'Pakinggan ang clue':'Listen to the clue'}</ListenButton>}
    </div>
    <p className="mission-explore-prompt" lang={code}>{solved ? sentence : prompt}</p>
    <div className="mission-explore-choices" role="group" aria-label={fil?'Mga pagpipilian':'Word choices'}>
      {choices.map(choice=><button type="button" key={choice} lang={code} aria-disabled={solved}
        data-answer={solved&&choice===answer?'correct':missed===choice?'retry':undefined}
        onClick={()=>{
          if(solved)return;
          if(choice===answer){setMissed('');onSolve();}
          else setMissed(choice);
        }}>{choice}{solved&&choice===answer&&<span aria-hidden="true"> ✓</span>}</button>)}
    </div>
    <p className="mission-explore-feedback" role="status" data-answer={solved?'correct':missed?'retry':undefined}>
      {solved?(fil?'✓ Tama!':'✓ Correct!'):missed?(fil?'Sumubok ng ibang salita.':'Try a different word.'):
        sound?(fil?'Piliin ang narinig mo o basahin ang clue.':'Choose what you hear or read the clue.'):
          application ? null : story ? (fil?'Piliin ang salitang ginamit sa kuwento.':'Choose the word used in the story.') :
            (fil?'Piliin ang salitang ginamit sa aralin.':'Choose the word used in the lesson.')}
    </p>
  </section>;
}

export function MissionLesson({material,page,current,count,language,onLanguage,words,illustration,embedded=false,
  challenge, solved, onSolve, interfaceLanguage}){
  const [play, setPlay] = useState(false);
  const displayed=language==='both'?['en','fil']:[language];
  const readings=displayed.map(code=>({code,text:current?.[code==='en'?'english':'filipino']})).filter(item=>item.text);
  const languagePicker = <Select label={uiText('Reading language')} value={language}
    onChange={event=>onLanguage(event.target.value)} values={['both',['en','English'],['fil','Filipino']]}/>;
  const fil = interfaceLanguage === 'fil';
  return <section className="mission-lesson" data-explore-view={challenge ? (play?'play':'learn') : undefined}>
    {!embedded&&<div className="mission-slide-top">
      <span>{uiText('Slide {0} of {1}',[page+1,count])}</span>
      {languagePicker}
    </div>}
    {challenge&&<div className="mission-panel-switch" role="group" aria-label={fil?'Aralin at laro':'Lesson and game'}>
      <button type="button" aria-pressed={!play} onClick={()=>setPlay(false)}>{fil?'Basahin ang aralin':'Learn'}</button>
      <button type="button" aria-pressed={play} onClick={()=>setPlay(true)}>{fil?'Maglaro':'Play'} {solved?'✓':'›'}</button>
    </div>}
    <div className="mission-slide-content">
      <div className="mission-slide-art">
        {illustration?<img {...illustration}/>:<LessonArt material={material} pageIndex={page} scene={current?.scene}/>}
      </div>
      <div className="mission-slide-copy">
        {embedded&&!challenge&&<div className="mission-slide-language">{languagePicker}</div>}
        {readings.map(({code,text})=>{
          const slide=slideText(text);
          return <article lang={code} key={code}>
            {language==='both'&&<small>{code==='en'?'English':'Filipino'}</small>}
            {slide.heading&&<h3>{slide.heading}</h3>}
            <p>{slide.body}</p>
            <ListenButton text={text} language={code} className={embedded?'mission-listen':undefined}>{uiText('Listen')}</ListenButton>
          </article>;
        })}
        {!readings.length&&<p>{uiText('Choose a reading language that is available for this slide.')}</p>}
      </div>
    </div>
    {challenge&&<MissionWordChallenge key={challenge.code} challenge={challenge} solved={solved} onSolve={onSolve} language={interfaceLanguage}/>}
    {page===0&&words.length>0&&<WordPreview pairs={words}/>}
  </section>;
}

function MatchRopes({board, connections, retry}) {
  const [ports, setPorts] = useState({clue: [], answer: []});
  useEffect(() => {
    const field = board.current;
    if (!field) return;
    const clue = Array.from(field.querySelectorAll('[data-match-port="clue"]'));
    const answer = Array.from(field.querySelectorAll('[data-match-port="answer"]'));
    function measure() {
      const bounds = field.getBoundingClientRect();
      const points = nodes => nodes.map(node => {
        const rect = node.getBoundingClientRect();
        return [rect.left - bounds.left + rect.width / 2, rect.top - bounds.top + rect.height / 2];
      });
      setPorts({clue: points(clue), answer: points(answer)});
    }
    measure();
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    for (const node of [field, ...field.children]) observer?.observe(node);
    window.addEventListener('resize', measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [board, connections.length]);

  function draw(clueIndex, answerIndex, kind) {
    const start = ports.clue[clueIndex];
    const end = ports.answer[answerIndex];
    if (!start || !end) return null;
    const [x1, y1] = start, [x2, y2] = end;
    const curve = Math.max(10, (x2 - x1) * .55);
    const d = `M ${x1} ${y1} C ${x1+curve} ${y1}, ${x2-curve} ${y2}, ${x2} ${y2}`;
    return <g data-match-rope={kind} key={clueIndex}>
      <path d={d} vectorEffect="non-scaling-stroke"/>
      <path d={d} vectorEffect="non-scaling-stroke"/>
    </g>;
  }
  return <svg className="mission-match-ropes" aria-hidden="true">
    {connections.map((answerIndex, clueIndex) => answerIndex >= 0 ? draw(clueIndex, answerIndex, 'solved') : null)}
    {retry && draw(retry.clue, retry.answer, 'retry')}
  </svg>;
}

export function MissionWordMatch({pairs,answerLanguage='fil',answers,onSolve}){
  const [selected,setSelected]=useState(null);
  const [feedback,setFeedback]=useState(null);
  const board=useRef(null);
  const instructionsId=useId();
  const wordLanguage=answerLanguage==='en'?'fil':'en';
  const meanings=[...new Set(pairs.map(pair=>pair[answerLanguage]))];
  const choices=[...meanings.slice(1),...meanings.slice(0,1)];
  const connections=pairs.map(pair=>answers[pair.en]===pair.fil?choices.indexOf(pair[answerLanguage]):-1);
  const solved=connections.filter(index=>index>=0).length;
  const fil=useUiLanguage()==='fil';
  const say=(en,tl)=>fil?tl:en;
  function chooseAnswer(choice,index){
    if(!selected){
      setFeedback({kind:'start'});
      return;
    }
    void speak(choice,answerLanguage).catch(()=>{});
    if(choice!==selected[answerLanguage]){
      setFeedback({kind:'retry',choice,clue:pairs.indexOf(selected),answer:index});
      return;
    }
    setFeedback({kind:'correct',pair:selected});
    onSolve(selected);
    setSelected(null);
  }
  return <section className="mission-match" aria-label={uiText('Word matching game')} aria-describedby={instructionsId}>
    <div className="mission-progress">
      <div className="mission-progress-copy"><strong>{uiText('Match the words')}</strong><span>{solved} / {pairs.length}</span></div>
      <progress aria-label={uiText('Word match progress')} value={solved} max={Math.max(1,pairs.length)}/>
    </div>
    <p id={instructionsId} className="mission-match-instructions">
      {say('Tap a card on the left, then tap its partner on the right.','Pindutin ang card sa kaliwa, saka ang katugma nito sa kanan.')}
    </p>
    <div className="mission-match-board" ref={board}>
      <div className="mission-match-column" role="group" aria-label={wordLanguage==='en'?'English':'Filipino'}>
        <h3>{wordLanguage==='en'?'English':'Filipino'}</h3>
        {pairs.map((pair,index)=>{
          const matched=connections[index]>=0, active=selected?.en===pair.en;
          return <button type="button" key={pair.en} lang={wordLanguage}
            aria-disabled={matched||undefined} aria-pressed={active} data-matched={matched||undefined}
            onClick={()=>{
              if(matched)return;
              setFeedback(null);
              setSelected(active?null:pair);
              if(!active)void speak(pair[wordLanguage],wordLanguage).catch(()=>{});
            }}>
            {pair[wordLanguage]} {matched&&<span className="mission-match-check" aria-hidden="true">✓</span>}
            <i data-match-port="clue" aria-hidden="true"/>
          </button>;
        })}
      </div>
      <div className="mission-match-column" role="group" aria-label={answerLanguage==='en'?'English':'Filipino'}>
        <h3>{answerLanguage==='en'?'English':'Filipino'}</h3>
        {choices.map((choice,index)=>{
          const used=connections.includes(index);
          const available=pairs.some((pair,i)=>pair[answerLanguage]===choice&&connections[i]<0);
          return <button type="button" key={choice} lang={answerLanguage}
            aria-disabled={!available||undefined} data-matched={used||undefined}
            data-retry={feedback?.kind==='retry'&&feedback.choice===choice?true:undefined}
            onClick={()=>{if(available)chooseAnswer(choice,index);}}>
            <i data-match-port="answer" aria-hidden="true"/>
            {choice} {used&&<span className="mission-match-check" aria-hidden="true">✓</span>}
          </button>;
        })}
      </div>
      <MatchRopes board={board} connections={connections} retry={feedback?.kind==='retry'?feedback:null}/>
    </div>
    {solved===pairs.length&&<h3 className="mission-match-finished">{uiText('You matched every word!')}</h3>}
    <WordGameFeedback kind={feedback?.kind==='start'?undefined:feedback?.kind} round={solved}>
      {feedback?.kind==='correct' ? uiText('Nice match! {0} means {1}.',[feedback.pair.en,feedback.pair.fil])
        : feedback?.kind==='retry' ? uiText('Try a different word.')
          : feedback?.kind==='start' ? say('Choose a card on the left first.','Pumili muna ng card sa kaliwa.') : null}
    </WordGameFeedback>
  </section>;
}
