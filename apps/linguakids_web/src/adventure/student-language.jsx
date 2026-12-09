import {createContext,useContext,useEffect,useState} from 'react';
import {setStudentUiLanguage} from '../i18n';
import {textSizes} from '../preferences';

/** @type {import('react').Context<{language: 'en' | 'fil', choose: (language: 'en' | 'fil') => void, scale: number, chooseScale: (scale: number) => void} | null>} */
const StudentLocale=createContext(null);
export function StudentLanguageProvider({learnerId,family,children}){
  const key='linguakids.student.language.'+learnerId;
  const scaleKey='linguakids.student.text-size.'+learnerId;
  const [language,setLanguage]=useState(()=>localStorage.getItem(key)==='en'?'en':'fil');
  const [scale,setScale]=useState(()=>{
    const saved=Number(localStorage.getItem(scaleKey));
    return textSizes.some(([value])=>value===saved)?saved:1;
  });
  useEffect(()=>{
    setStudentUiLanguage(language);
    return ()=>setStudentUiLanguage(null);
  },[language]);
  useEffect(()=>{
    if(!family)return;
    const root=document.documentElement;
    const previous=root.style.fontSize;
    root.style.fontSize=`${scale*16}px`;
    return ()=>{root.style.fontSize=previous;};
  },[family,scale]);
  function choose(next){
    localStorage.setItem(key,next);
    setLanguage(next);
  }
  function chooseScale(next){
    if(!textSizes.some(([value])=>value===next))return;
    localStorage.setItem(scaleKey,String(next));
    setScale(next);
  }
  return <StudentLocale.Provider value={{language,choose,scale,chooseScale}}>{children}</StudentLocale.Provider>;
}
export function useStudentLanguage(){return useContext(StudentLocale);}
export function StudentLanguageSwitch(){
  const locale=useStudentLanguage();
  if(!locale)return null;
  return <label><select aria-label="English / Tagalog" value={locale.language} onChange={event=>locale.choose(event.target.value)}>
    <option value="en">English</option><option value="fil">Tagalog</option>
  </select></label>;
}
