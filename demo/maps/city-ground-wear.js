/* Wear on the roads and pavements (owner, 2026-12-14): the asphalt is one
   picture repeated every tile and the pavement one every 2.4 m, the most
   repeated things on the map. Low key, not derelict: a soft tone over the
   asphalt, repair patches, trenches, sealed cracks, manhole covers, kerb
   drains and the stain where buses stand; on the pavements a slab a little
   lighter or darker here and there, a cracked one, an asphalt-filled trench,
   an inspection cover. All of it fainter than the lane markings, placed from
   the map alone (a hash of the cell), and drawn as a handful of paths.
   One tile is 6 m. */
(function(){
  'use strict';
  const bits=[1,2,4,8],delta={1:[0,-1],2:[1,0],4:[0,1],8:[-1,0]};
  // From the kerb pictures (road-border-N, 112 px a tile): kerb to .07 of a
  // tile, gutter to .10, edge line .134 to .15. Nothing but a drain is drawn
  // nearer an edge with a kerb than INSET.
  const INSET=.19,GUTTER=[.076,.128];
  const SLAB=.2;
  function chance(seed){let h=2166136261;for(const c of String(seed))h=Math.imul(h^c.charCodeAt(0),16777619);h^=h>>>16;h=Math.imul(h,0x7feb352d);h^=h>>>15;h=Math.imul(h,0x846ca68b);h^=h>>>16;return (h>>>0)/4294967296;}
  const key=(c,r)=>c+','+r;
  function el(tag,attrs,parent){const n=document.createElementNS('http://www.w3.org/2000/svg',tag);Object.entries(attrs||{}).forEach(([k,v])=>n.setAttribute(k,v));if(parent)parent.appendChild(n);return n;}
  function outgoing(c,r){
    if(!CITY_TILES||c<CITY_TILES.minCol||c>CITY_TILES.maxCol||r<CITY_TILES.minRow||r>CITY_TILES.maxRow)return 0;
    return Number(CITY_TILES.outgoingMask[r-CITY_TILES.minRow][c-CITY_TILES.minCol]);
  }
  // The way a lane runs in a road cell, or null at a junction.
  function heading(c,r){const m=outgoing(c,r);return bits.includes(m)?delta[m]:null;}

  let cache=null;
  function plan(){
    const revision=window.citySceneryRevision?window.citySceneryRevision():0;
    if(cache&&cache.revision===revision&&cache.tiles===CITY_TILES)return cache;
    const street=window.cityStreetArtworkPlan(),masks=street.roadMasks,arrows=new Set(street.arrows.map(a=>key(a.col,a.row)));
    const stops=[],stopCells=new Set();
    Object.keys(GRID_NODES).filter(isStop).forEach(id=>{const cells=stopFootprintCells(id);cells.forEach(t=>stopCells.add(key(t[0],t[1])));stops.push(cells);});
    const road={patches:[],trenches:[],cracks:[],manholes:[],drains:[],stains:[],spots:[]};
    Array.from(ROAD_CELLS).map(k=>k.split(',').map(Number)).sort((a,b)=>a[1]-b[1]||a[0]-b[0]).forEach(([c,r])=>{
      const k=key(c,r),e=masks[k]||0,h=heading(c,r),stop=stopCells.has(k),u=n=>chance('wear-'+n+'-'+k);
      const x0=c+(e&8?INSET:0),x1=c+1-(e&2?INSET:0),y0=r+(e&1?INSET:0),y1=r+1-(e&4?INSET:0);
      const within=(v,a,b,half)=>b-a<=2*half?(a+b)/2:a+half+v*(b-a-2*half);
      if(h&&!stop&&u('patch')<1/11){
        const L=Math.min(.3+.45*u('pl'),(h[0]?x1-x0:y1-y0)),W=Math.min(.16+.2*u('pw'),(h[0]?y1-y0:x1-x0)),w=h[0]?L:W,t=h[0]?W:L;
        road.patches.push({x:within(u('px'),x0,x1,w/2)-w/2,y:within(u('py'),y0,y1,t/2)-t/2,w,h:t,pale:u('pk')>.7});
      }
      // A trench across the carriageway: decided once, at the first lane of
      // the cross-section, and carried over the lanes beside it.
      if(h){
        const across=h[0]?[0,1]:[1,0],axis=h[0]?0:1,same=(cc,rr)=>{const q=heading(cc,rr);return ROAD_CELLS.has(key(cc,rr))&&q&&(q[0]?0:1)===axis;};
        if(!same(c-across[0],r-across[1])&&chance('wear-trench-'+k)<1/26){
          let n=1;while(n<6&&same(c+across[0]*n,r+across[1]*n))n++;
          const lc=c+across[0]*(n-1),lr=r+across[1]*(n-1),le=masks[key(lc,lr)]||0,width=.06+.03*u('tw'),at=.15+.7*u('ta');
          // Not where a bus stands, nor where the road ends against a kerb.
          const run=Array.from({length:n},(_,i)=>key(c+across[0]*i,r+across[1]*i)),ends=h[0]?10:5;
          if(!run.some(q=>stopCells.has(q)||(masks[q]||0)&ends))road.trenches.push(h[0]
            ?{x:c+at-width/2,y:r+(e&1?INSET:0),w:width,h:lr+1-(le&4?INSET:0)-(r+(e&1?INSET:0))}
            :{x:c+(e&8?INSET:0),y:r+at-width/2,w:lc+1-(le&2?INSET:0)-(c+(e&8?INSET:0)),h:width});
        }
      }
      if(u('crack')<1/8){
        const along=h?(h[0]?0:Math.PI/2):u('ca0')*Math.PI,base=u('cd')<.65?along:along+Math.PI/2,n=4+Math.floor(u('cn')*4);
        let x=within(u('cx'),x0,x1,.05),y=within(u('cy'),y0,y1,.05),a=base+(u('ca')-.5)*.7;const pts=[[x,y]];
        for(let i=0;i<n;i++){a=base+(u('ca'+i)-.5)*1.1;const len=.07+.13*u('cl'+i);x=Math.min(x1-.02,Math.max(x0+.02,x+Math.cos(a)*len));y=Math.min(y1-.02,Math.max(y0+.02,y+Math.sin(a)*len));pts.push([x,y]);}
        road.cracks.push({pts,sealed:u('cs')<.3});
      }
      if(h&&!stop&&!arrows.has(k)&&u('manhole')<1/20)road.manholes.push({x:within(u('mx'),Math.max(x0,c+.3),Math.min(x1,c+.7),.06),y:within(u('my'),Math.max(y0,r+.3),Math.min(y1,r+.7),.06)});
      if(h)(h[0]?[1,4]:[8,2]).forEach(side=>{
        if(!(e&side)||chance('wear-drain-'+side+'-'+k)>=1/6)return;
        const at=.2+.6*chance('wear-drain-at-'+side+'-'+k),depth=GUTTER[1]-GUTTER[0],len=.11;
        road.drains.push(side===1?{x:c+at-len/2,y:r+GUTTER[0],w:len,h:depth}:side===4?{x:c+at-len/2,y:r+1-GUTTER[1],w:len,h:depth}
          :side===8?{x:c+GUTTER[0],y:r+at-len/2,w:depth,h:len}:{x:c+1-GUTTER[1],y:r+at-len/2,w:depth,h:len});
      });
      if(h&&!stop&&u('spot')<1/14)road.spots.push({x:within(u('sx'),Math.max(x0,c+.3),Math.min(x1,c+.7),.1),y:within(u('sy'),Math.max(y0,r+.3),Math.min(y1,r+.7),.1),rx:.05+.07*u('sr'),ry:.035+.04*u('sq'),angle:h[0]?0:90});
    });
    // Where a bus stands: the oil and rubber of every bus that ever stopped.
    stops.forEach(cells=>{
      const [a,b]=cells,vertical=a[0]===b[0]&&a[1]!==b[1];
      road.stains.push({x:(a[0]+b[0])/2+.5,y:(a[1]+b[1])/2+.5,rx:.8,ry:.17,angle:vertical?90:0});
    });
    const pavement={light:[],dark:[],cracks:[],covers:[],trenches:[]};
    for(let r=GRID_BOUNDS.minRow;r<=GRID_BOUNDS.maxRow;r++)for(let c=GRID_BOUNDS.minCol;c<=GRID_BOUNDS.maxCol;c++){
      if(surfaceTypeAt(c,r)!==SURFACE_FOOTPATH)continue;
      // Only the slabbed pavements: their slabs are 1.2 m, five to a tile.
      const asset=window.citySurfaceLayout(window.cityPavementMaterialAt(c,r)).asset;if(asset!=='paving'&&asset!=='concrete')continue;
      const k=key(c,r);
      for(let j=0;j<5;j++)for(let i=0;i<5;i++){
        const v=chance('wear-slab-'+(c*5+i)+','+(r*5+j));if(v>=.07)continue;
        const x=c+i*SLAB,y=r+j*SLAB;(v<.03?pavement.light:v<.06?pavement.dark:pavement.cracks).push(v<.06?{x,y}
          :{pts:[[x+SLAB*(.1+.3*chance('wear-sc1-'+k+i+j)),y],[x+SLAB*(.35+.3*chance('wear-sc2-'+k+i+j)),y+SLAB*.5],[x+SLAB*(.5+.4*chance('wear-sc3-'+k+i+j)),y+SLAB]]});
      }
      if(chance('wear-cover-'+k)<1/26){const i=Math.floor(chance('wear-cover-i-'+k)*5),j=Math.floor(chance('wear-cover-j-'+k)*5),s=.085;pavement.covers.push({x:c+(i+.5)*SLAB-s/2,y:r+(j+.5)*SLAB-s/2,w:s,h:s});}
      if(chance('wear-ptrench-'+k)<1/40){
        const i=Math.floor(chance('wear-ptrench-i-'+k)*5),n=3+Math.floor(chance('wear-ptrench-n-'+k)*3),start=Math.floor(chance('wear-ptrench-s-'+k)*3);
        pavement.trenches.push(chance('wear-ptrench-o-'+k)<.5?{x:c+i*SLAB,y:r+start*SLAB,w:SLAB,h:n*SLAB}:{x:c+start*SLAB,y:r+i*SLAB,w:n*SLAB,h:SLAB});
      }
    }
    cache={revision,tiles:CITY_TILES,road,pavement};
    return cache;
  }
  window.cityGroundWearPlan=plan;

  const rects=list=>list.map(q=>'M'+(q.x*TILE).toFixed(2)+' '+(q.y*TILE).toFixed(2)+'h'+(q.w*TILE).toFixed(2)+'v'+(q.h*TILE).toFixed(2)+'h'+(-q.w*TILE).toFixed(2)+'Z').join('');
  const lines=list=>list.map(q=>q.pts.map((p,i)=>(i?'L':'M')+(p[0]*TILE).toFixed(2)+' '+(p[1]*TILE).toFixed(2)).join('')).join('');
  const circles=(list,r)=>list.map(q=>{const x=q.x*TILE,y=q.y*TILE,R=r*TILE;return 'M'+(x-R).toFixed(2)+' '+y.toFixed(2)+'a'+R+' '+R+' 0 1 0 '+(2*R)+' 0a'+R+' '+R+' 0 1 0 '+(-2*R)+' 0Z';}).join('');
  const path=(g,d,attrs)=>{if(d)el('path',Object.assign({d},attrs),g);};

  // The soft tone: two fields of pale and dark clouds with periods that
  // never line up with each other or the tiles, so no stretch repeats.
  function tone(defs,id,cols,rows,count,seed){
    const p=el('pattern',{id,patternUnits:'userSpaceOnUse',x:0,y:0,width:cols*TILE,height:rows*TILE},defs);
    for(let i=0;i<count;i++){
      const u=n=>chance(seed+n+i),x=u('x')*cols,y=u('y')*rows,rx=1+2.2*u('rx'),ry=.7+1.4*u('ry'),dark=u('k')<.55;
      for(let oy=-1;oy<=1;oy++)for(let ox=-1;ox<=1;ox++)el('ellipse',{cx:(x+ox*cols)*TILE,cy:(y+oy*rows)*TILE,rx:rx*TILE,ry:ry*TILE,
        fill:'url(#city-wear-'+(dark?'dark':'pale')+')',opacity:(dark?.5+.5*u('o'):.35+.4*u('o')).toFixed(2)},p);
    }
  }
  function gradients(defs){
    [['dark','#0a0a0a',.16],['pale','#d9d4c6',.13],['stain','#060606',.3]].forEach(([name,colour,strength])=>{
      const g=el('radialGradient',{id:'city-wear-'+name},defs);
      el('stop',{offset:0,'stop-color':colour,'stop-opacity':strength},g);el('stop',{offset:.55,'stop-color':colour,'stop-opacity':strength*.6},g);el('stop',{offset:1,'stop-color':colour,'stop-opacity':0},g);
    });
  }

  // Under the kerbs and the edge lines: called once the asphalt is laid.
  window.drawCityRoadTone=function(parent,bounds){
    if(!window.cityGroundWearEnabled())return;
    const g=el('g',{'class':'city-road-tone','pointer-events':'none',mask:'url(#city-outer-asphalt-mask)','data-city-wear':'tone'},parent),defs=el('defs',{},g);
    gradients(defs);tone(defs,'city-wear-tone-a',11,7,9,'wear-tone-a');tone(defs,'city-wear-tone-b',13,17,14,'wear-tone-b');
    const d=cellPathD(Array.from(ROAD_CELLS).map(k=>{const t=k.split(',').map(Number);return cellCorners(t[0],t[1]);}));
    el('path',{d,fill:'url(#city-wear-tone-a)'},g);el('path',{d,fill:'url(#city-wear-tone-b)'},g);
  };
  // Above the kerbs, under the road markings.
  window.drawCityRoadWear=function(parent){
    if(!window.cityGroundWearEnabled())return;
    const w=plan().road,g=el('g',{'class':'city-road-wear','pointer-events':'none',mask:'url(#city-outer-asphalt-mask)','data-city-wear':'road'},parent);
    path(g,rects(w.patches.filter(q=>!q.pale)),{fill:'#0b0b0b','fill-opacity':.2,stroke:'#060606','stroke-opacity':.34,'stroke-width':TILE*.012,'data-city-wear-patch':'new'});
    path(g,rects(w.patches.filter(q=>q.pale)),{fill:'#d6d1c4','fill-opacity':.1,stroke:'#0a0a0a','stroke-opacity':.3,'stroke-width':TILE*.012,'data-city-wear-patch':'old'});
    path(g,rects(w.trenches),{fill:'#0b0b0b','fill-opacity':.24,stroke:'#060606','stroke-opacity':.28,'stroke-width':TILE*.01,'data-city-wear-trench':w.trenches.length});
    w.spots.concat(w.stains).forEach(q=>el('ellipse',{cx:q.x*TILE,cy:q.y*TILE,rx:q.rx*TILE,ry:q.ry*TILE,fill:'url(#city-wear-stain)',transform:'rotate('+q.angle+' '+q.x*TILE+' '+q.y*TILE+')'},g));
    path(g,lines(w.cracks.filter(q=>!q.sealed)),{fill:'none',stroke:'#090909','stroke-opacity':.5,'stroke-width':TILE*.012,'stroke-linejoin':'round','stroke-linecap':'round','data-city-wear-crack':'open'});
    path(g,lines(w.cracks.filter(q=>q.sealed)),{fill:'none',stroke:'#050505','stroke-opacity':.5,'stroke-width':TILE*.026,'stroke-linejoin':'round','stroke-linecap':'round','data-city-wear-crack':'sealed'});
    // A cover is a disc of dark iron in a paler ring, not a ring drawn on the road.
    path(g,circles(w.manholes,.06),{fill:'#2a2926',stroke:'#7a776d','stroke-opacity':.5,'stroke-width':TILE*.012,'data-city-wear-manhole':w.manholes.length});
    path(g,rects(w.drains),{fill:'#151513',stroke:'#55544d','stroke-opacity':.8,'stroke-width':TILE*.008,'data-city-wear-drain':w.drains.length});
  };
  // Over the pavements, inside their paved part.
  window.drawCityPavementWear=function(parent){
    if(!window.cityGroundWearEnabled())return;
    const w=plan().pavement,g=el('g',{'class':'city-pavement-wear','pointer-events':'none',mask:'url(#city-footway-mask)','data-city-wear':'pavement'},parent);
    const slab=list=>rects(list.map(q=>({x:q.x,y:q.y,w:SLAB,h:SLAB})));
    path(g,slab(w.light),{fill:'#fffaf0','fill-opacity':.09,'data-city-wear-slab':'light'});
    path(g,slab(w.dark),{fill:'#14120e','fill-opacity':.1,'data-city-wear-slab':'dark'});
    path(g,rects(w.trenches),{fill:'#3a3a38','fill-opacity':.62,stroke:'#1d1d1b','stroke-opacity':.4,'stroke-width':TILE*.008,'data-city-wear-trench':w.trenches.length});
    path(g,lines(w.cracks),{fill:'none',stroke:'#1c1a15','stroke-opacity':.5,'stroke-width':TILE*.009,'stroke-linejoin':'round','data-city-wear-crack':'slab'});
    path(g,rects(w.covers),{fill:'#3b3b37',stroke:'#77756c','stroke-opacity':.8,'stroke-width':TILE*.01,'data-city-wear-cover':w.covers.length});
  };
  // `localStorage.lineDispatchGroundWear = "off"` draws the ground without
  // it, for a before-and-after.
  window.cityGroundWearEnabled=function(){try{return localStorage.getItem('lineDispatchGroundWear')!=='off';}catch(e){return true;}};
})();
