/* Map art direction only: terrain classes, simulation and scoring stay intact. */
(function(){
 'use strict';
 // Each climate is a region (DECISIONS.md, 2026-11-23 and 2026-11-30): temperate
 // is the Midwest and Northeast, Mediterranean is coastal California, boreal is
 // northern towns in Alaska and Canada.
 // `roofs`: the roof materials its cities lean to (maps/city-textures.js, roofOrder).
 // `roofsAvoid`: roofs a plot takes only when nothing else fits it: a list for
 //   every building, or lists by the building's use. An entry is a roof of
 //   maps/city-building-roofs.js ("felt charcoal") or one word of it.
 // `canopy`: the share of the tree-cover targets below that is planted (1 if
 //   absent), in `canopyZones` only if given. `spacing`: how close crowns may
 //   stand in parks (.88 if absent). `shrubs`: the share of plantable ground
 //   under bushes and hedges (.08 if absent).
 // `paving`: the tone of pavements and paved yards, an feColorMatrix (the
 //   temperate one if absent). `water`: a colour laid over the water and how
 //   strongly.
 const profiles={
  temperate:{label:'Temperate',trees:[['tree-round',.66],['tree-conifer',.22],['tree-olive',.12]],ground:'grass',understory:'park-grass',blend:.25,roofs:[]},
  // Dry: fewer trees, far fewer bushes, pale warm concrete, turquoise water.
  mediterranean:{label:'Mediterranean',trees:[['tree-olive',.82],['tree-round',.13],['tree-conifer',.05]],ground:'dirt-courtyard',understory:'grass',blend:.48,roofs:['clay-tile'],
   roofsAvoid:{commercial:['felt charcoal','gravel charcoal','slate'],industrial:['felt charcoal','gravel charcoal','slate']},canopy:.75,shrubs:.045,
   paving:'.46 .16 .14 0 .082  .15 .45 .14 0 .066  .14 .15 .42 0 .040  0 0 0 1 0',water:['#16a8a4',.17]},
  // Wooded: close stands of conifers in parks and gardens, cool grey concrete, dark water.
  boreal:{label:'Boreal',trees:[['tree-conifer',.85],['tree-round',.15]],ground:'park-grass',understory:'grass',blend:.18,roofs:['slate','metal-sheet'],
   roofsAvoid:['clay-tile'],canopy:1.6,canopyZones:['park','residential'],spacing:.70,
   paving:'.42 .15 .15 0 .038  .15 .44 .15 0 .044  .15 .16 .48 0 .052  0 0 0 1 0',water:['#07121f',.24]}
 };
 const targets={industrial:.075,commercial:.10,residential:.20,civic:.25,park:.40};
 window.cityClimateProfiles=profiles;window.cityCanopyTargets=targets;
 window.cityClimate=function(){const id=CITY_TILES&&CITY_TILES.climate;return {id:profiles[id]?id:'temperate',...(profiles[id]||profiles.temperate)};};
 // Seeds start with the serialized map grid (thousands of characters).
 // FNV-1a runs left to right, so randomAfter(prefix,suffix) continues from
 // the prefix's cached state: same result as random(prefix+suffix).
 function fnv(h,text){for(const c of text)h=Math.imul(h^c.charCodeAt(0),16777619);return h;}
 function finish(h){h^=h>>>16;h=Math.imul(h,0x7feb352d);h^=h>>>15;h=Math.imul(h,0x846ca68b);return ((h^(h>>>16))>>>0)/4294967296;}
 function random(seed){return finish(fnv(2166136261,String(seed)));}
 const prefixStates=new Map();
 function randomAfter(prefix,suffix){let h=prefixStates.get(prefix);if(h===undefined){if(prefixStates.size>=8)prefixStates.clear();h=fnv(2166136261,prefix);prefixStates.set(prefix,h);}return finish(fnv(h,suffix));}
 function climateTree(n){const p=window.cityClimate();for(const [id,weight]of p.trees){n-=weight;if(n<=0)return id;}return p.trees[p.trees.length-1][0];};
 window.cityClimateTree=function(seed){return climateTree(random(window.cityClimate().id+':species:'+seed));};
 const pathDistance=(x,y,a,b)=>{const dx=b[0]-a[0],dy=b[1]-a[1],f=Math.max(0,Math.min(1,((x-a[0])*dx+(y-a[1])*dy)/(dx*dx+dy*dy||1)));return Math.hypot(x-a[0]-f*dx,y-a[1]-f*dy);};
 const rectDistance=(x,y,a)=>Math.hypot(Math.max(a.x-x,0,x-a.x-a.w),Math.max(a.y-y,0,y-a.y-a.h));
 // Local collision buckets avoid scanning every garden object for every tree.
 function spatialIndex(){const buckets=new Map();return {
  add(item,x0,y0,x1=x0,y1=y0){for(let y=Math.floor(y0/2);y<=Math.floor(y1/2);y++)for(let x=Math.floor(x0/2);x<=Math.floor(x1/2);x++){const k=x+','+y;if(!buckets.has(k))buckets.set(k,[]);buckets.get(k).push(item);}},
  near(x,y,r){const found=new Set();for(let cy=Math.floor((y-r)/2);cy<=Math.floor((y+r)/2);cy++)for(let cx=Math.floor((x-r)/2);cx<=Math.floor((x+r)/2);cx++)for(const p of buckets.get(cx+','+cy)||[])found.add(p);return Array.from(found);}
 };}
 let cache;
 window.cityVegetationPlan=function(){
  const climate=window.cityClimate();
  if(cache && cache.revision===(window.citySceneryRevision?window.citySceneryRevision():0) && cache.tiles===CITY_TILES&&cache.buildings===BUILDINGS&&cache.trees===TREES&&cache.climate===climate.id)return cache.objects;
  const seed=[CITY_TILES.minCol,CITY_TILES.minRow,CITY_TILES.surfaceType.map(r=>Array.from(r).join('')).join('')].join(':'),objects=[],speciesPrefix=climate.id+':species:'+seed;
  const access=window.cityBuildingAccessPlan(),paths=access.paths.flatMap(p=>p.points.slice(1).map((v,i)=>[p.points[i],v]));
  const lots=BUILDINGS.map(b=>({...window.cityBuildingLotPlan(b,access.fronts[[b.col,b.row,b.w||1,b.h||1].join(',')]),b}));
  const obstacles=[],hard=[],existing=[],existingShrubs=[],rect=a=>({x:a.x/TILE,y:a.y/TILE,w:a.w/TILE,h:a.h/TILE});
  // Drives, their pads and paved frontages stay clear, like the walkways.
  if(window.citySitePavingObstacles){const site=window.citySitePavingObstacles();hard.push(...site.rects);paths.push(...site.lines);}
  function baseline(id,x,y,w,h){const p={asset:id,x,y,w,h,radius:Math.max(w,h)/2};if(id.startsWith('tree-'))existing.push(p);else if(['bush','hedge'].includes(id))existingShrubs.push(p);}
  (TREES||[]).forEach(t=>{const id=window.cityClimateTree('existing:'+t.col+','+t.row),s=window.cityPropSize(id);baseline(id,t.col+.5,t.row+.5,s.w,s.h);});
  for(const p of lots){
   obstacles.push({x:(p.cx-p.worldW/2)/TILE,y:(p.cy-p.worldH/2)/TILE,w:p.worldW/TILE,h:p.worldH/TILE});
   const front=access.fronts[[p.b.col,p.b.row,p.b.w||1,p.b.h||1].join(',')],material=window.cityLotSurface(p.b,front);
   // Nothing is planted on a paved yard, or on a works yard of any kind.
   if(p.theme==='industrial'||!/grass|dirt|weed|empty/.test(material))hard.push(rect(window.cityLotGroundArea(p,material)));
   if(material==='parking-surface'){const parking=window.cityParkingPlan(p.b,front);if(parking)parking.reserved.forEach(a=>hard.push(rect(a)));}
   (p.links||[]).forEach(a=>hard.push(rect(a)));
   for(const o of p.objects){baseline(o.id,(o.x+o.w/2)/TILE,(o.y+o.h/2)/TILE,o.w/TILE,o.h/TILE);if(!o.id.startsWith('tree-')&&!['bush','hedge'].includes(o.id))obstacles.push(rect(o));}
  }
  window.cityStreetArtworkPlan().props.forEach(p=>{const x=p.col+.5+p.offset[0],y=p.row+.5+p.offset[1];baseline(p.asset,x,y,p.width,p.height);if(!['bush','hedge'].includes(p.asset))obstacles.push({x:x-p.width/2,y:y-p.height/2,w:p.width,h:p.height});});
  const blockedIndex=spatialIndex(),pathIndex=spatialIndex(),treeIndex=spatialIndex(),underIndex=spatialIndex(),baselineUnderIndex=spatialIndex();
  for(const [items,clearance]of [[obstacles,.10],[hard,.04]])for(const a of items)blockedIndex.add({...a,clearance},a.x,a.y,a.x+a.w,a.y+a.h);
  paths.forEach(([a,b])=>pathIndex.add({a,b},Math.min(a[0],b[0]),Math.min(a[1],b[1]),Math.max(a[0],b[0]),Math.max(a[1],b[1])));
  const indexPlant=(index,p)=>index.add(p,p.x-p.radius,p.y-p.radius,p.x+p.radius,p.y+p.radius);
  existing.forEach(p=>indexPlant(treeIndex,p));existingShrubs.forEach(p=>{indexPlant(underIndex,p);indexPlant(baselineUnderIndex,p);});
  const minC=CITY_TILES.minCol,minR=CITY_TILES.minRow,cols=CITY_TILES.maxCol-minC+1,rows=CITY_TILES.maxRow-minR+1;
  const planted=name=>climate.canopy&&(!climate.canopyZones||climate.canopyZones.includes(name))?climate.canopy:1;
  const names=Object.keys(targets),zones=new Uint8Array(cols*rows),stats=names.map(name=>({name,target:targets[name]*planted(name),land:0,canopy:0}));let land=0;
  for(let r=minR;r<minR+rows;r++)for(let c=minC;c<minC+cols;c++){
   const st=surfaceTypeAt(c,r);if(st===2)continue;let nearest=null,distance=Infinity;
   for(const p of lots){const d=rectDistance(c+.5,r+.5,rect(p.lot));if(d<distance){distance=d;nearest=p;}}
   const name=distance<=3&&nearest?nearest.theme:[0,3,4,5].includes(st)?'park':'commercial',z=names.indexOf(name);
   zones[(r-minR)*cols+c-minC]=z+1;stats[z].land++;land++;
  }
  // Union coverage, including existing crowns: overlaps are counted once.
  const n=12,W=cols*n,H=rows*n,canopy=new Uint8Array(W*H),shrubs=new Uint8Array(W*H);let shrubArea=0;
  function stamp(p,mask,isTree){let added=0;const x0=Math.max(0,Math.floor((p.x-p.w/2-minC)*n)),x1=Math.min(W,Math.ceil((p.x+p.w/2-minC)*n)),y0=Math.max(0,Math.floor((p.y-p.h/2-minR)*n)),y1=Math.min(H,Math.ceil((p.y+p.h/2-minR)*n));
   for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){const dx=((x+.5)/n+minC-p.x)/(p.w/2),dy=((y+.5)/n+minR-p.y)/(p.h/2),i=y*W+x,z=zones[Math.floor(y/n)*cols+Math.floor(x/n)];if(z&&!mask[i]&&dx*dx+dy*dy<=1){mask[i]=1;added+=1/n/n;if(isTree)stats[z-1].canopy+=1/n/n;}}return added;
  }
  existing.forEach(p=>stamp(p,canopy,true));existingShrubs.forEach(p=>{shrubArea+=stamp(p,shrubs,false);});
  function safe(x,y,radius){
   const c=Math.floor(x),r=Math.floor(y);if(![0,3,4,5].includes(surfaceTypeAt(c,r)))return false;const reach=Math.ceil(radius+.1);
   for(let dy=-reach;dy<=reach;dy++)for(let dx=-reach;dx<=reach;dx++)if(![0,3,4,5].includes(surfaceTypeAt(c+dx,r+dy))&&rectDistance(x,y,{x:c+dx,y:r+dy,w:1,h:1})<radius+.06)return false;
   if(blockedIndex.near(x,y,radius+.10).some(a=>rectDistance(x,y,a)<radius+a.clearance))return false;
   return !pathIndex.near(x,y,radius+.31).some(p=>pathDistance(x,y,p.a,p.b)<radius+.31);
  }
  const trees=existing.slice(),understory=existingShrubs.slice(),candidates=[];let plantable=0;
  for(let r=minR;r<minR+rows;r++)for(let c=minC;c<minC+cols;c++){
   if(![0,3,4,5].includes(surfaceTypeAt(c,r)))continue;
   for(const dy of [.25,.75])for(const dx of [.25,.75])if(safe(c+dx,r+dy,.04))plantable+=.25;
   for(let k=0;k<4;k++){const id=c+','+r+':'+k,x=c+(k%2+.5)/2+(randomAfter(seed,':x:'+id)-.5)*.35,y=r+(Math.floor(k/2)+.5)/2+(randomAfter(seed,':y:'+id)-.5)*.35,grove=randomAfter(seed,':grove:'+Math.floor(c/4)+','+Math.floor(r/4));candidates.push({x,y,id,z:zones[(r-minR)*cols+c-minC]-1,order:randomAfter(seed,':order:'+id)*.45+grove*.55});}
  }
  candidates.sort((a,b)=>a.order-b.order);let treeCount=0,shrubCount=0;
  for(const c of candidates){
   const zone=stats[c.z];if(zone.canopy>=zone.land*zone.target)continue;
   const asset=climateTree(randomAfter(speciesPrefix,':'+c.id)),base=window.cityPropSize(asset);
   // Life stages retain source proportions, with crowns up to 8.2-9.7 m.
   const ages=randomAfter(seed,':age:'+c.id)<.7?[1.7,1.35,1]:[1.35,1,1.7];
   for(const scale of ages){const w=base.w*scale,h=base.h*scale,radius=Math.max(w,h)/2;
    if(!safe(c.x,c.y,radius)||baselineUnderIndex.near(c.x,c.y,radius+.04).some(t=>Math.hypot(c.x-t.x,c.y-t.y)<radius+t.radius+.04)||treeIndex.near(c.x,c.y,Math.max(.5,radius)).some(t=>Math.hypot(c.x-t.x,c.y-t.y)<Math.max(.5,(radius+t.radius)*(zone.name==='park'&&climate.spacing||.88))))continue;
    const p={asset,x:c.x,y:c.y,w,h,radius,kind:'tree',scale,district:zone.name};stamp(p,canopy,true);trees.push(p);indexPlant(treeIndex,p);objects.push(p);treeCount++;break;
   }
   if(treeCount>=1600)break;
  }
  const shrubShare=climate.shrubs||.08,shrubTarget=plantable*shrubShare;
  for(const c of candidates){
   if(shrubArea>=shrubTarget||shrubCount>=1600)break;
   if(randomAfter(seed,':bed:'+Math.floor(c.x/2)+','+Math.floor(c.y/2))>.6)continue;
   const gardenEdge=lots.some(p=>c.x>=p.lot.x/TILE&&c.x<=(p.lot.x+p.lot.w)/TILE&&Math.min(Math.abs(c.y-p.lot.y/TILE),Math.abs(c.y-(p.lot.y+p.lot.h)/TILE))<.55);
   const asset=gardenEdge&&randomAfter(seed,':hedge:'+c.id)<.35?'hedge':'bush',s=window.cityPropSize(asset),radius=Math.max(s.w,s.h)/2;
   if(!safe(c.x,c.y,radius)||underIndex.near(c.x,c.y,radius+.06).some(p=>Math.hypot(c.x-p.x,c.y-p.y)<radius+p.radius+.06)||treeIndex.near(c.x,c.y,.22).some(p=>Math.hypot(c.x-p.x,c.y-p.y)<.22))continue;
   const p={asset,x:c.x,y:c.y,w:s.w,h:s.h,radius,kind:'understory'};shrubArea+=stamp(p,shrubs,false);understory.push(p);indexPlant(underIndex,p);objects.push(p);shrubCount++;
  }
  const desired=stats.reduce((a,s)=>a+s.target*s.land,0),actual=stats.reduce((a,s)=>a+s.canopy,0);
  const report={climate:climate.id,landTiles:land,plantableTiles:plantable,canopyTargetPct:100*desired/Math.max(1,land),canopyPct:100*actual/Math.max(1,land),shrubTargetPct:100*shrubShare,shrubPctOfPlantable:plantable?100*shrubArea/plantable:0,addedTrees:treeCount,addedShrubs:shrubCount,districts:stats.filter(s=>s.land).map(s=>({...s,canopyPct:100*s.canopy/s.land,reached:s.canopy>=s.land*s.target*.98})),limitedBy:actual<desired*.98?(treeCount>=1600?'tree rendering budget':'safe planting space and crown spacing'):null,shrubLimitedBy:shrubArea<shrubTarget*.98?(shrubCount>=1600?'shrub rendering budget':'safe planting beds'):null};
  cache={revision:window.citySceneryRevision?window.citySceneryRevision():0,tiles:CITY_TILES,buildings:BUILDINGS,trees:TREES,climate:climate.id,objects,report};return objects;
 };
 window.cityVegetationReport=function(){window.cityVegetationPlan();return cache.report;};
})();
