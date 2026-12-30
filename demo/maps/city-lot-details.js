/* Appearance-only lot packing, using complete fixed-size sprites and reserved access. */
(function(){
 'use strict';
 // The actual main sprite owns the setting, including legacy/fallback artwork.
 // Semantic groups span texture variants and both building/prop versions.
 function group(id){
  if(/greenhouse|glasshouse/.test(id))return 'greenhouse';
  if(/kiosk/.test(id))return 'kiosk';
  if(/garden-shed/.test(id))return 'garden-shed';
  return id;
 }
 window.cityLotFillerPolicy=function(p){
  const info=id=>window.cityTextureAssetInfo(id),family=id=>window.citySceneryPolicy.family(id,info(id));
  const mainFamily=family(p.id)||p.theme,theme=mainFamily==='residential-dense'?'residential':mainFamily;
  const profile=group(p.id)==='greenhouse'?'horticulture':mainFamily==='residential-dense'?'housing':theme==='residential'?'home':theme;
  const palettes={
   home:['lot-garden-shed','lot-greenhouse','lot-vegetable-bed','lot-flower-bed','lot-picnic-table','lot-flower-bed','bush'],
   housing:['lot-flower-bed','bench','trash-bin','bush','lot-flower-bed'],
   commercial:['lot-flower-bed','bench','lot-dumpster','lot-picnic-table','lot-flower-bed','trash-bin'],
   civic:['lot-flower-bed','bench','lot-picnic-table','bush','lot-flower-bed'],
   industrial:['lot-dumpster','lot-pallets','lot-crates','utility-box','hvac','lot-pallets','lot-crates'],
   horticulture:['lot-garden-shed','lot-greenhouse','lot-vegetable-bed','lot-flower-bed','bush','lot-vegetable-bed']
  };
  function allows(id,role){
   const g=group(id);
   if(g==='greenhouse'||g==='garden-shed')return profile==='home'||profile==='horticulture';
   if(g==='kiosk')return theme==='commercial'&&profile!=='horticulture';
   if(id==='lot-vegetable-bed')return profile==='home'||profile==='horticulture';
   if(['lot-pallets','lot-crates'].includes(id))return profile==='industrial';
   if(role!=='annex')return true;
   if(profile==='horticulture')return false;
   if(id==='garage-row')return ['home','housing','industrial'].includes(profile);
   if(id==='garden-office'&&profile==='industrial')return true; // Yard administration.
   const f=family(id);
   if(f!==mainFamily)return false;
   // Named specialist facilities should not become unrelated campus annexes.
   const kind=s=>/office/.test(s)?'office':/clinic|hospital/.test(s)?'health':/school|university/.test(s)?'education':null;
   const a=kind(p.id),b=kind(id);
   return !a||!b||a===b;
  }
  function limit(id){
   const g=group(id);
   if(['kiosk','greenhouse','garden-shed','utility-box'].includes(g))return 1;
   if(id==='garage-row')return 2;
   if(info(id).category==='building')return 1;
   if(['lot-pallets','lot-crates'].includes(id))return 4;
   return 2;
  }
  return {theme,profile,group,allows,limit,palette:palettes[profile]||palettes.commercial};
 };
 // How close two buildings may stand (owner, 2026-12-29: two blocks stood
 // side by side a metre apart; then, with a first rule in, "some buildings
 // are still too close": near-square ones, which have no long side).
 // - Side by side (east and west of each other) the gap is at least the
 //   lesser of a building's height and its width across the gap, and of the
 //   two buildings the smaller figure counts.
 // - One behind the other, ground must show between their pictures: the
 //   wall the nearer one hides is ground too, so that is distance enough.
 // - End to end they may stand close: where the side each turns to the
 //   other is its short one, two thirds of its other side at most (SHORT).
 // - Corner to corner does not count: the two must face each other along a
 //   quarter of the shorter facing side (FACING).
 // A building is its picture's rectangle and `tall`, its height (map units);
 // its footprint is the picture without the strip of wall at the top.
 // - A detached single house (`house`, citySingleHouse) stands in a garden:
 //   a tile clear of any building beside it and half a tile of ground
 //   showing before or behind it, whichever sides face and however little of
 //   them (owner, 2026-12-29: "a big single family house shouldn't be
 //   squeezed between other buildings").
 // `plot`: o is a neighbouring plot, not a building. Its further buildings
 // are not known here, so r keeps the whole of its own distance from the
 // plot's edge unless it turns a short side to it: then whatever stands
 // there, either both ends are short or the other keeps its distance too.
 const WALL_SHOWN=.55,GROUND_SHOWS=.25,SHORT=2/3,FACING=.25,GARDEN=1,GARDEN_SHOWS=.5; // WALL_SHOWN is the camera's (maps/city-light.js); GROUND_SHOWS in tiles
 window.cityBuildingTall=(id,pictureHeight)=>{const f=(window.cityBuildingFacades||{})[id];return f?(f[1]-f[0])*pictureHeight/WALL_SHOWN:pictureHeight*.5;};
 window.cityBuildingsCrowd=function(r,o,plot){
  const foot=k=>{const strip=k===o&&plot?0:Math.min(k.h*.6,(k.tall||0)*WALL_SHOWN);return {y:k.y+strip,h:k.h-strip};},R=foot(r),O=foot(o),who=plot?[[r,R]]:[[r,R],[o,O]];
  // Side by side: the facing sides are the footprints' depths.
  let gap=Math.max(r.x,o.x)-Math.min(r.x+r.w,o.x+o.w),share=Math.min(R.y+R.h,O.y+O.h)-Math.max(R.y,O.y);
  const garden=r.house||o.house;
  if(garden&&share>0&&gap<TILE*GARDEN-1e-6)return true;
  if(share>FACING*Math.min(...who.map(([,K])=>K.h))&&!who.every(([k,K])=>K.h<=k.w*SHORT)&&
    gap<Math.min(...who.map(([k])=>Math.min(k.tall||k.w,k.w)))-1e-6)return true;
  // One behind the other: the facing sides are the widths.
  gap=Math.max(r.y,o.y)-Math.min(r.y+r.h,o.y+o.h);share=Math.min(r.x+r.w,o.x+o.w)-Math.max(r.x,o.x);
  if(garden&&share>0&&gap<TILE*GARDEN_SHOWS-1e-6)return true;
  return share>FACING*Math.min(...who.map(([k])=>k.w))&&!who.every(([k,K])=>k.w<=K.h*SHORT)&&gap<TILE*GROUND_SHOWS-1e-6;
 };
 window.cityLotFillerPlan=function(b,p,options){
  const {random,seed,buildingIds,buildingSize}=options,objects=[],taken=options.reserved.slice(),L=p.lot,m=TILE*.06;
  const policy=window.cityLotFillerPolicy(p),used=new Map([[policy.group(p.id),1]]);
  const info=id=>window.cityTextureAssetInfo(id),overlap=(a,b)=>a.x<b.x+b.w-1e-6&&a.x+a.w>b.x+1e-6&&a.y<b.y+b.h-1e-6&&a.y+a.h>b.y+1e-6;
  const size=id=>{const e=info(id);return e.category==='building'?buildingSize(id):window.cityPropSize(id);};
  const back=(x,y)=>p.front===0?y<p.cy:p.front===180?y>p.cy:p.front===90?x>p.cx:x<p.cx;
  const available=(id,role)=>policy.allows(id,role)&&(['boundary','parked-vehicle'].includes(role)||(used.get(policy.group(id))||0)<policy.limit(id));
  // Buildings keep their distance (cityBuildingsCrowd, above). `built`: this
  // plot's building, those of the plots around it and the further ones
  // placed so far; a neighbouring plot's edge is kept clear as well.
  const built=[{x:p.cx-p.worldW/2,y:p.cy-p.worldH/2,w:p.worldW,h:p.worldH,tall:window.cityBuildingTall(p.id,p.ih),house:window.citySingleHouse(p.id)},...(options.near||[])];
  function add(id,cx,cy,angle=0,role='detail'){
   const limited=role!=='boundary'&&role!=='parked-vehicle',g=policy.group(id);
   if(!available(id,role))return false;
   if((info(id).category==='building'||['lot-garden-shed','lot-greenhouse'].includes(id))&&
     (angle!==0||!window.cityBuildingViewApproved(id,info(id))))return false;
   const view=window.cityPropView(id,angle),s=info(id).category==='building'?size(id):view;
   angle=view.angle;
   const w=s.w*TILE,h=s.h*TILE,vertical=Math.abs(angle%180)===90;
   const rect={x:cx+view.offsetX*TILE-(vertical?h:w)/2,y:cy+view.offsetY*TILE-(vertical?w:h)/2,w:vertical?h:w,h:vertical?w:h};
   if(rect.x<L.x+m-1e-6||rect.y<L.y+m-1e-6||rect.x+rect.w>L.x+L.w-m+1e-6||rect.y+rect.h>L.y+L.h-m+1e-6||taken.some(a=>overlap(rect,a)))return false;
   const stands=info(id).category==='building'?{...rect,tall:window.cityBuildingTall(id,h),house:window.citySingleHouse(id)}:null;
   if(stands&&(built.some(o=>window.cityBuildingsCrowd(stands,o))||(options.plots||[]).some(o=>window.cityBuildingsCrowd(stands,o,true))))return false;
   // A row of garages needs a car's length of free ground in front of its
   // doors, for its forecourt (maps/city-driveways.js); without it there is
   // no row (owner, 2026-12-29: garages stood on the grass).
   const court=id==='garage-row'&&role==='annex'?{x:rect.x,y:rect.y+rect.h,w:rect.w,h:TILE*.6}:null;
   if(court&&(court.y+court.h>L.y+L.h-m+1e-6||taken.some(a=>overlap(court,a))))return false;
   // Nor is there a row whose cars could not leave: a lane must lead from
   // the forecourt to a drive or a pavement, and no later building may
   // stand in it (3002: a forecourt shut in between its row and a pond).
   if(stands&&options.wayOut){
    const shape=o=>o.id==='garage-row'?{...o.bounds,garage:true}:o.bounds,rows=[...objects.filter(o=>info(o.id).category==='building').map(shape),shape({id,bounds:rect})];
    if(rows.some(r=>r.garage)&&!options.wayOut(rows))return false;
   }
   objects.push({id,viewAsset:view.asset,worldAngle:view.heading,viewOffsetX:view.offsetX,viewOffsetY:view.offsetY,cameraMode:view.mode,x:cx-w/2,y:cy-h/2,w,h,angle,role,bounds:rect});taken.push({...rect});if(stands)built.push(stands);if(court)taken.push(court);if(limited)used.set(g,(used.get(g)||0)+1);return true;
  }
  function fit(id,role){
   if(!available(id,role))return false;
   const s=size(id),w=s.w*TILE,h=s.h*TILE,gap=role==='annex'?m:TILE*.16;
   if(w>L.w-2*gap||h>L.h-2*gap)return false;
   const xs=[L.x+gap+w/2,L.x+L.w-gap-w/2],ys=[L.y+gap+h/2,L.y+L.h-gap-h/2],candidates=[];
   for(let x=xs[0]+TILE*.5;x<xs[1];x+=TILE*.5)xs.push(x);
   for(let y=ys[0]+TILE*.5;y<ys[1];y+=TILE*.5)ys.push(y);
   // A garage row is also tried as low on the plot as its forecourt allows.
   if(id==='garage-row'&&role==='annex')for(const d of [.8,.6]){const y=ys[1]-TILE*(d+.01);if(y>ys[0])ys.push(y);}
   for(const x of xs)for(const y of ys){
    if(role==='rear'&&!back(x,y))continue;
    const edge=Math.min(x-L.x,L.x+L.w-x,y-L.y,L.y+L.h-y)/TILE;
    candidates.push({x,y,score:(back(x,y)?0:3)+edge+random(seed+':anchor:'+id+':'+x+','+y)*.3});
   }
   candidates.sort((a,b)=>a.score-b.score);
   for(const c of candidates)if(add(id,c.x,c.y,0,role))return true;
   return false;
  }
  const material=window.cityLotSurface(b,p.front),parking=material==='parking-surface'?window.cityParkingPlan(b,p.front):null;
  if(parking){
   // Parked vehicles are the cars that drive (maps/private-car-data.js): the
   // same models and colours in the same shares, a works yard with more vans
   // and pickups. They stand nose in, towards the building, as is usual in
   // North America; one in ten was backed in (owner, 2026-11-30).
   const cars=window.cityCarSpriteData&&window.cityCarSpriteData.appearance;
   const pick=(weights,r)=>{const keys=Object.keys(weights);let at=r*keys.reduce((n,key)=>n+weights[key],0);for(const key of keys){at-=weights[key];if(at<=0)return key;}return keys[keys.length-1];};
   parking.bays.forEach((bay,i)=>{
    if(random(seed+':parked:'+i)>.62)return;
    const vanChance=policy.theme==='industrial'?.65:policy.theme==='commercial'?.12:.04;
    const works=random(seed+':van:'+i)<vanChance,id=works?'lot-service-van':'lot-parked-car';
    if(!add(id,bay.x+bay.w/2,bay.y+bay.h/2,bay.angle,'parked-vehicle')||!cars)return;
    const model=works?(random(seed+':works:'+i)<.6?'van':'pickup'):pick({...cars.weights,van:0},random(seed+':model:'+i));
    let colour=pick(cars.profiles[cars.models[model].profile],random(seed+':colour:'+i));
    if(colour==='other')colour=pick(cars.other,random(seed+':other:'+i));
    // A bay's angle is the way its nose-in car points, clockwise from north;
    // a car's heading is clockwise from east.
    objects[objects.length-1].car={model,colour:cars.palette[colour],heading:(bay.angle+270+(random(seed+':backed:'+i)<.1?180:0))%360};
   });
   taken.push(...parking.reserved);
  }
  const lotArea=L.w*L.h;let covered=p.worldW*p.worldH;
  // A further building has its main building's roof look where one fits
  // (maps/city-textures.js, cityRoofLook), and of those the biggest.
  const look=window.cityRoofLook?window.cityRoofLook(p.id):null,alike=id=>look&&window.cityRoofLook(id)===look?0:1;
  const annexes=buildingIds.filter(id=>(id!==p.id||id==='garage-row')&&policy.allows(id,'annex')&&
    (!info(id).front||info(id).front===0)).sort((a,b)=>{const A=size(a),B=size(b);return alike(a)-alike(b)||B.w*B.h-A.w*A.h;});
  if(covered/lotArea<.68)for(let n=0;n<3&&covered/lotArea<.72;n++){
   let placed=false;
   for(const id of annexes){const s=size(id);if(s.w*s.h<.4)continue;if(fit(id,'annex')){covered+=s.w*s.h*TILE*TILE;placed=true;break;}}
   if(!placed)break;
  }
  // Paths between this plot's buildings stay clear of the smaller details.
  if(options.connect)taken.push(...options.connect(objects.filter(o=>info(o.id).category==='building').map(o=>o.id==='garage-row'?{...o.bounds,garage:true}:o.bounds)));
  const palette=policy.palette,count=Math.min(14,Math.max(3,Math.ceil(lotArea/TILE/TILE*.3)));
  for(let i=0;i<count;i++){
   const id=palette[Math.floor(random(seed+':detail:'+i)*palette.length)];
   const role=['lot-dumpster','lot-pallets','lot-crates','utility-box','hvac','lot-garden-shed','lot-greenhouse'].includes(id)?'rear':'garden';
   fit(id,role);
  }
  // Thin top-cap textures follow property boundaries, with gaps wherever an
  // entrance, building or driveway crosses the fence. Never rotate buildings.
  // (A house's yard has its own boundary, drawn from the side: maps/city-lot-fences.js.)
  if(['industrial','horticulture'].includes(policy.profile)&&random(seed+':fenced')<.42){
   const id=policy.profile==='industrial'?'lot-fence-metal':'lot-fence-wood',s=size(id),step=s.w*TILE;
   const boundaries=[
    [L.x+m,L.y+m+s.h*TILE/2+1e-5,L.w-2*m,0],
    [L.x+m,L.y+L.h-m-s.h*TILE/2-1e-5,L.w-2*m,0],
    [L.x+m+s.h*TILE/2+1e-5,L.y+m,L.h-2*m,90],
    [L.x+L.w-m-s.h*TILE/2-1e-5,L.y+m,L.h-2*m,90]
   ];
   for(const [x,y,length,angle]of boundaries)for(let along=step/2;along<=length-step/2;along+=step){
    add(id,x+(angle===0?along:0),y+(angle===90?along:0),angle,'boundary');
   }
  }
  return objects;
 };
})();
