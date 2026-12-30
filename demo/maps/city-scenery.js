/* Deterministic visual planning from the shipped OD matrix. No demand is changed. */
(function(){
 'use strict';
 const identity=b=>[b.col,b.row,b.w||1,b.h||1].join(',');
 function random(seed){let h=2166136261;for(const c of String(seed))h=Math.imul(h^c.charCodeAt(0),16777619);return (h>>>0)/4294967296;}
 const area=b=>(b.w||1)*(b.h||1);
 function nearest(point,centres){
  const distances=Object.entries(centres).map(([id,p])=>[id,(point[0]-p[0])**2+(point[1]-p[1])**2]);
  const best=Math.min(...distances.map(p=>p[1])),ties=distances.filter(p=>Math.abs(p[1]-best)<1e-9);
  return Object.fromEntries(ties.map(p=>[p[0],1/ties.length]));
 }
 // Allocation preserves every site's final incoming + outgoing activity. A
 // parcel's original area allocates demand; its rendered building area is the
 // denominator used later to choose an appropriate intensity of land use.
 function allocate(buildings,demand,centres){
  const sites=Object.fromEntries(Object.keys(centres).sort().map(id=>[id,{activity:0,mass:0}]));
  for(const [od,value]of Object.entries(demand||{})){
   if(!Number.isFinite(value)||value<0)continue;
   for(const id of od.split('|'))if(sites[id])sites[id].activity+=value;
  }
  const plots=buildings.map(b=>{
   let shares=Object.fromEntries(Object.entries(b.demandShares||{}).filter(([id,v])=>sites[id]&&Number.isFinite(v)&&v>0));
   const explicit=Object.keys(shares).length>0,total=Object.values(shares).reduce((a,v)=>a+v,0);
   shares=explicit?Object.fromEntries(Object.entries(shares).map(([id,v])=>[id,v/total])):nearest([b.col+(b.w||1)/2,b.row+(b.h||1)/2],centres);
   return {key:identity(b),area:area(b),shares,source:explicit?'generator-entrances':'estimated-catchment',activity:0};
  });
  // A legacy catchment may have no parcel centre in it. Associate its nearest
  // parcel rather than silently dropping that site's demand from the picture.
  for(const [id,site]of Object.entries(sites)){
   let masses=plots.map(p=>p.area*(p.shares[id]||0));
   if(!masses.some(v=>v>0)&&plots.length){
    const p=centres[id],best=buildings.reduce((at,b,i)=>{
     const d=(b.col+(b.w||1)/2-p[0])**2+(b.row+(b.h||1)/2-p[1])**2;
     return d<at.d?{i,d}:at;
    },{i:0,d:Infinity});
    plots[best.i].shares[id]=1;plots[best.i].source='estimated-catchment';masses[best.i]=plots[best.i].area;
   }
   site.mass=masses.reduce((a,v)=>a+v,0);
   plots.forEach((p,i)=>p.activity+=site.mass?site.activity*masses[i]/site.mass:0);
  }
  return {sites,plots:Object.fromEntries(plots.map(p=>[p.key,p])),totalActivity:Object.values(sites).reduce((a,s)=>a+s.activity,0)};
 }
 // A plot's use, from how busy it is and two rolls. `own` is the plot's own
 // dice and decides only whether it is civic: schools and clinics stand
 // among everything. `roll` is the zone's (zoneRolls, below) and runs from
 // housing through shops to industry in every band, so that one stretch of
 // the map gets one kind of use. The shares of each use are what they were
 // when one roll decided all: busy 55% dense housing, 38% commercial, 7%
 // civic; middling 48% housing, 28% commercial, 14% civic, 10% industrial;
 // quiet 68% housing, 24% industrial, 8% civic.
 function purpose(intensity,roll,own){
  if(intensity>=1.25)return own<.07?'civic':roll<.55/.93?'residential-dense':'commercial';
  if(intensity>=.85)return own<.14?'civic':roll<.48/.86?'residential':roll<.76/.86?'commercial':'industrial';
  return own<.08?'civic':roll<.68/.92?'residential':'industrial';
 }
 // Reviewed roof/façade types from the formerly unclassified reference crops.
 // Keep future unreviewed sprites unclassified rather than guessing their use.
 const reviewedFamilies={
  'ref-small-01':'residential','ref-small-02':'residential',
  'ref-small-03':'commercial','ref-small-04':'commercial','ref-small-05':'commercial',
  'ref-small-06':'commercial','ref-small-07':'commercial','ref-small-08':'commercial',
  'ref-small-09':'commercial','ref-small-10':'civic','ref-small-11':'residential',
  'ref-small-12':'residential','ref-small-13':'residential','ref-small-14':'residential',
  'ref-square-01':'commercial','ref-square-02':'commercial','ref-square-03':'residential',
  'ref-square-04':'commercial','ref-square-05':'residential','ref-square-06':'commercial',
  'ref-complex-01':'residential-dense','ref-complex-02':'civic',
  'ref-complex-03':'commercial','ref-complex-04':'residential-dense','ref-complex-05':'civic',
  'ref-stepped-01':'commercial','ref-stepped-02':'commercial',
  'ref-stepped-03':'commercial','ref-stepped-04':'commercial',
  'ref-medium-01':'commercial','ref-medium-02':'commercial','ref-medium-03':'commercial',
  'ref-medium-04':'commercial','ref-medium-05':'industrial','ref-medium-06':'commercial',
  'ref-roof-large-01':'residential','ref-roof-large-02':'residential',
  'ref-roof-large-03':'residential','ref-roof-large-04':'commercial',
  'ref-roof-large-05':'industrial','ref-roof-large-06':'commercial',
  // Single houses whose names put them with the flats.
  'ref-res-wide-04':'residential','brick-apartments':'residential'
 };
 // The detached single houses: the house series and those of the older
 // pictures that show one (read by eye, 2026-12-29). Such a house stands in a
 // garden (cityBuildingsCrowd, maps/city-lot-details.js).
 const SINGLE_HOUSES=new Set(['ref-res-mixed-02','ref-res-mixed-03','ref-res-mixed-04','ref-res-standard-06','ref-res-standard-07','ref-res-wide-04','row-houses','brick-apartments','townhouse']);
 window.citySingleHouse=id=>/^(house|whole-house)-/.test(id)||SINGLE_HOUSES.has(id);
 function family(id,info){
  if(reviewedFamilies[id])return reviewedFamilies[id];
  if(/apartment|residence|ref-courtyard|ref-res-wide|residential-block/.test(id))return 'residential-dense';
  if(info.theme&&info.theme!=='mixed')return info.theme;
  // Warehouse/greenhouse contain "house" but are not domestic housing.
  if(/warehouse|industrial|workshop|depot|factory|utility|garage|greenhouse/.test(id))return 'industrial';
  if(/house|terrace|cottage|rowhouse/.test(id))return 'residential';
  if(/civic|university|pavilion|court|school|clinic/.test(id))return 'civic';
  // Unclassified reference sprites have no reliable use: do not invent one
  // just to fill a high-activity parcel with arbitrary artwork.
  if(info.theme==='mixed')return null;
  return 'commercial';
 }
 function compatible(wanted,actual){return wanted===actual||wanted==='residential'&&actual==='residential-dense';}
 window.citySceneryPolicy={allocate,purpose,family,compatible,identity};
 window.cityBuildingOccupiedFraction=id=>(window.cityBuildingOccupiedFractions||{})[id]||1;
 let context,revision=0,scene;
 window.cityInvalidateScenery=function(){context=null;scene=null;revision++;};
 window.citySceneryContext=function(){
  const climate=CITY_TILES&&CITY_TILES.climate;
  if(context&&context.tiles===CITY_TILES&&context.buildings===BUILDINGS&&context.demand===DEMAND&&context.graph===GRAPH&&context.nodes===GRID_NODES&&context.trees===TREES&&context.climate===climate)return context;
  const centres={};
  for(const [id,stops]of Object.entries(GRAPH.places)){
   const points=stops.map(s=>GRID_NODES[s]).filter(Boolean);
   if(points.length)centres[id]=[0,1].map(axis=>points.reduce((n,p)=>n+p[axis]+.5,0)/points.length);
  }
  const allocation=allocate(BUILDINGS,DEMAND,centres);
  const seed=String(random(JSON.stringify([CITY_TILES.minCol,CITY_TILES.minRow,CITY_TILES.surfaceType])));
  context={...allocation,revision:++revision,seed,tiles:CITY_TILES,buildings:BUILDINGS,demand:DEMAND,graph:GRAPH,nodes:GRID_NODES,trees:TREES,climate};
  return context;
 };
 window.citySceneryRevision=()=>window.citySceneryContext().revision;
 window.cityPlotDemand=b=>window.citySceneryContext().plots[identity(b)]||{activity:0,area:area(b),source:'unassigned'};
 // Zoning (owner, 2026-12-29). A plot's use was one roll of the dice per
 // plot, so a warehouse stood between houses. The zone's roll follows a slow
 // field over the map (value noise, ZONE tiles between its points), with a
 // little of the plot's own dice left in it for the odd shop among houses.
 // The rolls are then ranked over the map's plots, so they stay evenly
 // spread and the city keeps its shares of each use.
 const ZONE=18,OWN_DICE=.1;
 function zoneRolls(ctx){
  if(ctx.zoneRolls)return ctx.zoneRolls;
  const Z=ZONE,O=OWN_DICE;
  const at=(i,j)=>random(ctx.seed+':zone:'+i+','+j),ease=t=>t*t*(3-2*t);
  const field=(x,y)=>{const i=Math.floor(x/Z),j=Math.floor(y/Z),u=ease(x/Z-i),v=ease(y/Z-j);
   return (at(i,j)*(1-u)+at(i+1,j)*u)*(1-v)+(at(i,j+1)*(1-u)+at(i+1,j+1)*u)*v;};
  const plots=BUILDINGS.map(b=>{const key=identity(b);return {key,v:field(b.col+(b.w||1)/2,b.row+(b.h||1)/2)*(1-O)+random(ctx.seed+':zone-own:'+key)*O};});
  plots.sort((a,b)=>a.v-b.v||(a.key<b.key?-1:1));
  return ctx.zoneRolls=Object.fromEntries(plots.map((p,i)=>[p.key,(i+.5)/plots.length]));
 }
 window.cityPlotPurpose=(b,intensity)=>{const ctx=window.citySceneryContext(),roll=zoneRolls(ctx)[identity(b)];return purpose(intensity,roll===undefined?.5:roll,random(ctx.seed+':purpose:'+identity(b)));};
 // The same stage is used by old maps and newly exported cities. Planners
 // reserve gates/driveways first, then pack lots, surfaces and vegetation.
 window.cityScenePlan=function(){
  const ctx=window.citySceneryContext();if(scene&&scene.revision===ctx.revision)return scene;
  const street=window.cityStreetArtworkPlan(),access=window.cityBuildingAccessPlan();
  const lots=Object.fromEntries(BUILDINGS.map(b=>{const key=identity(b);return [key,window.cityBuildingLotPlan(b,access.fronts[key])];}));
  const surfaces=window.cityPavementPlan(),vegetation=window.cityVegetationPlan();
  scene={version:1,revision:ctx.revision,access,street,lots,surfaces,vegetation,demand:ctx};
  return scene;
 };
})();
