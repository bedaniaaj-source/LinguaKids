import {supportsWordGarden} from '../word-garden';

export function materialMissionSteps(material){
  const modes=material.kind==='game'?(supportsWordGarden(material.body?.pairs)?['matching','word-builder']:['matching']):['read'];
  return modes.map(mode=>({id:`${material.id}:${material.version}:${mode}`,material_id:material.id,material_version:material.version,title:material.title,kind:material.kind,...(material.kind==='game'?{mode}:{})}));
}

export function availableMissionMaterials(materials,grade){
  return materials.filter(material=>{
    if(material.grade_level!==Number(grade)||!['published','classroom'].includes(material.status))return false;
    if(material.kind!=='story')return true;
    const pages=material.body?.pages??[material.body];
    return Array.isArray(pages)&&pages.length>0&&pages.every(page=>typeof page?.english==='string'&&page.english.trim());
  });
}

export function sequenceNeedsLibraryUpdate(path,materials,grade){
  if(!path?.stages?.length)return false;
  const refreshed=refreshSequenceMaterials(path,materials,grade);
  return path.stages.some((stage,index)=>{
    const next=refreshed.stages[index].steps;
    return stage.steps.length!==next.length||stage.steps.some((step,position)=>step.id!==next[position].id);
  });
}

// Refresh references for assigned activities. The teacher chooses any optional additions.
export function refreshSequenceMaterials(path,materials,grade){
  const available=availableMissionMaterials(materials,grade);
  const byMaterial=new Map(available.map(material=>[material.id,materialMissionSteps(material)]));
  const seen=new Set();
  const stages=path.stages.map(stage=>({...stage,steps:stage.steps.flatMap(previous=>{
    const step=byMaterial.get(previous.material_id)?.find(current=>current.kind!=='game'||current.mode===(previous.mode||'matching'));
    if(!step||seen.has(step.id))return [];
    seen.add(step.id);return [step];
  })}));
  return {...path,stages};
}

export function incompleteMissionDetails(stages){
  const required=['lesson','game','story','quiz'];
  return stages.flatMap((stage,index)=>{
    const missing=required.filter(kind=>!stage.steps.some(step=>step.kind===kind));
    const needsTitle=stage.title.trim().length<3;
    return missing.length||needsTitle?[{index,missing,needsTitle}]:[];
  });
}
