import {useId,useRef,useState} from 'react';
import {useUiLanguage} from '../i18n';
import {ListenButton} from '../listen-button';
import {shuffledLetters,wordLetters} from '../word-garden';
import './bento-word-play.css';

type WordPair={en:string;fil:string};
type BentoWordPlayProps={pairs:WordPair[];story?:boolean};

const copy={
  en:{
    vault:'Word Vault',tiles:'Letter Tiles',story:'Story word practice',optional:'Optional practice',
    english:'English',filipino:'Filipino',listen:'Listen in',clue:'Filipino clue',
    directions:'Tap letters to build the English word. Tap a placed letter to put it back.',
    moving:'Tap a placed letter, then use an arrow to move it.',
    answer:'Your word',bank:'Shuffled letters',tile:'Letter',slot:'Position',
    arrange:'Move letters',finishedArranging:'Done moving',left:'Move left',right:'Move right',
    reset:'Start over',check:'Check my word',
    success:'You built the word!',retry:'Almost! Try the letters in a different order.',
  },
  fil:{
    vault:'Baul ng mga Salita',tiles:'Buuin ang Salita',story:'Pagsasanay sa mga salita ng kuwento',optional:'Opsyonal na pagsasanay',
    english:'Ingles',filipino:'Filipino',listen:'Pakinggan sa',clue:'Pahiwatig sa Filipino',
    directions:'Pindutin ang mga letra para buuin ang salitang Ingles. Pindutin ulit ang nailagay na letra para ibalik ito.',
    moving:'Pumili ng nailagay na letra, saka pindutin ang palaso para ilipat ito.',
    answer:'Ang salita mo',bank:'Mga pinaghalong letra',tile:'Letrang',slot:'Posisyon',
    arrange:'Ilipat ang mga letra',finishedArranging:'Tapos na sa paglipat',left:'Ilipat pakaliwa',right:'Ilipat pakanan',
    reset:'Magsimula ulit',check:'Suriin ang salita ko',
    success:'Nabuo mo ang salita!',retry:'Malapit na! Subukan ang ibang ayos ng mga letra.',
  },
};

