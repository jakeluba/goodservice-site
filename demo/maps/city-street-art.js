/* Physical street artwork placed from immutable city/junction data. */
(function(){
  'use strict';
  const bits=[1,2,4,8],delta={1:[0,-1],2:[1,0],4:[0,1],8:[-1,0]};
  const arrowFor={left:'lane-left',right:'lane-right',straight:'lane-straight',
    'left+straight':'lane-straight-left','right+straight':'lane-straight-right',
    'left+right':'lane-left-right','left+right+straight':'lane-all',u_turn:'lane-uturn'};
  const stems={'lane-straight':0.49609375,'lane-left':0.71484375,'lane-right':0.26171875,
    'lane-straight-left':0.625,'lane-straight-right':0.351806640625,'lane-left-right':0.4921875,
    'lane-all':0.5,'lane-uturn':0.74609375};
  let cache=null;
  function chance(seed){let h=2166136261;for(const c of String(seed))h=Math.imul(h^c.charCodeAt(0),16777619);h^=h>>>16;h=Math.imul(h,0x7feb352d);h^=h>>>15;h=Math.imul(h,0x846ca68b);h^=h>>>16;return (h>>>0)/4294967296;}
  function key(c,r){return c+','+r;}
  function raw(c,r){
    if(!CITY_TILES || c<CITY_TILES.minCol||c>CITY_TILES.maxCol||r<CITY_TILES.minRow||r>CITY_TILES.maxRow)return null;
    const y=r-CITY_TILES.minRow,x=c-CITY_TILES.minCol;
    return {surface:Number(CITY_TILES.surfaceType[y][x]),incoming:Number(CITY_TILES.incomingMask[y][x]),
      outgoing:Number(CITY_TILES.outgoingMask[y][x]),rule:Number(CITY_TILES.tileRuleMode[y][x])};
  }
  function single(mask){return bits.find(b=>mask===b)||0;}
  function headingFor(a,b){return [Math.sign(b[0]-a[0]),Math.sign(b[1]-a[1])];}
  // Preserve the original one-tile outer kerb and the existing inner return.
  // Matched cross-sections define the centre as their exact arithmetic midpoint.
  window.cityBendSection=function(width,angle,inner=.375){
    const c=width+inner,u=Math.cos(angle),v=Math.sin(angle);let outer=c/Math.max(u,v);
    if(c-outer*u<1&&c-outer*v<1){const d=c-1,b=d*(u+v);outer=b+Math.sqrt(Math.max(0,b*b-2*d*d+1));}
    const centre=(outer+inner)/2,normal=[-u,-v],point=[c-centre*u,c-centre*v];
    return {c,inner,centre,point,normal,outerPoint:[c-outer*u,c-outer*v],innerPoint:[c-inner*u,c-inner*v],laneWidth:(outer-inner)/2,outerHalfWidth:(outer-inner)/2};
  };
  function img(parent,id,cx,cy,w,h,angle,anchor){
    const el=svgNS('image');el.setAttribute('href',window.cityTextureAssetPath?window.cityTextureAssetPath(id):'assets/runtime/city-v1/'+id+'.png');
    el.setAttribute('x',cx-w*(anchor===undefined?0.5:anchor));el.setAttribute('y',cy-h/2);
    el.setAttribute('width',w);el.setAttribute('height',h);el.setAttribute('class','city-texture-image');
    el.setAttribute('pointer-events','none');el.setAttribute('preserveAspectRatio','none');
    if(angle)el.setAttribute('transform','rotate('+angle+' '+cx+' '+cy+')');
    parent.appendChild(el);return el;
  }
  function plan(){
    if(cache && cache.revision===(window.citySceneryRevision?window.citySceneryRevision():0) && cache.tiles===CITY_TILES && cache.buildings===BUILDINGS)return cache;
    const arrows=[],separators=[],props=[],corners=[],outerCorners=[],roadMasks={},stopCells=new Set(),reserved=new Set(),paintedPairs=new Set();
    Object.keys(GRID_NODES).filter(isStop).forEach(id=>stopFootprintCells(id).forEach(t=>stopCells.add(key(t[0],t[1]))));
    const entrances={};
    // These are complete generator paths through each junction, rather than
    // the legacy route-graph arrows or tiny per-movement endpoint hints.
    // A path can start with a sideways lane change inside the junction (on
    // 128-tile maps' three-lane roads), so its first step is not the way the
    // car arrives: take the heading from the one lane feeding the entry, and
    // the turn from that lane (connectionTurn's from, as the traffic rules do).
    function approachHeading(first){
      const feeds=bits.filter(b=>{const d=delta[b],t=raw(first[0]-d[0],first[1]-d[1]);return t&&t.surface===1&&t.outgoing===b;});
      return feeds.length===1?delta[feeds[0]]:null;
    }
    (JUNCTION_CONNECTION_PATHS||[]).forEach(path=>{
      if(path.length<2)return;const first=path[0],step=headingFor(first,path[1]),fed=approachHeading(first);
      const sideways=fed&&(fed[0]!==step[0]||fed[1]!==step[1]),heading=sideways?fed:step;
      const id=key(first[0],first[1])+':'+heading.join(',');
      const entry=entrances[id]||(entrances[id]={first,heading,turns:new Set()});
      entry.turns.add(sideways?connectionTurn(path,[first[0]-fed[0],first[1]-fed[1]]):connectionTurn(path));
    });
    const groups={};
    Object.values(entrances).forEach(e=>{
      const id=e.heading.join(',')+':'+(e.first[0]*e.heading[0]+e.first[1]*e.heading[1]);
      (groups[id]||(groups[id]=[])).push(e);
    });
    const ordinary=new Set();
    const contiguous=[];
    Object.values(groups).forEach(group=>{
      const lateral=e=>-e.heading[1]*e.first[0]+e.heading[0]*e.first[1];
      group.sort((a,b)=>lateral(a)-lateral(b));let run=[];
      group.forEach(e=>{if(run.length&&lateral(e)-lateral(run[run.length-1])>1){contiguous.push(run);run=[];}run.push(e);});
      if(run.length)contiguous.push(run);
    });
    contiguous.forEach(group=>{
      const lateral=e=>-e.heading[1]*e.first[0]+e.heading[0]*e.first[1];
      const left=Math.min(...group.map(lateral)),right=Math.max(...group.map(lateral));
      if(group.every(e=>e.turns.has('straight')&&!e.turns.has('u_turn')&&
        (!e.turns.has('left')||lateral(e)===left)&&(!e.turns.has('right')||lateral(e)===right)))group.forEach(e=>ordinary.add(e));
    });
    const entryCells=new Set(Object.values(entrances).map(e=>key(...e.first)));
    const eligible=(x,y,t)=>t&&t.surface===1&&(t.rule===1||entryCells.has(key(x,y)));
    function flow(c,r,t){
      const bit=single(t.outgoing);if(bit)return bit;
      const e=Object.values(entrances).find(e=>e.first[0]===c&&e.first[1]===r);
      return e?bits.find(b=>delta[b][0]===e.heading[0]&&delta[b][1]===e.heading[1])||0:0;
    }
    Object.values(entrances).forEach(entry=>{
      if(ordinary.has(entry))return;
      const turns=Array.from(entry.turns).sort(),asset=arrowFor[turns.join('+')];
      if(!asset)return;
      for(const back of [2,1,3]){
        const c=entry.first[0]-entry.heading[0]*back,r=entry.first[1]-entry.heading[1]*back;
        const cell=raw(c,r),id=key(c,r);
        if(!cell||cell.surface!==1||cell.rule!==1||stopCells.has(id)||reserved.has(id))continue;
        const bit=single(cell.outgoing);if(!bit||delta[bit][0]!==entry.heading[0]||delta[bit][1]!==entry.heading[1])continue;
        arrows.push({col:c,row:r,heading:entry.heading,turns,asset,entry:entry.first,approach:true});reserved.add(id);break;
      }
    });
    const cells=Array.from(ROAD_CELLS).map(k=>k.split(',').map(Number)).sort((a,b)=>a[1]-b[1]||a[0]-b[0]);
    cells.forEach(([c,r])=>{
      let exposed=0;bits.forEach(b=>{const d=delta[b];if(!ROAD_CELLS.has(key(c+d[0],r+d[1])))exposed|=b;});
      roadMasks[key(c,r)]=exposed;
      [[1,8,0],[1,2,90],[4,2,180],[4,8,270]].forEach(([a,b,angle])=>{
        if((exposed&a)&&(exposed&b))outerCorners.push({col:c,row:r,angle,
          radius:bits.filter(b=>exposed&b).length===2?1:56/128,
          vertexX:(c+(angle===90||angle===180?1:0))*TILE,
          vertexY:(r+(angle>=180?1:0))*TILE});
      });
      [[-1,-1,0],[1,-1,90],[1,1,180],[-1,1,270]].forEach(([dx,dy,angle])=>{
        if(ROAD_CELLS.has(key(c+dx,r))&&ROAD_CELLS.has(key(c,r+dy))&&!ROAD_CELLS.has(key(c+dx,r+dy))){
          const land=raw(c+dx,r+dy),occupied=BUILDINGS.some(b=>c+dx>=b.col&&c+dx<b.col+(b.w||1)&&r+dy>=b.row&&r+dy<b.row+(b.h||1));
          const rounded=land&&land.surface!==2&&land.surface!==4&&!occupied;
          corners.push({col:c,row:r,angle,rounded,vertexX:(c+(dx>0?1:0))*TILE,vertexY:(r+(dy>0?1:0))*TILE});
        }
      });
      const cell=raw(c,r);if(!eligible(c,r,cell))return;
      const bit=flow(c,r,cell);if(!bit)return;const d=delta[bit];
      // Paint along a shared lane boundary, once per pair; no dividers inside
      // junction cores. Opposing traffic gets double yellow, same-way white.
      const perp=[-d[1],d[0]];
      for(const sign of [-1,1]){
        const nc=c+perp[0]*sign,nr=r+perp[1]*sign,other=raw(nc,nr);
        if(!eligible(nc,nr,other))continue;
        const ob=flow(nc,nr,other);if(!ob||Math.abs(delta[ob][0])!==Math.abs(d[0]))continue;
        const pair=[key(c,r),key(nc,nr)].sort().join('|');
        if(paintedPairs.has(pair))continue;paintedPairs.add(pair);
        separators.push({pair,col:(c+nc)/2,row:(r+nr)/2,heading:d,asset:ob===bit?'paint-dashed':'paint-double-yellow'});
      }
    });
    // Across a road wider than two lanes every line starts at the same
    // place: a cross-section with a boundary left unpainted (the lanes that
    // run into a junction lose theirs a tile sooner than those that leave
    // it) has none painted, so the lines of both directions end level.
    {const at=new Map();separators.forEach(q=>{const h=q.heading[0]!==0,k=(h?'h':'v')+(h?q.col:q.row);(at.get(k)||at.set(k,new Set()).get(k)).add(h?q.row:q.col);});
     const whole=q=>{const h=q.heading[0]!==0,along=h?q.col:q.row,mid=h?q.row:q.col,have=at.get((h?'h':'v')+along),cell=v=>ROAD_CELLS.has(h?key(along,v):key(v,along));
      let lo=mid-.5,hi=mid+.5;while(cell(lo-1))lo--;while(cell(hi+1))hi++;
      for(let v=lo+.5;v<hi;v++)if(!have.has(v))return false;return true;};
     for(let i=separators.length-1;i>=0;i--)if(!whole(separators[i]))separators.splice(i,1);}
    const bends=[];
    function local(p,x,y){const a=p.angle*Math.PI/180,dx=x-p.vertexX,dy=y-p.vertexY;return [(dx*Math.cos(a)+dy*Math.sin(a))/TILE,(-dx*Math.sin(a)+dy*Math.cos(a))/TILE];}
    function worldCell(p,x,y){const a=p.angle*Math.PI/180;return [Math.floor(p.vertexX/TILE+x*Math.cos(a)-y*Math.sin(a)+1e-6),Math.floor(p.vertexY/TILE+x*Math.sin(a)+y*Math.cos(a)+1e-6)];}
    outerCorners.forEach(p=>{
      const inner=corners.map(c=>({c,q:local(p,c.vertexX,c.vertexY)})).filter(v=>v.c.angle===(p.angle+180)%360&&Math.abs(v.q[0]-v.q[1])<.01&&v.q[0]>=1&&v.q[0]<=4).sort((a,b)=>a.q[0]-b.q[0])[0];
      if(!inner)return;const width=Math.round(inner.q[0]);let simple=true;
      // A complete L-shaped strip and no third arm crossing either outer side.
      for(let y=0;y<=width;y++)for(let x=0;x<=width;x++){
        const c=worldCell(p,x+.5,y+.5),road=ROAD_CELLS.has(key(...c));if(road!==(x<width||y<width))simple=false;
      }
      for(let i=0;i<width;i++)for(const q of [[-.5,i+.5],[i+.5,-.5]])if(ROAD_CELLS.has(key(...worldCell(p,...q))))simple=false;
      // A nearby junction beyond either tangent must not disqualify the bend.
      // A choice of exits within the actual curved area still makes a junction.
      if(Object.values(entrances).some(e=>{const q=local(p,(e.first[0]+.5)*TILE,(e.first[1]+.5)*TILE);return q[0]>=0&&q[1]>=0&&q[0]<width+.375&&q[1]<width+.375&&e.turns.size>1;}))simple=false;
      if(simple)bends.push({...p,width,innerCorner:inner.c,innerRadius:inner.c.rounded?.375:0});
    });
    const onBend=(c,r,p)=>{const q=local(p,(c+.5)*TILE,(r+.5)*TILE);return q[0]>=0&&q[1]>=0&&q[0]<p.width+2&&q[1]<p.width+2;};
    for(let i=arrows.length-1;i>=0;i--)if(bends.some(p=>onBend(arrows[i].entry[0],arrows[i].entry[1],p)))arrows.splice(i,1);
    // A lane line's dash is half a tile about its tile's middle: one that
    // would reach into the bend's square belongs to the bend's own dashes.
    for(let i=separators.length-1;i>=0;i--)if(bends.some(p=>{const q=local(p,(separators[i].col+.5)*TILE,(separators[i].row+.5)*TILE),reach=separators[i].asset==='paint-dashed'&&p.width>2?p.width+p.innerRadius+.25:p.width+.375;return q[0]>=0&&q[1]>=0&&q[0]<reach&&q[1]<reach;}))separators.splice(i,1);
    // Lane lines through a bend (owner, 2026-12-23). They were painted into
    // the bend's picture as a dash of 0.23 tile every 0.4 tile, beside the
    // straight road's half a tile in every second tile: "sparse long strokes"
    // turned into "dense short ones". Now each line carries on round the bend
    // in the straight road's dashes: between the last dash of one arm and the
    // first of the other they are spaced evenly, as near two tiles apart as
    // fits. A line is the same share of the way from the outer kerb to the
    // inner one all round (cityBendSection), as its picture had it. On the
    // curve a dash is laid in short straight pieces.
    const bendDashes=[];
    bends.forEach(p=>{
      if(p.width<3)return;
      const c=p.width+p.innerRadius,a=p.angle*Math.PI/180,cos=Math.cos(a),sin=Math.sin(a);
      const world=q=>[p.vertexX+(q[0]*cos-q[1]*sin)*TILE,p.vertexY+(q[0]*sin+q[1]*cos)*TILE];
      // The first whole dash of the straight road beyond the square, on the arm
      // along local y (0) or local x (1): in the tiles whose number along the
      // road is even, as on every straight road.
      const first=arm=>{for(let j=Math.ceil(c-.25);;j++){const cell=worldCell(p,arm?j+.5:.5,arm?.5:j+.5),horizontal=Math.abs(arm?cos:sin)>.5;if((horizontal?cell[0]:cell[1])%2===0)return j+.5;}};
      const from=first(0),to=first(1);
      for(let k=1;k<p.width;k++){
        if(p.width%2===0&&k===p.width/2)continue; // the double yellow, in the bend's picture
        const f=k/p.width,pts=[[k,from]];
        for(let i=0;i<=96;i++){const s=window.cityBendSection(p.width,Math.PI/2*i/96,p.innerRadius);pts.push([s.outerPoint[0]+f*(s.innerPoint[0]-s.outerPoint[0]),s.outerPoint[1]+f*(s.innerPoint[1]-s.outerPoint[1])]);}
        pts.push([to,k]);
        const run=[0];for(let i=1;i<pts.length;i++)run.push(run[i-1]+Math.hypot(pts[i][0]-pts[i-1][0],pts[i][1]-pts[i-1][1]));
        const length=run[run.length-1],count=Math.max(1,Math.round(length/2));
        const at=d=>{let i=1;while(i<run.length-1&&run[i]<d)i++;const t=(d-run[i-1])/((run[i]-run[i-1])||1);return [pts[i-1][0]+t*(pts[i][0]-pts[i-1][0]),pts[i-1][1]+t*(pts[i][1]-pts[i-1][1])];};
        for(let n=1;n<count;n++){
          const mid=n*length/count,ends=[at(mid-.25),at(mid),at(mid+.25)];
          // How far the line's middle leaves the dash's chord, in map units.
          const bow=Math.abs((ends[2][0]-ends[0][0])*(ends[1][1]-ends[0][1])-(ends[2][1]-ends[0][1])*(ends[1][0]-ends[0][0]))/(Math.hypot(ends[2][0]-ends[0][0],ends[2][1]-ends[0][1])||1)*TILE;
          const pieces=Math.min(6,Math.max(1,Math.ceil(Math.sqrt(bow/.1))));
          for(let i=0;i<pieces;i++){
            const u=world(at(mid-.25+.5*i/pieces)),v=world(at(mid-.25+.5*(i+1)/pieces));
            bendDashes.push({x:(u[0]+v[0])/2,y:(u[1]+v[1])/2,length:Math.hypot(v[0]-u[0],v[1]-u[1]),angle:Math.atan2(v[1]-u[1],v[0]-u[0])*180/Math.PI,line:k,dash:n,of:count,pieces,bend:p});
          }
        }
      }
    });
    window.cityIsBendApproach=tiles=>tiles.length&&tiles.every(t=>bends.some(p=>onBend(t[0],t[1],p)))&&!Object.values(entrances).some(e=>tiles.some(t=>t[0]===e.first[0]&&t[1]===e.first[1])&&e.turns.size>1);
    // Access planning reads the kerb geometry. Publish that completed geometry
    // before consulting access routes for the furniture exclusion area.
    cache={revision:window.citySceneryRevision?window.citySceneryRevision():0,tiles:CITY_TILES,buildings:BUILDINGS,arrows,separators,props,corners,outerCorners,bends,bendDashes,roadMasks};
    const occupied=new Set();
    const seed=CITY_TILES.surfaceType.map(r=>Array.from(r).join('')).join('');
    BUILDINGS.forEach(b=>{for(let r=b.row;r<b.row+(b.h||1);r++)for(let c=b.col;c<b.col+(b.w||1);c++)occupied.add(key(c,r));});
    TREES.forEach(t=>occupied.add(key(t.col,t.row)));
    if(window.cityBuildingAccessPlan)window.cityBuildingAccessPlan().paths.forEach(p=>p.cells.forEach(t=>occupied.add(key(...t))));
    if(window.cityParkingPlan&&window.cityLotSurface)BUILDINGS.forEach(b=>{
      const front=window.cityBuildingAccessPlan().fronts[[b.col,b.row,b.w||1,b.h||1].join(',')];if(window.cityLotSurface(b,front)!=='parking-surface')return;
      window.cityParkingPlan(b,front).reserved.forEach(a=>{for(let r=Math.floor(a.y/TILE);r<Math.ceil((a.y+a.h)/TILE);r++)for(let c=Math.floor(a.x/TILE);c<Math.ceil((a.x+a.w)/TILE);c++)occupied.add(key(c,r));});
    });
    function free(c,r){const t=raw(c,r);return t&&[0,3,5,6].includes(t.surface)&&!ROAD_CELLS.has(key(c,r))&&!occupied.has(key(c,r))&&!stopCells.has(key(c,r));}
    function prop(id,c,r,heading,w,h,kind,placement={}){
      if(window.cityPropSize){const size=window.cityPropSize(id);w=size.w;h=size.h;}
      if(!free(c,r))return false;occupied.add(key(c,r));
      const road=placement.road||bits.map(b=>delta[b]).find(d=>ROAD_CELLS.has(key(c+d[0],r+d[1]))),walk=bits.map(b=>delta[b]).find(d=>{const t=raw(c+d[0],r+d[1]);return t&&t.surface===6;}),st=raw(c,r).surface;
      // Furniture sits at the kerb; vegetation belongs on soft ground, which
      // includes the map's paved tiles: they are drawn as open ground. Signs
      // and cabinets face the nearby road, with a small deterministic setback.
      if(['bush','hedge'].includes(id)&&![0,3,5].includes(st)){occupied.delete(key(c,r));return false;}
      if(['mailbox','trash-bin','bus-shelter','street-lamp','hydrant','sign-parking'].includes(id)&&!road||id==='bench'&&!road&&!walk){occupied.delete(key(c,r));return false;}
      const shift=Math.min(.25,(1-Math.max(w,h))*.5-.05),along=(chance(seed+':anchor:'+id+c+','+r)-.5)*.18;
      const anchor=road||walk,offset=anchor?[anchor[0]*shift-anchor[1]*along,anchor[1]*shift+anchor[0]*along]:[.17,-.16];
      const angle=id==='bus-shelter'&&road?Math.atan2(road[1],road[0])*180/Math.PI+90:id==='street-lamp'&&road?Math.atan2(-road[1],-road[0])*180/Math.PI:id==='sign-parking'&&road?Math.atan2(road[1],road[0])*180/Math.PI-90:Math.atan2(heading[1],heading[0])*180/Math.PI;
      const view=window.cityPropView(id,angle);
      props.push({asset:id,viewAsset:view.asset,worldAngle:view.heading,col:c,row:r,offset,width:view.w,height:view.h,angle:view.angle,viewOffsetX:view.offsetX,viewOffsetY:view.offsetY,cameraMode:view.mode,kind,road,ground:st,...placement});return true;
    }
    Object.keys(GRID_NODES).filter(isStop).sort().forEach(id=>{
      const fp=stopFootprintRect(id);if(!fp)return;
      const curb=stopCurbsideOffset(id),normal=[Math.round(curb.px),Math.round(curb.py)];
      const platform=stopFootprintCells(id),direction=[platform[0][0]-platform[1][0],platform[0][1]-platform[1][1]];
      let placed=0;
      // Follow the same incoming direction / traffic side as the waiting
      // passengers. Never fall back to the opposite side of the road.
      const candidates=[];
      for(const tile of platform)for(const along of [0,1,-1]){
        let x=tile[0]+direction[0]*along,y=tile[1]+direction[1]*along;
        for(let distance=1;distance<=6;distance++){
          const c=x+normal[0]*distance,r=y+normal[1]*distance;
          if(ROAD_CELLS.has(key(c,r)))continue;
          if(ROAD_CELLS.has(key(c-normal[0],r-normal[1])))candidates.push([c,r]);break;
        }
      }
      for(const [x,y]of candidates){
        if(placed>=2)break;
        const asset=placed===0?'bus-shelter':chance(seed+id)<.7?'trash-bin':'bench';
        if(prop(asset,x,y,direction,0,0,'stop-furniture',{stopId:id,curbNormal:normal,road:[-normal[0],-normal[1]]}))placed++;
      }
    });
    cells.forEach(([c,r])=>{
      const t=raw(c,r),bit=t&&single(t.outgoing);
      if(!t||t.rule!==1||!bit)return;
      const d=delta[bit],n=[-d[1],d[0]];
      const progress=c*d[0]+r*d[1],phase=Math.floor(chance(seed+':lamp-row:'+n.join(',')+':'+(c*n[0]+r*n[1]))*6);
      if(((progress-phase)%6+6)%6===0)prop('street-lamp',c+n[0],r+n[1],n,0.70,0.35,'roadside-lamp');
      if(((progress-phase)%14+14)%14===3)prop('hydrant',c+n[0],r+n[1],d,0.24,0.24,'roadside-hydrant');
    });
    Object.values(TRAFFIC_LIGHTS||{}).forEach(rule=>{
      const pos=rule.position;if(!pos)return;
      for(const d of [[-2,-2],[2,-2],[-2,2],[2,2]])if(prop('utility-box',pos[0]+d[0],pos[1]+d[1],[1,0],0.34,0.36,'signal-cabinet'))break;
    });
    BUILDINGS.forEach((b,i)=>{
      if(chance(seed+':furniture:'+b.col+','+b.row)>.5)return;
      const candidates=[[b.col-1,b.row],[b.col+(b.w||1),b.row],[b.col,b.row-1],[b.col,b.row+(b.h||1)]];
      for(const [c,r]of candidates){
        if(!bits.some(bit=>{const d=delta[bit];return ROAD_CELLS.has(key(c+d[0],r+d[1]));}))continue;
        const front=window.cityBuildingAccessPlan?window.cityBuildingAccessPlan().fronts[[b.col,b.row,b.w||1,b.h||1].join(',')]:undefined;
        const v=chance(seed+':type:'+b.col+','+b.row),theme=window.cityBuildingPlacement?window.cityBuildingPlacement(b,front).theme:'residential',st=raw(c,r).surface;
        const id=[0,3,5].includes(st)?(v<.7?'bush':'hedge'):theme==='industrial'?'utility-box':theme==='residential'?'mailbox':v<.7?'bench':'trash-bin';
        if(prop(id,c,r,[1,0],id==='bench'?.6:id==='hedge'?.85:.35,id==='bench'?.24:id==='mailbox'?.20:.35,'building-furniture'))break;
      }
    });
    // Parking information is decorative and does not impose a traffic rule.
    BUILDINGS.forEach(b=>{
      const front=window.cityBuildingAccessPlan?window.cityBuildingAccessPlan().fronts[[b.col,b.row,b.w||1,b.h||1].join(',')]:undefined;
      if(!window.cityLotSurface||window.cityLotSurface(b,front)!=='parking-surface'||chance(seed+':parking:'+b.col+','+b.row)>.75)return;
      const candidates=[[b.col-1,b.row],[b.col+(b.w||1),b.row],[b.col,b.row-1],[b.col,b.row+(b.h||1)]];
      candidates.sort((a,z)=>chance(seed+':parking-side:'+a.join(','))-chance(seed+':parking-side:'+z.join(',')));
      for(const [c,r]of candidates)if(prop('sign-parking',c,r,[1,0],.35,.175,'parking-sign'))break;
    });
    cache={revision:window.citySceneryRevision?window.citySceneryRevision():0,tiles:CITY_TILES,buildings:BUILDINGS,arrows,separators,props,corners,outerCorners,bends,bendDashes,roadMasks,
      approachGroups:contiguous.map(group=>group.map(e=>({first:e.first,heading:e.heading,turns:Array.from(e.turns).sort(),ordinary:ordinary.has(e)})))};return cache;
  }
  window.cityStreetArtworkPlan=()=>plan();
  window.drawReferenceStreetDetails=function(svg){
    if(!window.cityTexturesEnabled())return;
    const layout=plan(),g=svgNS('g');g.setAttribute('class','city-street-details');g.setAttribute('pointer-events','none');
    layout.corners.forEach(s=>{
      if(s.rounded){const el=img(g,'road-round-return',s.vertexX,s.vertexY,2*TILE,2*TILE,s.angle);el.setAttribute('data-city-round-corner',s.col+','+s.row);}
      else{const p=cellCenter(s.col,s.row);img(g,'road-inside-corner',p.x,p.y,TILE,TILE,s.angle);}
    });
    layout.outerCorners.forEach(s=>{
      const el=img(g,s.radius===1?'road-outer-return':'road-outer-small',s.vertexX,s.vertexY,2*TILE,2*TILE,s.angle);
      el.setAttribute('data-city-outer-corner',s.col+','+s.row);
    });
    // Clip straight paint at the curve tangents, including partially covered
    // end tiles. Otherwise a short straight line overlaps the curved marking.
    const clip=svgNS('clipPath');clip.setAttribute('id','city-straight-paint-clip');clip.setAttribute('clipPathUnits','userSpaceOnUse');
    const shape=svgNS('path');let d='M-100000 -100000H100000V100000H-100000Z';
    layout.bends.forEach(b=>{const a=b.angle*Math.PI/180,span=(b.width+b.innerRadius)*TILE;d+=[[0,0],[span,0],[span,span],[0,span]].map(([x,y],i)=>(i?'L':'M')+(b.vertexX+x*Math.cos(a)-y*Math.sin(a))+' '+(b.vertexY+x*Math.sin(a)+y*Math.cos(a))).join('')+'Z';});
    shape.setAttribute('d',d);shape.setAttribute('clip-rule','evenodd');clip.appendChild(shape);g.appendChild(clip);
    const straight=svgNS('g');straight.setAttribute('clip-path','url(#city-straight-paint-clip)');g.appendChild(straight);
    layout.separators.forEach(s=>{
      const p=cellCenter(s.col,s.row),angle=Math.atan2(s.heading[1],s.heading[0])*180/Math.PI;
      // The double yellow is 4.4 across, two lines of 0.8 and 1.5 between them:
      // at 2.6 it read as one line on a phone (owner, 2026-12-14).
      // A lane line is the American one: 3 m of paint and 9 m of gap, half a
      // tile in every second tile, as wide as one line of the double yellow
      // and a half. It was a hairline of dashes 0.4 m long.
      const horizontal=s.heading[0]!==0;
      if(s.asset==='paint-dashed'&&Math.floor(horizontal?s.col:s.row)%2)return;
      const el=s.asset==='paint-dashed'?img(straight,'paint-stop',p.x,p.y,TILE*.5,1.3,angle):img(straight,s.asset,p.x,p.y,TILE,4.4,angle);
      el.setAttribute('data-city-lane-divider',s.asset);el.setAttribute('opacity','0.9');
    });
    // A bend's lane lines: the straight road's dash, piece by piece. The
    // picture's paint is 384 of its 397 pixels long, so pieces that follow
    // one another are that much longer and meet.
    layout.bendDashes.forEach(d=>{
      const el=img(g,'paint-stop',d.x,d.y,d.length*(d.pieces>1?397/384:1),1.3,d.angle);
      el.setAttribute('data-city-lane-divider','paint-dashed');el.setAttribute('data-city-bend-dash',d.line+'/'+d.dash);el.setAttribute('opacity','0.9');
    });
    layout.bends.forEach(s=>{
      // Only the double yellow is a picture: a bend of two lanes or of four.
      if(s.width%2)return;
      const span=s.width+s.innerRadius,suffix=s.width+(s.innerRadius===0?'-square':'');
      const el=img(g,'road-bend-lines-'+suffix,s.vertexX+span*TILE/2,s.vertexY+span*TILE/2,span*TILE,span*TILE,0);
      el.setAttribute('transform','rotate('+s.angle+' '+s.vertexX+' '+s.vertexY+')');el.setAttribute('data-city-bend-lines',s.width);
    });
    layout.props.forEach(p=>{if(!window.cityVegetationVisible(p.asset))return;const c=cellCenter(p.col,p.row),x=c.x+(p.offset[0]+p.viewOffsetX)*TILE,y=c.y+(p.offset[1]+p.viewOffsetY)*TILE;
      // A bush is one of its region's shrubs (maps/city-textures.js, shrubPicture).
      const el=img(g,p.viewAsset==='bush'&&!p.angle&&window.cityShrubPicture?window.cityShrubPicture(x,y,Math.max(p.width,p.height)):p.viewAsset,x,y,p.width*TILE,p.height*TILE,p.angle);el.setAttribute('preserveAspectRatio','xMidYMid meet');el.setAttribute('data-city-prop',p.kind);el.setAttribute('data-city-prop-camera',p.cameraMode);el.setAttribute('data-city-prop-texture',p.asset);if(p.stopId)el.setAttribute('data-city-stop-furniture',p.stopId);});
    svg.appendChild(g);
  };
  window.addEventListener('load',function(){
    drawRealTrafficArrows=function(svg){
      if(!window.cityTexturesEnabled())return;
      const g=svgNS('g');g.setAttribute('class','city-lane-markings');g.setAttribute('pointer-events','none');
      plan().arrows.forEach(a=>{
        const c=cellCenter(a.col,a.row),angle=Math.atan2(a.heading[1],a.heading[0])*180/Math.PI+90;
        const info=window.cityTextureAssetInfo&&window.cityTextureAssetInfo(a.asset);
        const el=img(g,a.asset,c.x,c.y,TILE*0.30,TILE*0.50,angle,info?info.anchor[0]:stems[a.asset]);
        el.setAttribute('data-city-lane-arrow',a.turns.join('+'));el.setAttribute('data-city-cell',key(a.col,a.row));
      });svg.appendChild(g);
    };
  });
})();
