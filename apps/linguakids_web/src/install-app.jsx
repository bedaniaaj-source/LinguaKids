import {useEffect, useState, useSyncExternalStore} from 'react';
import {uiText, useUiLanguage} from './i18n';
import {BrandMark, Button, Icon, Modal} from './ui';
import './install-app.css';

let promptEvent = null;
let installed = false;
let reminderSeen = false;
const reminderKey = 'linguakids.install-reminder-seen';
export const androidApkPath = '/downloads/LinguaKids-Android.apk';
const listeners = new Set();
const displayMode = window.matchMedia?.('(display-mode: standalone)');
const mobileLayout = () => window.matchMedia?.('(max-width: 700px), (hover: none) and (pointer: coarse)')?.matches;
const isAppleMobile = userAgent => /iPad|iPhone|iPod/i.test(userAgent) ||
  (/Macintosh/i.test(userAgent) && navigator.maxTouchPoints > 1);
const embeddedBrowser = userAgent => /FBAN|FBAV|FB_IAB|FB4A|Messenger|Instagram|Line\//i.test(userAgent);

function chromeInstallUrl() {
  const home = new URL('/', window.location.origin);
  return `intent://${home.host}/#Intent;scheme=${home.protocol.slice(0, -1)};package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(home.href)};end`;
}

function showOnce() {
  if (reminderSeen) return false;
  reminderSeen = true;
  try {
    if (localStorage.getItem(reminderKey)) return false;
    localStorage.setItem(reminderKey, '1');
  } catch {
    // The in-memory value still prevents duplicate prompts during navigation.
  }
  return true;
}

function notify() {
  for (const listener of listeners) listener();
}
window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  promptEvent = event;
  notify();
});
window.addEventListener('appinstalled', () => {
  installed = true;
  promptEvent = null;
  notify();
});
displayMode?.addEventListener?.('change', notify);

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
function installState() {
  if (installed || isInstalledLaunch()) return 'installed';
  return promptEvent ? 'ready' : 'manual';
}
export function isInstalledLaunch() {
  return Boolean(displayMode?.matches || navigator.standalone === true ||
    /^android-app:\/\/ph\.linguakids\.android(?:\/|$)/.test(document.referrer) ||
    new URLSearchParams(window.location.search).get("launch") === "android");
}

function InstallSteps() {
  const ua = navigator.userAgent;
  if (!window.isSecureContext) return <p className="install-steps">{uiText('Open the secure HTTPS address to install LinguaKids.')}</p>;
  if (embeddedBrowser(ua)) return <p className="install-steps install-browser-note">
    {uiText('Use the three-dot menu and choose Open in browser if the button does not open your browser.')}
  </p>;
  if (isAppleMobile(ua)) return <ol className="install-steps">
    <li>{uiText('Open LinguaKids in Safari and tap')} <strong>{uiText('Share')}</strong>.</li>
    <li>{uiText('Choose')} <strong>{uiText('Add to Home Screen')}</strong>.</li>
    <li>{uiText('Turn on Open as Web App if shown, then tap Add.')}</li>
  </ol>;
  if (/Macintosh.*Safari/i.test(ua) && !/Chrome|Chromium|Edg|Firefox|OPR/i.test(ua)) {
    return <ol className="install-steps">
      <li>{uiText('In Safari, open the File menu and choose Add to Dock.')}</li>
      <li>{uiText('Confirm by clicking Add.')}</li>
    </ol>;
  }
  return <ol className="install-steps">
    <li>{uiText('Open LinguaKids in Chrome or Edge.')}</li>
    <li>{uiText('Open the browser menu and choose Install app or Add to Home screen, if available.')}</li>
    <li>{uiText('Confirm the installation in your browser.')}</li>
  </ol>;
}

export function InstallApp({autoShow = false}) {
  useUiLanguage();
  const state = useSyncExternalStore(subscribe, installState);
  const [open, setOpen] = useState(false);
  const [showSteps, setShowSteps] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const ua = navigator.userAgent;
  const embedded = embeddedBrowser(ua);
  const android = /Android/i.test(ua);
  const androidHandoff = embedded && android;
  useEffect(() => {
    if (autoShow && window.isSecureContext && mobileLayout() && state !== 'installed' && showOnce()) {
      setShowSteps(isAppleMobile(ua) || embedded);
      setOpen(true);
    }
  }, [autoShow, state, ua, embedded]);
  if (state === 'installed') return null;

  async function promptInstall() {
    const request = promptEvent;
    if (!request) {
      setShowSteps(true);
      setOpen(true);
      return;
    }
    promptEvent = null;
    notify();
    setBusy(true);
    setMessage('');
    try {
      const choice = await request.prompt();
      const result = choice?.outcome ? choice : await request.userChoice;
      if (result?.outcome === 'accepted') setOpen(false);
      else {
        setShowSteps(true);
        setMessage('Installation was postponed. You can also install from the browser menu.');
        setOpen(true);
      }
    } catch {
      setShowSteps(true);
      setOpen(true);
    } finally {
      setBusy(false);
    }
  }

  function begin() {
    showOnce();
    setMessage('');
    void promptInstall();
  }

  async function copyAppLink() {
    const home = new URL('/', window.location.origin).href;
    try {
      await navigator.clipboard.writeText(home);
      setMessage('App link copied. Paste it into your browser.');
    } catch {
      setMessage(home);
    }
  }

  return <>
    <Button type="button" variant="secondary" icon="download" className="install-entry"
      disabled={busy} onClick={begin}>{uiText(embedded ? 'Install options' : 'Install app')}</Button>
    {open && <Modal title={<><BrandMark className="install-app-symbol" />{uiText('Install LinguaKids')}</>}
      className="install-app-sheet" onClose={() => setOpen(false)}>
      <p>{uiText(embedded && state !== 'ready' && !busy
        ? 'Open LinguaKids in your phone’s browser to install it.'
        : 'Add LinguaKids to your device for quick access and a dedicated app window.')}</p>
      {state === 'ready' || busy || (!showSteps && !embedded) ? <ul className="install-benefits">
        <li><Icon name="check" size={17}/>{uiText('Open LinguaKids directly from your device.')}</li>
        <li><Icon name="check" size={17}/>{uiText('Use the Offline Library after saving it.')}</li>
      </ul> : <InstallSteps/>}
      {message && <p role="status">{uiText(message)}</p>}
      <div className="install-actions">
        <Button type="button" variant="secondary" onClick={() => setOpen(false)}>{uiText('Not now')}</Button>
        {(state === 'ready' || busy || (!showSteps && !embedded)) &&
          <Button type="button" icon="download" onClick={promptInstall} disabled={busy}>{uiText(busy ? 'Opening install prompt…' : 'Install app')}</Button>}
        {android && <a className="button secondary" href={androidApkPath} download>
          <Icon name="download" size={17}/>{uiText('Download Android APK')}
        </a>}
        {embedded && state !== 'ready' && !busy && <>
          <Button type="button" variant={androidHandoff ? 'secondary' : ''} onClick={copyAppLink}>{uiText('Copy app link')}</Button>
          {androidHandoff && <a className="button" href={chromeInstallUrl()}>{uiText('Open in Chrome')}</a>}
        </>}
      </div>
    </Modal>}
  </>;
}
