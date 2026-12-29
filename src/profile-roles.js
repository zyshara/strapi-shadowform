'use strict';
const {classes,variantsFor,specsFor,resolveSpec,validPair}=require('./forever-specs');

// Profiles can predate registration and have no class column. Backfill only when
// every class and variant sharing a tree name agrees. Never consult raid history.
async function backfill(db) {
  const roles=new Map();
  for(const cls of classes) for(const {spec,role} of variantsFor(cls)){
    if(!roles.has(spec)) roles.set(spec,new Set());
    roles.get(spec).add(role);
  }
  return db.transaction(async trx=>{
    let changed=0;
    for(const slot of ['main','off']) for(const role of ['Tank','Healer','DPS']){
      const names=[...roles].filter(([,set])=>set.size===1 && set.has(role)).map(([name])=>name);
      changed+=await trx('sf_character_profiles').where('profile_key','like','forever:us:%')
        .whereNull(slot+'_role').whereIn(slot+'_spec',names).update({[slot+'_role']:role});
    }
    return changed;
  });
}

function preferences(character,row) {
  const specs=specsFor(character);
  if(!row || !specs.includes(row.mainSpec))return {specs};
  const {mainSpec,offSpec}=row;
  const role=(tree,value)=>resolveSpec(character.characterClass,tree,value)?.role ?? null;
  return {specs,mainSpec,mainRole:role(mainSpec,row.mainRole),
    offSpec:specs.includes(offSpec)?offSpec:'',offRole:role(offSpec,row.offRole)};
}

function normalize(cls,{mainSpec,mainRole,offSpec,offRole},previous) {
  const legacy=mainRole===undefined && offRole===undefined;
  if(![mainRole,offRole].every(r=>[undefined,null,'','Tank','Healer','DPS'].includes(r)))return null;
  if((!mainSpec && (offSpec || mainRole || offRole)) || (!offSpec && offRole))return null;
  if(legacy){
    // A spec-only client cannot assign a hybrid role. Keep an existing choice
    // when it saves the same tree, and leave new legacy selections unresolved.
    if([mainSpec,offSpec].some(tree=>tree && !specsFor({characterClass:cls}).includes(tree)))return null;
    const prior=(tree,slot,other)=>{
      if(!tree || !previous)return null;
      if(tree===previous[slot+'_spec'])return previous[slot+'_role'];
      return tree===previous[other+'_spec']?previous[other+'_role']:null;
    };
    mainRole=prior(mainSpec,'main','off');
    offRole=prior(offSpec,'off','main');
    if(offSpec && mainSpec===offSpec && !validPair(cls,mainSpec,mainRole,offSpec,offRole))return null;
  } else if(!validPair(cls,mainSpec,mainRole,offSpec,offRole))return null;
  return {main_spec:mainSpec,main_role:resolveSpec(cls,mainSpec,mainRole)?.role ?? null,
    off_spec:offSpec,off_role:resolveSpec(cls,offSpec,offRole)?.role ?? null};
}

module.exports={backfill,preferences,normalize};
