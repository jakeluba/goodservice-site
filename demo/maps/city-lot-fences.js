/* Appearance only: the boundaries of house yards (fences, hedges, walls).
   No map cell, stop, drive, walk or traffic is changed. */
(function(){
 'use strict';
 const identity=b=>[b.col,b.row,b.w||1,b.h||1].join(',');
 function roll(text){let h=2166136261;for(const c of text)h=Math.imul(h^c.charCodeAt(0),16777619);h^=h>>>16;h=Math.imul(h,0x7feb352d);h^=h>>>15;h=Math.imul(h,0x846ca68b);h^=h>>>16;return (h>>>0)/4294967296;}
 // What a yard is bounded with, by region (maps/city-climate.js): weathered
 // boards and chain-link in the Midwest and Northeast, boards and rendered
 // walls in California, and in the north one yard in ten is open.
 const KINDS={
  temperate:[['wood',.5],['chain',.3],['hedge',.2]],
  mediterranean:[['wood',.45],['wall',.4],['hedge',.15]],
  boreal:[['wood',.55],['chain',.35],['none',.1]]};
 // Metres. The light (shadows) reads these from the drawn pieces.
 const HEIGHT={wood:1.8,chain:1.2,wall:1.6,hedge:1.5};
 // The buildings' camera is above and a little to the south: an upright
 // face shows about half its height. So a boundary that runs east-west shows
 // its south face as a low strip above its foot, and one that runs
 // north-south is seen edge on, as a line.
 const SEEN=.5,face=kind=>HEIGHT[kind]/6*SEEN;
 // A yard is the house's plot and the open ground within two tiles of it.
 // (A plot alone is hardly larger than its house: on 5003, 4004 and 5002 the
 // picture covers 74 to 88% of the plot and the back wall stands 0.3 to 1.4 m
 // from its edge, median.)
 const REACH=2,STEP=.05,SHORTEST={wood:.3,chain:.3,wall:.3,hedge:.45};
 // A hedge's picture is this wide, in tiles; its body is the middle two fifths.
 const HEDGE=.44;
 const land=(c,r)=>[0,3,4,5].includes(surfaceTypeAt(c,r));
 let cache;
 function plan(){
  const revision=window.citySceneryRevision();
  if(cache&&cache.revision===revision&&cache.tiles===CITY_TILES&&cache.buildings===BUILDINGS)return cache;
  cache={revision,tiles:CITY_TILES,buildings:BUILDINGS,pieces:[],yards:{},owner:new Map()};
  if(!CITY_TILES||!CITY_TILES.surfaceType||!window.cityBuildingLotPlan)return cache;
  const access=window.cityBuildingAccessPlan(),seed=window.citySceneryContext().seed,climate=window.cityClimate().id;
  const tiles=a=>({x:a.x/TILE,y:a.y/TILE,w:a.w/TILE,h:a.h/TILE});
  const sites=BUILDINGS.map((b,index)=>{
   const key=identity(b),p=window.cityBuildingLotPlan(b,access.fronts[key]),pic={x:(p.cx-p.worldW/2)/TILE,y:(p.cy-p.worldH/2)/TILE,w:p.worldW/TILE,h:p.worldH/TILE};
   // A house: housing that is not flats, with a home's garden (not a nursery).
   const house=p.theme==='residential'&&!window.cityHousingFlats(p)&&window.cityLotFillerPolicy(p).profile==='home';
   return {b,key,index,p,pic,house,front:p.front||0};
  });
  const byKey=Object.fromEntries(sites.map(s=>[s.key,s])),plotOf=new Map();
  for(const s of sites)for(let r=s.b.row;r<s.b.row+(s.b.h||1);r++)for(let c=s.b.col;c<s.b.col+(s.b.w||1);c++)plotOf.set(c+','+r,s);

  // Everything a boundary gives way to. Lines are paths and drives with half
  // their width; rectangles are paving and things that stand on the ground.
  // Each is marked with its building, for the yards below.
  const lines=[],rects=[];
  const traffic=window.privateCarTraffic,paving=window.citySitePavingPlan?window.citySitePavingPlan().sites:{},driven=new Set();
  if(traffic&&traffic.driveways)for(const d of traffic.driveways()){
   const key=identity(d.building);
   if(d.kind==='drive')driven.add(key);
   // A car park's lane, a tile wide. (A house's drive is drawn below, from the kerb to its pad.)
   else d.points.slice(1).forEach((q,i)=>lines.push({a:[d.points[i].x/TILE,d.points[i].y/TILE],b:[q.x/TILE,q.y/TILE],hw:.5,key}));
  }
  for(const s of Object.values(paving)){
   if(s.frontage)rects.push({...tiles(s.frontage),key:s.key});
   (s.joins||[]).forEach(a=>rects.push({...tiles(a),key:s.key}));
   if(!s.drive||!driven.has(s.key))continue;
   s.drive.pads.forEach(a=>rects.push({...tiles(a),key:s.key}));
   s.drive.line.slice(1).forEach((q,i)=>lines.push({a:s.drive.line[i].map(v=>v/TILE),b:q.map(v=>v/TILE),hw:s.drive.width/2/TILE,key:s.key}));
  }
  for(const p of access.paths){
   const route=window.cityEntranceRoute?window.cityEntranceRoute(p):p.points;
   route.slice(1).forEach((q,i)=>lines.push({a:route[i],b:q,hw:.19,key:p.building}));
  }
  const things=[];
  for(const s of sites){
   const surface=window.cityLotSurface(s.b,access.fronts[s.key]),ground=window.cityLotGroundArea(s.p,surface);
   if(ground.w>0&&ground.h>0)rects.push({...tiles(ground),key:s.key});
   if(surface==='parking-surface'){const park=window.cityParkingPlan(s.b,access.fronts[s.key]);if(park)park.reserved.forEach(a=>rects.push({...tiles(a),key:s.key}));}
   (s.p.links||[]).forEach(a=>rects.push({...tiles(a),key:s.key}));
   // What stands on the plot. A works yard's own fence counts double its width, so that no second fence runs along it.
   for(const o of s.p.objects)things.push({...tiles(o.bounds||o),key:s.key,pad:o.role==='boundary'?.1:.04});
  }

  // Yards: each house takes its plot, then open ground step by step, a tile
  // going to the house that reaches it first (in map order). Ground that
  // another building's paving, path, drive or car park lies on is left alone.
  const marks=new Map(),mark=(c,r,key)=>{const k=c+','+r;if(!marks.has(k))marks.set(k,new Set());marks.get(k).add(key);};
  const markRect=(a,key)=>{for(let r=Math.floor(a.y+1e-6);r<=Math.floor(a.y+a.h-1e-6);r++)for(let c=Math.floor(a.x+1e-6);c<=Math.floor(a.x+a.w-1e-6);c++)mark(c,r,key);};
  rects.forEach(a=>markRect(a,a.key));
  for(const l of lines){const n=Math.max(1,Math.ceil(Math.hypot(l.b[0]-l.a[0],l.b[1]-l.a[1])/.1));for(let i=0;i<=n;i++){const x=l.a[0]+(l.b[0]-l.a[0])*i/n,y=l.a[1]+(l.b[1]-l.a[1])*i/n;markRect({x:x-l.hw,y:y-l.hw,w:2*l.hw,h:2*l.hw},l.key);}}
  const owner=cache.owner,foreign=(k,key)=>{const m=marks.get(k);if(!m)return false;for(const other of m)if(other!==key)return true;return false;};
  let frontier=[];
  for(const s of sites){
   if(!s.house)continue;
   cache.yards[s.key]={key:s.key,tiles:[],front:s.front,kind:'wood'};
   for(let r=s.b.row;r<s.b.row+(s.b.h||1);r++)for(let c=s.b.col;c<s.b.col+(s.b.w||1);c++){owner.set(c+','+r,s);frontier.push([c,r,s]);}
  }
  for(let step=0;step<REACH;step++){
   const next=[];
   for(const [c,r,s]of frontier)for(const [dx,dy]of [[1,0],[-1,0],[0,1],[0,-1]]){
    const k=(c+dx)+','+(r+dy);
    if(owner.has(k)||plotOf.has(k)||!land(c+dx,r+dy)||foreign(k,s.key))continue;
    owner.set(k,s);next.push([c+dx,r+dy,s]);
   }
   frontier=next;
  }
  // A strip one tile wide left between a yard and a pavement, a road, water
  // or a plot would be nobody's: it joins the yard.
  for(const [c,r,s]of frontier)for(const [dx,dy]of [[1,0],[-1,0],[0,1],[0,-1]]){
   const k=(c+dx)+','+(r+dy);
   if(owner.has(k)||plotOf.has(k)||!land(c+dx,r+dy)||foreign(k,s.key))continue;
   const beyond=(c+2*dx)+','+(r+2*dy);
   if(!land(c+2*dx,r+2*dy)||plotOf.has(beyond))owner.set(k,s);
  }
  for(const [k,s]of owner)cache.yards[s.key].tiles.push(k.split(',').map(Number));
  const kinds=KINDS[climate]||KINDS.temperate;
  for(const s of sites)if(s.house){let n=roll(seed+':yard-boundary:'+s.key),kind=kinds[kinds.length-1][0];for(const [k,w]of kinds){n-=w;if(n<=0){kind=k;break;}}cache.yards[s.key].kind=kind;}

  // The edges of the yards, tile side by tile side. Two yards share one
  // boundary. None against a road, water or the map's edge.
  const edges={};
  const edge=(vertical,at,from,a,b)=>{const id=(vertical?'v':'h')+at+'|'+a.key+(b?'|'+b.key:'');(edges[id]||(edges[id]={vertical,at,owners:b?[a,b]:[a],cells:[]})).cells.push(from);};
  for(const [k,s]of owner){
   const [c,r]=k.split(',').map(Number);
   for(const [dx,dy]of [[1,0],[0,1],[-1,0],[0,-1]]){
    const c2=c+dx,r2=r+dy,o=owner.get(c2+','+r2);
    if(o===s)continue;
    if(o){if(dx<0||dy<0)continue;}            // a shared side once, from its west or north tile
    else{const st=surfaceTypeAt(c2,r2);if(st===null||st===undefined||st===SURFACE_ROAD||st===SURFACE_WATER)continue;}
    const first=!o||s.index<o.index?s:o,second=o?(first===s?o:s):null;
    if(dx)edge(true,dx>0?c+1:c,r,first,second);else edge(false,dy>0?r+1:r,c,first,second);
   }
  }
  // Open in front: nothing forward of the house's street wall, less a step.
  // (A north wall's foot is below the top of its picture, which shows the
  // roof first.)
  const behind=(s,x,y)=>{const m=s.pic,back=.15;
   return s.front===0?y<=m.y+m.h-back:s.front===180?y>=m.y+Math.min(m.h*.25,.5)+back:s.front===90?x>=m.x+back:x<=m.x+m.w-back;};
  const near=(x,y,l)=>{const dx=l.b[0]-l.a[0],dy=l.b[1]-l.a[1],t=Math.max(0,Math.min(1,((x-l.a[0])*dx+(y-l.a[1])*dy)/(dx*dx+dy*dy||1)));return Math.hypot(x-l.a[0]-t*dx,y-l.a[1]-t*dy);};
  const meets=(x0,y0,x1,y1,a,pad)=>x0<a.x+a.w+pad&&x1>a.x-pad&&y0<a.y+a.h+pad&&y1>a.y-pad;
  for(const id of Object.keys(edges).sort()){
   const e=edges[id],own=e.owners.map(s=>cache.yards[s.key].kind),kind=own[0]!=='none'?own[0]:own[1];
   if(!kind||kind==='none')continue;
   const f=face(kind),cells=e.cells.sort((a,b)=>a-b);
   // What is drawn at a place on the boundary: its face above its foot (one
   // that runs north-south shows its height at its north end); a hedge's
   // body lies across its line.
   const body=kind==='hedge'?HEDGE*.2:0;
   const free=t=>{
    const x=e.vertical?e.at:t,y=e.vertical?t:e.at;
    if(!e.owners.some(s=>behind(s,x,y)))return false;
    if(lines.some(l=>near(x,y,l)<l.hw+.06+body||near(x,y-f,l)<l.hw+.06+body))return false;
    const across=e.vertical?Math.max(.05,body):STEP/2,x0=x-across,x1=x+across,y0=y-f-(e.vertical?STEP/2:0),y1=y+(e.vertical?STEP/2:body);
    if(rects.some(a=>meets(x0,y0,x1,y1,a,.05))||things.some(a=>meets(x0,y0,x1,y1,a,a.pad)))return false;
    // The top of one that runs north-south is not shown over a road or water.
    if(e.vertical&&[e.at-1,e.at].some(c=>!land(c,Math.floor(y-f))&&surfaceTypeAt(c,Math.floor(y-f))!==SURFACE_FOOTPATH))return false;
    // A building's picture hides what is behind it; nothing is drawn across
    // one, and no line runs close along a wall, which would read as its outline.
    for(const s of sites){const m=s.pic;if(meets(x0,y0,x1,e.vertical?y1:y,m,0)||e.vertical&&y>m.y&&y<m.y+m.h&&x>m.x-.25&&x<m.x+m.w+.25)return false;}
    return true;
   };
   let from=null;const n=Math.round(1/STEP),out=(a,z)=>{
    if(z-a<SHORTEST[kind]-1e-6)return;
    const p={kind,height:HEIGHT[kind],vertical:e.vertical,houses:e.owners.map(s=>s.key)};
    cache.pieces.push(e.vertical?{...p,x0:e.at,y0:a,x1:e.at,y1:z}:{...p,x0:a,y0:e.at,x1:z,y1:e.at});
   };
   for(let i=0;i<cells.length;i++){
    for(let j=0;j<n;j++){
     const a=cells[i]+j*STEP,ok=free(a+STEP/2);
     if(ok&&from===null)from=a;
     if(!ok&&from!==null){out(from,a);from=null;}
    }
    if(from!==null&&(i===cells.length-1||cells[i+1]!==cells[i]+1)){out(from,cells[i]+1);from=null;}
   }
  }
  return cache;
 }
 // pieces: {x0,y0,x1,y1 (the foot, in tiles), kind, height (metres), vertical, houses}.
 // yards: by house, {key,tiles,front,kind}. owner: the house (identity) of a yard tile.
 window.cityLotFencePlan=function(){const c=plan();return {pieces:c.pieces,yards:c.yards,heights:HEIGHT,seen:SEEN};};
 window.cityLotYardAt=function(col,row){const s=plan().owner.get(col+','+row);return s?s.key:null;};

 const LOOK={
  // face, its top edge, posts, the line of one seen edge on
  wood:{face:'#6f6455',top:'#9d927f',post:'#5a5044',line:'#8a7f6d',width:.034,posts:.085,joint:.45},
  chain:{face:'#8d9491',top:'#858d8a',post:'#737b78',line:'#858d8a',width:.018,posts:.5,sheer:.2,joint:.9,rail:.016},
  wall:{face:'#9c917d',top:'#b8ae98',post:null,line:'#b0a691',width:.04,cap:.034}};
 window.drawCityLotFences=function(svg){
  if(window.cityTexturesEnabled&&!window.cityTexturesEnabled())return;
  const g=svgNS('g');g.setAttribute('class','city-lot-fences');g.setAttribute('pointer-events','none');
  const add=(parent,tag,attrs)=>{const n=svgNS(tag);for(const k in attrs)n.setAttribute(k,attrs[k]);parent.appendChild(n);return n;};
  const px=v=>+(v*TILE).toFixed(2);
  for(const p of plan().pieces){
   if(p.kind==='hedge'&&window.cityVegetationVisible&&!window.cityVegetationVisible('hedge'))continue;
   const piece=add(g,'g',{'data-city-fence':p.kind,'data-city-height':p.height,'data-city-fence-line':[p.x0,p.y0,p.x1,p.y1].map(v=>+v.toFixed(2)).join(',')});
   const length=p.vertical?p.y1-p.y0:p.x1-p.x0,f=face(p.kind);
   if(p.kind==='hedge'){
    // The hedge's picture is square with the hedge across its middle; one
    // every 2.4 m or so, each a little over the next.
    const s=HEDGE,count=Math.max(1,Math.ceil((length-.04)/(s*.9))),href=window.cityTextureAssetPath('hedge');
    for(let i=0;i<count;i++){
     const along=count===1?length/2:s/2+(length-s)*i/(count-1),cx=p.vertical?p.x0:p.x0+along,cy=p.vertical?p.y0+along:p.y0;
     const el=add(piece,'image',{href,x:px(cx-s/2),y:px(cy-s/2),width:px(s),height:px(s),preserveAspectRatio:'none','class':'city-texture-image'});
     if(p.vertical)el.setAttribute('transform','rotate(90 '+px(cx)+' '+px(cy)+')');
    }
    continue;
   }
   const look=LOOK[p.kind];
   if(p.vertical){
    add(piece,'line',{x1:px(p.x0),y1:px(p.y0-f),x2:px(p.x0),y2:px(p.y1),stroke:look.line,'stroke-width':px(look.width),'stroke-linecap':'butt'});
    continue;
   }
   const top=p.y0-f;
   add(piece,'rect',{x:px(p.x0),y:px(top),width:px(length),height:px(f),fill:look.face,'fill-opacity':look.sheer||1});
   if(look.post){
    const count=Math.max(1,Math.round(length/look.posts));let d='';
    for(let i=0;i<=count;i++){const x=px(p.x0+length*i/count);d+='M'+x+' '+px(top)+'V'+px(p.y0);}
    add(piece,'path',{d,fill:'none',stroke:look.post,'stroke-width':px(.014),'stroke-opacity':look.joint||1});
   }
   if(look.cap)add(piece,'rect',{x:px(p.x0),y:px(top-look.cap),width:px(length),height:px(look.cap),fill:look.top});
   else add(piece,'line',{x1:px(p.x0),y1:px(top),x2:px(p.x1),y2:px(top),stroke:look.top,'stroke-width':px(look.rail||.02)});
  }
  svg.appendChild(g);
 };
})();
