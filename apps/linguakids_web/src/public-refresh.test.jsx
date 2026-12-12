import { beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import App from './App';
import { createPreviewRepository } from './preview';
import { setUiLanguage } from './i18n';

beforeEach(()=>{localStorage.clear();sessionStorage.clear();window.history.replaceState(null,'','/#/');});
it('opens login directly when the installed Android app has no account session', async () => {
  window.history.replaceState(null, '', '/?launch=android');
  const repository = createPreviewRepository();
  render(<App repository={{...repository, preview:false}}/>);
  await screen.findByRole('heading', {name:'Welcome back to LinguaKids'});
  expect(window.location.hash).toBe('#/login');
  expect(screen.queryByRole('link', {name:'Back to home'})).toBeNull();
  expect(screen.queryByRole('heading', {name:'Where Every Filipino Child Finds Their Voice'})).toBeNull();
  expect(screen.getByRole('navigation', {name:'Account mode'})).toBeTruthy();
});

async function mount(role) {
  const repository=createPreviewRepository();if(role)await repository.enterPreview(role);
  const signIn=vi.fn(async()=>repository.profile());
  render(<App repository={{...repository,preview:false,signIn}}/>);
  await screen.findByRole('heading',{name:'Where Every Filipino Child Finds Their Voice'});
  return signIn;
}
it('showcases camera vocabulary and keeps install and admin entry available',async()=>{
  await mount();
  expect(screen.getByRole('heading',{name:'Camera Vocabulary',exact:true})).toBeTruthy();
  expect(screen.queryByRole('heading',{name:'Offline Classrooms',exact:true})).toBeNull();
  expect(screen.getByRole('link',{name:'Administrator access',exact:true}).getAttribute('href')).toBe('/#/admin-login');
  expect(screen.getByRole('button',{name:'Install app',exact:true})).toBeTruthy();
  const apk = screen.getByRole('link',{name:'Download Android APK',exact:true});
  expect(apk.getAttribute('href')).toBe('/downloads/LinguaKids-Android.apk');
  expect(apk.hasAttribute('download')).toBe(true);
  expect(screen.queryByRole('link',{name:/offline library/i})).toBeNull();
});
it.each([
  ['Sign in','Log In','Student'],
  ['Get Started','Register','Student'],
  ['Start Learning','Log In','Student'],
  ['Educator Workspace','Log In','Educator'],
])('opens %s with the expected mode and role',async(action,mode,role)=>{
  await mount();
  fireEvent.click(screen.getByRole('button',{name:action,exact:true}));
  if (role !== 'Educator') {
    const modeNav=await screen.findByRole('navigation',{name:'Account mode'});
    expect(within(modeNav).getByRole('link',{name:mode}).getAttribute('aria-current')).toBe('page');
  } else {
    await screen.findByRole('heading',{name:'Welcome back to LinguaKids'});
    expect(screen.queryByRole('link',{name:'Register'})).toBeNull();
  }
  if (mode === 'Log In') {
    const roleNav=screen.getByRole('navigation',{name:'Account role'});
    expect(within(roleNav).getByRole('link',{name:role}).getAttribute('aria-current')).toBe('page');
  } else {
    expect(screen.queryByRole('navigation',{name:'Account role'})).toBeNull();
  }
  if(mode==='Register') {
    expect(screen.getByRole('combobox',{name:"Your child's grade"}).options.length).toBe(7);
    expect(screen.getByLabelText('Child’s name')).toBeTruthy();
  }
});
it('keeps the landing and registration in English when Filipino is the current learning preference', async () => {
  await mount();
  try {
    act(() => setUiLanguage('fil'));
    expect(document.documentElement.lang).toBe('en');
    expect(screen.getByRole('button', {name: 'Start Learning'})).toBeTruthy();
    fireEvent.click(screen.getByRole('button', {name: 'Get Started'}));
    expect(await screen.findByLabelText('Parent or guardian’s name')).toBeTruthy();
    expect(screen.getByRole('button', {name: 'Create Account'})).toBeTruthy();
    expect(screen.queryByRole('combobox', {name: /school/i})).toBeNull();
    fireEvent.click(within(screen.getByRole('navigation', {name: 'Account mode'})).getByRole('link', {name: 'Log In'}));
    expect(document.documentElement.lang).toBe('fil');
  } finally {
    act(() => setUiLanguage('en'));
  }
});

it('closes navigation after a section link, scrolls within the landing page, and focuses the destination',async()=>{
  await mount();
  const section=document.getElementById('features');section.scrollIntoView=vi.fn();
  fireEvent.click(screen.getByRole('button',{name:'Open navigation',exact:true}));
  expect(screen.getByRole('button',{name:'Close navigation',exact:true}).getAttribute('aria-expanded')).toBe('true');
  fireEvent.click(screen.getByRole('link',{name:'Features',exact:true}));
  expect(section.scrollIntoView).toHaveBeenCalled();
  expect(document.activeElement).toBe(section);
  expect(screen.getByRole('button',{name:'Open navigation',exact:true}).getAttribute('aria-expanded')).toBe('false');
  expect(window.location.hash).toBe('#/');
});
it('supports Escape in the mobile navigation without leaving its control stranded',async()=>{
  await mount();
  fireEvent.click(screen.getByRole('button',{name:'Open navigation',exact:true}));
  fireEvent.keyDown(screen.getByRole('navigation',{name:'On this page'}),{key:'Escape'});
  expect(document.activeElement).toBe(screen.getByRole('button',{name:'Open navigation',exact:true}));
});
it('requires an explicit educator sign-in from the landing page with an existing browser session',async()=>{
  const signIn=await mount('educator');
  fireEvent.click(screen.getByRole('button',{name:'Educator Workspace',exact:true}));
  const email=await screen.findByRole('textbox',{name:'Email or Username'});
  expect(window.location.hash).toBe('#/login?reauth=1&role=educator');
  expect(signIn).not.toHaveBeenCalled();
  expect(screen.queryByRole('heading',{name:'Class overview'})).toBeNull();
  fireEvent.change(email,{target:{value:'teacher@school.edu.ph'}});
  fireEvent.change(screen.getByLabelText('Password',{exact:true}),{target:{value:'Fixture-password!2'}});
  fireEvent.click(screen.getByRole('button',{name:'Sign In',exact:true}));
  await screen.findByRole('heading',{name:'Educator dashboard',exact:true});
  expect(screen.getByText('Welcome, Ma’am/Sir Teacher Alex!', {exact:true})).toBeTruthy();
  expect(signIn).toHaveBeenCalledExactlyOnceWith('teacher@school.edu.ph','Fixture-password!2','educator');
});