function LetterRound({pair,words}:{pair:WordPair;words:typeof copy.en}){
  const heading=useId();
  const reorderControls=useId();
  const bankButtons=useRef<Array<HTMLButtonElement|null>>([]);
  const [letters]=useState<string[]>(()=>shuffledLetters(pair.en));
  const [placed,setPlaced]=useState<number[]>([]);
  const [selected,setSelected]=useState<number|null>(null);
  const [result,setResult]=useState<'correct'|'retry'|null>(null);
  const position=selected===null?-1:placed.indexOf(selected);

  function move(tile:number,direction:number){
    const from=placed.indexOf(tile);
    const to=from+direction;
    if(from<0||to<0||to>=placed.length)return;
    const next=[...placed];
    [next[from],next[to]]=[next[to],next[from]];
    setPlaced(next);
    setResult(null);
  }

  function remove(tile:number){
    const remaining=placed.filter(item=>item!==tile);
    setPlaced(remaining);
    if(remaining.length<2)setSelected(null);
    else if(selected===tile)setSelected(remaining[0]);
    setResult(null);
    bankButtons.current[tile]?.focus({preventScroll:true});
  }

  return <section className="bento-word-panel bento-letter-panel" aria-labelledby={heading} data-result={result||undefined}>
    <header className="bento-word-heading">
      <span aria-hidden="true">🧩</span><h3 id={heading}>{words.tiles}</h3>
    </header>
    <p className="bento-word-clue">{words.clue} <strong lang="fil">{pair.fil}</strong></p>
    <p className="bento-word-directions">{selected===null?words.directions:words.moving}</p>
    <p className="bento-letter-caption" aria-hidden="true">{words.answer}</p>
    <div className="bento-letter-line bento-letter-answer" role="group" aria-label={words.answer}>
      {placed.map((tile,index)=><button type="button" key={tile} lang="en"
        aria-pressed={selected===null?undefined:selected===tile} aria-label={`${words.slot} ${index+1}, ${letters[tile]}`}
        onClick={()=>{if(selected===null)remove(tile);else setSelected(tile);}}
        onKeyDown={event=>{
          if(!['ArrowLeft','ArrowRight','Delete','Backspace'].includes(event.key))return;
          event.preventDefault();
          if(event.key==='ArrowLeft')move(tile,-1);
          else if(event.key==='ArrowRight')move(tile,1);
          else remove(tile);
        }}>{letters[tile]}</button>)}
      {letters.slice(placed.length).map((_,index)=><span key={`empty-${index}`} aria-hidden="true"/>)}
    </div>
    <p className="bento-letter-caption" aria-hidden="true">{words.bank}</p>
    <div className="bento-letter-line" role="group" aria-label={words.bank}>
      {letters.map((letter,index)=><button type="button" key={index} lang="en"
        ref={button=>{bankButtons.current[index]=button;}}
        aria-label={`${words.tile} ${letter}, ${index+1}`} aria-disabled={placed.includes(index)}
        onClick={()=>{
          if(placed.includes(index))return;
          setPlaced([...placed,index]);
          setSelected(null);
          setResult(null);
        }}>{letter}</button>)}
    </div>
    {placed.length>1&&<button type="button" className="bento-letter-reorder"
      aria-expanded={selected!==null} aria-controls={reorderControls}
      onClick={()=>setSelected(selected===null?placed[0]:null)}>
      {selected===null?words.arrange:words.finishedArranging}
    </button>}
    <div id={reorderControls} className="bento-letter-actions" hidden={selected===null}>
      {selected!==null&&<>
        <button type="button" disabled={position<=0} onClick={()=>move(selected,-1)}>
          <span aria-hidden="true">←</span>{words.left}
        </button>
        <button type="button" disabled={position>=placed.length-1} onClick={()=>move(selected,1)}>
          {words.right}<span aria-hidden="true">→</span>
        </button>
      </>}
    </div>
    <div className="bento-letter-actions bento-letter-submit">
      <button type="button" disabled={!placed.length} onClick={()=>{
        setPlaced([]);
        setSelected(null);
        setResult(null);
        bankButtons.current[0]?.focus({preventScroll:true});
      }}>{words.reset}</button>
      <button type="button" className="bento-letter-check" disabled={placed.length!==letters.length}
        onClick={()=>{
          setSelected(null);
          setResult(placed.map(tile=>letters[tile]).join('')===wordLetters(pair.en).join('')?'correct':'retry');
        }}>
        {words.check}
      </button>
    </div>
    <div className="bento-letter-feedback" role="status">
      {result==='correct'&&<>
        <span className="bento-word-success-check" aria-hidden="true">✓</span>
        <span><strong>{words.success}</strong><b lang="en">{pair.en}</b></span>
      </>}
      {result==='retry'&&words.retry}
    </div>
  </section>;
}

export function BentoWordPlay({pairs,story=false}:BentoWordPlayProps){
  const language=useUiLanguage();
  const words=language==='fil'?copy.fil:copy.en;
  const heading=useId();
  const unique=new Map<string,WordPair>();
  for(const pair of pairs){
    const en=pair.en.trim();
    const fil=pair.fil.trim();
    const key=en.toLocaleLowerCase('en');
    if(en&&fil&&!unique.has(key))unique.set(key,{en,fil});
    if(unique.size===4)break;
  }
  const visible=[...unique.values()];
  const practice=visible.find(({en})=>/^[a-z]{3,8}$/i.test(en)&&new Set(wordLetters(en)).size>1);
  if(!visible.length)return null;

  return <div className="bento-word-play">
    <section className="bento-word-panel" aria-labelledby={heading}>
      <header className="bento-word-heading">
        <span aria-hidden="true">🔑</span><h3 id={heading}>{words.vault}</h3>
      </header>
      <p className="bento-word-directions">{story?words.story:words.optional}</p>
      <ul className="bento-word-list">
        {visible.map(pair=><li key={pair.en}>
          <div className="bento-word-pair">
            <strong lang="en">{pair.en}</strong><span lang="fil">{pair.fil}</span>
          </div>
          <div className="bento-word-audio">
            <ListenButton text={pair.en} language="en" className="bento-word-listen" onPlay={undefined}
              aria-label={`${words.listen} ${words.english}: ${pair.en}`}>EN</ListenButton>
            <ListenButton text={pair.fil} language="fil" className="bento-word-listen" onPlay={undefined}
              aria-label={`${words.listen} ${words.filipino}: ${pair.fil}`}>FIL</ListenButton>
          </div>
        </li>)}
      </ul>
    </section>
    {practice&&<LetterRound key={practice.en.toLocaleLowerCase('en')} pair={practice} words={words}/>}
  </div>;
}
