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
 // `pits`: the trees in the pits of paved squares
 //   (maps/city-wide-pavements.js): `species`, kinds seen from above, and
 //   `strip`, how much of a grass strip's tile from the kerb the street trees
 //   above may cover (a crown .66, one that stands all of it), which a pit's
 //   crown keeps out of. It may not depend on `street`: the pits are the same
 //   with the street trees left out.
 // `paving`: the tone of pavements and paved yards, an feColorMatrix (the
 //   temperate one if absent). `water`: a colour laid over the water and how
 //   strongly.
 // `street`: the trees in the grass strips at the kerb (cityVegetationPlan):
 //   one stands on every `every`th tile of a strip, `miss` of them are
 //   missing, crowns are `size` tiles across, and a run of strip is planted
 //   with one of `species` (by weight). No street trees if absent.
 // `trees`: its trees, by weight. `shrubKinds`: its bushes' pictures, by
 //   weight (`cityShrubKinds` below).
 // Some trees stand (`cityTreeStands`): spruces, birch, palms, cypress. We see
 // their side, so the picture rises north of the trunk's foot, and the
 // planting places them by that foot and keeps the whole picture clear.
 const profiles={
  // No roof of its own, but red clay tile is rare there (brown tile stays).
  temperate:{label:'Temperate',trees:[['tree-broadleaf-01',.26],['tree-broadleaf-02',.22],['tree-broadleaf-03',.14],['tree-round',.16],['tree-birch-01',.08],['tree-spruce-02',.08],['tree-olive',.06]],ground:'grass',understory:'park-grass',blend:.25,roofs:[],roofsAvoid:['red'],
   street:{every:2,miss:.12,size:[.54,.62],species:[['tree-broadleaf-02',.4],['tree-broadleaf-03',.3],['tree-round',.3]]},
   pits:{strip:.66,species:[['tree-broadleaf-02',.4],['tree-broadleaf-03',.3],['tree-round',.3]]},
   shrubKinds:[['shrub-loose-01',.25],['shrub-round-01',.22],['shrub-group-01',.2],['shrub-low-01',.13],['bush',.12],['shrub-willow-01',.08]]},
  // Dry: fewer trees, far fewer bushes, pale warm concrete, turquoise water.
  mediterranean:{label:'Mediterranean',trees:[['tree-liveoak-01',.30],['tree-olive',.14],['tree-cypress-01',.15],['tree-palm-01',.13],['tree-palm-02',.12],['tree-round',.08],['tree-broadleaf-03',.08]],ground:'dirt-courtyard',understory:'grass',blend:.48,roofs:['clay-tile'],
   roofsAvoid:{commercial:['felt charcoal','gravel charcoal','slate'],industrial:['felt charcoal','gravel charcoal','slate']},canopy:.75,shrubs:.045,
   paving:'.46 .16 .14 0 .082  .15 .45 .14 0 .066  .14 .15 .42 0 .040  0 0 0 1 0',water:['#16a8a4',.17],
   street:{every:2,miss:.10,size:[.52,.62],species:[['tree-palm-01',.3],['tree-palm-02',.15],['tree-olive',.3],['tree-round',.25]]},
   pits:{strip:1,species:[['tree-olive',.55],['tree-round',.45]]},
   shrubKinds:[['shrub-sage-01',.3],['shrub-grass-01',.22],['shrub-round-01',.18],['shrub-group-01',.15],['bush',.1],['shrub-loose-01',.05]]},
  // Wooded: close stands of spruce and birch in parks and gardens, cool grey concrete, dark water.
  boreal:{label:'Boreal',trees:[['tree-spruce-01',.42],['tree-spruce-02',.26],['tree-birch-01',.22],['tree-round',.10]],ground:'park-grass',understory:'grass',blend:.18,roofs:['slate','metal-sheet'],
   roofsAvoid:['clay-tile'],canopy:1.6,canopyZones:['park','residential'],spacing:.70,
   paving:'.42 .15 .15 0 .038  .15 .44 .15 0 .044  .15 .16 .48 0 .052  0 0 0 1 0',water:['#07121f',.24],
   street:{every:3,miss:.30,size:[.48,.60],species:[['tree-birch-01',.55],['tree-round',.45]]},
   pits:{strip:1,species:[['tree-round',1]]},
   shrubKinds:[['shrub-willow-01',.3],['shrub-low-01',.25],['shrub-loose-01',.18],['shrub-round-01',.12],['shrub-group-01',.1],['bush',.05]]}
 };
 // A bush's picture is one of its region's that is drawn at the bush's size:
 // the smallest and the largest box, in metres across, each is drawn in
 // (tools/plant-import.py keeps the largest for the runtime copies).
 window.cityShrubKinds={bush:[.8,2.4],'shrub-grass-01':[.6,1.6],'shrub-sage-01':[.8,2.2],'shrub-round-01':[.8,2.6],'shrub-loose-01':[1.2,3.4],'shrub-low-01':[1.4,4],'shrub-willow-01':[1.6,4.2],'shrub-group-01':[2.2,6]};
 // Where a tree that stands meets the ground, in its picture (the anchor of
 // maps/city-native-assets.js); null for a crown seen from above.
 window.cityTreeStands=function(id){const e=window.cityNativeTextureAssets&&window.cityNativeTextureAssets[id];return e&&e.category==='tree'&&e.anchor[1]>.6?e.anchor:null;};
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
 // The circles that cover a picture's box: one for a square one, a row of them for a tall or a wide one.
 function discs(x,y,w,h){const r=Math.min(w,h)/2,span=Math.max(w,h)-2*r,n=Math.ceil(span/r-1e-9),at=[];for(let i=0;i<=n;i++){const t=n?(i/n-.5)*span:0;at.push(w>=h?[x+t,y]:[x,y+t]);}return {r,at};}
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
  // The lawns inside a block that is pavement all over (maps/city-textures.js)
  // are planted like a park, though their tiles are footpath on the map.
  // They belong to no district: their trees are planted whatever the park
  // target says (on 4004 it was met before a bed's turn came, and beds stayed
  // bare), and count towards none.
  const beds=window.cityPlazaBeds?window.cityPlazaBeds():[],bedAt=(x,y,inset)=>beds.some(b=>x>=b.x+inset&&x<=b.x+b.w-inset&&y>=b.y+inset&&y<=b.y+b.h-inset);
  const names=Object.keys(targets),zones=new Uint8Array(cols*rows),stats=names.map(name=>({name,target:targets[name]*planted(name),land:0,canopy:0}));let land=0;
  for(let r=minR;r<minR+rows;r++)for(let c=minC;c<minC+cols;c++){
   const st=surfaceTypeAt(c,r);if(st===2)continue;let nearest=null,distance=Infinity;
   for(const p of lots){const d=rectDistance(c+.5,r+.5,rect(p.lot));if(d<distance){distance=d;nearest=p;}}
   if(bedAt(c+.5,r+.5,0))continue;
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
   // A trunk stands in a lawn bed well inside its edge; its crown may reach
   // over the pavement round it, as a street tree's does, never over a road.
   const c=Math.floor(x),r=Math.floor(y),bed=bedAt(x,y,.3),soft=(c,r)=>{const st=surfaceTypeAt(c,r);return [0,3,4,5].includes(st)||bed&&st===SURFACE_FOOTPATH;};
   if(!soft(c,r))return false;const reach=Math.ceil(radius+.1);
   for(let dy=-reach;dy<=reach;dy++)for(let dx=-reach;dx<=reach;dx++)if(!soft(c+dx,r+dy)&&rectDistance(x,y,{x:c+dx,y:r+dy,w:1,h:1})<radius+.06)return false;
   if(blockedIndex.near(x,y,radius+.10).some(a=>rectDistance(x,y,a)<radius+a.clearance))return false;
   return !pathIndex.near(x,y,radius+.31).some(p=>pathDistance(x,y,p.a,p.b)<radius+.31);
  }
  // Street trees (owner, 2026-12-08): a grass strip at the kerb is planted
  // with one kind of tree along its run. The trunk stands in the strip. The
  // crown lies on its own tile: clear of the kerb, because vehicles are drawn
  // over the baked scenery and nothing may hang over a carriageway, and no
  // further than STREET_CROWN[1] of the tile from the kerb, short of the
  // middle of the pavement. It keeps off drives, car park entrances, paths,
  // props and buildings as every plant does. Street trees are planted first,
  // so garden and park trees keep their spacing from them; they belong to no
  // district and count towards no target.
  //
  // A tree that stands (a palm, a birch) has no crown to keep on the tile
  // but a picture, which rises north of its trunk: the whole picture lies on
  // its own tile, STREET_TALL of a tile high, as clear of the kerb, with the
  // trunk in the strip.
  //
  // At the kerb south of a road (owner, 2026-12-09: there the trees "seem to
  // grow out from the walkway") the trunk stands in the middle of the strip,
  // STREET_TRUNK from the kerb, and the tree is seen north of it: a crown's
  // middle STREET_LIFT of its width north of the trunk, a standing tree's
  // picture above its foot. Either hangs over the carriageway, on the road
  // tile north of its own and no other, never over a stop. Such a tree is
  // `over`: it is drawn above the vehicles (maps/map-bake.js).
  const STREET_CROWN=[.03,.66],STREET_PROP_CLEAR=.42,STREET_TALL=[.80,.93],STREET_TRUNK=.2,STREET_LIFT=.3;let streetCount=0,streetArea=0;
  const street=climate.street,strips=street&&window.cityGrassStripTiles?window.cityGrassStripTiles():null;
  if(strips&&strips.size){
   const roadSide=(c,r)=>[[0,-1],[1,0],[0,1],[-1,0]].find(q=>surfaceTypeAt(c+q[0],r+q[1])===SURFACE_ROAD);
   const props=window.cityStreetArtworkPlan().props.map(p=>[p.col+.5+p.offset[0],p.row+.5+p.offset[1]]);
   const entrances=window.cityCarParkEntrances?window.cityCarParkEntrances().map(e=>({a:[e.kerb.at[0]/TILE-e.kerb.out[0],e.kerb.at[1]/TILE-e.kerb.out[1]],b:[e.kerb.at[0]/TILE,e.kerb.at[1]/TILE],half:e.width/TILE/2})):[];
   const pick=(list,n)=>{n*=list.reduce((a,q)=>a+q[1],0);for(const [id,weight]of list){n-=weight;if(n<=0)return id;}return list[list.length-1][0];};
   const free=(x,y,radius)=>!(blockedIndex.near(x,y,radius+.10).some(a=>rectDistance(x,y,a)<radius+a.clearance)
    ||pathIndex.near(x,y,radius+.31).some(q=>pathDistance(x,y,q.a,q.b)<radius+.31)
    ||entrances.some(e=>pathDistance(x,y,e.a,e.b)<radius+e.half+.08)
    ||treeIndex.near(x,y,radius+1).some(t=>Math.hypot(x-t.x,y-t.y)<radius+t.radius)||baselineUnderIndex.near(x,y,radius+.04).some(t=>Math.hypot(x-t.x,y-t.y)<radius+t.radius+.04));
   const widest=Math.min(street.size[1],STREET_CROWN[1]-STREET_CROWN[0]-.01);
   const stopCells=new Set();
   if(typeof GRID_NODES!=='undefined'&&typeof isStop==='function'&&typeof stopFootprintCells==='function')for(const id of Object.keys(GRID_NODES))if(isStop(id))for(const cell of stopFootprintCells(id))stopCells.add(cell[0]+','+cell[1]);
   // The runs: the strip tiles in a row along one kerb, from the first.
   const runs=new Map();
   for(const key of strips){
    const [c,r]=key.split(',').map(Number),d=roadSide(c,r);if(!d)continue;
    const along=[-d[1],d[0]],inRun=(x,y)=>{if(!strips.has(x+','+y))return false;const q=roadSide(x,y);return !!q&&q[0]===d[0]&&q[1]===d[1];};
    let c0=c,r0=r,index=0;while(inRun(c0-along[0],r0-along[1])){c0-=along[0];r0-=along[1];index++;}
    const run=':street:'+c0+','+r0+':'+d[0]+','+d[1];if(!runs.has(run))runs.set(run,{d,along,tiles:[]});runs.get(run).tiles[index]=[c,r];
   }
   for(const [run,{d,along,tiles}]of runs){
    const asset=pick(street.species,randomAfter(seed,run+':species')),base=window.cityPropSize(asset),stands=window.cityTreeStands(asset),over=d[1]<0;
    // A tree is due every `every`th tile. Where it cannot stand (a lamp, a
    // drive, a path) it stands on the next tile that takes it.
    let due=Math.floor(randomAfter(seed,run+':phase')*street.every);
    for(let index=0;index<tiles.length;index++){
     if(index<due||!tiles[index])continue;
     const [c,r]=tiles[index],key=c+','+r;
     if(index===due&&randomAfter(seed,':street-miss:'+key)<street.miss){due+=street.every;continue;}
     let p,foot;
     if(over&&stopCells.has(c+','+(r-1)))continue;
     if(over&&stands){
      const h=STREET_TALL[0]+randomAfter(seed,':street-size:'+key)*(STREET_TALL[1]-STREET_TALL[0]),w=h*base.w/base.h;
      const room=.98-w,slide=(randomAfter(seed,':street-slide:'+key)-.5)*Math.max(0,Math.min(.3,room));
      if(room<0||w>.9)continue;
      foot=[c+.5+slide+(stands[0]-.5)*w,r+STREET_TRUNK];
      const x=c+.5+slide,y=foot[1]-(stands[1]-.5)*h;
      if(props.some(q=>Math.hypot(q[0]-foot[0],q[1]-foot[1])<STREET_PROP_CLEAR))continue;
      const cover=discs(x,y,w,h);if(!cover.at.every(q=>free(q[0],q[1],cover.r)))continue;
      p={asset,x,y,w,h,radius:Math.max(w,h)/2,kind:'tree',street:true,scale:w/base.w,district:'street',stands:foot,over:true};
     }else if(over){
      const size=Math.min(widest,street.size[0]+randomAfter(seed,':street-size:'+key)*(street.size[1]-street.size[0])),radius=size/2;
      const slide=(randomAfter(seed,':street-slide:'+key)-.5)*2*Math.min(.15,.48-radius);
      const x=c+.5+slide,y=r+STREET_TRUNK-STREET_LIFT*size;
      if(props.some(q=>Math.hypot(q[0]-x,q[1]-(r+STREET_TRUNK))<STREET_PROP_CLEAR)||!free(x,y,radius))continue;
      p={asset,x,y,w:size,h:size,radius,kind:'tree',street:true,scale:size/base.w,district:'street',over:true,trunk:[x,r+STREET_TRUNK]};
     }else if(stands){
      const h=STREET_TALL[0]+randomAfter(seed,':street-size:'+key)*(STREET_TALL[1]-STREET_TALL[0]),w=h*base.w/base.h,edge=STREET_CROWN[0]+.01;
      // The picture's box on the tile: against the kerb's margin, slid along the kerb as far as the tile lets it.
      const room=along[0]?.98-w:.98-h,slide=(randomAfter(seed,':street-slide:'+key)-.5)*Math.max(0,Math.min(.3,room));
      const x=d[0]?c+.5+d[0]*(.5-edge-w/2):c+.5+slide,y=d[1]?r+.5+d[1]*(.5-edge-h/2):r+.5+slide;
      if(room<0||w>.9)continue;
      foot=[x+(stands[0]-.5)*w,y+(stands[1]-.5)*h];
      if(props.some(q=>Math.hypot(q[0]-foot[0],q[1]-foot[1])<STREET_PROP_CLEAR))continue;
      const cover=discs(x,y,w,h);if(!cover.at.every(q=>free(q[0],q[1],cover.r)))continue;
      p={asset,x,y,w,h,radius:Math.max(w,h)/2,kind:'tree',street:true,scale:w/base.w,district:'street',stands:foot};
     }else{
      const size=Math.min(widest,street.size[0]+randomAfter(seed,':street-size:'+key)*(street.size[1]-street.size[0])),radius=size/2;
      const back=.5-(STREET_CROWN[0]+.01+radius),slide=(randomAfter(seed,':street-slide:'+key)-.5)*2*Math.min(.15,.48-radius);
      const x=c+.5+d[0]*back+along[0]*slide,y=r+.5+d[1]*back+along[1]*slide;
      if(props.some(q=>Math.hypot(q[0]-x,q[1]-y)<STREET_PROP_CLEAR)||!free(x,y,radius))continue;
      p={asset,x,y,w:size,h:size,radius,kind:'tree',street:true,scale:size/base.w,district:'street'};
     }
     streetArea+=stamp(p,canopy,false);existing.push(p);indexPlant(treeIndex,foot?{x:foot[0],y:foot[1],radius:p.w/2}:p);objects.push(p);streetCount++;due=index+street.every;
    }
   }
  }
  // Trees in the pits of paved squares (maps/city-wide-pavements.js): the
  // region's `pits`, kinds whose crown we see from above. Where they stand
  // does not depend on the street trees, nor do they on them. They belong to
  // no district and count towards no target.
  let pitCount=0;
  if(window.cityWidePavementPlan&&window.cityWidePavementsEnabled()&&climate.pits){
   const kinds=climate.pits.species,total=kinds.reduce((n,q)=>n+q[1],0);
   for(const q of window.cityWidePavementPlan().pits){
    let at=randomAfter(seed,':pit-tree:'+q.key)*total,asset=kinds[kinds.length-1][0];for(const [id,weight]of kinds){at-=weight;if(at<=0){asset=id;break;}}
    const base=window.cityPropSize(asset),p={asset,x:q.x+q.w/2,y:q.y+q.h/2,w:q.crown,h:q.crown,radius:q.crown/2,kind:'tree',scale:q.crown/base.w,district:'pavement',pit:q.key};
    stamp(p,canopy,false);existing.push(p);indexPlant(treeIndex,p);objects.push(p);pitCount++;
   }
  }
  const trees=existing.slice(),understory=existingShrubs.slice(),candidates=[];let plantable=0;
  for(let r=minR;r<minR+rows;r++)for(let c=minC;c<minC+cols;c++){
   if(![0,3,4,5].includes(surfaceTypeAt(c,r))&&!bedAt(c+.5,r+.5,0))continue;
   for(const dy of [.25,.75])for(const dx of [.25,.75])if(safe(c+dx,r+dy,.04))plantable+=.25;
   for(let k=0;k<4;k++){const id=c+','+r+':'+k,x=c+(k%2+.5)/2+(randomAfter(seed,':x:'+id)-.5)*.35,y=r+(Math.floor(k/2)+.5)/2+(randomAfter(seed,':y:'+id)-.5)*.35,grove=randomAfter(seed,':grove:'+Math.floor(c/4)+','+Math.floor(r/4));candidates.push({x,y,id,z:zones[(r-minR)*cols+c-minC]-1,order:randomAfter(seed,':order:'+id)*.45+grove*.55});}
  }
  candidates.sort((a,b)=>a.order-b.order);let treeCount=0,shrubCount=0;
  for(const c of candidates){
   const zone=stats[c.z]||{name:'park',bed:true};if(!zone.bed&&zone.canopy>=zone.land*zone.target)continue;
   const asset=climateTree(randomAfter(speciesPrefix,':'+c.id)),base=window.cityPropSize(asset),stands=window.cityTreeStands(asset);
   // Life stages retain source proportions, with crowns up to 8.2-9.7 m.
   const ages=randomAfter(seed,':age:'+c.id)<.7?[1.7,1.35,1]:[1.35,1,1.7];
   for(const scale of ages){const w=base.w*scale,h=base.h*scale,radius=Math.max(w,h)/2;
    // A crown is planted by its middle and keeps its circle clear. A tree
    // that stands is planted by its foot: its whole picture keeps clear of
    // what a crown keeps clear of, and its foot keeps its distance from the
    // other trees as a crown as wide as it would, so a stand of spruce
    // closes up, each tree in front of the ones north of it.
    const x=c.x+(stands?(.5-stands[0])*w:0),y=c.y+(stands?(.5-stands[1])*h:0),cover=stands?discs(x,y,w,h):{r:radius,at:[[x,y]]},reach=stands?w/2:radius;
    if(!cover.at.every(q=>safe(q[0],q[1],cover.r)&&!baselineUnderIndex.near(q[0],q[1],cover.r+.04).some(t=>Math.hypot(q[0]-t.x,q[1]-t.y)<cover.r+t.radius+.04))||treeIndex.near(c.x,c.y,Math.max(.5,reach)).some(t=>Math.hypot(c.x-t.x,c.y-t.y)<Math.max(.5,(reach+t.radius)*(zone.name==='park'&&climate.spacing||.88))))continue;
    const p={asset,x,y,w,h,radius,kind:'tree',scale,district:zone.name};if(stands)p.stands=[c.x,c.y];
    stamp(p,canopy,true);trees.push(p);indexPlant(treeIndex,stands?{x:c.x,y:c.y,radius:reach}:p);objects.push(p);treeCount++;break;
   }
   if(treeCount>=1600)break;
  }
  // House yards (maps/city-lot-fences.js): no bushes scattered over the lawn.
  // They stand in clumps of two to four at the house's front and side walls,
  // where we see the wall's foot, and here and there along the yard's
  // boundary. They count towards the shrub cover like any other.
  let yardShrubs=0,yardShrubArea=0;
  const yardPlan=window.cityLotFencePlan?window.cityLotFencePlan():null;
  if(yardPlan){
   const roll=k=>randomAfter(seed,':yard-bush:'+k),ground=(c,r)=>[0,3,4,5].includes(surfaceTypeAt(c,r));
   // As `safe` above, but a bush may stand right against the wall it belongs
   // to, and there it may reach over the strip of grass a pavement leaves
   // beside a plot (a fifth of a tile; maps/city-textures.js, STRIP_WALK).
   const beside=(x,y,radius,wall)=>{
    const c=Math.floor(x),r=Math.floor(y);if(!ground(c,r))return false;
    for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++)if(!ground(c+dx,r+dy)&&rectDistance(x,y,{x:c+dx,y:r+dy,w:1,h:1})<radius+(wall&&surfaceTypeAt(c+dx,r+dy)===SURFACE_FOOTPATH?-.14:.06))return false;
    if(blockedIndex.near(x,y,radius+.10).some(a=>!(wall&&a.x===wall.x&&a.y===wall.y&&a.w===wall.w&&a.h===wall.h)&&rectDistance(x,y,a)<radius+a.clearance))return false;
    return !pathIndex.near(x,y,radius+.31).some(p=>pathDistance(x,y,p.a,p.b)<radius+.31);
   };
   const put=(x,y,size,wall,yard)=>{
    const radius=size/2;
    if(shrubCount>=1600||!beside(x,y,radius,wall)||underIndex.near(x,y,radius+.3).some(p=>Math.hypot(x-p.x,y-p.y)<(radius+p.radius)*.7)||treeIndex.near(x,y,.22).some(p=>Math.hypot(x-p.x,y-p.y)<.22))return false;
    const p={asset:'bush',x,y,w:size,h:size,radius,kind:'understory',yard},area=stamp(p,shrubs,false);shrubArea+=area;yardShrubArea+=area;understory.push(p);indexPlant(underIndex,p);objects.push(p);shrubCount++;yardShrubs++;return true;
   };
   for(const p of lots){
    const key=[p.b.col,p.b.row,p.b.w||1,p.b.h||1].join(','),yard=yardPlan.yards[key];if(!yard)continue;
    const wall={x:(p.cx-p.worldW/2)/TILE,y:(p.cy-p.worldH/2)/TILE,w:p.worldW/TILE,h:p.worldH/TILE},front=(p.front||0)/90;
    // Sides as 0 south, 1 west, 3 east. The north wall's foot is hidden by the roof.
    // Where the plot ends at the wall's foot, the bush stands on the plot's last strip.
    const south=wall.y+wall.h,east=wall.x+wall.w,inside=.02;
    const at=(side,t,out)=>side===0?[wall.x+t*wall.w,Math.min(south+out,Math.floor(south)+1-inside)]:side===1?[Math.max(wall.x-out,Math.floor(wall.x)+inside),wall.y+t*wall.h]:[Math.min(east+out,Math.floor(east)+1-inside),wall.y+t*wall.h];
    for(const side of [0,1,3]){
     const length=side===0?wall.w:wall.h*.5,clumps=side===front?Math.max(1,Math.round(length/1.5)):Math.round(length/2.2+roll(key+':n:'+side)*.7);
     for(let j=0;j<clumps;j++){
      const id=key+':'+side+':'+j,centre=roll(id),count=2+Math.floor(roll(id+':k')*3);
      for(let i=0;i<count;i++){
       const size=.2+.3*Math.pow(roll(id+':s'+i),1.5),along=(side===0?.1+.8*centre:.5+.42*centre)+(i-(count-1)/2)*(.18+.07*roll(id+':g'+i))/(side===0?wall.w:wall.h);
       if(along<.03||along>.97)continue;
       const [x,y]=at(side,along,size/2+.02+.07*roll(id+':o'+i));put(x,y,size,wall,key);
      }
     }
    }
   }
   yardPlan.pieces.forEach((q,n)=>{
    if(q.kind==='hedge')return;
    const length=Math.hypot(q.x1-q.x0,q.y1-q.y0),ux=(q.x1-q.x0)/length,uy=(q.y1-q.y0)/length,id=q.houses[0]+':line:'+n;
    for(let d=.18,i=0;d<length-.12;d+=.26+.41*roll(id+':d'+i),i++){
     if(roll(id+':p'+i)>=.3)continue;
     const size=.2+.26*Math.pow(roll(id+':s'+i),1.5),off=size/2+.07,way=roll(id+':w'+i)<.5?1:-1;
     // North of a boundary that runs east-west a bush stands clear of the face we see.
     for(const sign of [way,-way]){const far=off+(!q.vertical&&sign<0?q.height/6*yardPlan.seen:0);if(put(q.x0+ux*d-uy*sign*far,q.y0+uy*d+ux*sign*far,size,null,q.houses[0]))break;}
    }
   });
  }
  const shrubShare=climate.shrubs||.08,shrubTarget=plantable*shrubShare;
  // The rest of the map is planted as before: a bush that would have stood
  // on a yard's lawn still takes its turn and its share of the budgets, in
  // place of the yard's own.
  let sparedArea=-yardShrubArea,sparedCount=-yardShrubs;
  for(const c of candidates){
   if(shrubArea+sparedArea>=shrubTarget||shrubCount+sparedCount>=1600)break;
   if(randomAfter(seed,':bed:'+Math.floor(c.x/2)+','+Math.floor(c.y/2))>.6)continue;
   const gardenEdge=lots.some(p=>c.x>=p.lot.x/TILE&&c.x<=(p.lot.x+p.lot.w)/TILE&&Math.min(Math.abs(c.y-p.lot.y/TILE),Math.abs(c.y-(p.lot.y+p.lot.h)/TILE))<.55);
   // A bush is small, middling or big (owner, 2026-12-09: "of similar size"):
   // 0.8 to 3.2 times its picture's size (1.2 to 4.8 m: a shrub, or several
   // grown together), so far fewer of them for the same cover. Its outline is
   // cut inside that box (maps/city-textures.js), so it looks smaller than it.
   const asset=gardenEdge&&randomAfter(seed,':hedge:'+c.id)<.35?'hedge':'bush',full=window.cityPropSize(asset),kind=randomAfter(seed,':bush-kind:'+c.id),in_=randomAfter(seed,':bush-size:'+c.id);
   const k=asset!=='bush'?1:kind<.3?.8+.4*in_:kind<.7?1.3+.7*in_:2.2+1.0*in_,s={w:full.w*k,h:full.h*k},radius=Math.max(s.w,s.h)/2;
   if(!safe(c.x,c.y,radius)||underIndex.near(c.x,c.y,radius+.06).some(p=>Math.hypot(c.x-p.x,c.y-p.y)<radius+p.radius+.06)||treeIndex.near(c.x,c.y,.22).some(p=>Math.hypot(c.x-p.x,c.y-p.y)<.22))continue;
   if(yardPlan&&window.cityLotYardAt(Math.floor(c.x),Math.floor(c.y))){sparedArea+=Math.PI*s.w*s.h/4;sparedCount++;continue;}
   const p={asset,x:c.x,y:c.y,w:s.w,h:s.h,radius,kind:'understory'};shrubArea+=stamp(p,shrubs,false);understory.push(p);indexPlant(underIndex,p);objects.push(p);shrubCount++;
  }
  const desired=stats.reduce((a,s)=>a+s.target*s.land,0),actual=stats.reduce((a,s)=>a+s.canopy,0);
  const report={climate:climate.id,landTiles:land,plantableTiles:plantable,canopyTargetPct:100*desired/Math.max(1,land),canopyPct:100*actual/Math.max(1,land),shrubTargetPct:100*shrubShare,shrubPctOfPlantable:plantable?100*shrubArea/plantable:0,addedTrees:treeCount,addedShrubs:shrubCount,streetTrees:streetCount,pitTrees:pitCount,streetCanopyPct:100*streetArea/Math.max(1,land),districts:stats.filter(s=>s.land).map(s=>({...s,canopyPct:100*s.canopy/s.land,reached:s.canopy>=s.land*s.target*.98})),limitedBy:actual<desired*.98?(treeCount>=1600?'tree rendering budget':'safe planting space and crown spacing'):null,shrubLimitedBy:shrubArea<shrubTarget*.98?(shrubCount>=1600?'shrub rendering budget':'safe planting beds'):null};
  if(yardPlan){
   report.yardShrubs=yardShrubs;report.yardLawnShrubsSpared=sparedCount+yardShrubs;
   if(shrubArea<shrubTarget*.98)report.shrubLimitedBy=shrubCount+sparedCount>=1600?'shrub rendering budget':shrubArea+sparedArea>=shrubTarget*.98?'house lawns kept clear':'safe planting beds';
  }
  cache={revision:window.citySceneryRevision?window.citySceneryRevision():0,tiles:CITY_TILES,buildings:BUILDINGS,trees:TREES,climate:climate.id,objects,report};return objects;
 };
 window.cityVegetationReport=function(){window.cityVegetationPlan();return cache.report;};
})();
