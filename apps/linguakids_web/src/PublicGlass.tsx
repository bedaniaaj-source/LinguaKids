import type { ReactNode } from 'react';
import { LazyMotion, domAnimation, m, useReducedMotion } from 'framer-motion';
import { useSyncExternalStore } from 'react';
import { Link } from 'react-router-dom';
import { uiText } from './i18n';
import { BrandMark } from './ui';
import '@fontsource-variable/inter';
import './public-glass.css';

const shapes = ['sphere', 'ring', 'sphere', 'cube', 'cube', 'sphere', 'ring', 'cube'] as const;

function subscribeMotion(callback: () => void) {
  const observer = new MutationObserver(callback);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-reduced-motion'] });
  return () => observer.disconnect();
}

export function usePublicReducedMotion() {
  const device = useReducedMotion();
  const setting = useSyncExternalStore(subscribeMotion, () => document.documentElement.dataset.reducedMotion === 'true', () => false);
  return Boolean(device || setting);
}

export const glassCard = 'lk:bg-white/70 lk:backdrop-blur-xl lk:border lk:border-white/50 lk:shadow-xl';

export function PublicGlass({ variant, children }: { variant: 'landing' | 'auth'; children: ReactNode }) {
  const still = usePublicReducedMotion();
  return <LazyMotion features={domAnimation}>
    <div className={`glass-public glass-public--${variant}`} data-motion={still ? 'reduced' : 'normal'}>
      <div className="glass-landscape" aria-hidden="true">
        {shapes.map((shape, index) => <m.span key={index} className={`glass-shape glass-shape--${shape}`}
          initial={false} animate={still ? { y: 0 } : { y: [0, index % 2 ? 14 : -13, 0] }}
          transition={still ? { duration: 0 } : { repeat: Infinity, duration: 9 + index % 4, delay: index * .35, ease: 'easeInOut' }}>
          {shape === 'cube' && <i/>}
        </m.span>)}
      </div>
      {children}
    </div>
  </LazyMotion>;
}

export function PublicBrand({ linkHome = true } = {}) {
  const brand = <>
    <BrandMark className="glass-brand-mark"/>
    <span>LinguaKids</span>
  </>;
  return linkHome
    ? <Link className="glass-brand" to="/" aria-label={uiText('LinguaKids home')}>{brand}</Link>
    : <div className="glass-brand">{brand}</div>;
}
