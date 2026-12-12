/* Appearance-only pedestrian access. No map cells, stops or traffic are changed. */
(function(){
 'use strict';let cache;
 const key=(c,r)=>c+','+r,steps=[[0,1],[-1,0],[0,-1],[1,0]];
 const identity=b=>[b.col,b.row,b.w||1,b.h||1].join(',');
 // Which side each building faces and the walk from there to the street. It
 // comes from the map alone, never from which picture stands on the plot, so
 // the choice of pictures may ask for every plot's side (cityBuildingFronts)
 // while plan() below, which needs the pictures' placement, is still running.
 let sideCache;
 function sides(){
  if(sideCache && sideCache.revision===(window.citySceneryRevision?window.citySceneryRevision():0) && sideCache.tiles===CITY_TILES&&sideCache.buildings===BUILDINGS&&sideCache.trees===TREES)return sideCache;
  const blocked=new Set(),bests=[],fronts={},unconnected=[];
  BUILDINGS.forEach(b=>{for(let r=b.row;r<b.row+(b.h||1);r++)for(let c=b.col;c<b.col+(b.w||1);c++)blocked.add(key(c,r));});
  TREES.forEach(t=>blocked.add(key(t.col,t.row)));
  if(window.cityStreetArtworkPlan)window.cityStreetArtworkPlan().props.forEach(p=>blocked.add(key(p.col,p.row)));
  function walk(c,r){const st=surfaceTypeAt(c,r);return st!==null&&st!==undefined&&[0,3,5,6].includes(st)&&!blocked.has(key(c,r));}
  function find(seed){
   if(!walk(seed[0],seed[1]))return null;
   const queue=[seed],parent=new Map([[key(...seed),null]]);
   for(let i=0;i<queue.length&&i<1800;i++){
    const p=queue[i],st=surfaceTypeAt(...p),road=steps.find(d=>ROAD_CELLS.has(key(p[0]+d[0],p[1]+d[1])));
    if(st===SURFACE_FOOTPATH||road){
     const cells=[];let q=key(...p);while(q){cells.push(q.split(',').map(Number));q=parent.get(q);}cells.reverse();
     return {cells,road:st===SURFACE_FOOTPATH?null:road};
    }
    if(Math.abs(p[0]-seed[0])+Math.abs(p[1]-seed[1])>=16)continue;
    for(const d of steps){const n=[p[0]+d[0],p[1]+d[1]],id=key(...n);if(!parent.has(id)&&walk(...n)){parent.set(id,key(...p));queue.push(n);}}
   }return null;
  }
  BUILDINGS.forEach(b=>{
   const w=b.w||1,h=b.h||1,rotate=w>h,size=b.size||0.9;
   const sides=[0,1,2,3]; // south, west, north, east; renderer fits the chosen front
   let best;
   for(const side of sides){
    const vertical=side===1||side===3,span=vertical?h:w,mid=(span-1)/2;
    const offsets=Array.from({length:span},(_,i)=>i).sort((a,b)=>Math.abs(a-mid)-Math.abs(b-mid));
    for(const along of offsets){
     const seed=side===0?[b.col+along,b.row+h]:side===1?[b.col-1,b.row+along]:side===2?[b.col+along,b.row-1]:[b.col+w,b.row+along];
     const route=find(seed);if(!route)continue;
     const score=route.cells.length+Math.abs(along-mid)+(side===(rotate?1:0)?0:0.25);
     if(best&&score>=best.score)continue;
     const cx=b.col+w/2,cy=b.row+h/2;
     // Start beneath the façade so the path meets its visible entrance edge.
     const door=side===0?[cx,cy+h*size*0.44]:side===1?[cx-w*size*0.44,cy]:side===2?[cx,cy-h*size*0.44]:[cx+w*size*0.44,cy];
     const elbow=vertical?[door[0],seed[1]+0.5]:[seed[0]+0.5,door[1]];
     const points=[door,elbow,...route.cells.map(p=>[p[0]+0.5,p[1]+0.5])];
     if(route.road){const end=points[points.length-1];points.push([end[0]+route.road[0]*0.5,end[1]+route.road[1]*0.5]);}
     best={building:identity(b),side,score,cells:route.cells,points};
    }
   }
   bests.push(best||null);
   if(best)fronts[best.building]=best.side*90;else unconnected.push(identity(b));
  });
  sideCache={revision:window.citySceneryRevision?window.citySceneryRevision():0,tiles:CITY_TILES,buildings:BUILDINGS,trees:TREES,bests,fronts,unconnected};return sideCache;
 }
 window.cityBuildingFronts=()=>sides().fronts;
 function plan(){
  if(cache && cache.revision===(window.citySceneryRevision?window.citySceneryRevision():0) && cache.tiles===CITY_TILES&&cache.buildings===BUILDINGS&&cache.trees===TREES)return cache;
  const found=sides(),paths=[],fronts=found.fronts,unconnected=found.unconnected;
  BUILDINGS.forEach((b,index)=>{
   // A copy: the placement below rewrites its points, and sides() keeps the original.
   const best=found.bests[index]&&{...found.bests[index]};
   if(best){
    if(window.cityBuildingPlacement){
      const p=window.cityBuildingPlacement(b,best.side*90);
      // The site gate keeps its original side and along-side position.
      const entry=window.cityBuildingEntrance(p),cx=p.cx/TILE,cy=p.cy/TILE,halfW=p.worldW/TILE/2,halfH=p.worldH/TILE/2;
      const tail=best.points.slice(2),seed=tail[0],L={x:p.lot.x/TILE,y:p.lot.y/TILE,w:p.lot.w/TILE,h:p.lot.h/TILE};
      const door=entry?entry.door.map(v=>v/TILE):best.side===0?[cx,cy+halfH]:best.side===1?[cx-halfW,cy]:best.side===2?[cx,cy-halfH]:[cx+halfW,cy];
      const gate=best.side===0?[seed[0],L.y+L.h]:best.side===1?[L.x,seed[1]]:best.side===2?[seed[0],L.y]:[L.x+L.w,seed[1]];
      const exit=best.side===0?[door[0],Math.min(L.y+L.h-.02,Math.max(door[1]+.08,cy+halfH+.035))]:best.side===1?[Math.max(L.x+.02,Math.min(door[0]-.08,cx-halfW-.035)),door[1]]:best.side===2?[door[0],Math.max(L.y+.02,Math.min(door[1]-.08,cy-halfH-.035))]:[Math.min(L.x+L.w-.02,Math.max(door[0]+.08,cx+halfW+.035)),door[1]];
      const elbow=(best.side===1||best.side===3)?[exit[0],gate[1]]:[gate[0],exit[1]];
      best.points=[door,exit,elbow,gate,...tail];best.siteEntrance=gate;

    }
    paths.push(best);
   }
  });
  cache={revision:window.citySceneryRevision?window.citySceneryRevision():0,tiles:CITY_TILES,buildings:BUILDINGS,trees:TREES,paths,fronts,unconnected};return cache;
 }
 window.cityBuildingAccessPlan=plan;
 window.drawCityBuildingAccess=function(svg){
  if(!window.cityTexturesEnabled())return;
  const g=svgNS('g');g.setAttribute('class','city-building-access');g.setAttribute('pointer-events','none');
  // A front walk ends at the pavement's edge; it is not painted on it
  // (the mask is the drives': maps/city-driveways.js).
  g.setAttribute('mask','url(#city-off-footway-mask)');
  const sites=window.citySitePavingPlan?window.citySitePavingPlan().sites:{};
  plan().paths.forEach(p=>{
   // A paved frontage is the way in; it would cover the walkway anyway.
   if(sites[p.building]&&sites[p.building].frontage)return;
   // A paved yard already reaches the gate: the walkway starts there.
   const b=p.siteEntrance&&BUILDINGS.find(b=>identity(b)===p.building),surface=b&&window.cityLotSurface(b,p.side*90);
   // Beside its own drive the walkway only goes as far as the drive.
   const route=window.cityEntranceRoute?window.cityEntranceRoute(p):p.points;
   // (Not at housing: a house's paving is a patio behind it.)
   const paved=surface&&surface!=='parking-surface'&&!/grass|dirt|weed|empty/.test(surface)&&window.cityBuildingPlacement(b,p.side*90).theme!=='residential';
   const points=paved?route.slice(3):route;
   const el=svgNS('path');el.setAttribute('d',points.map((v,i)=>(i?'L':'M')+(v[0]*TILE)+' '+(v[1]*TILE)).join(' '));
   const end=p.cells[p.cells.length-1],material=window.cityPavementMaterialAt?window.cityPavementMaterialAt(...end):'paving-field';
   el.setAttribute('fill','none');el.setAttribute('stroke',window.cityPavingFill(svg,material));el.setAttribute('stroke-width',TILE*.34);
   el.setAttribute('stroke-linejoin','miter');el.setAttribute('stroke-linecap','butt');el.setAttribute('data-city-building-access',p.building);g.appendChild(el);
  });svg.appendChild(g);
 };
})();
