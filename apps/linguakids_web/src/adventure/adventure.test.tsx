import React from 'react';
import {describe,it,expect,vi,beforeAll} from 'vitest';
import {render,screen,fireEvent,within} from '@testing-library/react';
import {AdventureMap} from './AdventureMap';
import {previewAdventure} from './AdventurePreview';

beforeAll(()=>{if(!HTMLDialogElement.prototype.showModal)HTMLDialogElement.prototype.showModal=function(){this.open=true;};if(!HTMLDialogElement.prototype.close)HTMLDialogElement.prototype.close=function(){this.open=false;};});
const props=()=>({student:{id:'fictional',nickname:'Basti',grade_level:3},adventure:previewAdventure(),stars:134,connection:'online' as const,onStart:vi.fn(),onTeacher:vi.fn(),reducedMotion:true});
describe('guided student adventure',()=>{
  it.each([false,true])('renders the storybook landscape behind the mission card (family=%s)',family=>{
    render(<AdventureMap {...props()} family={family}/>);
    const map=screen.getByTestId('adventure-map');
    const backdrop=map.querySelector('.quest-backdrop');
    const artwork=backdrop?.querySelector('img');
    expect(backdrop?.getAttribute('aria-hidden')).toBe('true');
    expect(artwork?.getAttribute('src')).toBe('/assets/adventure/tropical-storybook-background.webp');
    expect(artwork?.getAttribute('alt')).toBe('');
    expect(map.querySelector('.quest-card-frame')?.firstElementChild?.className).toBe('quest-card-title');
    fireEvent.error(artwork!);
    expect(backdrop?.querySelector('.quest-landscape')).toBeTruthy();
    expect(screen.getByRole('button',{name:'Magpatuloy'})).toBeTruthy();
  });

  it('opens camera, offline library and parent progress from the passport shortcuts',()=>{
    const p=props();
    const camera=vi.fn(),library=vi.fn();
    render(<AdventureMap {...p} family familyProgress={<p>Saved mission results</p>} onPhoto={camera} onOfflineLibrary={library}/>);
    const shortcuts=within(screen.getByRole('navigation',{name:'Mga shortcut sa pakikipagsapalaran'}));
    fireEvent.click(shortcuts.getByRole('button',{name:'Camera at larawan'}));
    fireEvent.click(shortcuts.getByRole('button',{name:'Aklatang offline'}));
    expect(camera).toHaveBeenCalledOnce();
    expect(library).toHaveBeenCalledOnce();
    fireEvent.click(shortcuts.getByRole('button',{name:'Progreso'}));
    expect(within(screen.getByRole('dialog')).getByText('Saved mission results')).toBeTruthy();
  });

  it('offers separate camera, file upload and daily practice from Student Home',()=>{
    const camera=vi.fn(),upload=vi.fn(),practice=vi.fn();
    render(<AdventureMap {...props()} onPhoto={camera} onUploadPhoto={upload} onPractice={practice}/>);
    const tools=within(screen.getByRole('navigation',{name:'Mga shortcut sa pakikipagsapalaran'}));
    fireEvent.click(tools.getByRole('button',{name:'Camera at larawan'}));
    const more=screen.getByRole('button',{name:'Iba pa'});
    fireEvent.click(more);
    fireEvent.click(within(screen.getByRole('dialog',{name:'Iba pa'})).getByRole('button',{name:'Mag-upload ng larawan'}));
    fireEvent.click(more);
    fireEvent.click(within(screen.getByRole('dialog',{name:'Iba pa'})).getByRole('button',{name:'Magsanay magsalin'}));
    expect(camera).toHaveBeenCalledOnce();
    expect(upload).toHaveBeenCalledOnce();
    expect(practice).toHaveBeenCalledOnce();
  });

  it('keeps the current mission distinct while previewing a locked mission',()=>{
    const p=props();
    render(<AdventureMap {...p}/>);
    const missions=within(screen.getByRole('navigation',{name:'Mga antas ng misyon'}));
    const complete=missions.getByRole('button',{name:/^Antas 1:.*Tapos$/});
    const current=missions.getByRole('button',{name:/^Antas 2:.*Kasalukuyan$/});
    const locked=missions.getByRole('button',{name:/^Antas 4:.*Naka-lock$/});
    expect(complete.getAttribute('data-status')).toBe('completed');
    expect(current.getAttribute('aria-current')).toBe('step');
    expect(current.getAttribute('aria-pressed')).toBe('true');
    expect(locked.getAttribute('data-status')).toBe('locked');
    fireEvent.click(locked);
    expect(locked.getAttribute('aria-pressed')).toBe('true');
    expect(locked.hasAttribute('aria-current')).toBe(false);
    expect(current.getAttribute('aria-current')).toBe('step');
    expect(current.getAttribute('aria-pressed')).toBe('false');
    expect(p.onStart).not.toHaveBeenCalled();
  });

  it('shows real supplied progress and gives a friendly locked-level explanation',()=>{
    const p=props();render(<AdventureMap {...p}/>);
    expect(screen.getByLabelText('134 bituin')).toBeTruthy();
    fireEvent.click(screen.getByRole('button',{name:/^Antas 4: Bundok/}));
    expect(screen.getByText(/Tapusin muna/)).toBeTruthy();
    expect(screen.queryByRole('button',{name:'Magpatuloy'})).toBeNull();
    expect(p.onStart).not.toHaveBeenCalled();
  });
  it('opens the tutorial and keeps every academic mission locked until it is saved',()=>{
    const p=props(),tutorial=vi.fn();
    p.adventure.tutorial_status='required';
    const {rerender}=render(<AdventureMap {...p} onTutorial={tutorial}/>);
    fireEvent.click(screen.getByRole('button',{name:/^Antas 2:/}));
    expect(screen.getByText(/Tapusin muna/)).toBeTruthy();
    expect(p.onStart).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button',{name:/^Antas 1:/}));
    fireEvent.click(screen.getByRole('button',{name:'Simulan ang tutorial'}));
    expect(tutorial).toHaveBeenCalledTimes(1);
    p.adventure.tutorial_status='complete';
    rerender(<AdventureMap {...p} onTutorial={tutorial}/>);
    expect(screen.getByRole('button',{name:/^Magpatuloy/})).toBeTruthy();
    fireEvent.click(screen.getByRole('button',{name:/^Antas 1:/}));
    expect(screen.getByRole('button',{name:'Balikan ang gabay'})).toBeTruthy();
  });
  it('shows mission progress and offers only the next required activity',()=>{
    const p=props();
    const stage=p.adventure.stages[1];
    stage.steps[0].status='completed';
    stage.steps[1].status='current';
    stage.completed=1;
    p.adventure.current_step_id=stage.steps[1].id;
    render(<AdventureMap {...p}/>);
    fireEvent.click(screen.getByRole('button',{name:'Magpatuloy'}));
    const mission=within(screen.getByRole('dialog'));
    expect(mission.getByRole('progressbar',{name:'Progreso ng misyon'}).getAttribute('value')).toBe('1');
    expect(mission.getByText('25%')).toBeTruthy();
    expect(mission.getByRole('list',{name:'Mga kailangang gawain'}).querySelectorAll('[aria-current="step"]')).toHaveLength(1);
    fireEvent.click(mission.getByRole('button',{name:/Simulan/}));
    expect(p.onStart).toHaveBeenCalledWith(stage.steps[1]);
  });
  it('shows the requested activity category with a clear tutorial gate',()=>{
    const p=props(),tutorial=vi.fn();
    p.adventure.tutorial_status='required';
    render(<AdventureMap {...p} onTutorial={tutorial}/>);
    fireEvent.click(screen.getByRole('button',{name:'Kuwento'}));
    const stories=within(screen.getByRole('dialog',{name:'Mga kuwento'}));
    expect(tutorial).not.toHaveBeenCalled();
    fireEvent.click(stories.getByRole('button',{name:'Simulan ang tutorial'}));
    expect(tutorial).toHaveBeenCalledOnce();
    expect(p.onStart).not.toHaveBeenCalled();
  });
});
