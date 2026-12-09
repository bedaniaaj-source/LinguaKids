import {useStudentLanguage} from './student-language';
import {useEffect,useRef,useState} from 'react';
import {Button,Notice,useAction} from '../ui';
import {ListenButton,ReadingAudioButtons} from '../listen-button';
import {stopSpeech,useSpeechState} from '../speech';
import {uiText} from '../i18n';
import {MissionHeader} from './MissionWorkspace';
import {missionArt,WordPicture} from './mission-art';

const pages=[
  {
    image:missionArt('explore'),
    en:['Follow the map','Tap the glowing mission to begin. Finish one task at a time to open the next one.'],
    fil:['Sundan ang mapa','Pindutin ang kumikislap na misyon. Tapusin ang kasalukuyang gawain para mabuksan ang susunod.'],
  },
  {
    image:missionArt('read'),
    en:['Listen, then read','Follow the words as you listen. Try the original, then listen to the translation. Read at your own pace.'],
    fil:['Makinig, saka magbasa','Sundan ang mga salita habang nakikinig. Pakinggan ang orihinal, saka ang salin. Magbasa sa sarili mong bilis.'],
  },
  {
    image:missionArt('quiz'),
    en:['Try the quiz','Choose your answers and submit. Get at least 80% to move on. You can try the quiz again.'],
    fil:['Subukan ang quiz','Piliin at isumite ang mga sagot. Kailangan ng 80% para magpatuloy. Puwede kang umulit.'],
  },
];

export function ReadingGuideExample({language}) {
  const speech = useSpeechState();
  const english = 'The map is in the bag.';
  const filipino = 'Nasa bag ang mapa.';
  return <div className="reading-guide-example">
    <p lang="en">{english}</p>
    <p lang="fil">{filipino}</p>
    <ReadingAudioButtons english={english} filipino={filipino} language={language}/>
    {speech.error && <Notice error>{uiText(speech.error)}</Notice>}
  </div>;
}

export function AdventureTutorial({student,stars,connection,family,onTranslate,onComplete,onClose}){
  const [index,setIndex]=useState(0),[choice,setChoice]=useState(null);
  const [introUnavailable,setIntroUnavailable]=useState(false);
  const language=useStudentLanguage()?.language??'fil';
  const en=language==='en';
  const heading=useRef(null),action=useAction();
  const {image,[language]:[title,description]}=pages[index];
  const last=index===pages.length-1;
  useEffect(()=>{heading.current?.focus({preventScroll:true});},[index]);
  function goTo(next){
    stopSpeech();
    setIndex(next);
  }
  function close(){
    if(!action.busy){stopSpeech();onClose();}
  }
  return <main className="mission-workspace tutorial-workspace" data-calm={Boolean(student.preferences?.reduced_motion)} lang={language}>
    <MissionHeader student={student} stars={stars} connection={connection} family={family} onTranslate={onTranslate}
      title={en?'Tutorial':'Gabay sa Paglaro'} completed={index+1} total={pages.length}
      progressLabel={en?'Tutorial pages':'Mga pahina ng gabay'} onBack={close} backDisabled={action.busy}/>
    <div className="mission-deck tutorial-deck">
      <section className="mission-workspace-station" aria-labelledby="tutorial-title">
        <div className="mission-reader-scroll tutorial-scroll" key={index}>
          <div className="tutorial-scene">
            {index===0&&!introUnavailable ? <video controls playsInline preload="none" poster={image}
              src="/assets/adventure/mission-art/follow-the-map.mp4"
              aria-label={en?'Follow the map video':'Bidyo ng Sundan ang mapa'}
              onError={()=>setIntroUnavailable(true)}/> : <img src={image} alt=""/>}
          </div>
          <div className="tutorial-copy">
            <div className="tutorial-dots" aria-hidden="true">
              {pages.map((page,number)=><i key={page.image} data-current={number===index} data-visited={number<index}/>)}
            </div>
            <h2 id="tutorial-title" ref={heading} tabIndex={-1}>{title}</h2>
            <p>{description}</p>
            {index===0&&introUnavailable&&<Notice>{en?'The video is unavailable. You can still follow the guide below.':'Hindi mabuksan ang bidyo. Puwede mo pa ring sundan ang gabay sa ibaba.'}</Notice>}
            {index===1 ? <ReadingGuideExample language={language}/> : <ListenButton text={description} language={language}>{en?'Listen':'Pakinggan'}</ListenButton>}
            {last&&<div className="tutorial-practice">
              <strong>{en?'Try it! Which helps you find your way?':'Subukan! Alin ang gabay sa paghahanap ng daan?'}</strong>
              <div className="tutorial-choices">
                {['cap','map'].map(item=><button type="button" key={item} aria-pressed={choice===item} onClick={()=>setChoice(item)}>
                  <WordPicture word={item}/> {item==='cap'?(en?'Cap':'Sumbrero'):(en?'Map':'Mapa')}
                </button>)}
              </div>
              {choice&&<p role="status" data-correct={choice==='map'}>
                {choice==='map'?(en?'✓ Correct!':'✓ Tama!'):(en?'Try the other one.':'Subukan ang isa pa.')}
              </p>}
            </div>}
          </div>
        </div>
        {action.error&&<Notice error>{action.error}</Notice>}
        <div className="mission-activity-controls">
          {index>0?<Button variant="secondary" className="mission-step-back" disabled={action.busy} onClick={()=>goTo(index-1)} aria-label={en?'Previous page':'Nakaraang pahina'}>‹</Button>:<span/>}
          <span className="mission-page-counter">{index+1} / {pages.length}</span>
          <Button className="mission-step-forward" disabled={action.busy} onClick={()=>{if(last){stopSpeech();action.run(onComplete);}else goTo(index+1);}}>
            {action.busy?(en?'Saving…':'Sine-save…'):last?(en?'Finish tutorial':'Tapusin ang tutorial'):(en?'Next':'Susunod')}
          </Button>
        </div>
      </section>
    </div>
  </main>;
}
