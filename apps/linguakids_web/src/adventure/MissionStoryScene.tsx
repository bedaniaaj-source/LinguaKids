import {useId,useState} from 'react';
import type {ReactNode} from 'react';
import {AnimalScene} from '../art';
import {ReadingAudioButtons} from '../listen-button';
import './mission-story-scene.css';

type StoryPage={english?:string;filipino?:string;scene?:number;illustration?:string};
type WordPair={en:string;fil:string};
type Props={page?:StoryPage|null;pairs?:WordPair[];language?:'en'|'fil';replay?:boolean;artwork?:{src:string;alt:string};picture?:ReactNode;wordClue?:ReactNode};

const copy={
  en:{
    vocabulary:'Story word stickers',reveal:'Tap a word to see its Filipino meaning.',
    english:'English',filipino:'Read along in Filipino',original:'Read along in English',
    scenes:['Animal friends on a forest adventure','Ocean friends near a colorful reef',
      'Animal friends in their garden','An owl and friends on a moonlit adventure'],
  },
  fil:{
    vocabulary:'Mga salita sa kuwento',reveal:'Pindutin ang salita para makita ang kahulugan nito sa Filipino.',
    english:'Ingles',filipino:'Basahin sa Filipino',original:'Basahin sa Ingles',
    scenes:['Magkakaibigang hayop sa gubat','Magkakaibigang hayop sa bahura',
      'Magkakaibigang hayop sa hardin','Kuwago at mga kaibigan sa liwanag ng buwan'],
  },
};

function normalizedWords(text:string){
  return text.toLocaleLowerCase('en').match(/[\p{L}\p{M}\p{N}]+(?:['’\-][\p{L}\p{M}\p{N}]+)*/gu)?.join(' ').replace(/’/g,"'")||'';
}

function wordsOnPage(passage:string,pairs:WordPair[]){
  const pageWords=` ${normalizedWords(passage)} `;
  const stickers=new Map<string,WordPair>();
  for(const pair of pairs){
    const key=normalizedWords(pair.en);
    if(key&&pair.fil.trim()&&!stickers.has(key)&&pageWords.includes(` ${key} `))stickers.set(key,pair);
    if(stickers.size===4)break;
  }
  return [...stickers.values()];
}

function StoryVocabulary({pairs,labels}:{pairs:WordPair[];labels:typeof copy.en}){
  const heading=useId();
  const [revealed,setRevealed]=useState<string[]>([]);
  return <section className="mission-story-vocabulary" aria-labelledby={heading}>
    <h3 id={heading}>{labels.vocabulary}</h3>
    <p>{labels.reveal}</p>
    <ul>
      {pairs.map(pair=>{
        const showing=revealed.includes(pair.en);
        return <li key={pair.en}>
          <button type="button" aria-expanded={showing} onClick={()=>setRevealed(current=>
            showing?current.filter(word=>word!==pair.en):[...current,pair.en])}>
            <span aria-hidden="true">✦</span>
            <strong lang="en">{pair.en}</strong>
            {showing&&<span className="mission-story-meaning" lang="fil">{pair.fil}</span>}
          </button>
        </li>;
      })}
    </ul>
  </section>;
}

export function MissionStoryScene({page,pairs=[],language='en',replay=false,artwork,picture,wordClue}:Props){
  const englishHeading=useId();
  const [meaning,setMeaning]=useState('');
  const [pictureView,setPictureView]=useState(false);
  const activity = wordClue ?? picture;
  if(!page)return null;
  const labels=copy[language];
  const scene=Math.min(15,Math.max(0,Number(page.scene)||0));
  const illustration=page.illustration?.trim()||labels.scenes[Math.floor(scene/4)];
  const english=page.english?.trim();
  const filipino=page.filipino?.trim();
  const stickers=english?wordsOnPage(english,pairs):[];
  const englishPassage = english && <>
      <p lang="en">{english.split(/(\b[\w'-]+\b)/).map((part,index)=>{
        const word=stickers.find(item=>item.en.toLowerCase()===part.toLowerCase());
        return word?<button type="button" key={index} className="day-highlight" onClick={()=>setMeaning(word.en+' · '+word.fil)}>{part}</button>:part;
      })}</p><small role="status">{meaning}</small>
  </>;
  const filipinoFirst = Boolean(activity && filipino && (language === 'fil' || !english));
  const passages = <>
    {filipinoFirst ? <>
      <section className="mission-story-passage" lang="fil"><h3>Filipino</h3><p>{filipino}</p></section>
      {englishPassage&&<details className="mission-story-passage mission-story-translation">
        <summary>{labels.original}</summary>{englishPassage}
      </details>}
    </> : <>
      {englishPassage&&<section className="mission-story-passage" aria-labelledby={englishHeading}>
        <h3 id={englishHeading}>{labels.english}</h3>{englishPassage}
      </section>}
      {filipino&&<details className="mission-story-passage mission-story-translation" open={language==='fil' || !english || undefined}>
        <summary>{labels.filipino}</summary><p lang="fil">{filipino}</p>
      </details>}
    </>}
    {replay&&stickers.length>0&&<StoryVocabulary key={english} pairs={stickers} labels={labels}/>}
  </>;
  return <div className="mission-story-scene" lang={language} data-hunt-view={activity ? (pictureView ? 'picture' : 'story') : undefined}>
    {activity && <div className="mission-panel-switch" role="group" aria-label={language === 'fil' ? 'Tingnan ang kuwento o laro' : wordClue ? 'Story and clue game' : 'Story and picture hunt'}>
      <button type="button" aria-pressed={!pictureView} onClick={()=>setPictureView(false)}>{language === 'fil' ? 'Kuwento' : 'Read the story'}</button>
      <button type="button" aria-pressed={pictureView} onClick={()=>setPictureView(true)}>{wordClue
        ? (language === 'fil' ? 'Hanapin ang pahiwatig' : 'Find the Story Clue')
        : (language === 'fil' ? 'Hanapin sa Larawan' : 'Find the Object')}</button>
    </div>}
    {activity ?? <div className="mission-story-illustration">{artwork?<img {...artwork}/>:<AnimalScene scene={scene} label={illustration}/>}</div>}
    <div className="mission-story-copy">
      <ReadingAudioButtons english={english} filipino={filipino} language={language} compact={Boolean(activity)}/>
      {passages}
    </div>
  </div>;
}
