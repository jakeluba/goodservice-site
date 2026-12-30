/* Reference-adapted city art. Rendering only; never changes map or traffic data. */
(function () {
  'use strict';
  const base = 'assets/runtime/city-v1/';
  const wholeBuildings=window.cityWholeBuildingAssets||{};
  const native={...(window.cityNativeTextureAssets||{}),...wholeBuildings,...(window.cityPropViewAssets||{})};
  const entranceKit=window.cityEntranceAssets||{assets:{},anchors:{}};
  // A building's copy carries its wall's shade (tools/runtime-textures.cjs), so it has an address of its own.
  const shaded=window.cityBuildingFacades||{};
  function assetPath(id){const e=native[id]||entranceKit.assets[id];return base+(e?e.file:id+'.png')+'?v='+(/^(tree-|bush$|hedge$)/.test(id)?'veg-light-20261208a':(e&&e.runtimeVersion)||'resolution-20261024a')+(shaded[id]?shaded[id][2]?'-shade2':'-shade1':'');}
  window.cityTextureAssetPath=assetPath;
  window.cityTextureAssetInfo=id=>native[id]||entranceKit.assets[id]||null;
  const trees = Object.keys(native).filter(id=>native[id].category==='tree');
  const vegetationAsset=id=>trees.includes(id)||id==='bush'||id==='hedge'||!!(native[id]&&native[id].vegetation);
  window.cityVegetationVisible=id=>PERF.trees||!vegetationAsset(id);
  const buildingIds=Object.keys(native).filter(id=>native[id].category==='building'&&!native[id].incompleteSource&&window.cityBuildingViewApproved(id,native[id]));
  const landMaterials=['dirt','sand','park-grass','plaza-paving','parking-surface','empty-lot','weed-lot','gravel',
    'concrete-courtyard','brick-courtyard','stone-paving','pebble-courtyard','dirt-courtyard','tiled-courtyard','wood-deck'];
  
  const surfaces = ['asphalt', 'grass', 'water', 'concrete', 'paving'].concat(landMaterials);
  const roadSurfaces=Array.from({length:16},(_,i)=>'road-surface-'+i);
  const roadBorders=Array.from({length:16},(_,i)=>'road-border-'+i);
  const fields=Object.fromEntries(Object.entries(native).filter(([id,e])=>e.category==='surface-field').map(([id,e])=>[id,e.fieldTiles]));
  const surfaceAliases={'water-field':'water','asphalt-field':'asphalt','concrete-field':'concrete','paving-field':'paving','parking-surface':'asphalt'};
  const surfaceField=id=>id==='grass-field'?(window.cityClimate?window.cityClimate().ground:'grass'):surfaceAliases[id]||id;
  // A pavement's slabs are 1.2 m squares (owner, 2026-12-01): two by two in
  // each of these pictures, which are painted a little taller than wide. A
  // pavement's edges, a drive's and a bus stop's paving all lie on the same
  // fifth-of-a-tile lines (STRIP_WALK below), so no slab is cut along them.
  const SLAB_MODULE={paving:[.4,.4],concrete:[.4,.4]};
  window.citySurfaceLayout=function(id){
    const asset=surfaceField(id),e=native[asset],span=SLAB_MODULE[asset]||e&&e.worldTiles||[1,1];
    return {asset,widthTiles:span[0],heightTiles:span[1]};
  };
  // Match the existing 12 m bus / two-tile calibration: one tile is 6 m.
  const propMetres={bench:[1.8,.65],'trash-bin':[.55,.55],mailbox:[.6,.4],hydrant:[.45,.45],'utility-box':[1.2,.8],hvac:[1.3,1.1],'bus-shelter':[3.2,1.6],'street-lamp':[1.4,.76],bush:[1.5,1.5],hedge:[3,.8],'tree-olive':[5.4,5.4],'tree-round':[5.7,5.7],'tree-conifer':[4.8,4.8],'tree-autumn':[5.7,5.7],'sign-parking':[.6,.26]};
  window.cityPropSize=id=>{const e=native[id],s=e&&e.physicalMetres||propMetres[id]||[1,1];return {w:s[0]/6,h:e&&e.physicalMetres?s[1]/6:e?s[0]/6*e.height/e.width:s[1]/6};};
  window.cityVisualScale={metresPerTile:6,propMetres:Object.fromEntries([...new Set(Object.keys(propMetres).concat(Object.keys(native).filter(id=>native[id].physicalMetres)))].map(id=>{const s=window.cityPropSize(id);return [id,[s.w*6,s.h*6]];}))};
  const lotAssets=Object.keys(native).filter(id=>native[id].category==='lot-prop');
  const streetAssets=['lane-straight','lane-left','lane-right','lane-straight-left','lane-straight-right','lane-left-right','lane-all','lane-uturn',
    ...Object.keys(native).filter(id=>id.startsWith('us-signal-')),'street-lamp','trash-bin','mailbox','hydrant','bus-shelter',
    'paint-stop','paint-dashed','paint-double-yellow','paint-yield-teeth','paint-yield-tooth','paint-zebra','bench','road-inside-corner',
    'bank-natural','bank-canal','bank-corner-natural','bank-corner-canal','road-round-return','road-round-cut','road-outer-return','road-outer-cut','road-outer-small','road-outer-small-cut','road-bend-lines-2','road-bend-lines-4',
    ...[2,4].map(w=>'road-bend-lines-'+w+'-square'),
    ...[3,6,9,12].map(m=>'shore-land-'+m),...['natural','canal'].flatMap(kind=>Array.from({length:15},(_,i)=>'shore-'+kind+'-'+(i+1)))];
  const files = [...new Set(Object.keys(window.cityPropViewAssets||{}).concat(buildingIds,lotAssets,Object.keys(entranceKit.assets),trees, surfaces.map(surfaceField),roadSurfaces,roadBorders,Object.keys(fields),streetAssets,
    ['parking-bay','arrow-straight','sign-yield','sign-parking','crosswalk','utility-box','bush','hedge','hvac'],Object.keys(native).filter(id=>native[id].vegetation)))];
  // Seeds start with the serialized map grid (thousands of characters).
  // FNV-1a runs left to right, so randomAfter(prefix,suffix) continues from
  // the prefix's cached state: same result as random(prefix+suffix).
  function fnv(h,text){for(const c of text)h=Math.imul(h^c.charCodeAt(0),16777619);return h;}
  function finish(h){h^=h>>>16;h=Math.imul(h,0x7feb352d);h^=h>>>15;h=Math.imul(h,0x846ca68b);h^=h>>>16;return (h>>>0)/4294967296;}
  function random(seed){return finish(fnv(2166136261,String(seed)));}
  const prefixStates=new Map();
  function randomAfter(prefix,suffix){let h=prefixStates.get(prefix);if(h===undefined){if(prefixStates.size>=8)prefixStates.clear();h=fnv(2166136261,prefix);prefixStates.set(prefix,h);}return finish(fnv(h,suffix));}
  let seedTiles,seedText,seedTheme;
  function citySeed(){
    if(seedTiles!==CITY_TILES){seedTiles=CITY_TILES;seedText=CITY_TILES.minCol+':'+CITY_TILES.minRow+':'+CITY_TILES.surfaceType.map(r=>Array.from(r).join('')).join('');seedTheme=Math.floor(random(seedText)*4);}
    return seedText;
  }
  let choiceRevision,choiceCache=new Map();
  function occupiedArea(id){const s=buildingSize(id);return s.w*s.h*window.cityBuildingOccupiedFraction(id);}
  // The buildings a plot may take: they fit, suit its use and, where one is
  // drawn for the plot's street side, face it. buildingChoice picks one.
  function buildingShortlist(b,front){
    // Camera direction belongs to the artwork, never to the street frontage.
    const w=b.w||1,h=b.h||1,rotate=false;
    const target=[w,h];
    const fitting=buildingIds.filter(id=>{const s=buildingSize(id);return (!wholeBuildings[id]||wholeBuildings[id].front===front)&&s.w<=target[0]-.10&&s.h<=target[1]-.10;});
    const context=window.citySceneryContext();
    if(context.referenceDensity===undefined){
      // A fixed reference makes the visual density comparable within a city,
      // independent of the capacity calibration's uniform demand multiplier.
      const referenceArea=BUILDINGS.reduce((sum,lot)=>sum+Math.max(.01,...buildingIds.filter(id=>!wholeBuildings[id]).map(id=>{const s=buildingSize(id);return s.w<=(lot.w||1)-.1&&s.h<=(lot.h||1)-.1?occupiedArea(id):0;})),0);
      context.referenceDensity=context.totalActivity/(referenceArea||1);
    }
    const demand=window.cityPlotDemand(b),policy=window.citySceneryPolicy;
    const intensity=id=>context.referenceDensity?demand.activity/(occupiedArea(id)*context.referenceDensity):0;
    const wanted=id=>window.cityPlotPurpose(b,intensity(id)),family=id=>policy.family(id,native[id]);
    let eligible=fitting.filter(id=>policy.compatible(wanted(id),family(id)));
    let artworkFallback=false;
    if(!eligible.length){
      artworkFallback=true;
      // Small/narrow parcels may have no sprite in the preferred use. Prefer
      // another activity-compatible use before accepting an unclassified one.
      eligible=fitting.filter(id=>family(id)&&(intensity(id)<1.25||['residential-dense','commercial','civic'].includes(family(id))));
      if(!eligible.length)eligible=fitting.filter(id=>family(id));
      if(!eligible.length)eligible=fitting;
    }
    const best=Math.max(...eligible.map(occupiedArea));
    let all=eligible.filter(id=>occupiedArea(id)>=best*.78);
    const authored=all.filter(id=>wholeBuildings[id]);
    // A building drawn for this plot's street side is used whenever one is on
    // the shortlist; the older pictures, which all show a south front, stand
    // only where none fits. (A 55% draw kept them in the mix while few such
    // buildings existed: DECISIONS.md, 2026-11-24.)
    if(authored.length)all=authored;
    return {all,eligible,target,rotate,context,demand,policy,wanted,family,artworkFallback};
  }
  // Architectural order (DECISIONS.md, 2026-11-30): roofs lean by the city's
  // climate and by the place. A place's roof is the one most of its plots can
  // have (a roof of the climate counting half as much again); a plot is of the
  // place it serves most. Only buildings with a catalogued roof
  // (maps/city-building-roofs.js) can be preferred. Appearance only.
  let roofPlanCache;
  const plotKey=b=>[b.col,b.row,b.w||1,b.h||1].join(',');
  // One look to a block (owner, 2026-12-29: "how many building styles are
  // mixed together in one block"). From above a building's style is its
  // roof, and roofs come in four looks: clay tile, slate, flat (felt, gravel,
  // paving) and sheet (metal, corrugated, glass).
  const ROOF_LOOKS={'clay-tile':'tile',slate:'slate',felt:'flat',gravel:'flat',paving:'flat'};
  window.cityRoofLook=id=>{const roof=(window.cityBuildingRoofs||{})[id];return roof?ROOF_LOOKS[roof.split(' ')[0]]||'sheet':null;};
  // A plot's group: the plots that stand together between the same roads.
  // The ground outside the roads is one piece all round the map, and a long
  // block is several stretches of street to the eye, so a group grows, plot
  // by plot in map order, only while it stays within GROUP_SPAN tiles each
  // way: a plot joins the nearest earlier plot's group, two tiles off at
  // most, on its own ground.
  const GROUP_SPAN=20;
  function plotGroups(){
    const B=GRID_BOUNDS,ground=new Map(),open=(c,r)=>c>=B.minCol&&c<=B.maxCol&&r>=B.minRow&&r<=B.maxRow&&!ROAD_CELLS.has(c+','+r)&&surfaceTypeAt(c,r)!==SURFACE_WATER;
    let pieces=0;
    for(const b of BUILDINGS){
      if(ground.has(b.col+','+b.row))continue;
      const queue=[[b.col,b.row]];ground.set(b.col+','+b.row,++pieces);
      while(queue.length){const [x,y]=queue.pop();for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]){const k=(x+dx)+','+(y+dy);if(!ground.has(k)&&open(x+dx,y+dy)){ground.set(k,pieces);queue.push([x+dx,y+dy]);}}}
    }
    const groups=[],of={};
    for(const b of BUILDINGS.slice().sort((a,c)=>a.row-c.row||a.col-c.col)){
      const piece=ground.get(b.col+','+b.row),x0=b.col,x1=b.col+(b.w||1),y0=b.row,y1=b.row+(b.h||1);let best=null,gap=Infinity;
      for(const g of groups){
        if(g.piece!==piece||Math.max(g.x1,x1)-Math.min(g.x0,x0)>GROUP_SPAN||Math.max(g.y1,y1)-Math.min(g.y0,y0)>GROUP_SPAN)continue;
        for(const n of g.plots){const d=Math.max(n.col-x1,x0-n.col-(n.w||1),n.row-y1,y0-n.row-(n.h||1),0);if(d<=2&&d<gap){gap=d;best=g;}}
      }
      if(!best)groups.push(best={piece,x0,x1,y0,y1,plots:[]});
      best.plots.push(b);best.x0=Math.min(best.x0,x0);best.x1=Math.max(best.x1,x1);best.y0=Math.min(best.y0,y0);best.y1=Math.max(best.y1,y1);
      of[plotKey(b)]=groups.indexOf(best);
    }
    return of;
  }
  function plotPlace(b){
    const shares=window.cityPlotDemand(b).shares||{};let best=null;
    for(const id of Object.keys(shares).sort())if(shares[id]>0&&(best===null||shares[id]>shares[best]))best=id;
    return best;
  }
  function roofPlan(){
    const revision=window.citySceneryRevision(),valid=()=>roofPlanCache&&roofPlanCache.revision===revision&&roofPlanCache.buildings===BUILDINGS;
    if(valid())return roofPlanCache;
    // Asking for the street sides may plan the streets, whose access plan
    // places buildings and so comes back here: that inner answer stands.
    const fronts=window.cityBuildingFronts?window.cityBuildingFronts():{};
    if(valid())return roofPlanCache;
    const roofs=window.cityBuildingRoofs||{},climate=window.cityClimate(),lean=climate.roofs||[],avoid=climate.roofsAvoid||[],tally={};
    // A group's look is the one most of its plots can have, a look of the
    // climate counting half as much again, like a place's roof below.
    const groups=plotGroups(),looks={},leaning=new Set(lean.map(m=>ROOF_LOOKS[m]||'sheet'));
    for(const b of BUILDINGS){
      const all=buildingShortlist(b,fronts[plotKey(b)]).all,g=groups[plotKey(b)],l=looks[g]||(looks[g]={});
      for(const look of new Set(all.map(window.cityRoofLook).filter(Boolean)))l[look]=(l[look]||0)+1;
      const place=plotPlace(b);if(place===null)continue;
      const kinds=new Set(all.map(id=>roofs[id]).filter(Boolean));
      const t=tally[place]||(tally[place]={});
      for(const k of kinds)t[k]=(t[k]||0)+1;
    }
    const groupLooks={};
    for(const g of Object.keys(looks)){
      const weight=k=>looks[g][k]*(leaning.has(k)?1.5:1);
      groupLooks[g]=Object.keys(looks[g]).sort().reduce((best,k)=>best===null||weight(k)>weight(best)?k:best,null);
    }
    const places={};
    for(const place of Object.keys(tally)){
      const weight=k=>tally[place][k]*(lean.includes(k.split(' ')[0])?1.5:1);
      places[place]=Object.keys(tally[place]).sort().reduce((best,k)=>best===null||weight(k)>weight(best)?k:best,null);
    }
    roofPlanCache={revision,buildings:BUILDINGS,places,lean,avoid,fronts,groups,groupLooks};
    return roofPlanCache;
  }
  // The shortlist narrowed by roof: the climate's roofs where the plot has
  // one; failing that, without the roofs the region avoids (clay tile in the
  // north; red tile in the Midwest and Northeast; dark flat roofs and slate on
  // Californian shops and industry), where
  // anything else fits; then the place's roof among what is left. Never
  // empties the list.
  function roofAvoided(plan,roof,use){
    const list=Array.isArray(plan.avoid)?plan.avoid:plan.avoid[use]||[];
    return !!roof&&(list.includes(roof)||roof.split(' ').some(word=>list.includes(word)));
  }
  function roofOrder(b,all,family){
    const roofs=window.cityBuildingRoofs;if(!roofs||all.length<2)return all;
    const plan=roofPlan(),want=plan.places[plotPlace(b)];
    const leaning=plan.lean.length?all.filter(id=>roofs[id]&&plan.lean.includes(roofs[id].split(' ')[0])):[];
    let pool=leaning.length?leaning:all;
    if(!leaning.length){const kept=all.filter(id=>!roofAvoided(plan,roofs[id],family(id)));if(kept.length)pool=kept;}
    // Then the look of the plot's group, and the place's roof among those.
    const look=plan.groupLooks[plan.groups[plotKey(b)]],alike=look?pool.filter(id=>window.cityRoofLook(id)===look):[];
    if(alike.length)pool=alike;
    const placed=want?pool.filter(id=>roofs[id]===want):[];
    return placed.length?placed:pool;
  }
  // Variety along a street (review of the 2026-12-01 bake: four identical
  // houses in a row on 4004). The buildings already standing next to a plot:
  // on the plots beside it in its row or column, two tiles off at most, that
  // come before it on the map (row by row), so that the answer never depends
  // on which plot is asked first.
  function neighbourModels(b){
    const fronts=roofPlan().fronts,out=new Set(),x0=b.col,x1=b.col+(b.w||1),y0=b.row,y1=b.row+(b.h||1);
    for(const n of BUILDINGS){
      if(!(n.row<b.row||n.row===b.row&&n.col<b.col))continue;
      const u0=n.col,u1=n.col+(n.w||1),v0=n.row,v1=n.row+(n.h||1),gx=Math.max(u0-x1,x0-u1,0),gy=Math.max(v0-y1,y0-v1,0);
      if(gx<=2&&Math.min(y1,v1)>Math.max(y0,v0)||gy<=2&&Math.min(x1,u1)>Math.max(x0,u0))out.add(buildingChoice(n,fronts[plotKey(n)]).id);
    }
    return out;
  }
  // The main buildings of the plots up to two tiles away that come before
  // this one on the map (row by row, as for the variety rule): a plot keeps
  // its building's distance from them (cityBuildingsCrowd,
  // maps/city-lot-details.js).
  function earlierBuildings(b){
    const fronts=roofPlan().fronts,out=[];
    for(const n of BUILDINGS){
      if(!(n.row<b.row||n.row===b.row&&n.col<b.col))continue;
      const gx=Math.max(n.col-b.col-(b.w||1),b.col-n.col-(n.w||1)),gy=Math.max(n.row-b.row-(b.h||1),b.row-n.row-(n.h||1));
      if(gx>2||gy>2)continue;
      const front=fronts[plotKey(n)],c=buildingChoice(n,front);
      out.push(spotRect(c.id,buildingSpot(n,front,c.id,c.rotate)));
    }
    return out;
  }
  function buildingChoice(b,front){
    const revision=window.citySceneryRevision(),key=[b.col,b.row,b.w||1,b.h||1,front].join(',');
    if(choiceRevision!==revision){choiceCache.clear();choiceRevision=revision;}
    if(choiceCache.has(key))return choiceCache.get(key);
    const listed=buildingShortlist(b,front),{target,rotate,context,demand,policy,wanted,family,artworkFallback}=listed;
    let all=roofOrder(b,listed.all,family);
    // A building that would stand too close to an earlier neighbour's is
    // passed over. Where every building of the list would, the plot takes a
    // smaller one of its use: the biggest that keep the distance, and what
    // is within 78% of them, as the list itself is made (owner, 2026-12-29:
    // "some buildings are still too close").
    let crowded=[],smaller=false; // for checks: what the distance passed over
    if(window.cityBuildingsCrowd){
      const next=earlierBuildings(b),crowds=id=>{const r=spotRect(id,buildingSpot(b,front,id,rotate));return next.some(o=>window.cityBuildingsCrowd(r,o));};
      if(next.length&&all.some(crowds)){
        const apart=all.filter(id=>!crowds(id));
        if(apart.length){crowded=all.filter(crowds);all=apart;}
        else{
          const room=listed.eligible.filter(id=>!crowds(id));
          if(room.length){const best=Math.max(...room.map(occupiedArea)),kept=room.filter(id=>occupiedArea(id)>=best*.78),authored=kept.filter(id=>wholeBuildings[id]);crowded=all;smaller=true;all=roofOrder(b,authored.length?authored:kept,family);}
        }
      }
    }
    // Fixed physical size per sprite. Only complete buildings that already
    // fit the lot are candidates; neither roof dimensions nor corners change.
    const seed=citySeed(),theme=seedTheme;
    // A building its neighbour already shows is passed over while the list,
    // as the roof rule left it, holds another.
    const beside=all.length>1?neighbourModels(b):null,fresh=!!beside&&all.some(id=>!beside.has(id));
    const weights=all.map((id,i)=>{
      if(fresh&&beside.has(id))return 0;
      const s=buildingSize(id),fill=occupiedArea(id)/(target[0]*target[1]);
      const aspect=Math.abs(Math.log((s.w/s.h)/(target[0]/target[1])));
      return (.004+Math.pow(fill,3))*Math.exp(-aspect*1.4)*(i%4===theme?2.5:1);
    });
    let at=randomAfter(seed,':building:'+b.col+','+b.row)*weights.reduce((a,b)=>a+b,0),id=all[all.length-1];
    if(fresh)id=all.filter(v=>!beside.has(v)).pop();
    for(let i=0;i<all.length;i++){at-=weights[i];if(weights[i]&&at<=0){id=all[i];break;}}
    const actual=family(id)||'commercial',plotPurpose=policy.compatible(wanted(id),actual)?wanted(id):actual;
    const result={id,rotate,target,list:all,crowded,smaller,purpose:plotPurpose,theme:plotPurpose.startsWith('residential')?'residential':plotPurpose,demand,artworkFallback,referenceDensity:context.referenceDensity};
    choiceCache.set(key,result);return result;
  }
  window.cityBuildingTextureChoice=buildingChoice;
  // For checks: the plot's shortlist before the roof rule, and the roofs in force.
  // A choice also says which list it drew from and what the distance rule
  // passed over (`list`, `crowded`, `smaller`).
  window.cityBuildingShortlist=(b,front)=>buildingShortlist(b,front).all.slice();
  window.cityRoofPlan=()=>{const p=roofPlan();return {places:{...p.places},lean:p.lean.slice(),avoid:JSON.parse(JSON.stringify(p.avoid)),groups:{...p.groups},groupLooks:{...p.groupLooks}};};
  window.cityBuildingSpot=(b,front,id)=>spotRect(id,buildingSpot(b,front,id,false)); // where that model would stand on the plot
  window.cityBuildingFamily=id=>window.citySceneryPolicy.family(id,native[id])||null;
  window.cityPlotPlace=plotPlace;
  const buildingSizes=new Map();
  function buildingSize(id){
    if(buildingSizes.has(id))return buildingSizes.get(id);
    const e=native[id],max=Math.max(...e.footprint);
    const calibration=(window.cityBuildingCalibration||{})[id];
    if(calibration){const metres=calibration.physicalMetres,result={w:metres[0]/6,h:metres[1]/6};buildingSizes.set(id,result);return result;}
    const scale=.88*Math.min(e.footprint[0]/e.width,e.footprint[1]/e.height,max/Math.max(e.width,e.height));
    const result={w:e.width*scale,h:e.height*scale};buildingSizes.set(id,result);return result;
  }
  // Few public buildings and works have the room, so each that does has one.
  const CAR_PARK_SHARE={commercial:.7,civic:1,industrial:1};
  // A house's patio and a block of flats' forecourt, by region: brick or
  // concrete in the Midwest and Northeast, also tiles in California, a wood
  // deck in the north.
  const HOUSING_GROUND={
    temperate:{house:['grass-field','grass-field','brick-courtyard','concrete-courtyard','brick-courtyard'],flats:['concrete-courtyard','concrete-courtyard','brick-courtyard','grass-field']},
    mediterranean:{house:['grass-field','brick-courtyard','concrete-courtyard','tiled-courtyard','concrete-courtyard'],flats:['concrete-courtyard','tiled-courtyard','brick-courtyard','grass-field']},
    boreal:{house:['grass-field','wood-deck','wood-deck','concrete-courtyard','wood-deck'],flats:['concrete-courtyard','concrete-courtyard','grass-field']}};
  // By the building's own kind, which every caller agrees on (a plot's
  // purpose is worked out twice, with and without its outbuildings).
  const housingFlats=p=>policyFamily(p.id)==='residential-dense';
  const policyFamily=id=>window.citySceneryPolicy.family(id,native[id])||null;
  // The paved ground of a housing plot, or null where there is no room:
  // - flats: a forecourt, the building's width from its front wall to the
  //   plot's edge (maps/city-driveways.js carries it on to the pavement);
  // - a house: a patio against its back wall, or a side wall where the back
  //   has no room. It is about half the
  //   wall long, set at one end or in the middle, 2.7 to 4.2 m deep, and may
  //   lie on open ground behind the plot. At most 9 m long, however long the wall.
  // From the map and the building alone: the street furniture is planned with
  // this, and the drives are planned round the furniture, so it must not ask
  // where a drive is. A patio its house's drive would cross is dropped later,
  // when the plot is planned (cityBuildingLotPlan, `patioBlocked`).
  function housingGround(p){
    const L=p.lot,m=TILE*.04,M={x:p.cx-p.worldW/2,y:p.cy-p.worldH/2,w:p.worldW,h:p.worldH},front=p.front||0;
    if(housingFlats(p)){
      const a=front===0?{x:M.x,y:M.y+M.h,w:M.w,h:L.y+L.h-m-M.y-M.h}:front===180?{x:M.x,y:L.y+m,w:M.w,h:M.y-L.y-m}:
        front===90?{x:L.x+m,y:M.y,w:M.x-L.x-m,h:M.h}:{x:M.x+M.w,y:M.y,w:L.x+L.w-m-M.x-M.w,h:M.h};
      return a.w>0&&a.h>0?a:null;
    }
    const roll=k=>randomAfter(citySeed(),':patio:'+L.x+','+L.y+k),open=(c,r)=>[0,3,5].includes(surfaceTypeAt(c,r))&&!apronBlocked().has(c+','+r);
    // Sides as 0 south, 1 west, 2 north, 3 east (a front of 90 degrees is west).
    const frontSide=front/90;
    const room=s=>s===0?L.y+L.h-M.y-M.h:s===1?M.x-L.x:s===2?M.y-L.y:L.x+L.w-M.x-M.w;
    const back=(frontSide+2)%4,flanks=[(frontSide+1)%4,(frontSide+3)%4].sort((a,z)=>room(z)-room(a));
    for(const s of [back,...flanks]){
      const across=s%2===0,wall=across?M.w:M.h,length=Math.min(wall,TILE*1.5,Math.max(TILE*.6,wall*(.45+.25*roll(':length:'+s)))),place=roll(':place:'+s);
      const start=(across?M.x:M.y)+(place<.4?0:place<.8?wall-length:(wall-length)/2),inside=room(s)-m;
      // Open ground beyond the plot, along all of the patio.
      const edge=s===0?Math.round((L.y+L.h)/TILE):s===1?Math.round(L.x/TILE)-1:s===2?Math.round(L.y/TILE)-1:Math.round((L.x+L.w)/TILE);
      let beyond=true;for(let t=Math.floor(start/TILE+1e-6);t<=Math.floor((start+length)/TILE-1e-6);t++)if(!(across?open(t,edge):open(edge,t)))beyond=false;
      const depth=Math.min(TILE*(.45+.25*roll(':depth:'+s)),inside+(beyond?TILE*.9:0));
      if(depth<TILE*.35)continue;
      // It runs a little under the building's picture, whose roof overhangs its walls.
      const under=TILE*.2;
      return s===0?{x:start,y:M.y+M.h-under,w:length,h:depth+under}:s===2?{x:start,y:M.y-depth,w:length,h:depth+under}:
        s===1?{x:M.x-depth,y:start,w:depth+under,h:length}:{x:M.x+M.w-under,y:start,w:depth+under,h:length};
    }
    return null;
  }
  window.cityLotSurface=function(b,front){
    const p=window.cityBuildingPlacement(b,front),palettes={
      commercial:['concrete-courtyard','concrete-courtyard','tiled-courtyard','parking-surface'],
      civic:['stone-paving','plaza-paving','stone-paving','park-grass'],
      // (A works yard of bare earth read as a patch of texture on a lawn, not
      // as a yard; it is gravel now, in the same place in the list so that no
      // other plot's surface moves. Review of the 2026-12-01 bake.)
      industrial:['gravel','gravel','concrete-courtyard','gravel','parking-surface']};
    const climate=window.cityClimate?window.cityClimate().id:'temperate';
    if(climate==='mediterranean')palettes.industrial.push('sand');
    // Housing stands on its lawn (owner, 2026-12-01). What is paved is a
    // patio or deck behind a house, or the forecourt of a block of flats
    // (housingGround below); 'grass-field' is a plot with neither.
    if(p.theme==='residential'){
      const flats=housingFlats(p),kinds=HOUSING_GROUND[climate]||HOUSING_GROUND.temperate,list=flats?kinds.flats:kinds.house;
      const id=list[Math.floor(randomAfter(citySeed(),':lot-floor:'+b.col+','+b.row)*list.length)];
      return id!=='grass-field'&&housingGround(p)?id:'grass-field';
    }
    const choices=palettes[p.theme];const id=choices[Math.floor(randomAfter(citySeed(),':lot-floor:'+b.col+','+b.row)*choices.length)];
    // Shops, offices, public buildings and industry mostly have a car park
    // where one fits their plot (owner, 2026-11-30); the rest keep a yard
    // with its outbuildings. Housing has none.
    if(p.theme!=='residential')return window.cityParkingPlan(b,front)&&(id==='parking-surface'||randomAfter(citySeed(),':car-park:'+b.col+','+b.row)<CAR_PARK_SHARE[p.theme])?'parking-surface':id==='parking-surface'?'concrete-courtyard':id;
    return id;
  };
  let pavementTiles,pavementBuildings,pavementRevision,pavements;
  window.cityPavementPlan=function(){
    const revision=window.citySceneryRevision();
    if(pavementTiles===CITY_TILES&&pavementBuildings===BUILDINGS&&pavementRevision===revision)return pavements;
    pavementRevision=revision;
    pavementTiles=CITY_TILES;pavementBuildings=BUILDINGS;pavements={};
    const seen=new Set(),steps=[[0,-1],[1,0],[0,1],[-1,0]],key=(c,r)=>c+','+r;
    const access=window.cityBuildingAccessPlan?window.cityBuildingAccessPlan():{fronts:{}};
    const sites=BUILDINGS.map(b=>({...b,theme:window.cityBuildingPlacement(b,access.fronts[[b.col,b.row,b.w||1,b.h||1].join(',')]).theme}));
    for(let r=CITY_TILES.minRow;r<=CITY_TILES.maxRow;r++)for(let c=CITY_TILES.minCol;c<=CITY_TILES.maxCol;c++){
      const surfaceType=surfaceTypeAt(c,r);if(surfaceType!==SURFACE_FOOTPATH||seen.has(key(c,r)))continue;
      const cells=[[c,r]],scores={residential:0,commercial:0,civic:0,industrial:0};let roadEdges=0,waterEdges=0;seen.add(key(c,r));
      for(let i=0;i<cells.length;i++){
        const [x,y]=cells[i];
        for(const site of sites){const dx=Math.max(site.col-x-.5,0,x+.5-site.col-(site.w||1)),dy=Math.max(site.row-y-.5,0,y+.5-site.row-(site.h||1)),distance=Math.hypot(dx,dy);if(distance<=1.5)scores[site.theme]+=1/(1+distance*distance);}
        for(const [dx,dy]of steps){const x2=x+dx,y2=y+dy,k=key(x2,y2),type=surfaceTypeAt(x2,y2);roadEdges+=type===1;waterEdges+=type===2;
          if(!seen.has(k)&&type===surfaceType){seen.add(k);cells.push([x2,y2]);}}
      }
      const theme=Object.keys(scores).sort((a,b)=>scores[b]-scores[a])[0],context={surfaceType,area:cells.length,theme:scores[theme]>0?theme:null,roadEdges,waterEdges};
      const policy=window.cityPavedSurfacePolicy(context),id=policy.palette[Math.floor(randomAfter(citySeed(),':surface:'+surfaceType+':'+c+','+r)*policy.palette.length)];
      cells.forEach(t=>pavements[key(...t)]={id,component:key(c,r),theme:context.theme,role:policy.role,surfaceType});
    }
    return pavements;
  };
  window.cityPavementMaterialAt=(c,r)=>(window.cityPavementPlan()[c+','+r]||{}).id||'paving-field';
  window.cityOuterCornerMaterial=function(c){
    // Continue the neighbouring sidewalk into the wedge revealed by the
    // rounded outer kerb. Keep its world-space texture phase and soft tone.
    const candidates=[];
    for(const [dx,dy]of [[0,-1],[1,0],[0,1],[-1,0]]){
      const type=surfaceTypeAt(c.col+dx,c.row+dy);
      if(type===SURFACE_FOOTPATH)candidates.push({type,id:window.cityPavementMaterialAt(c.col+dx,c.row+dy),at:(c.col+dx)+','+(c.row+dy)});
    }
    // Outside a road's turn the wedge is grass (owner, 2026-12-01): the
    // grass strip of a pavement beside it, carried round the bend. It stays
    // paved only where both pavements are paved to the kerb.
    if(candidates.length){pavementMask();if(candidates.some(q=>footwayStrips.has(q.at)))return 'grass-field';}
    return candidates.length?candidates[0].id:'paving-field';
  };
  // The tone filter a ground material is drawn through, if any.
  window.cityPavingTone=id=>id==='parking-surface'||/asphalt|grass|dirt|gravel|sand|weed|empty/.test(id)?null:/wood|brick/.test(id)?'city-warm-paving':'city-soft-paving';
  window.cityHousingFlats=housingFlats;
  window.cityLotGroundArea=function(p,id){
    const L=p.lot,m=TILE*.04;
    // A car park is its whole plot, and so is a works yard: industry stands
    // on concrete, gravel or bare ground, not on a lawn (owner, 2026-12-01).
    if(id==='parking-surface'||p.theme==='industrial')return {x:L.x+m,y:L.y+m,w:L.w-2*m,h:L.h-2*m};
    // Housing: its patio or forecourt; nothing on a plot that is all lawn.
    if(p.theme==='residential')return /grass/.test(id)||p.patioBlocked?{x:p.cx,y:p.cy,w:0,h:0}:housingGround(p)||{x:p.cx,y:p.cy,w:0,h:0};
    // The apron is a different width on each side of each building. It ends
    // inside the plot against a pavement, road, water or another plot, and
    // runs on past the plot's own tiles where open ground lies beside it.
    const pad=side=>TILE*(.2+.3*randomAfter(citySeed(),':apron:'+L.x+','+L.y+':'+side));
    const open=(c,r)=>[0,3,5].includes(surfaceTypeAt(c,r))&&!apronBlocked().has(c+','+r);
    const span=(from,to)=>{const tiles=[];for(let t=Math.floor(from/TILE+1e-6);t<=Math.floor(to/TILE-1e-6);t++)tiles.push(t);return tiles;};
    const col0=Math.round(L.x/TILE),row0=Math.round(L.y/TILE),col1=Math.round((L.x+L.w)/TILE),row1=Math.round((L.y+L.h)/TILE);
    let x0=p.cx-p.worldW/2-pad('w'),x1=p.cx+p.worldW/2+pad('e'),y0=p.cy-p.worldH/2-pad('n'),y1=p.cy+p.worldH/2+pad('s');
    const rows=span(Math.max(L.y,y0),Math.min(L.y+L.h,y1));
    if(x0<L.x+m&&!rows.every(r=>open(col0-1,r)))x0=L.x+m;
    if(x1>L.x+L.w-m&&!rows.every(r=>open(col1,r)))x1=L.x+L.w-m;
    const cols=span(x0,x1);
    if(y0<L.y+m&&!cols.every(c=>open(c,row0-1)))y0=L.y+m;
    if(y1>L.y+L.h-m&&!cols.every(c=>open(c,row1)))y1=L.y+L.h-m;
    return {x:x0,y:y0,w:x1-x0,h:y1-y0};
  };
  // Map trees and street furniture stand on their tiles.
  let apronTiles,apronRevision,apronSet;
  function apronBlocked(){
    const revision=window.citySceneryRevision();
    if(apronTiles===CITY_TILES&&apronRevision===revision)return apronSet;
    apronTiles=CITY_TILES;apronRevision=revision;apronSet=new Set();
    (TREES||[]).forEach(t=>apronSet.add(t.col+','+t.row));
    window.cityStreetArtworkPlan().props.forEach(q=>apronSet.add(q.col+','+q.row));
    return apronSet;
  }
  // A display mask narrows ordinary footways inside the original map cells.
  // Distances to soft land round inner joins; roads stay untouched.
  let footwayTiles,footwayMask;
  // Where a pavement has a grass strip at the kerb (owner, 2026-11-30): the
  // North American street. A side of a block has one unless most of it is
  // shops, offices or public buildings, which are paved to the kerb; the
  // choice is made for the whole side, never for one building. Corners and
  // the pavement at a bus stop stay paved, for crossings, shelters and
  // waiting passengers. Beside a junction a tile stays paved only where
  // people cross: where the pavement straight across the road is a corner,
  // so a side road's pavement arrives there. The long side of a T-junction
  // keeps its strip opposite the side road's carriageway (owner,
  // 2026-12-14; until then all of it was paved, within a tile of the
  // junction). The strip takes STRIP_WALK[1] of the tile at the
  // kerb and the pavement starts STRIP_WALK[0] from the plot: 2.4 m of grass,
  // 2.4 m of pavement two slabs wide, 1.2 m to the plot.
  const STRIP_WALK=[.2,.4];
  let footwayRevision,footwayStrips=new Set();
  function grassStrips(){
    const out=new Set(),done=new Set();
    // A grid with no map behind it (a walkway fixture of the checks) has no plots to decide by.
    if(!CITY_TILES||!CITY_TILES.surfaceType)return out;
    const access=window.cityBuildingAccessPlan();
    const sites=BUILDINGS.map(b=>({...b,theme:window.cityBuildingPlacement(b,access.fronts[[b.col,b.row,b.w||1,b.h||1].join(',')]).theme}));
    const use=(c,r)=>{const score={};for(const site of sites){const dx=Math.max(site.col-c-.5,0,c+.5-site.col-(site.w||1)),dy=Math.max(site.row-r-.5,0,r+.5-site.row-(site.h||1)),d=Math.hypot(dx,dy);if(d<=1.5)score[site.theme]=(score[site.theme]||0)+1/(1+d*d);}
      return Object.keys(score).sort((a,b)=>score[b]-score[a])[0]||null;};
    // The one side a kerbside tile has its road on; none for a corner.
    const side=(c,r)=>{if(surfaceTypeAt(c,r)!==SURFACE_FOOTPATH)return null;const d=[[0,-1],[1,0],[0,1],[-1,0]].filter(q=>surfaceTypeAt(c+q[0],r+q[1])===SURFACE_ROAD);return d.length===1?d[0]:null;};
    const nodes=typeof GRID_NODES==='undefined'||!GRID_NODES?{}:GRID_NODES,stops=[],junctions=[];
    Object.keys(nodes).forEach(id=>(isStop(id)?stops:junctions).push(nodes[id]));
    const near=(list,x,y)=>list.some(q=>Math.abs(q[0]-x)<=1&&Math.abs(q[1]-y)<=1),road=(c,r)=>surfaceTypeAt(c,r)===SURFACE_ROAD;
    const crossing=(x,y,s)=>{let k=1;while(k<=8&&road(x+s[0]*k,y+s[1]*k))k++;const c=x+s[0]*k,r=y+s[1]*k;
      return surfaceTypeAt(c,r)===SURFACE_FOOTPATH&&[[0,-1],[1,0],[0,1],[-1,0]].filter(q=>road(c+q[0],r+q[1])).length>1;};
    for(let r=CITY_TILES.minRow;r<=CITY_TILES.maxRow;r++)for(let c=CITY_TILES.minCol;c<=CITY_TILES.maxCol;c++){
      const s=side(c,r);if(!s||done.has(c+','+r))continue;
      const along=[-s[1],s[0]],same=(x,y)=>{const q=side(x,y);return !!q&&q[0]===s[0]&&q[1]===s[1];},run=[[c,r]];
      for(const k of [1,-1])for(let i=1;same(c+along[0]*i*k,r+along[1]*i*k);i++)run.push([c+along[0]*i*k,r+along[1]*i*k]);
      let paved=0;
      for(const [x,y]of run){done.add(x+','+y);const u=use(x,y);if(u==='commercial'||u==='civic')paved++;}
      if(paved*2>run.length)continue;
      for(const [x,y]of run)if(!near(stops,x,y)&&!(near(junctions,x,y)&&crossing(x,y,s)))out.add(x+','+y);
    }
    return out;
  }
  window.cityGrassStrips=()=>{window.cityFootwayMask();return grassStrips();};
  // The same tiles for a planner, which needs no mask drawn (street trees, maps/city-climate.js).
  window.cityGrassStripTiles=grassStrips;
  // A block that is pavement all over read as a blank slab from above
  // (review of the 2026-12-01 bake: 2002, 2005, 4004). Its inside is laid out
  // as lawns with trees: every pavement tile with pavement all round it, in
  // rectangles at least two tiles each way, cut along their length into beds
  // of three to five tiles with a path across between them. The tiles round
  // the edge stay paved, so the block is still walked all round and across.
  // Drawing only: the map's footpath tiles are unchanged. In tiles.
  let bedTiles,beds;
  function plazaBeds(){
    if(bedTiles===CITY_TILES)return beds;
    bedTiles=CITY_TILES;beds=[];
    if(!CITY_TILES||!CITY_TILES.surfaceType)return beds;
    const foot=(c,r)=>surfaceTypeAt(c,r)===SURFACE_FOOTPATH,taken=new Set();
    const inner=(c,r)=>{for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++)if(!foot(c+dx,r+dy))return false;return !taken.has(c+','+r);};
    const edge=.2,path=.6;
    for(let r=CITY_TILES.minRow;r<=CITY_TILES.maxRow;r++)for(let c=CITY_TILES.minCol;c<=CITY_TILES.maxCol;c++){
      if(!inner(c,r))continue;
      let w=1,h=1;while(inner(c+w,r))w++;
      for(;;h++){let whole=true;for(let i=0;i<w;i++)if(!inner(c+i,r+h))whole=false;if(!whole)break;}
      for(let j=0;j<h;j++)for(let i=0;i<w;i++)taken.add((c+i)+','+(r+j));
      if(w<2||h<2)continue;
      const wide=w>=h,length=wide?w:h,count=Math.max(1,Math.round((length+1)/5)),tiles=length-(count-1);
      for(let i=0,at=0;i<count;i++){
        const size=Math.floor(tiles/count)+(i<tiles%count?1:0),from=at+(i?-(1-path)/2:edge),to=at+size+(i<count-1?(1-path)/2:-edge);at+=size+1;
        beds.push(wide?{x:c+from,y:r+edge,w:to-from,h:h-2*edge}:{x:c+edge,y:r+from,w:w-2*edge,h:to-from});
      }
    }
    return beds;
  }
  window.cityPlazaBeds=plazaBeds;
  function pavementMask(){
    const revision=window.citySceneryRevision();
    if(footwayTiles===CITY_TILES&&footwayRevision===revision)return footwayMask;
    footwayTiles=CITY_TILES;footwayRevision=revision;footwayStrips=new Set();
    // Straight edges and square corners (owner, 2026-11-30): a pavement is
    // its tiles less a margin along every side that meets ground, and less
    // the grass strip at the kerb where there is one. The margin is the same
    // everywhere, so an edge runs in one line along a side of a block, round
    // its corners and up every path, and steps only where the strip ends. The
    // sizes are whole pixels of the mask, which keeps the edges sharp.
    const strips=footwayStrips=grassStrips(),n=40,m=Math.round(STRIP_WALK[0]*n),v=Math.round(STRIP_WALK[1]*n);
    const x=GRID_BOUNDS.minCol,y=GRID_BOUNDS.minRow,w=GRID_BOUNDS.maxCol-x+1,h=GRID_BOUNDS.maxRow-y+1;
    const canvas=document.createElement('canvas');canvas.width=w*n;canvas.height=h*n;
    const ctx=canvas.getContext('2d'),ground=(c,r)=>[0,3,4,5].includes(surfaceTypeAt(c,r));
    ctx.fillStyle='white';
    for(let r=y;r<y+h;r++)for(let c=x;c<x+w;c++){
      if(surfaceTypeAt(c,r)!==SURFACE_FOOTPATH)continue;
      const X=(c-x)*n,Y=(r-y)*n,N=ground(c,r-1),E=ground(c+1,r),S=ground(c,r+1),W=ground(c-1,r);
      ctx.fillRect(X,Y,n,n);
      if(N)ctx.clearRect(X,Y,n,m);if(S)ctx.clearRect(X,Y+n-m,n,m);
      if(W)ctx.clearRect(X,Y,m,n);if(E)ctx.clearRect(X+n-m,Y,m,n);
      // Ground at a corner only: the margin turns the corner squarely.
      if(!N&&!W&&ground(c-1,r-1))ctx.clearRect(X,Y,m,m);if(!N&&!E&&ground(c+1,r-1))ctx.clearRect(X+n-m,Y,m,m);
      if(!S&&!W&&ground(c-1,r+1))ctx.clearRect(X,Y+n-m,m,m);if(!S&&!E&&ground(c+1,r+1))ctx.clearRect(X+n-m,Y+n-m,m,m);
      const road=(dx,dy)=>surfaceTypeAt(c+dx,r+dy)===SURFACE_ROAD,strip=(dx,dy)=>strips.has((c+dx)+','+(r+dy));
      if(strips.has(c+','+r)){
        if(road(0,-1))ctx.clearRect(X,Y,n,v);else if(road(0,1))ctx.clearRect(X,Y+n-v,n,v);
        else if(road(-1,0))ctx.clearRect(X,Y,v,n);else ctx.clearRect(X+n-v,Y,v,n);
        continue;
      }
      // A corner, with roads on two sides. Where the road only bends there
      // is nothing to cross to, so each side's strip carries on round it.
      // At a junction the corner is paved, and a strip ends in line with the
      // far edge of the pavement that crosses its end.
      const sx=road(-1,0)?-1:road(1,0)?1:0,sy=road(0,-1)?-1:road(0,1)?1:0;
      if(sx&&sy&&!road(-sx,0)&&!road(0,-sy)){
        let wx=1,wy=1;while(road(sx*(wx+1),0))wx++;while(road(0,sy*(wy+1)))wy++;
        const junction=road(sx*(wx+1),sy)||road(sx,sy*(wy+1)),along=strip(-sx,0),down=strip(0,-sy);
        const top=sy<0?Y:Y+n-v,left=sx<0?X:X+n-v;
        if(along)ctx.clearRect(junction?(sx<0?X+n-m:X):X,top,junction?m:n,v);
        if(down)ctx.clearRect(left,junction?(sy<0?Y+n-m:Y):Y,v,junction?m:n);
        continue;
      }
      // The outside of a bend: the road touches this tile at one corner only.
      for(const [dx,dy]of [[-1,-1],[1,-1],[-1,1],[1,1]])
        if(road(dx,dy)&&!road(dx,0)&&!road(0,dy)&&strip(dx,0)&&strip(0,dy))ctx.clearRect(dx<0?X:X+n-v,dy<0?Y:Y+n-v,v,v);
    }
    // The lawns inside a block that is pavement all over.
    plazaBeds().forEach(b=>ctx.clearRect(Math.round((b.x-x)*n),Math.round((b.y-y)*n),Math.round(b.w*n),Math.round(b.h*n)));
    // Where the pavement ends against the ground beside it, inside its own
    // tiles: the lines the grass grows over (drawPavementEdges). Each is
    // [x1,y1,x2,y2,nx,ny] in tiles, the normal pointing at the grass.
    const data=ctx.getImageData(0,0,w*n,h*n).data,W=w*n,H=h*n,edges=[];
    const paved=(px,py)=>data[(py*W+px)*4+3]>127,walk=(px,py)=>surfaceTypeAt(x+Math.floor(px/n),y+Math.floor(py/n))===SURFACE_FOOTPATH;
    for(let py=1;py<H;py++){let from=-1,dir=0;
      for(let px=0;px<=W;px++){
        const d=px<W&&walk(px,py)&&walk(px,py-1)?(paved(px,py-1)?1:0)-(paved(px,py)?1:0):0;
        if(d!==dir){if(dir)edges.push([x+from/n,y+py/n,x+px/n,y+py/n,0,dir]);from=px;dir=d;}
      }}
    for(let px=1;px<W;px++){let from=-1,dir=0;
      for(let py=0;py<=H;py++){
        const d=py<H&&walk(px,py)&&walk(px-1,py)?(paved(px-1,py)?1:0)-(paved(px,py)?1:0):0;
        if(d!==dir){if(dir)edges.push([x+px/n,y+from/n,x+px/n,y+py/n,dir,0]);from=py;dir=d;}
      }}
    // Which slabs are paved all over (a slab is a fifth of a tile): where
    // the pavement is a square (maps/city-wide-pavements.js).
    const per=n/5,slabs={col:x,row:y,cols:w*5,rows:h*5,solid:new Uint8Array(w*5*h*5)};
    for(let j=0;j<slabs.rows;j++)for(let i=0;i<slabs.cols;i++){let all=1;for(let py=j*per;all&&py<(j+1)*per;py+=per-1)for(let px=i*per;px<(i+1)*per;px+=per-1)if(!paved(px,py)){all=0;break;}slabs.solid[j*slabs.cols+i]=all;}
    footwayMask={href:canvas.toDataURL(),edges,slabs,x:x*TILE,y:y*TILE,w:w*TILE,h:h*TILE};return footwayMask;
  }
  // Where a pavement meets grass (owner, 2026-11-30: a realistic transition,
  // not a blur, and nothing smart: a pavement nobody has edged for a while).
  // A thin line of soil lies in the joint, and the grass grows over the slab
  // in tufts of uneven size, thicker in some stretches and missing in others.
  // Drives, frontages and yards are drawn later and cover it where they
  // cross. From the map's seed, so a map always grows the same.
  function drawPavementEdges(g,grassOverlay){
    const all=pavementMask().edges||[];if(!all.length)return;
    // Not across the mouth of a drive, a front walk, a plot's path or a paved
    // frontage: paving meets paving there, in a plain joint.
    const covers=[],cover=(x,y,w,h,grow)=>covers.push([(x-grow)/TILE,(y-grow)/TILE,(x+w+grow)/TILE,(y+h+grow)/TILE]),lane=(points,half)=>points.slice(1).forEach((q,i)=>{const a=points[i];cover(Math.min(a[0],q[0]),Math.min(a[1],q[1]),Math.abs(a[0]-q[0]),Math.abs(a[1]-q[1]),half);});
    if(window.citySiteDriveBodies)window.citySiteDriveBodies().forEach(a=>cover(a.x,a.y,a.w,a.h,TILE*.02));
    if(window.citySitePavingPlan)Object.values(window.citySitePavingPlan().sites).forEach(s=>{if(s.frontage)cover(s.frontage.x,s.frontage.y,s.frontage.w,s.frontage.h,TILE*.02);(s.joins||[]).forEach(a=>cover(a.x,a.y,a.w,a.h,TILE*.02));});
    const scene=window.cityScenePlan(),access=window.cityBuildingAccessPlan();
    Object.values(scene.lots||{}).forEach(lot=>(lot.links||[]).forEach(a=>cover(a.x,a.y,a.w,a.h,TILE*.02)));
    (access.paths||[]).forEach(p=>lane((window.cityEntranceRoute?window.cityEntranceRoute(p):p.points).map(v=>[v[0]*TILE,v[1]*TILE]),TILE*.19));
    BUILDINGS.forEach(b=>{const front=access.fronts[[b.col,b.row,b.w||1,b.h||1].join(',')];if(window.cityLotSurface(b,front)!=='parking-surface')return;const park=window.cityParkingPlan(b,front);if(park)lane(park.points,park.aisleWidth/2+TILE*.02);});
    const edges=[];
    for(const e of all){
      const flat=e[5]!==0,at=flat?e[1]:e[0];let parts=[[flat?e[0]:e[1],flat?e[2]:e[3]]];
      for(const c of covers){
        if(at<(flat?c[1]:c[0])||at>(flat?c[3]:c[2]))continue;const lo=flat?c[0]:c[1],hi=flat?c[2]:c[3];
        parts=parts.flatMap(([a,z])=>hi<=a||lo>=z?[[a,z]]:[[a,Math.min(z,lo)],[Math.max(a,hi),z]].filter(q=>q[1]-q[0]>.03));
      }
      for(const [a,z]of parts)edges.push(flat?[a,at,z,at,e[4],e[5]]:[at,a,at,z,e[4],e[5]]);
    }
    const seed=citySeed(),soil=[],tufts=[],f=v=>(v*TILE).toFixed(1);
    for(const [x1,y1,x2,y2,nx,ny]of edges){
      soil.push('M'+f(x1)+' '+f(y1)+'L'+f(x2)+' '+f(y2));
      const length=Math.hypot(x2-x1,y2-y1),ux=(x2-x1)/length,uy=(y2-y1)/length,key=':edge:'+x1.toFixed(2)+','+y1.toFixed(2)+','+nx+','+ny;
      for(let at=.03,i=0;at<length-.02;i++){
        const r=k=>randomAfter(seed,key+':'+i+':'+k),thick=randomAfter(seed,key+':stretch:'+Math.floor(at*2));
        at+=.04+r('gap')*(thick<.3?.5:thick<.75?.16:.07);if(at>=length-.02)break;
        // Rooted in the grass, reaching up to five centimetres of a tile over the slab.
        const size=.016+.03*r('size')*r('size'),cx=x1+ux*at+nx*(size*.35-.004),cy=y1+uy*at+ny*(size*.35-.004),turn=r('turn')*6.283,points=[];
        for(let k=0;k<6;k++){const a=turn+k*1.0472,q=size*(.55+.45*randomAfter(seed,key+':'+i+':'+k));points.push(f(cx+Math.cos(a)*q)+' '+f(cy+Math.sin(a)*q));}
        tufts.push('M'+points.join('L')+'Z');
      }
    }
    const line=svgNS('path');
    Object.entries({d:soil.join(''),fill:'none',stroke:'#241f15','stroke-opacity':'.34','stroke-width':TILE*.022,'stroke-linecap':'butt','pointer-events':'none','data-city-pavement-soil':''}).forEach(([k,v])=>line.setAttribute(k,v));
    g.appendChild(line);
    const grass=svgNS('path');
    Object.entries({d:tufts.join(''),fill:'url(#city-grass-field)',stroke:'none','pointer-events':'none','data-city-pavement-grass':tufts.length}).forEach(([k,v])=>grass.setAttribute(k,v));
    g.appendChild(grass);grassOverlay(g,grass,'grass-field');
  }
  window.cityFootwayMask=pavementMask;
  // Where a building of this model stands on plot b: against the plot's front.
  function buildingSpot(b,front,id,rotate){
    const size=buildingSize(id),worldW=(rotate?size.h:size.w)*TILE,worldH=(rotate?size.w:size.h)*TILE;
    const lot={x:b.col*TILE,y:b.row*TILE,w:(b.w||1)*TILE,h:(b.h||1)*TILE},margin=TILE*.10;
    let cx=lot.x+lot.w/2,cy=lot.y+lot.h/2;
    if(front===0||front===undefined)cy=lot.y+lot.h-margin-worldH/2;
    if(front===90)cx=lot.x+margin+worldW/2;
    if(front===180)cy=lot.y+margin+worldH/2;
    if(front===270)cx=lot.x+lot.w-margin-worldW/2;
    return {cx,cy,iw:size.w*TILE,ih:size.h*TILE,worldW,worldH,lot};
  }
  // As a rectangle with its height, for cityBuildingsCrowd.
  const spotRect=(id,s)=>({x:s.cx-s.worldW/2,y:s.cy-s.worldH/2,w:s.worldW,h:s.worldH,tall:window.cityBuildingTall(id,s.ih),house:window.citySingleHouse(id)});
  window.cityBuildingPlacement=function(b,front){
    const choice=buildingChoice(b,front);
    return {...choice,angle:0,front:front===undefined?0:front,...buildingSpot(b,front,choice.id,choice.rotate)};
  };
  window.cityBuildingEntrance=function(p){
    const whole=wholeBuildings[p.id];
    if(whole){
      if(p.front!==whole.front)return null;
      const a=whole.entrance,front=whole.front,normal=front===0?[0,1]:front===90?[-1,0]:front===180?[0,-1]:[1,0];
      return {integrated:true,front,normal,door:[p.cx+(a.u-.5)*p.iw,p.cy+(a.v-.5)*p.ih]};
    }
    const front=p.front||0,a=(entranceKit.anchors[p.id]||{})[front];
    if(!a)return null;
    const normal=front===0?[0,1]:front===90?[-1,0]:front===180?[0,-1]:[1,0];
    const door=[p.cx+(a.u-.5)*p.iw+normal[0]*TILE*.03,p.cy+(a.v-.5)*p.ih+normal[1]*TILE*.03];
    return {front,door,normal};
  };
  let parkingTiles,parkingBuildings,parkingRevision,parkingCache=new Map();
  const overlaps=(a,b)=>a.x<b.x+b.w-1e-5&&a.x+a.w>b.x+1e-5&&a.y<b.y+b.h-1e-5&&a.y+a.h>b.y+1e-5;
  window.cityParkingPlan=function(b,front){
    const revision=window.citySceneryRevision();
    if(parkingTiles!==CITY_TILES||parkingBuildings!==BUILDINGS||parkingRevision!==revision){parkingCache.clear();parkingTiles=CITY_TILES;parkingBuildings=BUILDINGS;parkingRevision=revision;}
    const key=[b.col,b.row,b.w||1,b.h||1,front].join(',');if(parkingCache.has(key))return parkingCache.get(key);
    const p=window.cityBuildingPlacement(b,front),L=p.lot,m=TILE*.1,W=TILE*2.6/6,D=TILE*5.2/6,A=TILE;
    const main={x:p.cx-p.worldW/2,y:p.cy-p.worldH/2,w:p.worldW,h:p.worldH};
    const entry=window.cityBuildingEntrance(p),d=entry?entry.door:[p.cx,p.cy],f=p.front;
    const door=f===0?{x:d[0]-A/2,y:d[1],w:A,h:Math.max(0,L.y+L.h-d[1])}:f===180?{x:d[0]-A/2,y:L.y,w:A,h:Math.max(0,d[1]-L.y)}:
      f===90?{x:L.x,y:d[1]-A/2,w:Math.max(0,d[0]-L.x),h:A}:{x:d[0],y:d[1]-A/2,w:Math.max(0,L.x+L.w-d[0]),h:A};
    const regions=[{x:L.x+m,y:L.y+m,w:L.w-2*m,h:main.y-L.y-2*m,side:0},
      {x:L.x+m,y:main.y+main.h+m,w:L.w-2*m,h:L.y+L.h-main.y-main.h-2*m,side:2},
      {x:L.x+m,y:L.y+m,w:main.x-L.x-2*m,h:L.h-2*m,side:3},
      {x:main.x+main.w+m,y:L.y+m,w:L.x+L.w-main.x-main.w-2*m,h:L.h-2*m,side:1}].sort((a,b)=>b.w*b.h-a.w*a.h);
    const other=BUILDINGS.filter(v=>v!==b).map(v=>({x:v.col*TILE,y:v.row*TILE,w:(v.w||1)*TILE,h:(v.h||1)*TILE}));
    for(const area of regions){
      const horizontal=area.side%2===0,major=horizontal?area.w:area.h,minor=horizontal?area.h:area.w;
      if(major<W*2||minor<D+A)continue;
      const count=Math.floor(major/W),start=(major-count*W)/2,bays=[];
      let aisle;
      for(let i=0;i<count;i++){
        let rect;
        if(horizontal){const y=area.side===0?area.y+area.h-D:area.y;rect={x:area.x+start+i*W,y,w:W,h:D};aisle={x:area.x,y:area.side===0?y-A:y+D,w:area.w,h:A};}
        else{const x=area.side===3?area.x+area.w-D:area.x;rect={x,y:area.y+start+i*W,w:D,h:W};aisle={x:area.side===3?x-A:x+D,y:area.y,w:A,h:area.h};}
        if(!overlaps(rect,door)&&!overlaps(rect,main))bays.push({...rect,angle:area.side===0?180:area.side===2?0:area.side===3?90:270});
      }
      if(bays.length<2)continue;
      // A 6 m access aisle must connect to a road without crossing a building,
      // water or a bay. Short crossings of the public sidewalk are driveways.
      const origin=[aisle.x+aisle.w/2,aisle.y+aisle.h/2],step=TILE/2,queue=[[0,0]],parent=new Map([['0,0',null]]);let end;
      function clear(x,y){
        const rect={x:x-A/2,y:y-A/2,w:A,h:A};
        if(x<L.x-2*TILE||x>L.x+L.w+2*TILE||y<L.y-2*TILE||y>L.y+L.h+2*TILE)return false;
        if([main,...other,...bays].some(a=>overlaps(rect,a)))return false;
        for(const dx of [-.48,0,.48])for(const dy of [-.48,0,.48]){const st=surfaceTypeAt(Math.floor(x/TILE+dx),Math.floor(y/TILE+dy));if(st===null||st===undefined||st===2)return false;}return true;
      }
      if(!clear(...origin))continue;
      for(let i=0;i<queue.length&&i<1800;i++){
        const [x,y]=queue[i],point=[origin[0]+x*step,origin[1]+y*step];
        if(ROAD_CELLS.has(Math.floor(point[0]/TILE)+','+Math.floor(point[1]/TILE))){end=[x,y];break;}
        for(const [dx,dy]of [[0,-1],[1,0],[0,1],[-1,0]]){const n=[x+dx,y+dy],id=n.join(',');if(!parent.has(id)&&clear(origin[0]+n[0]*step,origin[1]+n[1]*step)){parent.set(id,[x,y]);queue.push(n);}}
      }
      if(!end)continue;
      const points=[];let q=end;while(q){points.push([origin[0]+q[0]*step,origin[1]+q[1]*step]);q=parent.get(q.join(','));}points.reverse();
      const reserved=[aisle,...bays,...points.map(([x,y])=>({x:x-A/2,y:y-A/2,w:A,h:A}))];
      const result={bays,aisle,points,reserved,main,door,bayWidth:W,bayDepth:D,aisleWidth:A};parkingCache.set(key,result);return result;
    }
    parkingCache.set(key,null);return null;
  };
  // Where a car park's lane meets the street. The pavement is the street's
  // and carries on across the entrance, as it does across a drive: the
  // asphalt (lane) ends where the lane reaches the pavement's tiles, and from
  // there to the kerb (street) the entrance is the pavement's own paving.
  // kerb: where it meets the road, and which way out. A lane that reaches
  // the road over open ground, with no pavement, is asphalt all the way.
  function carParkEntrance(plan){
    const pts=plan.points,n=pts.length-1,cell=q=>[Math.floor(q[0]/TILE),Math.floor(q[1]/TILE)],foot=q=>surfaceTypeAt(...cell(q))===SURFACE_FOOTPATH;
    let j=n;while(j>0&&foot(pts[j-1]))j--;
    if(j===n||n<1)return {lane:pts,street:null,kerb:null};
    // The edge of b's tile that the step from a to b crosses.
    const edge=(a,b)=>{const c=cell(b),dx=Math.sign(b[0]-a[0]),dy=Math.sign(b[1]-a[1]);return dx?[(dx>0?c[0]:c[0]+1)*TILE,b[1]]:[b[0],(dy>0?c[1]:c[1]+1)*TILE];};
    const out=[Math.sign(pts[n][0]-pts[n-1][0]),Math.sign(pts[n][1]-pts[n-1][1])],K=edge(pts[n-1],pts[n]),S=j>0?edge(pts[j-1],pts[j]):pts[0],c=cell(pts[n-1]);
    return {lane:[...pts.slice(0,j),S],street:[S,...pts.slice(j,n),K],kerb:{at:K,out},paving:window.cityPavementMaterialAt(c[0],c[1])};
  }
  // For the drive crossings (maps/city-driveways.js): each car park's kerb.
  window.cityCarParkEntrances=function(){
    const access=window.cityBuildingAccessPlan(),list=[];
    BUILDINGS.forEach(b=>{
      const key=[b.col,b.row,b.w||1,b.h||1].join(','),front=access.fronts[key];if(window.cityLotSurface(b,front)!=='parking-surface')return;
      const plan=window.cityParkingPlan(b,front),e=carParkEntrance(plan);if(e.kerb)list.push({key,width:plan.aisleWidth,kerb:e.kerb,paving:e.paving});
    });
    return list;
  };
  function drawParkingLots(svg){
    const g=svgNS('g');g.setAttribute('class','city-parking-lots');
    const access=window.cityBuildingAccessPlan();
    BUILDINGS.forEach(b=>{
      const front=access.fronts[[b.col,b.row,b.w||1,b.h||1].join(',')];if(window.cityLotSurface(b,front)!=='parking-surface')return;
      const plan=window.cityParkingPlan(b,front),entrance=carParkEntrance(plan);
      const lane=(points,paint,name)=>{
        const drive=svgNS('path');drive.setAttribute('d',points.map((p,i)=>(i?'L':'M')+p.join(' ')).join(' '));drive.setAttribute('fill','none');drive.setAttribute('stroke',paint);
        drive.setAttribute('stroke-width',plan.aisleWidth);drive.setAttribute('stroke-linejoin','miter');drive.setAttribute('stroke-linecap','butt');drive.setAttribute(name,b.col+','+b.row);
        // Nothing of a plot is painted on the pavement (the drives' mask).
        if(svg.querySelector('#city-off-footway-mask'))drive.setAttribute('mask','url(#city-off-footway-mask)');
        g.appendChild(drive);
      };
      if(entrance.lane.length>1)lane(entrance.lane,'url(#city-asphalt-field)','data-city-car-park-lane');
      if(entrance.street&&window.cityPavingFill)lane(entrance.street,window.cityPavingFill(svg,entrance.paving),'data-city-car-park-apron');
      plan.bays.forEach(bay=>{const cx=bay.x+bay.w/2,cy=bay.y+bay.h/2,el=image(g,'parking-bay',cx-plan.bayWidth/2,cy-plan.bayDepth/2,plan.bayWidth,plan.bayDepth);el.setAttribute('transform','rotate('+bay.angle+' '+cx+' '+cy+')');el.setAttribute('data-city-parking-bay','2.6m x 5.2m');});
    });svg.appendChild(g);
  }
  let lotTiles,lotRevision,lotCache=new Map();
  window.cityBuildingLotPlan=function(b,front){
    const revision=window.citySceneryRevision();
    if(lotTiles!==CITY_TILES||lotRevision!==revision){lotCache.clear();lotTiles=CITY_TILES;lotRevision=revision;}
    const key=[b.col,b.row,b.w||1,b.h||1,front].join(',');if(lotCache.has(key))return lotCache.get(key);
    const p=window.cityBuildingPlacement(b,front),objects=[],taken=[{x:p.cx-p.worldW/2-TILE*.07,y:p.cy-p.worldH/2-TILE*.07,w:p.worldW+TILE*.14,h:p.worldH+TILE*.14}];
    const accessPath=window.cityBuildingAccessPlan().paths.find(a=>a.building===[b.col,b.row,b.w||1,b.h||1].join(','));
    if(accessPath)accessPath.points.slice(1).forEach((v,i)=>{const a=accessPath.points[i],pad=TILE*.28;taken.push({x:Math.min(a[0],v[0])*TILE-pad,y:Math.min(a[1],v[1])*TILE-pad,w:Math.abs(a[0]-v[0])*TILE+pad*2,h:Math.abs(a[1]-v[1])*TILE+pad*2});});
    // The drive and its pad stay clear, like the walkway.
    const driveKeeps=window.citySiteDriveReserved?window.citySiteDriveReserved(b):[];
    taken.push(...driveKeeps);
    // So does a house's patio, unless its own drive crosses it: then the
    // house has none.
    let patioBlocked=false;
    if(p.theme==='residential'){const patio=window.cityLotGroundArea(p,window.cityLotSurface(b,front));
      if(patio.w>0&&patio.h>0){if(!housingFlats(p)&&driveKeeps.some(a=>overlaps(a,patio)))patioBlocked=true;else taken.push(patio);}}
    // The plots up to two tiles away and the buildings on them: a further
    // building keeps its distance from both (cityBuildingsCrowd,
    // maps/city-lot-details.js).
    const fronts=window.cityBuildingAccessPlan().fronts,plots=[],near=[];
    for(const n of BUILDINGS){
      if(n===b)continue;
      const gx=Math.max(n.col-b.col-(b.w||1),b.col-n.col-(n.w||1)),gy=Math.max(n.row-b.row-(b.h||1),b.row-n.row-(n.h||1));
      if(gx>2||gy>2)continue;
      const q=window.cityBuildingPlacement(n,fronts[[n.col,n.row,n.w||1,n.h||1].join(',')]);
      plots.push(q.lot);
      near.push(spotRect(q.id,q));
    }
    let links=[];
    const connect=annexes=>(links=window.citySiteAnnexLinks?window.citySiteAnnexLinks(p,window.cityLotSurface(b,front),annexes):[]);
    // Whether every row of garages among these further buildings has a way out for its cars.
    const wayOut=annexes=>!window.citySiteAnnexLinks||window.citySiteAnnexLinks(p,window.cityLotSurface(b,front),annexes,true);
    objects.push(...window.cityLotFillerPlan(b,p,{reserved:taken,seed:':lot:'+key,random:suffix=>randomAfter(citySeed(),suffix),buildingIds,buildingSize,connect,wayOut,plots,near}));
    const occupiedBuildingTiles=(p.worldW*p.worldH*window.cityBuildingOccupiedFraction(p.id)+objects.filter(o=>native[o.id].category==='building').reduce((n,o)=>n+o.w*o.h*window.cityBuildingOccupiedFraction(o.id),0))/(TILE*TILE);
    const demandPerBuildingTile=p.demand.activity/occupiedBuildingTiles,relativeIntensity=p.referenceDensity?demandPerBuildingTile/p.referenceDensity:0;
    // Gardens, parking, sheds and lawns are excluded from occupied capacity.
    const purpose=p.theme==='residential'?(relativeIntensity>=1.25?'residential-dense':'residential'):p.purpose;
    const result={...p,purpose,objects,links,occupiedBuildingTiles,demandPerBuildingTile,relativeIntensity,patioBlocked};lotCache.set(key,result);return result;
  };
  const loaded = {}, bitmap = {};
  // The textures arrive in two parts. `core` is everything except the
  // building pictures (about 3 MB); `ready` is all of it (over 50 MB). A map
  // drawn from its baked pictures (maps/map-bake.js) never draws a building
  // picture, and neither does a live map with roof textures off, so there the
  // core is enough. The buildings are fetched the first time a map needs them
  // drawn live; until they have arrived that map shows no scenery (renderMap
  // in the game): there is no flat stand-in for the pictures any more.
  let ready = false, core = false, coreFailed = false, buildingsFailed = false, fetchBuildings = null, retryBuildings = null;
  function buildingsNeeded() {
    const baked=window.cityMapBake&&window.cityMapBake.applies?window.cityMapBake.applies():false;
    if(baked===undefined)return undefined;          // no level yet: nothing to decide
    return !baked&&!!PERF.roofTexture;
  }
  function usable(fetch) {
    if(ready)return true;
    if(!core||coreFailed)return false;
    // A building picture that failed to arrive costs only the maps that need
    // one: a baked map, or roof textures off, still has all it uses.
    const needed=buildingsNeeded();
    // After a failure, a retry skipped while the pictures were not needed
    // (roofs off, a baked map) is scheduled again once they are.
    if(needed&&fetch&&fetchBuildings){if(!buildingsFailed)fetchBuildings();else if(retryBuildings)retryBuildings();}
    return needed===false;
  }
  const texturesEnabled=()=>usable(true);
  window.cityTexturesEnabled=texturesEnabled;
  window.cityTexturesStatus = { tilePixels: 128, failed: [],
    // Usable for the map on screen. Reading it starts no download.
    get ready(){return usable(false);},
    get core(){return core;},
    // The core will not arrive: it failed, or the switch below.
    get unavailable(){return legacy||coreFailed;},
    // Switched off for the session: not even a bake is shown (maps/map-bake.js).
    get off(){return legacy;},
    get complete(){return ready;} };
  // No pictures at all (?textures=legacy): for tools that only run the game
  // (tools/traffic-snapshot-harness.cjs). The map then shows no scenery.
  const legacy=new URLSearchParams(location.search).get('textures') === 'legacy';
  if (legacy) return;

  function image(svg, id, x, y, w, h, rotation) {
    const el = svgNS('image');
    el.setAttribute('href', assetPath(id));
    el.setAttribute('x', x); el.setAttribute('y', y);
    el.setAttribute('width', w); el.setAttribute('height', h);
    el.setAttribute('preserveAspectRatio', 'none');
    el.setAttribute('class', 'city-texture-image');
    el.setAttribute('pointer-events', 'none');
    if(window.cityBuildingViews[id]){
      el.setAttribute('data-city-building-view','near-overhead-south');
      el.setAttribute('data-city-visible-facade','lower');
      el.setAttribute('data-city-facade-baseline',window.cityBuildingViews[id].facade.baseline);
    }
    if (rotation) el.setAttribute('transform', 'rotate(90 ' + (x+w/2) + ' ' + (y+h/2) + ')');
    svg.appendChild(el);
    return el;
  }

  function bitmapImage(svg, href, x, y, w, h) {
    const el=image(svg,'',x,y,w,h);
    el.setAttribute('href',href);
    return el;
  }

  function prepareBitmaps() { bitmap.paint=assetPath('paint-stop'); }

  function paintLine(parent,line,dashed,texture) {
    const x=Number(line.getAttribute('x1')),y=Number(line.getAttribute('y1'));
    const dx=Number(line.getAttribute('x2'))-x,dy=Number(line.getAttribute('y2'))-y;
    const length=Math.hypot(dx,dy),width=Number(line.getAttribute('stroke-width'));
    const g=svgNS('g');g.setAttribute('transform','translate('+x+' '+y+') rotate('+(Math.atan2(dy,dx)*180/Math.PI)+')');
    g.setAttribute('opacity',line.getAttribute('stroke-opacity')||'1');
    const step=dashed?7:length;
    for(let at=0;at<length;at+=step)bitmapImage(g,texture||bitmap.paint,at,-width/2,Math.min(dashed?4:length,length-at),width);
    parent.insertBefore(g,line);line.remove();
  }

  // Animate the existing wave pixels themselves. One lossless material is
  // shared by every water tile; shores and the static fallback never move.
  // The animated plane is painted in its own SVG under the map, on its own
  // compositing layer, so each animation frame re-rasterizes only the water
  // instead of the whole textured map around it (Android test phone: ~10x
  // frame rate). While it runs, the water shape is masked out of what the
  // map paints below the static water, so shores, bridges and everything
  // else stay above it in the map exactly as before.
  const waterMotion=(function(){
    const states=new Map(),reduced=window.matchMedia?window.matchMedia('(prefers-reduced-motion: reduce)'):null;
    const url=base+'native/water-motion.webp?v=water-band-flat-20261102a';
    let enabled=true,ready=false,failed=false;
    const material=new Image();material.src=url;
    // Reduced motion hides the plane in CSS, so it restores the static water
    // in CSS too (no reliance on media-query change events).
    const css=document.createElement('style');
    css.textContent='[data-city-water-hole]{mask:url(#city-water-hole)}[data-city-water-replaced]{visibility:hidden}@media(prefers-reduced-motion:reduce){[data-city-water-hole]{mask:none}[data-city-water-replaced]{visibility:visible}}';
    document.head.appendChild(css);
    function underlay(svg){
      const prev=svg.previousElementSibling;if(prev&&prev.hasAttribute('data-city-water-layer'))return prev;
      // Absolute with auto offsets sits at the map's own top-left; only its
      // size and camera need mirroring.
      const layer=svgNS('svg');layer.setAttribute('data-city-water-layer','');layer.setAttribute('aria-hidden','true');
      layer.style.cssText='position:absolute;display:block;z-index:-1;pointer-events:none;will-change:transform';
      svg.parentNode.style.isolation='isolate';svg.parentNode.insertBefore(layer,svg);
      const mirror=()=>{for(const k of['viewBox','preserveAspectRatio']){const v=svg.getAttribute(k);if(v===null)layer.removeAttribute(k);else layer.setAttribute(k,v);}
        const r=svg.getBoundingClientRect();layer.style.width=r.width+'px';layer.style.height=r.height+'px';};
      new MutationObserver(mirror).observe(svg,{attributes:true,attributeFilter:['viewBox','preserveAspectRatio']});
      if(window.ResizeObserver)new ResizeObserver(mirror).observe(svg);
      mirror();return layer;
    }
    function sync(state){
      const run=enabled&&ready&&!document.hidden&&state.group.isConnected&&state.path.isConnected;
      state.running=run;state.group.setAttribute('display',run?'inline':'none');
      state.path.toggleAttribute('data-city-water-replaced',run);
      state.below.forEach(n=>n.toggleAttribute('data-city-water-hole',run));
    }
    function detach(svg){const s=states.get(svg);if(!s)return;s.running=false;s.path.removeAttribute('data-city-water-replaced');s.below.forEach(n=>n.removeAttribute('data-city-water-hole'));s.group.remove();s.clip.remove();s.hole.remove();states.delete(svg);}
    function attach(svg,defs,parent,path){
      if(!path)return;const original=defs.querySelector('#city-water-field');if(!original)return;
      const clip=svgNS('clipPath');clip.setAttribute('id','city-water-motion-clip');clip.setAttribute('clipPathUnits','userSpaceOnUse');clip.appendChild(path.cloneNode(false));defs.appendChild(clip);
      const group=svgNS('g');group.setAttribute('data-city-water-motion','');group.setAttribute('pointer-events','none');group.setAttribute('clip-path','url(#city-water-motion-clip)');
      const bounds=path.getBBox(),surface=svgNS('foreignObject');surface.setAttribute('id','city-water-motion');surface.setAttribute('data-city-water-surface','relit-original-waves');surface.setAttribute('data-water-shape',path.getAttribute('d'));
      const plane=document.createElementNS('http://www.w3.org/1999/xhtml','div');plane.style.width='100%';plane.style.height='100%';plane.style.backgroundImage='url("'+url+'")';plane.style.backgroundSize=original.getAttribute('width')+'px '+original.getAttribute('height')+'px';surface.appendChild(plane);group.appendChild(surface);underlay(svg).appendChild(group);
      // Everything the map paints before the static water (backdrop, full-map
      // grass) gets the water shape cut out while the animation runs. Already
      // masked fields only cover other cells.
      const hole=svgNS('mask');hole.setAttribute('id','city-water-hole');hole.setAttribute('maskUnits','userSpaceOnUse');
      for(const[k,v]of Object.entries({x:-1e5,y:-1e5,width:2e5,height:2e5}))hole.setAttribute(k,v);
      const keep=svgNS('rect');for(const[k,v]of Object.entries({x:-1e5,y:-1e5,width:2e5,height:2e5,fill:'white'}))keep.setAttribute(k,v);
      const cut=path.cloneNode(false);cut.setAttribute('fill','black');hole.append(keep,cut);defs.appendChild(hole);
      const before=(list,stop)=>{const out=[];for(const n of list){if(n===stop)break;out.push(n);}return out;};
      const below=before(svg.children,parent).concat(before(parent.children,path)).filter(n=>n.tagName!=='defs'&&!n.hasAttribute('mask'));
      const state={group,clip,hole,below,path,surface,plane,bounds,running:false};states.set(svg,state);fit(state);sync(state);requestAnimationFrame(()=>{if(states.get(svg)===state)sync(state);});
    }
    function syncAll(){states.forEach((s,svg)=>{if(!svg.isConnected||!s.path.isConnected)detach(svg);else sync(s);});}
    // Every animation frame repaints the whole plane, so it covers only the
    // water in view plus a tile of margin, not all the water on the map (the
    // detail view draws the map at its full extent): map 5003 at 1920x1080,
    // water raster ~400-460 -> ~150-210 ms/s. Its texture stays aligned to the
    // world; only sub-pixel resampling differs (a few colour levels).
    function fit(state){
      const b=state.bounds,cam=(window.mapViewBox&&window.mapViewBox()||'').split(/\s+/).map(Number);
      let m=34;try{if(Number(TILE)>0)m=Number(TILE);}catch(_){}
      const view=cam.length===4&&cam.every(Number.isFinite);
      const x0=view?Math.max(b.x,cam[0]-m):b.x,y0=view?Math.max(b.y,cam[1]-m):b.y;
      const x1=view?Math.min(b.x+b.width,cam[0]+cam[2]+m):b.x+b.width,y1=view?Math.min(b.y+b.height,cam[1]+cam[3]+m):b.y+b.height;
      for(const[k,v]of Object.entries({x:x0,y:y0,width:Math.max(0,x1-x0),height:Math.max(0,y1-y0)}))state.surface.setAttribute(k,v);
      state.plane.style.backgroundPosition=(-x0)+'px '+(-y0)+'px';
    }
    window.addEventListener('mapcamerachange',()=>states.forEach(fit));
    document.addEventListener('visibilitychange',syncAll);
    material.decode().then(()=>{ready=true;syncAll();}).catch(()=>{failed=true;syncAll();});
    return {attach,detach,setEnabled(v){enabled=!!v;syncAll();},inspect(){return {enabled,ready,failed,reducedMotion:!!reduced?.matches,active:[...states.values()].filter(s=>s.running&&!reduced?.matches).length,layers:states.size,renderer:'animated-material',width:material.naturalWidth,height:material.naturalHeight};}};
  })();
  window.cityWaterAnimation=waterMotion;

  window.addEventListener('load', function () {
    const style = document.createElement('style');
    // The old bitmap art was pixelated; these 128px tiles use linear filtering.
    style.textContent = 'svg#map image.city-texture-image{image-rendering:auto}@media(prefers-reduced-motion:reduce){[data-city-water-motion]{display:none!important}}';
    document.head.appendChild(style);
    drawGroundLayer = function (svg) {
      waterMotion.detach(svg);
      if (!texturesEnabled()) return;
      const scene=window.cityScenePlan();
      const defs = svgNS('defs');
      const pavingFilter=svgNS('filter');pavingFilter.setAttribute('id','city-soft-paving');pavingFilter.setAttribute('color-interpolation-filters','sRGB');
      const tone=svgNS('feColorMatrix');tone.setAttribute('type','matrix');
      const climate=window.cityClimate&&window.cityClimate();
      // Pavements and paved yards take the region's tone (maps/city-climate.js).
      // Wood and brick keep their own colour, a little lifted: the paving
      // tone greys what it is laid on.
      const warm=svgNS('filter'),lift=svgNS('feColorMatrix');warm.setAttribute('id','city-warm-paving');warm.setAttribute('color-interpolation-filters','sRGB');
      lift.setAttribute('type','matrix');lift.setAttribute('values','1.16 0 0 0 .03  0 1.16 0 0 .025  0 0 1.16 0 .02  0 0 0 1 0');warm.appendChild(lift);defs.appendChild(warm);
      tone.setAttribute('values',climate&&climate.paving||'.45 .15 .15 0 .055  .15 .45 .15 0 .045  .15 .15 .45 0 .030  0 0 0 1 0');pavingFilter.appendChild(tone);defs.appendChild(pavingFilter);
      const patternIds=[...new Set(surfaces.concat(roadBorders,Object.keys(fields),Object.keys(surfaceAliases),'grass-field'))];
      function pattern(id,layout){
        const p=svgNS('pattern');
        Object.entries({id:'city-'+id,patternUnits:'userSpaceOnUse',patternContentUnits:'userSpaceOnUse',x:0,y:0,width:layout.widthTiles*TILE,height:layout.heightTiles*TILE}).forEach(([k,v])=>p.setAttribute(k,v));
        image(p,layout.asset,0,0,layout.widthTiles*TILE,layout.heightTiles*TILE);defs.appendChild(p);
      }
      patternIds.forEach(id=>pattern(id,window.citySurfaceLayout(id)));
      if(climate)pattern('climate-understory',window.citySurfaceLayout(climate.understory));
      // Blend two continuous world-space layers; never pack one field into a
      // differently sized pattern or restart it at each map cell / building lot.
      function grassOverlay(parent,node,id){
        if(id!=='grass-field'||!climate)return;
        const overlay=node.cloneNode(false);overlay.setAttribute('fill','url(#city-climate-understory)');overlay.setAttribute('opacity',climate.blend);parent.appendChild(overlay);
      }
      bushOutlines(defs);
      svg.appendChild(defs);
      const buckets = {};
      for (let row=GRID_BOUNDS.minRow;row<=GRID_BOUNDS.maxRow;row++) {
        for (let col=GRID_BOUNDS.minCol;col<=GRID_BOUNDS.maxCol;col++) {
          const st=surfaceTypeAt(col,row);
          const road=ROAD_CELLS.has(col+','+row);
          const id=road ? 'road-border-'+(window.cityStreetArtworkPlan?window.cityStreetArtworkPlan().roadMasks[col+','+row]:0) :
            st===SURFACE_WATER ? 'water-field' : st===SURFACE_FOOTPATH ? window.cityPavementMaterialAt(col,row) : 'grass-field';
          if(road)(buckets['asphalt-field']||(buckets['asphalt-field']=[])).push(cellCorners(col,row));
          (buckets[id] || (buckets[id]=[])).push(cellCorners(col,row));
        }
      }
      const g=svgNS('g'); g.setAttribute('class','city-texture-ground');
      g.setAttribute('pointer-events','none');
      const fm=pavementMask(),footMask=svgNS('mask');
      Object.entries({id:'city-footway-mask',maskUnits:'userSpaceOnUse',x:fm.x,y:fm.y,width:fm.w,height:fm.h}).forEach(([k,v])=>footMask.setAttribute(k,v));
      const maskImage=svgNS('image');Object.entries({href:fm.href,x:fm.x,y:fm.y,width:fm.w,height:fm.h}).forEach(([k,v])=>maskImage.setAttribute(k,v));footMask.appendChild(maskImage);defs.appendChild(footMask);
      const grass=svgNS('rect');Object.entries({x:fm.x,y:fm.y,width:fm.w,height:fm.h,fill:'url(#city-grass-field)'}).forEach(([k,v])=>grass.setAttribute(k,v));g.appendChild(grass);grassOverlay(g,grass,'grass-field');
      const layout=window.cityStreetArtworkPlan();
      const rounded=layout.corners.filter(c=>c.rounded);
      const outer=layout.outerCorners;
      const borderMask=svgNS('mask');borderMask.setAttribute('id','city-round-border-mask');borderMask.setAttribute('maskUnits','userSpaceOnUse');
      const bounds={x:GRID_BOUNDS.minCol*TILE,y:GRID_BOUNDS.minRow*TILE,w:(GRID_BOUNDS.maxCol-GRID_BOUNDS.minCol+1)*TILE,h:(GRID_BOUNDS.maxRow-GRID_BOUNDS.minRow+1)*TILE};
      for(const [k,v]of Object.entries({x:bounds.x,y:bounds.y,width:bounds.w,height:bounds.h}))borderMask.setAttribute(k,v);
      const keep=svgNS('rect');keep.setAttribute('x',bounds.x);keep.setAttribute('y',bounds.y);keep.setAttribute('width',bounds.w);keep.setAttribute('height',bounds.h);keep.setAttribute('fill','white');borderMask.appendChild(keep);
      rounded.forEach(c=>{
        const clear=svgNS('rect');clear.setAttribute('x',c.vertexX-TILE*48/128);clear.setAttribute('y',c.vertexY-TILE*48/128);
        clear.setAttribute('width',TILE*69/128);clear.setAttribute('height',TILE*69/128);clear.setAttribute('fill','black');
        clear.setAttribute('transform','rotate('+c.angle+' '+c.vertexX+' '+c.vertexY+')');borderMask.appendChild(clear);
      });defs.appendChild(borderMask);
      outer.forEach(c=>{
        const clear=svgNS('rect');clear.setAttribute('x',c.vertexX);clear.setAttribute('y',c.vertexY);
        clear.setAttribute('width',TILE*c.radius);clear.setAttribute('height',TILE*c.radius);clear.setAttribute('fill','black');
        clear.setAttribute('transform','rotate('+c.angle+' '+c.vertexX+' '+c.vertexY+')');borderMask.appendChild(clear);
      });
      const asphaltMask=svgNS('mask');asphaltMask.setAttribute('id','city-outer-asphalt-mask');asphaltMask.setAttribute('maskUnits','userSpaceOnUse');
      Object.entries({x:bounds.x,y:bounds.y,width:bounds.w,height:bounds.h}).forEach(([k,v])=>asphaltMask.setAttribute(k,v));
      asphaltMask.appendChild(keep.cloneNode(true));
      outer.forEach(c=>{
        const hole=image(asphaltMask,c.radius===1?'road-outer-cut':'road-outer-small-cut',c.vertexX-TILE,c.vertexY-TILE,2*TILE,2*TILE);
        hole.setAttribute('transform','rotate('+c.angle+' '+c.vertexX+' '+c.vertexY+')');hole.setAttribute('style','filter:brightness(0)');
      });defs.appendChild(asphaltMask);
      // The rounded kerb reveals a sidewalk wedge inside this road tile.
      outer.forEach(c=>{
        const land=svgNS('rect');land.setAttribute('x',c.col*TILE);land.setAttribute('y',c.row*TILE);
        const material=window.cityOuterCornerMaterial(c);
        land.setAttribute('width',TILE);land.setAttribute('height',TILE);land.setAttribute('fill','url(#city-'+material+')');
        if(material!=='grass-field')land.setAttribute('filter','url(#city-soft-paving)');land.setAttribute('data-city-outer-corner-paving',c.col+','+c.row+','+c.angle);
        land.setAttribute('data-city-paving-material',material);g.appendChild(land);
        if(material==='grass-field'&&climate){const blend=land.cloneNode(false);blend.removeAttribute('data-city-outer-corner-paving');blend.removeAttribute('data-city-paving-material');blend.setAttribute('fill','url(#city-climate-understory)');blend.setAttribute('opacity',climate.blend);g.appendChild(blend);}
      });
      let waterPath=null;
      Object.keys(buckets).sort((a,b)=>a==='asphalt-field'?-1:b==='asphalt-field'?1:0).forEach(function(id) {
        const p=svgNS('path'); p.setAttribute('d',cellPathD(buckets[id]));
        p.setAttribute('fill','url(#city-'+id+')'); p.setAttribute('stroke','none');
        if(id==='water-field')waterPath=p;
        if(id.startsWith('road-border-'))p.setAttribute('mask','url(#city-round-border-mask)');
        if(id==='asphalt-field')p.setAttribute('mask','url(#city-outer-asphalt-mask)');
        if(!id.startsWith('road-border-')&&id!=='asphalt-field'&&id!=='water-field'&&id!=='grass-field'){
          p.setAttribute('mask','url(#city-footway-mask)');p.setAttribute('filter','url(#city-soft-paving)');p.setAttribute('data-city-footway','narrowed');
        }
        g.appendChild(p);grassOverlay(g,p,id);
        // The asphalt's soft tone lies under the kerbs (maps/city-ground-wear.js).
        if(id==='asphalt-field'&&window.drawCityRoadTone)window.drawCityRoadTone(g);
        // The region's water colour: a flat wash above the water, in the map
        // itself, so it tints the static water and the animated plane under
        // the map alike and no animation frame paints it. A baked map
        // draws the same wash live (maps/map-bake.js); its pictures are
        // transparent over water.
        if(id==='water-field'&&climate&&climate.water){
          const wash=p.cloneNode(false);wash.setAttribute('fill',climate.water[0]);wash.setAttribute('fill-opacity',climate.water[1]);
          wash.setAttribute('data-city-water-tint',climate.id);wash.setAttribute('pointer-events','none');g.appendChild(wash);
        }
      });
      // Patches, cracks, covers and the odd slab (maps/city-ground-wear.js).
      if(window.drawCityRoadWear)window.drawCityRoadWear(g);
      if(window.drawCityPavementWear)window.drawCityPavementWear(g);
      drawPavementEdges(g,grassOverlay);
      svg.appendChild(g);
      waterMotion.attach(svg,defs,g,waterPath);
      rounded.forEach((c,i)=>{
        const mask=svgNS('mask');mask.setAttribute('id','city-round-cut-'+i);mask.setAttribute('maskUnits','userSpaceOnUse');mask.setAttribute('style','mask-type:alpha');
        mask.setAttribute('x',c.vertexX-TILE);mask.setAttribute('y',c.vertexY-TILE);mask.setAttribute('width',2*TILE);mask.setAttribute('height',2*TILE);
        const cut=image(mask,'road-round-cut',c.vertexX-TILE,c.vertexY-TILE,2*TILE,2*TILE);cut.setAttribute('transform','rotate('+c.angle+' '+c.vertexX+' '+c.vertexY+')');defs.appendChild(mask);
        const fill=svgNS('rect');fill.setAttribute('x',c.vertexX-TILE);fill.setAttribute('y',c.vertexY-TILE);fill.setAttribute('width',2*TILE);fill.setAttribute('height',2*TILE);
        fill.setAttribute('fill','url(#city-asphalt-field)');fill.setAttribute('mask','url(#city-round-cut-'+i+')');g.appendChild(fill);
      });
      // Shore decoration stays inside the original water footprint. Existing
      // land classification chooses stone canal walls or natural banks.
      const banks=svgNS('g');banks.setAttribute('class','city-water-banks');banks.setAttribute('pointer-events','none');
      const directions=[[0,-1,0],[1,0,90],[0,1,180],[-1,0,270]];
      function bankKind(st){return [SURFACE_ROAD,SURFACE_BUILDING,SURFACE_FOOTPATH].includes(st)?'canal':'natural';}
      function water(c,r){return surfaceTypeAt(c,r)===SURFACE_WATER;}
      function diagonalAt(c,r){let mask=0;directions.forEach(([dx,dy],i)=>{const st=surfaceTypeAt(c+dx,r+dy);if(st!==null&&st!==undefined&&st!==SURFACE_WATER)mask|=1<<i;});return [3,6,9,12].includes(mask);}
      for(let row=GRID_BOUNDS.minRow;row<=GRID_BOUNDS.maxRow;row++)for(let col=GRID_BOUNDS.minCol;col<=GRID_BOUNDS.maxCol;col++){
        if(!water(col,row))continue;
        const x=col*TILE,y=row*TILE,cx=x+TILE/2,cy=y+TILE/2;
        let exposed=0,hardEdges=0;
        directions.forEach(([dx,dy,angle],i)=>{
          const st=surfaceTypeAt(col+dx,row+dy);if(st===null||st===undefined||st===SURFACE_WATER)return;
          exposed|=1<<i;if(bankKind(st)==='canal')hardEdges|=1<<i;
        });
        if(exposed){
          const kind=hardEdges===exposed?'canal':'natural';
          if([3,6,9,12].includes(exposed)){
            const eps=TILE*.01,id='city-shore-land-'+col+'-'+row,mask=svgNS('mask');Object.entries({id,maskUnits:'userSpaceOnUse',x:x-eps,y:y-eps,width:TILE+2*eps,height:TILE+2*eps,style:'mask-type:alpha'}).forEach(([k,v])=>mask.setAttribute(k,v));
            image(mask,'shore-land-'+exposed,x-eps,y-eps,TILE+2*eps,TILE+2*eps);defs.appendChild(mask);
            // The land half of a tile the shore cuts across is what lies
            // beside it: the pavement's own paving, else a plot's lawn, and
            // bare concrete only against a road. (It was always concrete
            // behind a quay wall: a pale triangle beside the pavement.)
            const beside=directions.filter((d,i)=>exposed&1<<i).map(([dx,dy])=>[col+dx,row+dy]),paved=beside.find(q=>surfaceTypeAt(...q)===SURFACE_FOOTPATH);
            const land=kind!=='canal'||!paved&&beside.some(q=>surfaceTypeAt(...q)===SURFACE_BUILDING)?'grass-field':paved?window.cityPavementMaterialAt(...paved):'concrete-field';
            const fill=svgNS('rect');Object.entries({x:x-eps,y:y-eps,width:TILE+2*eps,height:TILE+2*eps,fill:'url(#city-'+land+')',mask:'url(#'+id+')'}).forEach(([k,v])=>fill.setAttribute(k,v));
            if(paved&&kind==='canal'){
              // A filter would clip to the masked rectangle's box, so the
              // tone goes on through a group, as on the pavement itself.
              const toned=svgNS('g');toned.setAttribute('filter','url(#city-soft-paving)');toned.setAttribute('data-city-shore-paving',col+','+row);toned.appendChild(fill);banks.appendChild(toned);
            }else{banks.appendChild(fill);if(land==='grass-field')grassOverlay(banks,fill,'grass-field');}
          }
          const el=image(banks,'shore-'+kind+'-'+exposed,x,y,TILE,TILE);
          el.setAttribute('data-city-bank',kind);el.setAttribute('data-city-bank-cell',col+','+row);el.setAttribute('data-city-shore-mask',exposed);
        }
        [[-1,-1,0],[1,-1,90],[1,1,180],[-1,1,270]].forEach(([dx,dy,angle])=>{
          const st=surfaceTypeAt(col+dx,row+dy);
          if(st===null||st===undefined||st===SURFACE_WATER||!water(col+dx,row)||!water(col,row+dy)||diagonalAt(col+dx,row)||diagonalAt(col,row+dy))return;
          const el=image(banks,'bank-corner-'+bankKind(st),x,y,TILE,TILE);
          el.setAttribute('transform','rotate('+angle+' '+cx+' '+cy+')');el.setAttribute('data-city-bank-corner',bankKind(st));
        });
      }
      svg.appendChild(banks);
      const lots=svgNS('g');lots.setAttribute('class','city-lot-ground');lots.setAttribute('pointer-events','none');
      const access=scene.access;
      BUILDINGS.forEach(b=>{
        const front=access.fronts[[b.col,b.row,b.w||1,b.h||1].join(',')],p=scene.lots[[b.col,b.row,b.w||1,b.h||1].join(',')];
        const id=window.cityLotSurface(b,front);
        const ground=window.cityLotGroundArea(p,id);
        if(!(ground.w>0&&ground.h>0))return;
        const rect=svgNS('rect');rect.setAttribute('x',ground.x);rect.setAttribute('y',ground.y);
        rect.setAttribute('width',ground.w);rect.setAttribute('height',ground.h);rect.setAttribute('fill','url(#city-'+(id==='parking-surface'?'asphalt-field':id)+')');lots.appendChild(rect);grassOverlay(lots,rect,id);
        rect.setAttribute('data-city-lot-ground',id);rect.setAttribute('data-city-lot',b.col+','+b.row);
        const tone=window.cityPavingTone(id);if(tone)rect.setAttribute('filter','url(#'+tone+')');
      });svg.appendChild(lots);
      if(window.drawCityBuildingAccess)window.drawCityBuildingAccess(svg);
      if(window.drawCityDriveways)window.drawCityDriveways(svg);
      if(window.drawCitySiteGround)window.drawCitySiteGround(svg,scene);
      if(window.drawCityDriveCrossings)window.drawCityDriveCrossings(svg);
      drawParkingLots(svg);
      // The floors and tree pits of paved squares (maps/city-wide-pavements.js).
      if(window.drawCityWidePavements)window.drawCityWidePavements(svg);
      // House yards' fences, hedges and walls: under the street furniture and the planting.
      if(window.drawCityLotFences)window.drawCityLotFences(svg);
      if(window.drawReferenceStreetDetails)window.drawReferenceStreetDetails(svg);
      // Shadows lie under the vegetation (maps/city-light.js).
      if(window.cityLightGround)window.cityLightGround(svg);
      if(PERF.trees&&window.cityVegetationPlan){
        const plants=svgNS('g');plants.setAttribute('class','city-climate-vegetation');plants.setAttribute('pointer-events','none');
        // Bushes, then trees from the north: a tree that stands is drawn over what is behind it.
        const ground=p=>p.stands?p.stands[1]:p.y;
        scene.vegetation.slice().sort((a,b)=>(a.kind==='tree')-(b.kind==='tree')||(a.kind==='tree'?ground(a)-ground(b):0)).forEach(p=>{
          const id=p.asset==='bush'?shrubPicture(p.x*TILE,p.y*TILE,p.w):p.asset,el=image(plants,id,(p.x-p.w/2)*TILE,(p.y-p.h/2)*TILE,p.w*TILE,p.h*TILE);el.setAttribute('data-city-vegetation',p.kind);el.setAttribute('data-city-species',p.asset);
          if(id!==p.asset)el.setAttribute('preserveAspectRatio','xMidYMid meet');
          if(p.stands)el.setAttribute('data-city-stands',(p.stands[0]*TILE).toFixed(2)+','+(p.stands[1]*TILE).toFixed(2));
          if(p.street){const at=p.stands||p.trunk||[p.x,p.y];el.setAttribute('data-city-street-tree',Math.floor(at[0])+','+Math.floor(at[1]));}
          // Hangs over the carriageway: the bake puts it in the pictures above the vehicles.
          if(p.over)el.setAttribute('data-city-over','tree');if(p.trunk)el.setAttribute('data-city-trunk',(p.trunk[0]*TILE).toFixed(2)+','+(p.trunk[1]*TILE).toFixed(2));varyPlant(el,id,p.x*TILE,p.y*TILE);});svg.appendChild(plants);
      }
    };

    // A tree or a bush is one of a few pictures, drawn hundreds of times on a
    // map (owner, 2026-12-08). Each is turned a little, narrowed a little one
    // way and toned a little, by where it stands; half are mirrored about
    // the line the light comes along (top left to bottom right), which
    // changes the outline and leaves the lit side where it was. The turn
    // stays small, so the painted light stays upper left like the
    // buildings'. The picture never grows past its planned box, so every
    // clearance of the planting holds. A hedge is a run, not a crown: it is
    // toned only.
    //
    // A tree that stands (`cityTreeStands`: we see its side) is never turned
    // or mirrored, only toned and narrowed a little across.
    //
    // A bush is small, so it repeats most (owner, 2026-12-09: "all circular").
    // Its picture is one of its region's shrubs that is drawn at its size
    // (`shrubPicture`; art-requests/shrubs-13), fitted into the bush's box
    // and varied as a crown is. The old round bush is one of them. It alone
    // is cut to one of a few lobed outlines (`bushOutlines`), narrowed by up
    // to 45% along any line and given tones of its own, mostly darker and
    // duller than the picture.
    const PLANT_TURN=28,PLANT_SQUEEZE=.12,BUSH_SQUEEZE=.45,PLANT_TONES=['','','brightness(.93)','brightness(1.05) saturate(.93)','hue-rotate(7deg) brightness(.96)','hue-rotate(-4deg) saturate(.92)'];
    const BUSH_TONES=['','brightness(.95) saturate(.88)','brightness(.86) saturate(.82)','brightness(.78) saturate(.8)','hue-rotate(-12deg) brightness(.88) saturate(.78)','hue-rotate(-20deg) brightness(.92) saturate(.68)','hue-rotate(10deg) brightness(.9) saturate(.9)','hue-rotate(16deg) brightness(.82) saturate(.85)'];
    // Outlines a bush is cut to, in its picture's box: a round one bulged and
    // dented by three waves, touching the box where it reaches furthest.
    const BUSH_OUTLINES=10,BUSH_ROUND=.15;
    function bushOutlines(defs){
      for(let i=0;i<BUSH_OUTLINES;i++){
        const u=k=>randomAfter('bush-outline',':'+i+':'+k),waves=[2,3,5].map((n,j)=>[n,[.26,.2,.1][j]*(.55+.45*u('a'+n)),u('p'+n)*Math.PI*2]);
        const radius=t=>1+waves.reduce((a,[n,amp,phase])=>a+amp*Math.cos(n*t+phase),0),points=[];let most=0;
        for(let j=0;j<36;j++){const t=j*Math.PI/18,r=radius(t);most=Math.max(most,r);points.push([r*Math.cos(t),r*Math.sin(t)]);}
        const clip=svgNS('clipPath'),shape=svgNS('polygon');clip.setAttribute('id','city-bush-outline-'+i);clip.setAttribute('clipPathUnits','objectBoundingBox');
        shape.setAttribute('points',points.map(p=>(.5+p[0]/most/2).toFixed(3)+','+(.5+p[1]/most/2).toFixed(3)).join(' '));clip.appendChild(shape);defs.appendChild(clip);
      }
    }
    function shrubPicture(cx,cy,size){
      const kinds=window.cityShrubKinds||{},list=(window.cityClimate&&window.cityClimate().shrubKinds||[]).filter(q=>kinds[q[0]]&&(q[0]==='bush'||native[q[0]]));
      const fit=list.filter(q=>size*6>=kinds[q[0]][0]-1e-6&&size*6<=kinds[q[0]][1]+1e-6),from=fit.length?fit:list;
      let n=randomAfter(citySeed(),':shrub:'+cx.toFixed(1)+','+cy.toFixed(1))*from.reduce((a,q)=>a+q[1],0);
      for(const q of from){n-=q[1];if(n<=0)return q[0];}
      return from.length?from[from.length-1][0]:'bush';
    }
    window.cityShrubPicture=shrubPicture;
    function plantVariation(id,cx,cy){
      const seed=citySeed(),key=':plant:'+id+':'+cx.toFixed(1)+','+cy.toFixed(1),u=k=>randomAfter(seed,key+k),stands=!!(window.cityTreeStands&&window.cityTreeStands(id)),crown=id!=='hedge'&&!stands,bush=id==='bush',tones=bush?BUSH_TONES:PLANT_TONES;
      const squeeze=id!=='hedge'?1-(bush?BUSH_SQUEEZE:PLANT_SQUEEZE)*u(':squeeze'):1,across=stands||u(':axis')<.5;
      return {turn:crown?(u(':turn')-.5)*PLANT_TURN:0,sx:across?squeeze:1,sy:across?1:squeeze,mirror:crown&&u(':mirror')<.5,tone:tones[Math.floor(u(':tone')*tones.length)],
        // A bush only: the line it is narrowed along (degrees), and its outline (-1: the picture's own).
        along:bush?u(':along')*180:null,squeeze,outline:bush&&u(':round')>=BUSH_ROUND?Math.floor(u(':outline')*BUSH_OUTLINES):-1};
    }
    window.cityPlantVariation=plantVariation;
    // cx, cy: the middle of the picture, in map units. Only a square picture is mirrored: its box stays its box.
    function varyPlant(el,id,cx,cy){
      const v=plantVariation(id,cx,cy),mirror=v.mirror&&el.getAttribute('width')===el.getAttribute('height');
      const narrow=v.along===null?'scale('+v.sx.toFixed(3)+' '+v.sy.toFixed(3)+')':'rotate('+v.along.toFixed(1)+') scale('+v.squeeze.toFixed(3)+' 1) rotate('+(-v.along).toFixed(1)+')';
      if(v.turn||v.squeeze!==1||mirror)el.setAttribute('transform','translate('+cx+' '+cy+') rotate('+v.turn.toFixed(2)+') '+narrow+(mirror?' matrix(0 1 1 0 0 0)':'')+' translate('+(-cx)+' '+(-cy)+')');
      if(v.outline>=0)el.setAttribute('clip-path','url(#city-bush-outline-'+v.outline+')');
      if(v.tone)el.setAttribute('style','filter:'+v.tone);
      return el;
    }

    // A parked car is one of the cars that drive: its model and colour's
    // baked sheet (docs/CAR_SHEETS.md), the frame for the way it faces, with
    // the middle of its wheelbase on the middle of its bay. Without the
    // sheets the lot's own parked-vehicle picture is drawn instead.
    function parkedCar(svg,o,b){
      const sprites=window.cityCarSprites;if(!sprites||!sprites.hasSheets)return false;
      let entry;try{entry=sprites.sheet(o.car.model,o.car.colour);}catch(_){return false;}
      const f=entry.model.frames[sprites.frameIndex(o.car.heading)],n=entry.framePx,k=entry.cssSize/512;
      const cx=o.x+o.w/2,cy=o.y+o.h/2,mx=(f.rearAxle[0]+f.frontAxle[0])/2*k,my=(f.rearAxle[1]+f.frontAxle[1])/2*k;
      const cell=svgNS('svg'),picture=svgNS('image');
      Object.entries({x:cx-mx,y:cy-my,width:entry.cssSize,height:entry.cssSize,viewBox:(f.index%8*n)+' '+(Math.floor(f.index/8)*n)+' '+n+' '+n,preserveAspectRatio:'none',overflow:'hidden',
        'data-city-lot-object':o.id,'data-city-lot-role':o.role,'data-city-lot':b.col+','+b.row,'data-city-parked-car':o.car.model+' '+o.car.colour,'pointer-events':'none'}).forEach(([key,v])=>cell.setAttribute(key,v));
      Object.entries({href:entry.url,width:8*n,height:4*n}).forEach(([key,v])=>picture.setAttribute(key,v));
      cell.appendChild(picture);svg.appendChild(cell);return true;
    }
    drawBuilding = function (svg,b) {
      const w=b.w||1,h=b.h||1;
      if(!texturesEnabled() || !PERF.roofTexture) return;
      const front=window.cityBuildingAccessPlan?window.cityBuildingAccessPlan().fronts[[b.col,b.row,w,h].join(',')]:undefined;
      const p=window.cityScenePlan().lots[[b.col,b.row,w,h].join(',')],{id,cx,cy,iw,ih}=p;
      p.objects.forEach(o=>{
        if(!window.cityVegetationVisible(o.id))return;
        if(o.car&&parkedCar(svg,o,b))return;
        const shrub=o.id==='bush'&&!o.angle?shrubPicture(o.x+o.w/2,o.y+o.h/2,Math.max(o.w,o.h)/TILE):null;
        const el=image(svg,shrub||o.viewAsset||o.id,o.x+(o.viewOffsetX||0)*TILE,o.y+(o.viewOffsetY||0)*TILE,o.w,o.h);
        if(o.cameraMode)el.setAttribute('data-city-prop-camera',o.cameraMode);el.setAttribute('preserveAspectRatio','xMidYMid meet');
        el.setAttribute('data-city-lot-object',o.id);el.setAttribute('data-city-lot-role',o.role||'detail');
        if(o.role==='annex')el.setAttribute('data-city-over','annex');
        if(o.angle)el.setAttribute('transform','rotate('+o.angle+' '+(o.x+o.w/2)+' '+(o.y+o.h/2)+')');el.setAttribute('data-city-lot',b.col+','+b.row);
        if(shrub)varyPlant(el,shrub,o.x+o.w/2,o.y+o.h/2);
      });
      const el=image(svg,id,cx-iw/2,cy-ih/2,iw,ih);
      el.setAttribute('preserveAspectRatio','xMidYMid meet');el.setAttribute('data-city-building-texture',id);
      el.setAttribute('data-city-plot-purpose',p.purpose);el.setAttribute('data-city-demand-density',p.demandPerBuildingTile.toFixed(6));
      el.setAttribute('data-city-building',w+'x'+h);
      // Buildings, their annexes and the map's own trees are baked into the
      // pictures above the vehicles (maps/map-bake.js): a car at the top of a
      // drive goes under the building's edge, not over it.
      el.setAttribute('data-city-over','building');
      el.setAttribute('data-city-building-id',[b.col,b.row,w,h].join(','));
      el.setAttribute('transform','rotate('+p.angle+' '+cx+' '+cy+')');
      const entry=window.cityBuildingEntrance(p);
      if(entry&&entry.integrated)el.setAttribute('data-city-integrated-entrance',entry.front);
      if(DEBUG_BUILDING_OWNER){
        const label=svgNS('text');label.setAttribute('x',cx);label.setAttribute('y',cy);
        label.setAttribute('text-anchor','middle');label.setAttribute('fill','#00FF00');
        label.setAttribute('font-size','9');label.textContent=b.place;svg.appendChild(label);
      }
    };

    drawTree = function (svg,t) {
      if(!texturesEnabled()||!PERF.trees)return;
      const c=cellCenter(t.col,t.row),id=window.cityClimateTree?window.cityClimateTree('existing:'+t.col+','+t.row):trees[((t.variant%4)+4)%4],s=window.cityPropSize(id);
      // The map's own trees were all one size: each is 80 to 100% of it, inside the box the planting keeps clear.
      // A tree that stands is no taller than its tile: the tile north of it may be a road.
      const stands=window.cityTreeStands&&window.cityTreeStands(id),k=Math.min(.8+.2*randomAfter(citySeed(),':tree-size:'+t.col+','+t.row),stands?.96/s.h:1);
      const el=varyPlant(image(svg,id,c.x-s.w*k*TILE/2,c.y-s.h*k*TILE/2,s.w*k*TILE,s.h*k*TILE),id,c.x,c.y);el.setAttribute('data-city-tree',id);el.setAttribute('data-city-over','tree');
      if(stands)el.setAttribute('data-city-stands',(c.x+(stands[0]-.5)*s.w*k*TILE).toFixed(2)+','+(c.y+(stands[1]-.5)*s.h*k*TILE).toFixed(2));
    };

    // No sign beside a stop bar: from above, at 6 m a tile, a yield or STOP
    // sign is a dozen pixels wide and says nothing (owner, 2026-12-14).
    drawGiveWaySigns=function(){window.cityYieldSignPlacements=[];};
    const oldStopLines=drawTrafficLightStopLines;
    // A stop bar runs from the edge line to the centre line. The game's bar
    // spans its lanes' whole tiles: it lay over the gutter and the kerb at
    // one end and over the yellow line at the other (owner, 2026-12-15).
    // Beside a kerb it starts at the edge line (.134 of a tile, from the kerb
    // pictures); beside more road, at the yellow line's near edge (1.66).
    function trimStopBar(p1,p2){
      const length=Math.hypot(p2.x-p1.x,p2.y-p1.y);if(!(length>TILE*.6))return [p1,p2];
      const ux=(p2.x-p1.x)/length,uy=(p2.y-p1.y)/length;
      const cut=(p,sign)=>{const c=Math.floor((p.x+sign*ux*TILE/2)/TILE),r=Math.floor((p.y+sign*uy*TILE/2)/TILE);
        const by=surfaceTypeAt(c,r)===SURFACE_ROAD?1.66:.134*TILE;return {x:p.x-sign*ux*by,y:p.y-sign*uy*by};};
      return [cut(p1,-1),cut(p2,1)];
    }
    drawGiveWayLines=function(svg){
      if(!texturesEnabled())return;
      const g=svgNS('g');g.setAttribute('pointer-events','none');
      Object.values(GIVE_WAY_RULES||{}).forEach(rule=>(rule.approaches||[]).forEach(appr=>{
        if(!appr.tiles||!appr.tiles.length||!APPROACH_UNIT[appr.side])return;
        window.cityStreetArtworkPlan();if(window.cityIsBendApproach(appr.tiles))return;
        const [p1,p2]=trimStopBar.apply(null,stopLineEndpoints(appr.tiles,appr.side,CONTROL_LINE_FORWARD_TILES));
        const cx=(p1.x+p2.x)/2,cy=(p1.y+p2.y)/2,length=Math.hypot(p2.x-p1.x,p2.y-p1.y);
        const d=APPROACH_UNIT[appr.side],angle=Math.atan2(d[1],d[0])*180/Math.PI-90;
        const line=svgNS('g');line.setAttribute('transform','rotate('+angle+' '+cx+' '+cy+')');
        line.setAttribute('data-city-yield-side',appr.side);g.appendChild(line);
        // A stop bar, as wide as the one at traffic lights: the American
        // marking where a side road meets a main one. It was a row of
        // give-way teeth, the European one (owner, 2026-12-14).
        bitmapImage(line,bitmap.paint,cx-length/2,cy-3,length,6).setAttribute('data-city-stop-bar','');
      }));svg.appendChild(g);
    };
    drawTrafficLightStopLines=function(svg){
      oldStopLines(svg);if(!texturesEnabled())return;
      svg.lastElementChild.querySelectorAll('line').forEach(function(line){
        if(line.getAttribute('stroke')==='#05080B')line.remove();else{line.setAttribute('stroke-width','6');
          const ends=trimStopBar({x:+line.getAttribute('x1'),y:+line.getAttribute('y1')},{x:+line.getAttribute('x2'),y:+line.getAttribute('y2')});
          line.setAttribute('x1',ends[0].x);line.setAttribute('y1',ends[0].y);line.setAttribute('x2',ends[1].x);line.setAttribute('y2',ends[1].y);
          paintLine(line.parentNode,line,false);} // 6: as thick as the stop bar at a side road, about 45 cm of paint
      });
    };
    const oldCrossings=drawTrafficLightCrosswalks;
    drawTrafficLightCrosswalks=function(svg){
      oldCrossings(svg);if(!texturesEnabled())return;
      svg.lastElementChild.querySelectorAll('polygon').forEach(function(p){
        const points=p.getAttribute('points').split(' ').map(v=>v.split(',').map(Number));
        // Keep paint in the stripe's local coordinates. Axis-aligned bounds
        // previously squeezed the thin paint image across vertical bars and
        // along horizontal bars, changing their visible width and grain.
        const [near,far,,across]=points,dx=far[0]-near[0],dy=far[1]-near[1];
        const length=Math.hypot(dx,dy),cross=((across[0]-near[0])*-dy+(across[1]-near[1])*dx)/length;
        const origin=cross<0?across:near,bar=svgNS('g');
        bar.setAttribute('transform','translate('+origin[0]+' '+origin[1]+') rotate('+(Math.atan2(dy,dx)*180/Math.PI)+')');
        bar.setAttribute('data-city-zebra-bar','');
        const el=bitmapImage(bar,bitmap.paint,0,0,length,Math.abs(cross));
        el.setAttribute('opacity',p.getAttribute('fill-opacity'));p.replaceWith(bar);
      });
    };
    const oldSignals=drawTrafficLightPhases;
    drawTrafficLightPhases=function(){
      if(!texturesEnabled())return oldSignals();
      const g=window.__trafficLightGroup;if(!g||!TRAFFIC_LIGHTS)return;
      const state=trafficLightState(simClockMinutes()),key='texture-us-mast-v6|'+state.phase+'|'+state.color;
      if(g.__signalKey===key&&g.__signalLights===TRAFFIC_LIGHTS)return;
      // Other signals, or none were drawn: draw the masts afresh.
      // Otherwise only the lights that changed are touched.
      if(g.__signalLights!==TRAFFIC_LIGHTS||!String(g.__signalKey).startsWith('texture-us-mast-v6|')){g.innerHTML='';g.__signalHeads=null;}
      g.__signalKey=key;g.__signalLights=TRAFFIC_LIGHTS;
      window.cityDrawTrafficSignals(g,state);
    };

    window.cityTexturesStatus.nativeResolution=Object.keys(native).length>0;
    if(window.cityTexturesStatus.nativeResolution)window.cityTexturesStatus.tilePixels='per asset';
    // `failed` lists the pictures still missing. Rejects once every picture
    // has answered, if any is missing.
    const failed=window.cityTexturesStatus.failed;
    const fetchAll=ids=>Promise.allSettled(ids.filter(id=>!loaded[id]).map(function(id) {
      return new Promise(function(resolve,reject) {
        const img=new Image();
        img.onload=function(){loaded[id]=img;const i=failed.indexOf(id);if(i>=0)failed.splice(i,1);resolve();};
        img.onerror=function(){if(failed.indexOf(id)<0)failed.push(id);reject(new Error(id));};
        img.src=assetPath(id);
      });
    })).then(r=>{if(r.some(x=>x.status==='rejected'))throw new Error('missing textures');});
    const buildings=new Set(buildingIds);
    const coreIds=files.filter(id=>!buildings.has(id)),buildingFileIds=files.filter(id=>buildings.has(id));
    let fetching=false;
    fetchBuildings=function(){
      if(fetching)return;fetching=true;
      fetchAll(buildingFileIds).then(function(){
        buildingsFailed=false;ready=true;
        if(typeof renderMap==='function') renderMap();
      }).catch(function(){buildingsFailed=true;fetching=false;retryLater();});
    };
    let coreFetching=false;
    function fetchCore(){
      if(coreFetching||core)return;coreFetching=true;
      fetchAll(coreIds).then(function() {
        coreFetching=false;prepareBitmaps();
        core=true;coreFailed=false;
        if(typeof renderMap==='function') renderMap();
      }).catch(function(){
        coreFetching=false;
        // A map that shows its bake (maps/map-bake.js) keeps it: the bake
        // needs none of these. A live map shows no scenery until they come.
        const was=coreFailed;coreFailed=true;
        if(!was&&typeof renderMap==='function') renderMap();
        retryLater();
      });
    }
    // One request that fails (a network blip, a discarded tab reloading while
    // the connection wakes up) used to leave the map without them for the whole
    // session. The missing pictures are asked for again, backing off to a
    // minute, and at once when the connection or the tab comes back.
    let retryTimer=0,retryDelay=2000;
    function retryNow(){
      clearTimeout(retryTimer);retryTimer=0;
      if(!core)fetchCore();
      else if(buildingsFailed&&!fetching&&buildingsNeeded())fetchBuildings();
    }
    function retryLater(){
      if(retryTimer)return;
      retryTimer=setTimeout(retryNow,retryDelay);retryDelay=Math.min(60000,retryDelay*2);
    }
    retryBuildings=retryLater;
    function retrySoon(){if((!core||buildingsFailed)&&!document.hidden){retryDelay=2000;retryNow();}}
    window.addEventListener('online',retrySoon);
    document.addEventListener('visibilitychange',retrySoon);
    window.addEventListener('pageshow',retrySoon);
    fetchCore();
  });
})();
