import { useLayoutEffect } from 'react';
import type { ReactNode } from 'react';
import { m } from 'framer-motion';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { authPath, entryRole } from './account-entry';
import type { AuthMode, EntryRole } from './account-entry';
import { uiText, useUiLanguage } from './i18n';
import { InstallApp, isInstalledLaunch } from './install-app';
import { Icon } from './ui';
import { LegalLinks } from './PublicLegalPage';
import { glassCard, PublicBrand, PublicGlass, usePublicReducedMotion } from './PublicGlass';

interface AuthPageProps {
  title: string;
  subtitle?: string;
  children: ReactNode;
  support?: ReactNode;
  mode?: AuthMode;
  installAvailable?: boolean;
  installPrompt?: boolean;
}

function SegmentIndicator({ second }: { second: boolean }) {
  const still = usePublicReducedMotion();
  return <m.span className="glass-segment-indicator" aria-hidden="true" initial={false}
    animate={{ x: second ? '100%' : '0%' }} transition={still ? { duration: 0 } : { type: 'spring', stiffness: 440, damping: 38 }}/>;
}

export function AuthRoleSelector({ mode, role, params }: { mode: AuthMode; role: EntryRole; params: URLSearchParams }) {
  return <nav className={`glass-segment glass-role-segment${mode === 'login' ? ' glass-role-segment--login' : ''}`}
    aria-label={uiText('Account role')}>
    <SegmentIndicator second={role === 'educator'}/>
    {(['student', 'educator'] as const).map(value => <Link key={value}
      to={authPath(mode, value, params)} aria-current={role === value ? 'page' : undefined}>
      <Icon name={value === 'student' ? 'graduation' : 'educator'} size={19}/>
      {uiText(value === 'student' ? 'Student' : 'Educator')}
    </Link>)}
    {mode === 'login' && <Link to="/admin-login" aria-label={uiText('Administrator login')}>
      <Icon name="settings" size={18}/>{uiText('Admin')}
    </Link>}
  </nav>;
}

export function AuthPage({ title, subtitle, children, support, mode, installAvailable = true, installPrompt = false }: AuthPageProps) {
  useUiLanguage();
  const [params] = useSearchParams();
  const { pathname } = useLocation();
  const role = entryRole(params);
  const still = usePublicReducedMotion();
  const installed = isInstalledLaunch();
  useLayoutEffect(() => {
    if (document.scrollingElement) document.scrollingElement.scrollTop = 0;
  }, [pathname, mode]);
  return <PublicGlass variant="auth">
    <main className="glass-auth-stage">
      <section className={`glass-auth-card glass-surface ${glassCard}`} aria-labelledby="glass-auth-title">
        <PublicBrand linkHome={!installed}/>
        <div className={`glass-auth-frame ${mode ? 'glass-auth-frame--segmented' : ''}`}>
          {mode && role !== 'educator' && <nav className="glass-segment glass-mode-segment" aria-label={uiText('Account mode')}>
            <SegmentIndicator second={mode === 'register'}/>
            {(['login', 'register'] as const).map(value => <Link key={value}
              to={authPath(value, role, params)} aria-current={mode === value ? 'page' : undefined}>
              {uiText(value === 'login' ? 'Log In' : 'Register')}
            </Link>)}
          </nav>}
          <h1 id="glass-auth-title" className={mode === 'login' ? 'sr-only' : ''}>{title}</h1>
          {mode === 'login' && <AuthRoleSelector mode={mode} role={role} params={params}/>}
          {subtitle && <p className={mode === 'login' ? 'sr-only' : 'glass-auth-subtitle'}>{subtitle}</p>}
          <m.div key={mode ?? pathname} initial={still ? false : { opacity: 0, y: 5 }}
            animate={{ opacity: 1, y: 0 }} transition={{ duration: still ? 0 : .18, ease: 'easeOut' }}>
            {children}
          </m.div>
          {mode && role !== 'educator' && <div className="glass-auth-footer">
            <p>{uiText(mode === 'login' ? 'Don’t have an account?' : 'Already have an account?')}{' '}
              <Link to={authPath(mode === 'login' ? 'register' : 'login', role, params)}>
                {uiText(mode === 'login' ? 'Register' : 'Log In')}
              </Link>
            </p>
          </div>}
        </div>
        <LegalLinks newTab/>
      </section>
      {support && <div className="glass-auth-support">{support}</div>}
      {!installed && <div className="glass-auth-tools">
        <Link to="/"><Icon name="back" size={16}/>{uiText('Back to home')}</Link>
        {installAvailable && <InstallApp autoShow={installPrompt}/>}
      </div>}
    </main>
  </PublicGlass>;
}
