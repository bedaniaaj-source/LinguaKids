import {useEffect} from 'react';
import {Link, useLocation} from 'react-router-dom';
import {isInstalledLaunch} from './install-app';
import './public-legal.css';

export function LegalLinks({newTab = false}) {
  const location = useLocation();
  const returnTo = ['/','/login','/register','/admin-login','/admin-setup','/forgot-password','/reset-password','/adult-unlock'].includes(location.pathname)
    ? location.pathname + location.search : location.state?.returnTo;
  return <nav className="public-legal-links" aria-label="Privacy and terms">
    <Link to="/privacy" state={{returnTo}} target={newTab ? '_blank' : undefined} rel={newTab ? 'noopener' : undefined}>Privacy Policy</Link>
    <Link to="/terms" state={{returnTo}} target={newTab ? '_blank' : undefined} rel={newTab ? 'noopener' : undefined}>Terms of Use</Link>
  </nav>;
}

function PrivacyPolicy() {
  return <>
    <section aria-labelledby="privacy-for-learners" lang="fil">
      <h2 id="privacy-for-learners">Para sa mga bata</h2>
      <p>Iniingatan ng LinguaKids ang iyong learning profile at progreso para maipagpatuloy mo ang pag-aaral.
        Hingin ang tulong ng magulang, tagapag-alaga, o guro bago gumamit ng camera o maglagay ng pangalan.</p>
    </section>
    <section><h2>Information used for learning</h2>
      <p>Adult accounts use a name, email address, role, and grade details to provide access. Learner profiles may
        include a name or nickname, grade, reading information, preferences, and saved activity results.</p>
      <p>Optional profile photos stay in the device’s browser storage. A pupil should ask their parent or guardian
        before choosing a photo. You can remove it from the profile photo settings on that device.</p>
    </section>
    <section><h2>Who can see learning records</h2>
      <p>Educators review assigned classroom records. Guardians can review progress for their linked learner.
        Authorized administrators manage the service and can view school reports and combined totals for home learning.</p>
    </section>
    <section><h2>Camera, language tools, and offline use</h2>
      <p>Camera vocabulary uses your browser’s camera permission and analyzes selected pictures on the device.
        If you choose the optional online photo check, the app sends the selected crop to Cloudflare Workers AI
        for object recognition. Ask an adult for help and keep faces and private details outside the frame.
        Online reference searches may contact outside sources. Online language tools send the text needed to provide a result.
        Your device can keep sign-in information, saved settings, and offline learning data for later use.</p>
    </section>
    <section><h2>Questions and requests</h2>
      <p>Ask your school’s administrator about access to or correction of school records. For home-learning records,
        contact the LinguaKids administrator through your program’s support channel.</p>
    </section>
  </>;
}

function TermsOfUse() {
  return <>
    <section><h2>Learning with adult guidance</h2>
      <p>LinguaKids supports English and Filipino learning. A guardian or educator manages access, creates learner profiles
        they are authorized to manage, and guides learners as they use the app.</p>
    </section>
    <section><h2>Account responsibilities</h2>
      <p>Keep your account credentials private. On shared devices, sign out when you have finished.
        Use only learning records and materials you have permission to access or share.</p>
    </section>
    <section><h2>Using language tools and content</h2>
      <p>Use the camera for learning materials and everyday objects. Ask an adult before sharing an identifiable photo.
        Check automatic translations and photo suggestions with a teacher or guardian when you are unsure.</p>
    </section>
  </>;
}

export function PublicLegalPage({policy}) {
  const {state} = useLocation();
  const returnTo = typeof state?.returnTo === 'string' && /^\/(?!\/)/.test(state.returnTo) ? state.returnTo
    : isInstalledLaunch() ? '/login' : '/';
  const privacy = policy === 'privacy';
  useEffect(() => {
    document.scrollingElement?.scrollTo(0, 0);
  }, [policy]);
  return <main className="public-legal" lang="en">
    <Link to={returnTo}>← Back to LinguaKids</Link>
    <h1>{privacy ? 'Privacy Policy' : 'Terms of Use'}</h1>
    {privacy ? <PrivacyPolicy/> : <TermsOfUse/>}
    <LegalLinks/>
  </main>;
}
