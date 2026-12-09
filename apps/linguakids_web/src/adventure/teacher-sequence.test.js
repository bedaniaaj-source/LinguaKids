import {describe,it,expect} from 'vitest';
import {availableMissionMaterials,incompleteMissionDetails,materialMissionSteps,refreshSequenceMaterials,sequenceNeedsLibraryUpdate} from './teacher-sequence';

describe('teacher mission content updates',()=>{
  it('prepares new material versions without pretending old credit completed the new task',()=>{
    const lesson={id:'lesson',kind:'lesson',title:'Revised lesson',version:2,grade_level:1,status:'published'};
    const path={revision:4,stages:[{id:'stage-1',title:'First mission',steps:[{id:'lesson:1:read',material_id:'lesson',material_version:1,kind:'lesson',status:'completed'}]}]};
    expect(sequenceNeedsLibraryUpdate(path,[lesson],1)).toBe(true);
    const updated=refreshSequenceMaterials(path,[lesson],1);
    expect(updated.revision).toBe(4);
    expect(updated.stages[0].steps[0]).toMatchObject({id:'lesson:2:read',title:'Revised lesson'});
    expect(updated.stages[0].steps[0].status).toBeUndefined();
    expect(path.stages[0].steps[0].id).toBe('lesson:1:read');
  });
  it('keeps selected tasks in order without adding optional material or unassigned game modes',()=>{
    const lesson={id:'lesson',kind:'lesson',title:'Lesson',version:1,grade_level:1,status:'published'};
    const game={id:'game',kind:'game',title:'Words',version:1,grade_level:1,status:'classroom',body:{pairs:[{en:'book',fil:'aklat'}]}};
    const archived={...lesson,id:'retired',status:'archived'};
    const wrongGrade={...lesson,id:'other-grade',grade_level:2};
    const [matching]=materialMissionSteps(game);
    const path={revision:2,stages:[{id:'stage-1',steps:[{id:'retired:1:read',material_id:'retired',kind:'lesson'}]},
      {id:'stage-2',steps:[...materialMissionSteps(lesson),matching]}]};
    const updated=refreshSequenceMaterials(path,[lesson,game,archived,wrongGrade],1);
    expect(updated.stages[0].steps).toEqual([]);
    expect(updated.stages[1].steps.map(step=>step.id)).toEqual(['lesson:1:read','game:1:matching']);
    expect(sequenceNeedsLibraryUpdate(updated,[lesson,game,archived,wrongGrade],1)).toBe(false);
  });
  it('offers suitable stories for manual assignment without appending them to existing paths',()=>{
    const story={id:'story',kind:'story',title:'Reading',version:1,grade_level:3,status:'published',
      body:{pages:[{english:'We read together.'}],mission_difficulty:'advanced'}};
    const untranslated={...story,id:'filipino',body:{pages:[{filipino:'Sabay tayong magbasa.'}]}};
    const path={revision:1,stages:[{id:'early',title:'Beginning',difficulty:'beginner',steps:[]},
      {id:'later',title:'Final story',difficulty:'advanced',steps:[]}]};
    expect(availableMissionMaterials([story,untranslated],3)).toEqual([story]);
    expect(sequenceNeedsLibraryUpdate(path,[story,untranslated],3)).toBe(false);
    expect(refreshSequenceMaterials(path,[story,untranslated],3)).toEqual(path);
  });
  it('identifies the required tasks a teacher still needs to add before saving',()=>{
    const steps=['lesson','game','story','quiz'].map(kind=>({kind}));
    expect(incompleteMissionDetails([{title:'Ready',steps},{title:' ',steps:steps.slice(0,2)}])).toEqual([
      {index:1,missing:['story','quiz'],needsTitle:true},
    ]);
  });
});
