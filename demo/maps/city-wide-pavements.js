/* Paved squares (owner, 2026-12-14: "those paved empty squares"): where a
   public pavement is two tiles wide or more each way, like the small square
   beside a house. Bare slabs until now. A square gets
   - a floor of its own: small setts (`plaza-paving`, the pavement's own
     tone) with a rim of ordinary slabs round them;
   - trees in pits along each long side: a slab of the setts taken out, a
     tree of the region's kinds for pits in it (`pits` in
     maps/city-climate.js, which plants the tree), one every nine slabs or
     so. A pit's crown keeps out of where street trees may be, so it stands
     the same with or without them.
   An ordinary pavement, a tile wide, gets nothing (owner, the same day:
   "There's no need of adding trees on 1 tile wide pavements. I only meant
   empty paved squares"). The yards of shops, offices and works were looked
   at too and left alone: on all 19 maps two have room for anything (they
   are a rim round their building, a quarter of a tile wide).
   Placed from the map alone. One tile is 6 m, a slab a fifth of a tile.
   DECISIONS.md, 2026-12-14; tools/check-wide-pavements.cjs. */
(function(){
  'use strict';
  // A square is eight slabs each way at least: a pavement two tiles wide
  // less the slab it keeps from the plots on either side. One tile gives five.
  // And twelve the long way: eight by eight is where two pavements meet, and
  // setts there were a patch in a corner (map 2005).
  const SLAB=.2,MIN=8,LONG=12;
  const EVERY=9,CROWN=[.5,.58],SMALLEST=.44; // a tree every so many slabs; its crown, in tiles
  function chance(seed){let h=2166136261;for(const c of String(seed))h=Math.imul(h^c.charCodeAt(0),16777619);h^=h>>>16;h=Math.imul(h,0x7feb352d);h^=h>>>15;h=Math.imul(h,0x846ca68b);h^=h>>>16;return (h>>>0)/4294967296;}
  function el(tag,attrs,parent){const n=document.createElementNS('http://www.w3.org/2000/svg',tag);Object.entries(attrs||{}).forEach(([k,v])=>n.setAttribute(k,v));if(parent)parent.appendChild(n);return n;}
  const segment=(x,y,a,b)=>{const dx=b[0]-a[0],dy=b[1]-a[1],l=dx*dx+dy*dy,t=l?Math.max(0,Math.min(1,((x-a[0])*dx+(y-a[1])*dy)/l)):0;return Math.hypot(x-a[0]-t*dx,y-a[1]-t*dy);};

  // The squares: rectangles of whole slabs, at least MIN by LONG, clear of street
  // furniture, drives, car park entrances, paths to doors and bus stops,
  // largest first. In slabs [i,j,w,h] from the map's corner.
  function wide(){
    const mask=window.cityFootwayMask&&window.cityFootwayMask(),S=mask&&mask.slabs;if(!S)return [];
    const access=window.cityBuildingAccessPlan(),site=window.citySitePavingObstacles?window.citySitePavingObstacles():{rects:[],lines:[]};
    const free=Uint8Array.from(S.solid),W=S.cols,H=S.rows;
    const clear=(x0,y0,x1,y1)=>{for(let j=Math.max(0,Math.floor((y0-S.row)/SLAB+1e-6));j<Math.min(H,Math.ceil((y1-S.row)/SLAB-1e-6));j++)for(let i=Math.max(0,Math.floor((x0-S.col)/SLAB+1e-6));i<Math.min(W,Math.ceil((x1-S.col)/SLAB-1e-6));i++)free[j*W+i]=0;};
    const along=(a,b,pad)=>{const x0=Math.min(a[0],b[0])-pad,x1=Math.max(a[0],b[0])+pad,y0=Math.min(a[1],b[1])-pad,y1=Math.max(a[1],b[1])+pad;
      for(let j=Math.max(0,Math.floor((y0-S.row)/SLAB));j<Math.min(H,Math.ceil((y1-S.row)/SLAB));j++)for(let i=Math.max(0,Math.floor((x0-S.col)/SLAB));i<Math.min(W,Math.ceil((x1-S.col)/SLAB));i++)
        if(free[j*W+i]&&segment(S.col+(i+.5)*SLAB,S.row+(j+.5)*SLAB,a,b)<pad)free[j*W+i]=0;};
    window.cityStreetArtworkPlan().props.forEach(p=>{const x=p.col+.5+p.offset[0],y=p.row+.5+p.offset[1],r=Math.max(p.width,p.height)/2+.3;clear(x-r,y-r,x+r,y+r);});
    site.rects.forEach(a=>clear(a.x-.1,a.y-.1,a.x+a.w+.1,a.y+a.h+.1));
    site.lines.forEach(q=>along(q[0],q[1],.5));
    access.paths.forEach(p=>p.points.slice(1).forEach((v,i)=>along(p.points[i],v,.45)));
    if(window.cityCarParkEntrances)window.cityCarParkEntrances().forEach(e=>{if(!e.kerb)return;const k=[e.kerb.at[0]/TILE,e.kerb.at[1]/TILE];along([k[0]-e.kerb.out[0]*1.2,k[1]-e.kerb.out[1]*1.2],k,e.width/TILE/2+.25);});
    // Nothing within a tile of where a bus stands: people wait and board there.
    Object.keys(GRID_NODES).filter(isStop).forEach(id=>stopFootprintCells(id).forEach(t=>clear(t[0]-1,t[1]-1,t[0]+2,t[1]+2)));
    const out=[];
    for(;;){
      let best=null;
      for(let j=0;j<H;j++)for(let i=0;i<W;i++){
        if(!free[j*W+i])continue;let maxW=W-i;
        for(let h=1;j+h<=H;h++){let w=0;while(w<maxW&&free[(j+h-1)*W+i+w])w++;maxW=w;if(w<MIN)break;if(h>=MIN&&Math.max(w,h)>=LONG&&(!best||w*h>best[2]*best[3]))best=[i,j,w,h];}
      }
      if(!best)break;
      for(let j=best[1];j<best[1]+best[3];j++)for(let i=best[0];i<best[0]+best[2];i++)free[j*W+i]=0;
      out.push([S.col*5+best[0],S.row*5+best[1],best[2],best[3]]);
    }
    return out;
  }

  let cache=null;
  function plan(){
    const revision=window.citySceneryRevision?window.citySceneryRevision():0;
    if(cache&&cache.revision===revision&&cache.tiles===CITY_TILES&&cache.buildings===BUILDINGS)return cache;
    const pits=[],floors=[],rects=wide(),region=window.cityClimate?window.cityClimate().pits:null;
    // A pit's crown keeps out of where a street tree may be, whether or not
    // one stands there: of every tile with a grass strip, the part at the
    // kerb that the region's street trees cover (`pits.strip`,
    // maps/city-climate.js: a crown two thirds of the tile, a palm or a birch
    // that stands all of it).
    const STREET_BAND=region?region.strip:1,strips=window.cityGrassStripTiles?window.cityGrassStripTiles():new Set(),road=(c,r)=>surfaceTypeAt(c,r)===SURFACE_ROAD;
    const band=(c,r)=>road(c,r-1)?{x:c,y:r,w:1,h:STREET_BAND}:road(c,r+1)?{x:c,y:r+1-STREET_BAND,w:1,h:STREET_BAND}:road(c-1,r)?{x:c,y:r,w:STREET_BAND,h:1}:{x:c+1-STREET_BAND,y:r,w:STREET_BAND,h:1};
    const room=(x,y)=>{let least=Infinity;for(let r=Math.floor(y)-1;r<=Math.floor(y)+1;r++)for(let c=Math.floor(x)-1;c<=Math.floor(x)+1;c++){if(!strips.has(c+','+r))continue;
      const a=band(c,r),dx=Math.max(a.x-x,0,x-a.x-a.w),dy=Math.max(a.y-y,0,y-a.y-a.h);least=Math.min(least,Math.hypot(dx,dy));}return least;};
    rects.forEach(r=>{
      const along=r[2]>=r[3],long=Math.max(r[2],r[3]),short=Math.min(r[2],r[3]),count=Math.max(1,Math.round(long/EVERY));
      // A row of pits along each long side. A crown's middle is a slab and a
      // half from the square's edge, more than half a crown: it stays over
      // the paving it stands in. Where a street tree may be it is made
      // smaller, or left out.
      [1,short-2].forEach(across=>{for(let k=0;k<count;k++){
        const at=Math.min(long-2,Math.max(1,Math.round((k+.5)*long/count-.5))),i=r[0]+(along?at:across),j=r[1]+(along?across:at),key='pit:'+i+','+j;
        const crown=Math.min(CROWN[0]+(CROWN[1]-CROWN[0])*chance('wide-crown-'+key),2*(room((i+.5)*SLAB,(j+.5)*SLAB)-.005));
        if(!region||crown<SMALLEST||chance('wide-'+key)>.9)continue;
        pits.push({x:i*SLAB,y:j*SLAB,w:SLAB,h:SLAB,crown,key});
      }});
      // The floor: the square less a slab all round. The rows of pits are its outer rows.
      floors.push({x:(r[0]+1)*SLAB,y:(r[1]+1)*SLAB,w:(r[2]-2)*SLAB,h:(r[3]-2)*SLAB});
    });
    cache={revision,tiles:CITY_TILES,buildings:BUILDINGS,pits,floors,wide:rects};
    return cache;
  }
  window.cityWidePavementPlan=plan;
  // `localStorage.lineDispatchWidePavements = "off"` leaves them bare, for a
  // before-and-after.
  window.cityWidePavementsEnabled=function(){try{return localStorage.getItem('lineDispatchWidePavements')!=='off';}catch(e){return true;}};

  const R=q=>'M'+(q.x*TILE).toFixed(2)+' '+(q.y*TILE).toFixed(2)+'h'+(q.w*TILE).toFixed(2)+'v'+(q.h*TILE).toFixed(2)+'h'+(-q.w*TILE).toFixed(2)+'Z';
  // Above the pavements, under everything that stands.
  window.drawCityWidePavements=function(svg){
    if(!window.cityWidePavementsEnabled())return;
    const w=plan(),g=el('g',{'class':'city-wide-pavements','pointer-events':'none'},svg);
    const floors=w.floors.map(R).join('');
    if(floors){el('path',{d:floors,fill:'url(#city-plaza-paving)',filter:'url(#city-soft-paving)','data-city-wide-floor':w.floors.length},g);
      el('path',{d:floors,fill:'none',stroke:'#2a251d','stroke-opacity':.35,'stroke-width':TILE*.03},g);}
    // A pit: a slab taken out, bare soil in a stone edge.
    const holes=w.pits.map(R).join('');
    if(holes)el('path',{d:holes,fill:'#3b3125',stroke:'#928c80','stroke-width':TILE*.018,'data-city-wide-pit':w.pits.length},g);
  };
})();
