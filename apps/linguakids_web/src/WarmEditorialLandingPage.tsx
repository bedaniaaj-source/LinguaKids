import { useEffect, useId, useRef, useState } from 'react';
import type { MouseEvent } from 'react';
import { LazyMotion, domAnimation, m } from 'framer-motion';
import type { Variants } from 'framer-motion';
import type { EntryRole } from './account-entry';
import { uiText, useUiLanguage } from './i18n';
import { androidApkPath, InstallApp } from './install-app';
import { usePublicReducedMotion } from './PublicGlass';
import { LegalLinks } from './PublicLegalPage';
import { BrandMark, Icon } from './ui';
import '@fontsource-variable/fraunces';
import './warm-editorial.css';

interface WarmEditorialLandingPageProps {
  reducedMotion?: boolean;
  onSignIn: (role: EntryRole) => void;
  onGetStarted: () => void;
  onStartJourney: () => void;
}

const navigation = [['about', 'About'], ['features', 'Features'], ['journey', 'Learning Journey']] as const;
const cards = [
  { id: 'stories', title: 'Bilingual Stories', description: 'Interactive tales in English & Filipino.' },
  { id: 'speech', title: 'Listen and Read', description: 'Hear words and sentences spoken aloud as you read.' },
  { id: 'camera', title: 'Camera Vocabulary', description: 'Take or upload a photo to learn an object’s name in English and Filipino.' },
] as const;
const rise: Variants = {
  hidden: { opacity: 0, y: 15 },
  visible: { opacity: 1, y: 0, transition: { duration: .38, ease: 'easeOut' } },
};
const stagger: Variants = { visible: { transition: { staggerChildren: .10 } } };
const speechSample = 'I am learning something new today.';

function SpeechSample() {
  const statusId = useId();
  const played = useRef<SpeechSynthesisUtterance | null>(null);
  const [playing, setPlaying] = useState(false);
  const [hint, setHint] = useState(false);
  function stop() {
    if (!played.current) return;
    played.current.onend = null;
    played.current.onerror = null;
    window.speechSynthesis.cancel();
    played.current = null;
  }
  useEffect(() => () => stop(), []);
  function toggle() {
    setHint(true);
    if (playing) {
      stop();
      setPlaying(false);
      return;
    }
    if (!('speechSynthesis' in window) || !('SpeechSynthesisUtterance' in window)) return;
    const utterance = new SpeechSynthesisUtterance(speechSample);
    utterance.lang = 'en-PH';
    utterance.rate = .86;
    const finish = () => { played.current = null; setPlaying(false); };
    utterance.onend = finish;
    utterance.onerror = finish;
    played.current = utterance;
    setPlaying(true);
    try {
      window.speechSynthesis.speak(utterance);
    } catch {
      finish();
    }
  }
  return <>
    <button type="button" className="editorial-play" onClick={toggle} aria-describedby={hint ? statusId : undefined}
      aria-label={uiText(playing ? 'Stop sample sentence' : 'Play sample sentence')}>
      <Icon name={playing ? 'stop' : 'play'} size={18}/>
    </button>
    {hint && <p id={statusId} className="editorial-speech-text" role="status">{speechSample}</p>}
  </>;
}

export function WarmEditorialLandingPage({
  reducedMotion = false, onSignIn, onGetStarted, onStartJourney,
}: WarmEditorialLandingPageProps) {
  useUiLanguage();
  const preference = usePublicReducedMotion();
  const still = reducedMotion || preference;
  const [menu, setMenu] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const goTo = (id: string) => (event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    setMenu(false);
    const target = document.getElementById(id);
    target?.scrollIntoView?.({ behavior: still ? 'instant' : 'smooth', block: 'start' });
    target?.focus({ preventScroll: true });
  };

  return <LazyMotion features={domAnimation}>
    <div className="editorial-public" data-motion={still ? 'reduced' : 'normal'}>
      <a className="editorial-skip" href="#/" onClick={goTo('about')}>{uiText('Skip to content')}</a>
      <header className="editorial-nav" onKeyDown={event => {
        if (event.key === 'Escape' && menu) {
          setMenu(false);
          opener.current?.focus();
        }
      }}>
        <a className="editorial-brand" href="#/" onClick={goTo('about')} aria-label={uiText('LinguaKids home')}>
          <span><span>Lingua</span>Kids</span><BrandMark className="editorial-logo"/>
        </a>
        <button ref={opener} type="button" className="editorial-menu" aria-expanded={menu} aria-controls="editorial-links"
          aria-label={uiText(menu ? 'Close navigation' : 'Open navigation')} onClick={() => setMenu(!menu)}>
          <Icon name={menu ? 'close' : 'menu'}/>
        </button>
        <nav id="editorial-links" className="editorial-links" data-open={menu} aria-label={uiText('On this page')}>
          {navigation.map(([id, label]) => <a key={id} href="#/" onClick={goTo(id)}>{uiText(label)}</a>)}
        </nav>
        <div className="editorial-account">
          <button className="editorial-sign-in" type="button" onClick={() => onSignIn('student')}>{uiText('Sign in')}</button>
          <button type="button" className="editorial-pill editorial-pill--teal lk:hover:-translate-y-0.5"
            onClick={onGetStarted}>{uiText('Get Started')}<Icon name="arrow" size={17}/></button>
        </div>
      </header>
      <main>
        <m.section id="about" tabIndex={-1} className="editorial-hero" variants={stagger}
          initial={still ? false : 'hidden'} animate="visible">
          <m.h1 variants={rise}>{uiText('Where Every Filipino Child Finds Their Voice')}</m.h1>
          <m.p variants={rise}>
            <span lang="en">Empowering Grades 1–6 with playful English &amp; Filipino learning</span>
          </m.p>
          <m.div variants={rise} className="editorial-hero-actions">
            <button type="button" className="editorial-pill editorial-pill--mango"
              onClick={onStartJourney}>Start Learning<Icon name="arrow" size={18}/></button>
            <InstallApp/>
          </m.div>
        </m.section>
        <m.section id="features" tabIndex={-1} variants={stagger} initial={still ? false : 'hidden'} animate="visible"
          className="editorial-features lk:grid lk:grid-cols-1 lk:gap-6 lk:md:grid-cols-3" aria-label={uiText('Learning features')}>
          {cards.map(card => <m.article key={card.id} variants={rise} whileHover={still ? undefined : { y: -4 }}
            className={`editorial-card editorial-card--${card.id} lk:border lk:border-stone-200/80 lk:bg-white lk:shadow-sm`}>
            <div className="editorial-card-art" aria-hidden="true"/>
            <div className="editorial-card-copy">
              <h2>{uiText(card.title)}</h2>
              <p>{uiText(card.description)}</p>
              {card.id === 'speech' && <SpeechSample/>}
            </div>
          </m.article>)}
        </m.section>
        <section id="journey" className="editorial-journey" tabIndex={-1}>
          <div><h2>{uiText('Learning Journey')}</h2><p>{uiText('Open your grade’s missions with a parent or educator account.')}</p></div>
          <div className="editorial-journey-actions">
            <button type="button" className="editorial-pill editorial-pill--teal" onClick={() => onSignIn('educator')}>
              {uiText('Educator Workspace')}<Icon name="arrow" size={17}/>
            </button>
            <a className="button secondary install-entry" href={androidApkPath} download>
              <Icon name="download" size={17}/> Download Android APK
            </a>
          </div>
        </section>
      </main>
      <footer className="editorial-footer"><LegalLinks/><a href="/#/admin-login">{uiText('Administrator access')}</a></footer>
    </div>
  </LazyMotion>;
}
