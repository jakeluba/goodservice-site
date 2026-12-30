/* Appearance-only paved ground that joins each building to the street: its
   drive (private-car traffic's own access path), the pad where the drive meets
   the building, a paved frontage up to the pavement, and paths to the other
   buildings on its plot. No map cells, stops or traffic are changed. */
(function(){
 'use strict';
 const identity=b=>[b.col,b.row,b.w||1,b.h||1].join(',');
 function roll(text){let h=2166136261;for(const c of text)h=Math.imul(h^c.charCodeAt(0),16777619);h^=h>>>16;h=Math.imul(h,0x7feb352d);h^=h>>>15;h=Math.imul(h,0x846ca68b);h^=h>>>16;return (h>>>0)/4294967296;}
 // Grass, earth and waste ground are not paving; the rest of a plot's floor
 // materials are.
 const soft=id=>/grass|dirt|weed|empty/.test(id);
 const grow=(a,m)=>({x:a.x-m,y:a.y-m,w:a.w+2*m,h:a.h+2*m});
 const mainRect=p=>({x:p.cx-p.worldW/2,y:p.cy-p.worldH/2,w:p.worldW,h:p.worldH});
 // The drive from the kerb to the building, in map pixels. Traffic's path
 // ends at the plot edge; the drawn drive goes on to the building's paved
 // yard, or to the building itself, where it widens into a small pad. A drive
 // that passes beside the building is joined to it by a short court. It is
 // the pavement's own paving, so that it reads as part of the street.
 function driveShape(p,surface,access,rnd){
  // Cars start half a tile inside the plot; G is where they cross its edge.
  const pts=access.points,G={x:(pts[0].x+pts[1].x)/2,y:(pts[0].y+pts[1].y)/2},R=pts[pts.length-1],Q=pts[pts.length-2];
  const unit=(a,b)=>{const dx=a.x-b.x,dy=a.y-b.y,l=Math.hypot(dx,dy)||1;return [Math.round(dx/l),Math.round(dy/l)];};
  const out=unit(R,Q),u=unit(G,pts[1]),n=[-u[1],u[0]],L=p.lot;
  // A drive is 3.6 m, half as wide again as the pavement it crosses (a real
  // one is about twice a pavement's width): three of the pavement's slabs,
  // whose joints its edges lie on.
  const width=TILE*.6,hw=width/2;
  // Gate frame: depth into the plot along u, offset across it along n.
  const frame=(x,y)=>[(x-G.x)*u[0]+(y-G.y)*u[1],(x-G.x)*n[0]+(y-G.y)*n[1]];
  const range=a=>{const c=[frame(a.x,a.y),frame(a.x+a.w,a.y+a.h)];return {d0:Math.min(c[0][0],c[1][0]),d1:Math.max(c[0][0],c[1][0]),c0:Math.min(c[0][1],c[1][1]),c1:Math.max(c[0][1],c[1][1])};};
  const world=(da,db,ca,cb)=>{const a=[G.x+u[0]*da+n[0]*ca,G.y+u[1]*da+n[1]*ca],z=[G.x+u[0]*db+n[0]*cb,G.y+u[1]*db+n[1]*cb];return {x:Math.min(a[0],z[0]),y:Math.min(a[1],z[1]),w:Math.abs(a[0]-z[0]),h:Math.abs(a[1]-z[1])};};
  // A paved yard (or a car park) is where the drive arrives; it needs no pad.
  // (At housing the paved ground is a patio behind the house, which no drive
  // leads to, or a forecourt, which counts only when the drive runs into it.)
  let yard=!soft(surface);
  if(yard&&p.theme==='residential'){const f=range(window.cityLotGroundArea(p,surface));yard=window.cityHousingFlats(p)&&f.c0-hw/2<=0&&f.c1+hw/2>=0&&f.d0<TILE*.5;}
  const m=range(yard?window.cityLotGroundArea(p,surface):mainRect(p)),lot=range(L);
  const edge=TILE*.06,offRoad=pts.length>2,pads=[];
  let end;
  if(m.c0-hw/2<=0&&m.c1+hw/2>=0){
   // Straight up to the yard or the wall. A wall gets a pad in front of it:
   // inside the plot where there is room, otherwise on the verge outside it.
   const gap=Math.max(-TILE*.45,m.d0),side=k=>Math.min(TILE*.42,hw*(1.15+.45*rnd(k)));
   end=gap+TILE*.05;
   if(!yard){
    const c0=Math.max(-side(':pad-a'),lot.c0+edge),c1=Math.min(side(':pad-b'),lot.c1-edge);
    // Room for a car between the street and the house: a parking place
    // beside the way to the door, a car long and a car wide, on the side
    // with more room. Less room than that: the drive simply meets the wall.
    if(gap>=TILE*.9){
     const depth=Math.min(gap,TILE*(.9+.12*rnd(':pad-depth'))),extra=TILE*(.42+.08*rnd(':pad-a'));
     const right=lot.c1-edge-hw,left=-hw-(lot.c0+edge),to=(right>=extra&&left>=extra?rnd(':pad-side')<.5:right>=left)?1:-1,most=Math.min(extra,Math.max(0,to>0?right:left));
     pads.push(to>0?world(end-depth,end,-hw,hw+most):world(end-depth,end,-hw-most,hw));
    }
   }
  }else{
   // Beside the yard or the building: a short court joins the drive to it.
   // A building further off than that is not reached for: the drive ends
   // in a pad of its own.
   // The drive runs on beside the building for a car's length and more,
   // and the court at its end is a parking place.
   const near=m.c0>0?m.c0:m.c1,half=TILE*(.45+.06*rnd(':court'));
   end=Math.max(TILE*.45,Math.min(lot.d1-TILE*.25,m.d0+Math.max(TILE*1.05,Math.min(TILE*1.7,(m.d1-m.d0)*.6))));
   const d0=Math.max(edge,end-half),d1=Math.min(lot.d1-edge,end+half);
   if(Math.abs(near)>TILE*1.3)pads.push(world(d0,d1,Math.max(-hw*1.5,lot.c0+edge),Math.min(hw*1.5,lot.c1-edge)));
   else pads.push(m.c0>0?world(d0,d1,-hw,near+TILE*.05):world(d0,d1,near-TILE*.05,hw));
  }
  const K={x:R.x-out[0]*TILE/2,y:R.y-out[1]*TILE/2};
  const path=from=>{
   const line=[],add=(x,y)=>{const q=line[line.length-1];if(!q||Math.hypot(q[0]-x,q[1]-y)>1e-6)line.push([x,y]);};
   add(G.x+u[0]*from,G.y+u[1]*from);if(from>0)add(G.x,G.y);
   pts.slice(1,-1).forEach(q=>add(q.x,q.y));
   add(K.x,K.y);return line;
  };
  // Footpath tiles on the way. One the drive only crosses stays footpath and
  // is shaded; one it runs along becomes part of the drive.
  const cells=pts.slice(1,-1).map(q=>[Math.floor(q.x/TILE),Math.floor(q.y/TILE)]),foot=cells.map(c=>surfaceTypeAt(c[0],c[1])===SURFACE_FOOTPATH);
  const shared=[],crossings=[];
  cells.forEach((c,i)=>{
   if(!foot[i])return;
   if(foot[i-1]||foot[i+1])shared.push(c);
   else if(i<cells.length-1)crossings.push({at:[(c[0]+.5)*TILE,(c[1]+.5)*TILE],across:cells[i+1][0]!==c[0]});
  });
  const last=cells.length-1,kerb=offRoad&&foot[last]&&!foot[last-1]?{at:[K.x,K.y],out}:null;
  // line: the centreline cars follow, from inside the plot to the kerb.
  // body: what is drawn; it stops short where a yard reaches out past the gate.
  // A car park lays out its own plot; everywhere else the plot keeps the
  // drive and its pad clear.
  const reserved=surface==='parking-surface'?[]:pads.map(a=>grow(a,TILE*.05));
  if(end>0&&surface!=='parking-surface')reserved.push(world(0,end,-hw-TILE*.05,hw+TILE*.05));
  // The drive belongs to the street from the kerb to the plot's edge (or to
  // a yard that reaches out past it) and to the plot from there on.
  const body=path(end),street=end>0?body.slice(1):body,plot=end>0?body.slice(0,2):null;
  const kerbCell=cells[last],paving=kerbCell&&foot[last]?window.cityPavementMaterialAt(kerbCell[0],kerbCell[1]):'paving-field';
  return {width,gate:[G.x,G.y],inward:u,line:path(Math.max(0,end)),body,street,plot,paving,yard,pads,kerb,crossings,shared,reserved};
 }
 // A shop, office or apartment front is paved out to the pavement when the
 // ground between them is free.
 function frontageShape(b,p,surface,rnd,blocked){
  // A works yard runs out to the pavement whatever it is made of, bare ground included.
  if(surface==='parking-surface'||(p.theme==='industrial'?/grass/.test(surface):!(p.theme==='commercial'||p.theme==='civic'||p.theme==='residential'&&window.cityHousingFlats(p))||soft(surface)))return null;
  const o=p.front===0?[0,1]:p.front===90?[-1,0]:p.front===180?[0,-1]:[1,0],across=o[0]===0,M=mainRect(p),L=p.lot;
  // As wide as the building's own paved yard, so the yard runs straight out
  // to the pavement with no step in its edge.
  const yard=window.cityLotGroundArea(p,surface);
  // (All of the yard's width, also where it runs on past the plot's own tiles.)
  const from=across?yard.x:yard.y,to=across?yard.x+yard.w:yard.y+yard.h;
  if(to-from<TILE*.5)return null;
  const first=across?(o[1]>0?b.row+(b.h||1):b.row-1):(o[0]>0?b.col+(b.w||1):b.col-1);
  let depth=null,nearRoad=false;
  for(let t=Math.floor(from/TILE+1e-6);t<=Math.floor(to/TILE-1e-6);t++){
   let k=0;
   for(;k<3;k++){
    const c=across?t:first+o[0]*k,r=across?first+o[1]*k:t,st=surfaceTypeAt(c,r);
    if(st===SURFACE_FOOTPATH){
     for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++)if(surfaceTypeAt(c+dx,r+dy)===SURFACE_ROAD)nearRoad=true;
     break;
    }
    if(![0,3,5].includes(st)||blocked.has(c+','+r))return null;
   }
   if(k===3||depth!==null&&depth!==k)return null;
   depth=k;
  }
  if(depth===null)return null;
  // The pavement is the street's and stays whole: a frontage ends at its
  // edge, which is drawn a little inside the plot side of its tile.
  const reach=(depth+.2)*TILE,inside=TILE*.05;
  return p.front===0?{x:from,y:M.y+M.h-inside,w:to-from,h:L.y+L.h+reach-M.y-M.h+inside}:
   p.front===180?{x:from,y:L.y-reach,w:to-from,h:M.y+inside-L.y+reach}:
   p.front===90?{x:L.x-reach,y:from,w:M.x+inside-L.x+reach,h:to-from}:
   {x:M.x+M.w-inside,y:from,w:L.x+L.w+reach-M.x-M.w+inside,h:to-from};
 }
 // A paved yard that ends just short of a pavement beside its plot is joined
 // to it: the ribbon of lawn left between the two, under a metre and a half
 // wide, read as a gap and not as a verge (review of the 2026-12-01 bake).
 // On every side but a paved front, which frontageShape joins. A car park
 // keeps its verge, and housing its lawn.
 function yardJoins(p,surface,frontage){
  if(surface==='parking-surface'||(p.theme==='industrial'?/grass/.test(surface):!(p.theme==='commercial'||p.theme==='civic')||soft(surface)))return [];
  const yard=window.cityLotGroundArea(p,surface),L=p.lot,near=TILE*.4,reach=TILE*.2,joins=[],tile=v=>Math.floor(v/TILE+1e-6);
  if(!(yard.w>0&&yard.h>0))return joins;
  const frontSide=p.front===0?2:p.front===90?3:p.front===180?0:1;
  // Sides: 0 north, 1 east, 2 south, 3 west. For each, how far the yard
  // stops short of the plot's edge and the runs of pavement tiles beside it.
  const sides=[0,1,2,3].map(s=>{
   const across=s%2===0,gap=s===0?yard.y-L.y:s===2?L.y+L.h-yard.y-yard.h:s===3?yard.x-L.x:L.x+L.w-yard.x-yard.w;
   const from=across?yard.x:yard.y,to=across?yard.x+yard.w:yard.y+yard.h,line=s===0?tile(L.y)-1:s===2?tile(L.y+L.h):s===3?tile(L.x)-1:tile(L.x+L.w),runs=[];
   const paved=t=>(across?surfaceTypeAt(t,line):surfaceTypeAt(line,t))===SURFACE_FOOTPATH,last=Math.floor(to/TILE-1e-6);
   if(gap>=-1e-6&&gap<=near&&!(s===frontSide&&frontage))for(let t=tile(from);t<=last;t++){
    if(!paved(t))continue;
    let z=t;while(z+1<=last&&paved(z+1))z++;
    const a=Math.max(from,t*TILE),e=Math.min(to,(z+1)*TILE);t=z;
    if(e-a>=TILE*.3)runs.push([a,e]);
   }
   // The paved front counts as joined for the corners beside it.
   const whole=s===frontSide&&frontage?gap>=-1e-6&&gap<=near:runs.length===1&&runs[0][0]===from&&runs[0][1]===to;
   return {gap,from,to,runs,whole};
  });
  // A corner where both sides are joined is paved too: the north and south
  // joins run on over it, or the east and west ones beside a paved front.
  const over=(s,side)=>sides[s].whole&&sides[side].whole&&(s%2===0||!sides[side].runs.length)?sides[side].gap+reach:0;
  sides.forEach((S,s)=>S.runs.forEach(([a,e])=>{
   if(a===S.from)a-=over(s,s%2===0?3:0);
   if(e===S.to)e+=over(s,s%2===0?1:2);
   joins.push(s===0?{x:a,y:L.y-reach,w:e-a,h:S.gap+reach}:s===2?{x:a,y:yard.y+yard.h,w:e-a,h:S.gap+reach}:
    s===3?{x:L.x-reach,y:a,w:S.gap+reach,h:e-a}:{x:yard.x+yard.w,y:a,w:S.gap+reach,h:e-a});
  }));
  return joins;
 }
 // Map trees and street furniture stand on their tiles.
 let blockedFor,blockedSet;
 function blockedTiles(){
  const revision=window.citySceneryRevision();
  if(blockedFor!==revision){
   blockedFor=revision;blockedSet=new Set();
   (TREES||[]).forEach(t=>blockedSet.add(t.col+','+t.row));
   window.cityStreetArtworkPlan().props.forEach(q=>blockedSet.add(q.col+','+q.row));
  }
  return blockedSet;
 }
 // A footpath for each further building on a plot. It does not cut across
 // the plot to the main building: it leaves its building for the nearest edge
 // of the plot and goes out to the pavement there, or follows that edge
 // (inside it, or outside over open ground) to a pavement. A drive is a way
 // out on foot as well: a footpath that meets one ends there, and does not
 // run on beside it. Only a building none of these reach is joined to the
 // main building directly. Rectangles, drawn under the sprites.
 // A row of garages does not stand on the grass (owner, 2026-12-29): it has
 // a forecourt of asphalt a car long in front of its doors, and what leaves
 // the forecourt is a lane as wide as a drive, in asphalt too. Those
 // rectangles carry `asphalt`. Where the ground in front is built on, the
 // row keeps a footpath like any other building.
 // `probe`: only say whether every row of garages has a way out for its cars.
 window.citySiteAnnexLinks=function(p,surface,annexes,probe){
  if(surface==='parking-surface')return probe?true:[];
  const L=p.lot,M=mainRect(p),inset=TILE*.22,links=[],blocked=blockedTiles(),lanes=driveBodies();let w=TILE*.26;
  const x0=L.x+inset,x1=L.x+L.w-inset,y0=L.y+inset,y1=L.y+L.h-inset,clamp=(v,a,z)=>a>z?(a+z)/2:Math.max(a,Math.min(z,v));
  const bar=([ax,ay,bx,by])=>({x:Math.min(ax,bx)-w/2,y:Math.min(ay,by)-w/2,w:Math.abs(bx-ax)+w,h:Math.abs(by-ay)+w});
  // A footpath as straight legs [ax,ay,bx,by], ended where it first meets a
  // drive (a leg that stops just short of one is carried on to it); its
  // length, and whether a drive ended it.
  const route=legs=>{
   const kept=[];let length=0;
   for(const [ax,ay,bx,by] of legs){
    const ux=Math.sign(bx-ax),uy=Math.sign(by-ay),len=Math.abs(bx-ax)+Math.abs(by-ay);
    let hit=Infinity;
    for(const r of lanes){
     if(ux?ay<r.y||ay>r.y+r.h:ax<r.x||ax>r.x+r.w)continue;
     const near=ux?(ux>0?r.x-ax:ax-r.x-r.w):uy>0?r.y-ay:ay-r.y-r.h,far=ux?(ux>0?r.x+r.w-ax:ax-r.x):uy>0?r.y+r.h-ay:ay-r.y;
     if(far>=0&&near<=len+TILE*.15)hit=Math.min(hit,Math.max(0,near));
    }
    if((ux||uy)&&hit<Infinity){kept.push([ax,ay,ax+ux*hit,ay+uy*hit]);return {legs:kept,length:length+hit,drive:true};}
    kept.push([ax,ay,bx,by]);length+=len;
   }
   return {legs:kept,length,drive:false};
  };
  const touches=(r,o)=>r.x<o.x+o.w-TILE*.02&&r.x+r.w>o.x+TILE*.02&&r.y<o.y+o.h-TILE*.02&&r.y+r.h>o.y+TILE*.02;
  // How far the drawn footway lies outside the plot edge at a point on it
  // (0: no pavement there). The footway is inset from the plot side of its tile.
  const tile=v=>Math.floor(v/TILE+1e-6);
  function pavement(side,at){
   const reach=(c,r)=>{
    if(surfaceTypeAt(c,r)!==SURFACE_FOOTPATH)return 0;
    for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++)if(surfaceTypeAt(c+dx,r+dy)===SURFACE_ROAD)return TILE*.5;
    return TILE*.29;
   };
   const one=v=>side===0?reach(tile(v),tile(L.y)-1):side===2?reach(tile(v),tile(L.y+L.h)):side===3?reach(tile(L.x)-1,tile(v)):reach(tile(L.x+L.w),tile(v));
   return Math.min(one(at-w/2),one(at+w/2));
  }
  // Sides: 0 north, 1 east, 2 south, 3 west. along: the band's line; edge: the plot edge.
  const side=i=>i%2===0?{across:true,line:i===0?y0:y1,edge:i===0?L.y:L.y+L.h,out:i===0?-1:1,from:x0,to:x1}:
   {across:false,line:i===3?x0:x1,edge:i===3?L.x:L.x+L.w,out:i===3?-1:1,from:y0,to:y1};
  const point=(S,along,across)=>S.across?[along,across]:[across,along];
  const forecourt=B=>{
   const room=L.y+L.h-TILE*.06-(B.y+B.h),rest=[M,...annexes.filter(o=>o!==B)];
   for(let d=Math.min(TILE*.8,room);d>=TILE*.6-1e-6;d-=TILE*.05){const r={x:B.x,y:B.y+B.h,w:B.w,h:d};if(!rest.some(o=>r.x<o.x+o.w&&r.x+r.w>o.x&&r.y<o.y+o.h&&r.y+r.h>o.y))return r;}
   return null;
  };
  for(const B of annexes){
   // F: a garage row's forecourt, which is then what the way out leaves.
   const F=B.garage?forecourt(B):null,A=F||B,first=links.length;
   w=TILE*(F?.6:.26);
   const others=[M,...annexes.filter(o=>o!==B),...(F?[B]:[])],clear=r=>!others.some(o=>touches(r,o));
   const done=()=>{if(F){links.splice(first,0,F);for(let i=first;i<links.length;i++)links[i].asphalt=true;}};
   let best=null;
   // The shortest way wins; one that needs a corner or leaves the plot's own
   // ground counts as a little longer.
   // Outside the plot a way lies on open ground or pavement. (A garage lane
   // is wider than its band is far from the plot's edge: on 3002 one lay
   // 0.08 tile over the edge, on the road beside the plot.)
   const grounded=r=>{
    for(let i=0;i<=4;i++)for(let j=0;j<=4;j++){
     const x=r.x+r.w*(.02+.96*i/4),y=r.y+r.h*(.02+.96*j/4);
     if(x>=L.x&&x<=L.x+L.w&&y>=L.y&&y<=L.y+L.h)continue;
     if(![0,3,5,SURFACE_FOOTPATH].includes(surfaceTypeAt(Math.floor(x/TILE),Math.floor(y/TILE))))return false;
    }
    return true;
   };
   const offer=(legs,extra)=>{
    const way=route(legs),rects=way.legs.map(bar),cost=way.length+(way.drive?0:extra);
    if(rects.every(clear)&&rects.every(grounded)&&(!best||cost<best.cost))best={cost,rects};
   };
   for(let i=0;i<4;i++){
    // (A lane out of a forecourt's side keeps clear of the garages above it.)
    const S=side(i),at=clamp(S.across?A.x+A.w/2:Math.max(A.y+A.h/2,F?A.y+w/2+TILE*.03:A.y),S.from,S.to);
    // From the building's face to the band along this edge.
    const face=S.across?(i===0?A.y:A.y+A.h):(i===3?A.x:A.x+A.w),start=(face-S.line)*-S.out>0?face:S.line;
    const leg=(a,b)=>[...point(S,...a),...point(S,...b)],reach=pavement(i,at);
    if(reach)offer([leg([at,start],[at,S.edge+S.out*reach])],0);
    // Along the edge to either corner, and out through the side that meets it.
    for(const end of [S.from,S.to]){
     const j=S.across?(end===S.from?3:1):(end===S.from?0:2),T=side(j),out=pavement(j,S.line);
     if(out)offer([leg([at,start],[at,S.line]),leg([at,S.line],[end,S.line]),[...point(T,S.line,T.line),...point(T,S.line,T.edge+T.out*out)]],TILE*.2);
    }
    // Outside the edge, over open ground, to the first pavement either way.
    const beyond=S.edge+S.out*inset,row=tile(S.edge+S.out*TILE*.5),type=t=>S.across?surfaceTypeAt(t,row):surfaceTypeAt(row,t);
    const free=t=>[0,3,5].includes(type(t))&&!blocked.has(S.across?t+','+row:row+','+t);
    if(free(tile(at)))for(const step of [-1,1])for(let t=tile(at)+step;t>=tile(S.from)-1&&t<=tile(S.to)+1;t+=step){
     if(type(t)===SURFACE_FOOTPATH){
      offer([leg([at,start],[at,beyond]),leg([at,beyond],[(step>0?t:t+1)*TILE+step*TILE*.5,beyond])],TILE*.4);
      break;
     }
     if(!free(t))break;
    }
   }
   if(best){links.push(...best.rects);done();continue;}
   if(probe&&F)return false;
   // No way out of its own: to the main building, turning once at most.
   const cx=A.x+A.w/2,cy=A.y+A.h/2,xm=clamp(cx,M.x+w/2,M.x+M.w-w/2),ym=clamp(cy,M.y+w/2,M.y+M.h-w/2);
   if(A.y+A.h<=M.y||A.y>=M.y+M.h){
    if(Math.abs(xm-cx)>1e-6)links.push(bar([cx,cy,xm,cy]));
    links.push(bar([xm,cy,xm,A.y>=M.y+M.h?M.y+M.h-w/2:M.y+w/2]));
   }else if(A.x+A.w<=M.x||A.x>=M.x+M.w){
    if(Math.abs(ym-cy)>1e-6)links.push(bar([cx,cy,cx,ym]));
    links.push(bar([cx,ym,A.x>=M.x+M.w?M.x+M.w-w/2:M.x+w/2,ym]));
   }
   done();
  }
  return probe?true:links;
 };
 let cache;
 function plan(){
  const revision=window.citySceneryRevision();
  if(cache&&cache.revision===revision&&cache.tiles===CITY_TILES&&cache.buildings===BUILDINGS)return cache;
  const access=window.cityBuildingAccessPlan(),traffic=window.privateCarTraffic,seed=window.citySceneryContext().seed;
  const blocked=blockedTiles(),sites={};
  for(const b of BUILDINGS){
   const key=identity(b),front=access.fronts[key],p=window.cityBuildingPlacement(b,front),surface=window.cityLotSurface(b,front);
   const rnd=suffix=>roll(seed+':site:'+key+suffix),drive=traffic&&traffic.buildingDrive?traffic.buildingDrive(b):null;
   const frontage=frontageShape(b,p,surface,rnd,blocked);
   sites[key]={key,surface,theme:p.theme,lot:p.lot,drive:drive?driveShape(p,surface,drive,rnd):null,frontage,joins:yardJoins(p,surface,frontage)};
  }
  cache={revision,tiles:CITY_TILES,buildings:BUILDINGS,sites,drawn:null,lanes:null,entrances:null};
  return cache;
 }
 window.citySitePavingPlan=plan;
 // Every planned drive and pad as rectangles, in map pixels. A car park's
 // plot is left out: its drive may give way to the car park's own lane.
 function driveBodies(){
  const c=plan();
  if(!c.lanes){
   c.lanes=[];
   for(const s of Object.values(c.sites)){
    if(!s.drive||s.surface==='parking-surface')continue;
    const hw=s.drive.width/2;
    s.drive.line.slice(1).forEach((q,i)=>{const a=s.drive.line[i];c.lanes.push({x:Math.min(a[0],q[0])-hw,y:Math.min(a[1],q[1])-hw,w:Math.abs(a[0]-q[0])+2*hw,h:Math.abs(a[1]-q[1])+2*hw});});
    c.lanes.push(...s.drive.pads);
   }
  }
  return c.lanes;
 }
 window.citySiteDriveBodies=driveBodies;
 // What a plot's own planner must keep clear for its drive.
 window.citySiteDriveReserved=function(b){const s=plan().sites[identity(b)];return s&&s.drive?s.drive.reserved:[];};
 // The drives traffic uses. A building with a car park uses that instead,
 // which traffic can tell only once the plots are planned.
 function drawnDrives(){
  const c=plan();
  if(!c.drawn){
   const traffic=window.privateCarTraffic,used=new Set();
   if(traffic&&traffic.driveways)for(const d of traffic.driveways())if(d.kind==='drive')used.add(identity(d.building));
   c.drawn=Object.values(c.sites).filter(s=>s.drive&&used.has(s.key));
  }
  return c.drawn;
 }
 // A drive is the way in on foot as well. A walkway that would run to the
 // street beside its building's drive is not drawn: from the walkway's gate
 // a short footpath follows the plot edge, just outside it, to the drive.
 // That happens when the two leave the plot on the same side, or when the
 // drive is the nearer of the two. Returns the walkway's points (in tiles),
 // changed or not.
 function entranceRoute(p){
  const c=plan();
  if(!c.entrances)c.entrances=new Map();
  if(c.entrances.has(p.building))return c.entrances.get(p.building);
  let points=p.points;
  const s=drawnDrives().find(d=>d.key===p.building),trees=new Set((TREES||[]).map(t=>t.col+','+t.row));
  const props=window.cityStreetArtworkPlan().props.map(q=>[(q.col+.5+q.offset[0])*TILE,(q.row+.5+q.offset[1])*TILE]);
  if(s&&p.siteEntrance){
   const L=s.lot,d=TILE*.2,x0=L.x-d,y0=L.y-d,W=L.w+2*d,H=L.h+2*d,around=2*(W+H);
   // Places on the ring just outside the plot, clockwise from its north-west corner.
   const at=t=>{t=((t%around)+around)%around;return t<W?[x0+t,y0]:t<W+H?[x0+W,y0+t-W]:t<2*W+H?[x0+W-(t-W-H),y0+H]:[x0,y0+H-(t-2*W-H)];};
   const where=(x,y,side)=>side===2?x-x0:side===3?W+y-y0:side===0?W+H+x0+W-x:2*W+H+y0+H-y;
   const u=s.drive.inward,driveSide=u[1]<0?0:u[0]>0?1:u[1]>0?2:3;
   const from=where(p.siteEntrance[0]*TILE,p.siteEntrance[1]*TILE,p.side),to=where(s.drive.gate[0],s.drive.gate[1],driveSide);
   const clockwise=((to-from)%around+around)%around,tail=p.points.slice(4).reduce((n,q,i)=>n+Math.hypot(q[0]-p.points[i+3][0],q[1]-p.points[i+3][1]),0);
   const open=(a,z)=>{
    for(let t=a;;t=Math.min(z,t+TILE*.25)){
     const [x,y]=at(t),col=Math.floor(x/TILE),row=Math.floor(y/TILE);
     if(![0,3,5,SURFACE_FOOTPATH].includes(surfaceTypeAt(col,row))||trees.has(col+','+row)||props.some(q=>Math.hypot(q[0]-x,q[1]-y)<TILE*.4))return false;
     if(t>=z)return true;
    }
   };
   const ways=[[from,from+clockwise],[from,from-(around-clockwise)]].map(([a,z])=>({a,z,length:Math.abs(z-a),free:open(Math.min(a,z),Math.max(a,z))}))
    .filter(w=>w.free&&(driveSide===p.side||w.length<tail*TILE)).sort((a,b)=>a.length-b.length);
   if(ways.length){
    const {a,z}=ways[0],step=Math.sign(z-a)||1,corners=[0,W,W+H,2*W+H,around,around+W,-around+2*W+H,-around+W+H,-around+W,-around].filter(t=>(t-a)*step>0&&(z-t)*step>0).sort((m,n)=>(m-n)*step);
    points=[...p.points.slice(0,4),...[a,...corners,z].map(t=>at(t).map(v=>v/TILE))];
   }
  }
  c.entrances.set(p.building,points);
  return points;
 }
 window.cityEntranceRoute=entranceRoute;
 // Everything paved here, for planting to keep off: rectangles and drive
 // centrelines, in tiles.
 window.citySitePavingObstacles=function(){
  const rects=[],lines=[],tile=a=>({x:a.x/TILE,y:a.y/TILE,w:a.w/TILE,h:a.h/TILE});
  for(const s of Object.values(plan().sites)){if(s.frontage)rects.push(tile(s.frontage));s.joins.forEach(a=>rects.push(tile(a)));}
  for(const s of drawnDrives()){
   s.drive.pads.forEach(a=>rects.push(tile(a)));
   s.drive.line.slice(1).forEach((q,i)=>lines.push([s.drive.line[i].map(v=>v/TILE),q.map(v=>v/TILE)]));
  }
  // The footpaths from walkway gates to drives.
  for(const p of window.cityBuildingAccessPlan().paths){
   const route=entranceRoute(p);
   if(route!==p.points)route.slice(4).forEach((q,i)=>lines.push([route[i+3],q]));
  }
  // The paths cars follow: a car park's own lane, and each drive's start
  // inside its plot.
  const traffic=window.privateCarTraffic;
  if(traffic&&traffic.driveways)for(const d of traffic.driveways())d.points.slice(1).forEach((q,i)=>lines.push([[d.points[i].x/TILE,d.points[i].y/TILE],[q.x/TILE,q.y/TILE]]));
  return {rects,lines};
 };
 // The ground layer's own definitions, rebuilt with it. The first <defs> in
 // the map is the game's cached one, which outlives a redraw: anything added
 // there piles up, one copy per full redraw.
 const sceneDefs=svg=>svg.querySelector('#city-soft-paving').parentNode;
 // The soft paving tone is a filter. On a path with no area (a straight
 // stroke) an object-bounds filter clips, so filter the texture instead.
 window.cityPavingFill=function(svg,material){
  if(material==='parking-surface')material='asphalt-field';
  const tone=window.cityPavingTone(material);
  if(!tone)return 'url(#city-'+material+')';
  const id='city-access-'+material;
  if(!svg.querySelector('#'+id)){
   const source=svg.querySelector('#city-'+material);
   if(source){const pattern=source.cloneNode(true);pattern.setAttribute('id',id);Array.from(pattern.children).forEach(child=>child.setAttribute('filter','url(#'+tone+')'));sceneDefs(svg).appendChild(pattern);}
  }
  return 'url(#'+id+')';
 };
 // Paving is laid square: no rounded corners (owner, 2026-11-30).
 const rectNode=(a,fill,radius=0)=>{const el=svgNS('rect');Object.entries({x:a.x,y:a.y,width:a.w,height:a.h,rx:radius,fill}).forEach(([k,v])=>el.setAttribute(k,v));return el;};
 // Frontages and the footpaths of a plot's further buildings. A frontage
 // covers the walkway and the drive that cross it.
 window.drawCitySiteGround=function(svg,scene){
  const g=svgNS('g');g.setAttribute('class','city-site-ground');g.setAttribute('pointer-events','none');
  // Nothing of a plot is painted on the pavement: these end at its edge.
  g.setAttribute('mask','url(#city-off-footway-mask)');
  const sites=plan().sites;
  BUILDINGS.forEach(b=>{
   const key=identity(b),s=sites[key],lot=scene.lots[key];
   if(s.frontage){const el=rectNode(s.frontage,window.cityPavingFill(svg,s.surface));el.setAttribute('data-city-frontage',key);g.appendChild(el);}
   s.joins.forEach(a=>{const el=rectNode(a,window.cityPavingFill(svg,s.surface));el.setAttribute('data-city-yard-join',key);g.appendChild(el);});
   // A garage forecourt and its lane lie a little below the lawn, like a drive.
   (lot.links||[]).filter(a=>a.asphalt).forEach(a=>{const el=rectNode(grow(a,TILE*.0225),INK);el.setAttribute('fill-opacity','.3');g.appendChild(el);});
   (lot.links||[]).forEach(a=>{const el=rectNode(a,a.asphalt?driveFill(svg):window.cityPavingFill(svg,'paving-field'));el.setAttribute(a.asphalt?'data-city-garage-court':'data-city-annex-link',key);g.appendChild(el);});
  });
  svg.appendChild(g);
 };
 // A path along the points that rounds each corner, as a car would take it.
 function sweep(points,radius){
  let d='M'+points[0][0]+' '+points[0][1];
  for(let i=1;i<points.length;i++){
   const a=points[i-1],v=points[i],z=points[i+1];
   if(!z){d+='L'+v[0]+' '+v[1];break;}
   const la=Math.hypot(v[0]-a[0],v[1]-a[1]),lz=Math.hypot(z[0]-v[0],z[1]-v[1]),r=Math.min(radius,la/2,lz/2);
   d+='L'+(v[0]+(a[0]-v[0])*r/la)+' '+(v[1]+(a[1]-v[1])*r/la)+'Q'+v[0]+' '+v[1]+' '+(v[0]+(z[0]-v[0])*r/lz)+' '+(v[1]+(z[1]-v[1])*r/lz);
  }
  return d;
 }
 // Cars drive on asphalt and people walk on paving. A drive is the road's
 // asphalt, lifted towards the pavement's grey so that it stays quiet.
 function driveFill(svg){
  const defs=sceneDefs(svg),id='city-drive-asphalt';
  if(!svg.querySelector('#'+id)){
   const filter=svgNS('filter'),tone=svgNS('feColorMatrix');
   filter.setAttribute('id','city-drive-tone');filter.setAttribute('color-interpolation-filters','sRGB');
   tone.setAttribute('type','matrix');tone.setAttribute('values','.86 0 0 0 .105  0 .86 0 0 .100  0 0 .86 0 .090  0 0 0 1 0');
   filter.appendChild(tone);defs.appendChild(filter);
   const pattern=svg.querySelector('#city-asphalt-field').cloneNode(true);pattern.setAttribute('id',id);
   Array.from(pattern.children).forEach(child=>child.setAttribute('filter','url(#city-drive-tone)'));defs.appendChild(pattern);
  }
  return 'url(#'+id+')';
 }
 // Drives, above the walkways they cross. The pavement is not broken where a
 // drive crosses it: the drive is masked off the footway, which only darkens
 // a little there.
 // What a drive is made of: a house's is the region's (poured concrete in
 // California, asphalt in the Midwest and Northeast, gravel in the north);
 // every other building's is asphalt.
 function driveMaterial(svg,s){
  const climate=window.cityClimate?window.cityClimate().id:'temperate';
  // A drive that runs into a paved yard is that yard's paving up to it.
  if(s.drive.yard&&s.surface!=='parking-surface')return {kind:'yard',fill:window.cityPavingFill(svg,s.surface)};
  if(s.theme!=='residential'||climate==='temperate')return {kind:'asphalt',fill:driveFill(svg)};
  return climate==='mediterranean'?{kind:'concrete',fill:window.cityPavingFill(svg,'concrete')}:{kind:'gravel',fill:'url(#city-gravel)'};
 }
 const INK='#16140f',KERB_DEPTH=.085;
 window.drawCityDriveways=function(svg){
  const g=svgNS('g'),drives=drawnDrives();g.setAttribute('class','city-driveways');g.setAttribute('pointer-events','none');
  for(const s of drives){
   const d=s.drive,m=driveMaterial(svg,s);
   const stroke=(points,paint,width,extra)=>{const el=svgNS('path');el.setAttribute('d',sweep(points,TILE*.42));
    Object.entries({fill:'none',stroke:paint,'stroke-width':width,'stroke-linejoin':'round','stroke-linecap':'butt',...extra}).forEach(([k,v])=>el.setAttribute(k,v));g.appendChild(el);return el;};
   // A thin dark edge: the drive lies a little below the lawn beside it. A
   // yard's own paving needs none.
   const rim=TILE*(m.kind==='gravel'?.03:.045),shade=m.kind==='gravel'?'.16':'.3';
   if(m.kind!=='yard'){
    d.pads.forEach(a=>{const el=rectNode(grow(a,rim/2),INK);el.setAttribute('fill-opacity',shade);g.appendChild(el);});
    if(d.plot)stroke(d.plot,INK,d.width+rim,{'stroke-opacity':shade});
   }
   stroke(d.street,INK,d.width+TILE*.03,{'stroke-opacity':'.2'});
   d.pads.forEach(a=>{const el=rectNode(a,m.fill);el.setAttribute('data-city-drive-pad',s.key);g.appendChild(el);});
   if(d.plot){
    stroke(d.plot,m.fill,d.width,{'data-city-drive-material':m.kind});
    // Poured concrete is laid in slabs: a joint across the drive every three metres.
    if(m.kind==='concrete')stroke(d.plot,INK,d.width,{'stroke-opacity':'.26','stroke-dasharray':TILE*.02+' '+TILE*.48,'stroke-dashoffset':-TILE*.3});
   }
   // From the plot's edge to the kerb the drive is the street's: the
   // pavement's own paving, across the grass strip where there is one. (On
   // the pavement itself the group's mask hides it: the pavement is whole.)
   stroke(d.street,window.cityPavingFill(svg,d.paving),d.width,{'data-city-driveway':s.key,'data-city-drive-apron':d.paving});
  }
  svg.appendChild(g);
  const defs=sceneDefs(svg),fm=window.cityFootwayMask(),box={x:fm.x,y:fm.y,width:fm.w,height:fm.h};
  const mask=svgNS('mask'),keep=svgNS('rect'),cut=svgNS('image');
  Object.entries({id:'city-off-footway-mask',maskUnits:'userSpaceOnUse',...box}).forEach(([k,v])=>mask.setAttribute(k,v));
  Object.entries({...box,fill:'white'}).forEach(([k,v])=>keep.setAttribute(k,v));
  Object.entries({...box,href:fm.href,style:'filter:brightness(0)'}).forEach(([k,v])=>cut.setAttribute(k,v));
  mask.appendChild(keep);mask.appendChild(cut);
  for(const s of drives)for(const c of s.drive.shared){const tile=svgNS('rect');Object.entries({x:c[0]*TILE,y:c[1]*TILE,width:TILE,height:TILE,fill:'white'}).forEach(([k,v])=>tile.setAttribute(k,v));mask.appendChild(tile);}
  defs.appendChild(mask);g.setAttribute('mask','url(#city-off-footway-mask)');
 };
 // Where cars cross a footway. The pavement carries on across the drive,
 // unshaded: only a faint joint along each side marks the heavier slab. At
 // the road the kerb is dropped: the kerbstone gives way to a ramp of the
 // pavement's paving, with wings that open out to the road. Drawn last, over
 // the paved frontages.
 window.drawCityDriveCrossings=function(svg){
  const cross=svgNS('g'),ramps=svgNS('g'),drives=drawnDrives();
  cross.setAttribute('class','city-drive-crossovers');cross.setAttribute('pointer-events','none');cross.setAttribute('mask','url(#city-footway-mask)');
  ramps.setAttribute('class','city-drive-kerbs');ramps.setAttribute('pointer-events','none');
  const joint=(d,key,value)=>{const el=svgNS('path');Object.entries({d,fill:'none',stroke:INK,'stroke-opacity':'.22','stroke-width':TILE*.022,[key]:value}).forEach(([k,v])=>el.setAttribute(k,v));cross.appendChild(el);};
  for(const s of drives){
   const hw=s.drive.width/2;
   for(const c of s.drive.crossings)
    joint([-hw,hw].map(side=>c.across?'M'+(c.at[0]-TILE/2)+' '+(c.at[1]+side)+'h'+TILE:'M'+(c.at[0]+side)+' '+(c.at[1]-TILE/2)+'v'+TILE).join(''),'data-city-drive-crossing',s.key);
   if(s.drive.kerb)kerb(s.key,hw,s.drive.kerb,s.drive.paving,'drive');
  }
  // A car park's lane crosses the pavement the same way (owner, 2026-12-06:
  // its asphalt ran across the slabs to the road, past an unbroken kerb).
  if(window.cityCarParkEntrances)for(const e of window.cityCarParkEntrances())kerb(e.key,e.width/2,e.kerb,e.paving,'car-park');
  function kerb(key,hw,k,material,kind){
   const [x,y]=k.at,o=k.out,t=[-o[1],o[0]],f=TILE*.2,paving=window.cityPavingFill(svg,material);
   const at=(along,back)=>(x+t[0]*along-o[0]*back)+' '+(y+t[1]*along-o[1]*back);
   joint('M'+at(-hw,0)+'L'+at(-hw,TILE)+'M'+at(hw,0)+'L'+at(hw,TILE),'data-city-'+kind+'-crossover',key);
   const wings=svgNS('path');
   wings.setAttribute('d','M'+at(-hw-f,0)+'Q'+at(-hw,0)+' '+at(-hw,f)+'L'+at(hw,f)+'Q'+at(hw,0)+' '+at(hw+f,0)+'Z');
   wings.setAttribute('fill',paving);wings.setAttribute('data-city-'+kind+'-wings',key);ramps.appendChild(wings);
   // The dropped kerb, on the road's side of the pavement edge.
   const depth=TILE*KERB_DEPTH,taper=TILE*.06,ramp=svgNS('path');
   ramp.setAttribute('d','M'+at(-hw-f-taper,.5)+'L'+at(hw+f+taper,.5)+'L'+at(hw+f,-depth)+'L'+at(-hw-f,-depth)+'Z');
   ramp.setAttribute('fill',paving);ramp.setAttribute('data-city-'+kind+'-kerb',key);ramps.appendChild(ramp);
   const shade=ramp.cloneNode(false);shade.removeAttribute('data-city-'+kind+'-kerb');shade.setAttribute('fill',INK);shade.setAttribute('fill-opacity','.16');ramps.appendChild(shade);
  }
  svg.appendChild(cross);svg.appendChild(ramps);
 };
})();
