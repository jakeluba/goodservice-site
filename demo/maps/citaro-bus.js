/* Directional Citaro art for realistic mode. Simulation remains in the core. */
(function(){
  'use strict';
  const data=window.cityCitaroData,NS='http://www.w3.org/2000/svg',version='resolution-20261024a';
  const status={ready:false,failed:[]};let serial=0;
  const bank=document.createElementNS(NS,'svg'),bankDefs=document.createElementNS(NS,'defs');
  bank.setAttribute('width','0');bank.setAttribute('height','0');bank.setAttribute('aria-hidden','true');bank.style.cssText='position:absolute;overflow:hidden;pointer-events:none';bank.appendChild(bankDefs);document.body.appendChild(bank);
  // Route colours are baked into the frames (tools/bus-tints.cjs,
  // docs/BUS_TINTS.md), so a bus needs no live SVG filter. Any other colour
  // falls back to the untinted frames and the tint filter.
  const tints=window.cityCitaroTints||{colours:[]},TINT_VERSION='tints-20261108a';
  const baked=new Set(tints.colours);
  function tintOf(color){const c=String(color||'').toLowerCase();return baked.has(c)?c:null;}
  function asset(kind,index,tint){
    const n=String(index).padStart(2,'0');
    return tint?tints.base+tint.slice(1)+'/'+kind+'-'+n+tints.ext+'?v='+TINT_VERSION:'assets/runtime/buses/citaro-k/'+kind+'-'+n+'.png?v='+version;
  }
  function frameRef(kind,index,tint){return '#citaro-image-'+(tint?tint.slice(1)+'-':'')+kind+'-'+index;}
  function frameIndex(angle){return ((Math.round((Number(angle)+90)/11.25)%32)+32)%32;}
  function residualAngle(angle,index){
    const base=data.frames[index].heading-90;
    return (((Number(angle)-base+180)%360)+360)%360-180;
  }
  function active(){return status.ready&&PERF.busSprite&&!(window.schematicModeEnabled&&window.schematicModeEnabled())&&!(window.zoomBlendT&&window.zoomBlendT()>=.5);}
  function el(name,attrs){const node=document.createElementNS(NS,name);Object.entries(attrs||{}).forEach(([k,v])=>node.setAttribute(k,String(v)));return node;}
  // Switching use.href can briefly rebuild its shadow tree, so a view is never
  // retargeted: views switch by visibility only. Only the views within
  // VIEW_WINDOW frames of the heading stay bound (a bus turns far less than one
  // frame per animation frame), so the next view is always bound before it is
  // shown, without keeping all 96 hidden views in layout and paint.
  const VIEW_WINDOW=2;
  function frameGap(a,b){const n=data.frames.length,d=Math.abs(a-b)%n;return Math.min(d,n-d);}
  function bindNearbyViews(view,index){
    const n=data.frames.length;
    for(let d=-VIEW_WINDOW;d<=VIEW_WINDOW;d++){
      const i=((index+d)%n+n)%n;
      for(const k of ['roof','cutaway'])if(!view.variants.has(k+':'+i)){
        const node=el('use',{href:frameRef(k,i,view.tint),width:view.size,height:view.size,visibility:'hidden','data-citaro-variant':k+':'+i});
        view.image.appendChild(node);view.variants.set(k+':'+i,node);
      }
      if(!view.upperVariants.has(i)){const node=el('use',{href:frameRef('upper',i,view.tint),visibility:'hidden','data-citaro-upper-variant':i});view.foreground.appendChild(node);view.upperVariants.set(i,node);}
    }
    // Hysteresis: a heading wobbling on a frame boundary keeps its views.
    for(const [key,node] of view.variants)if(frameGap(Number(key.split(':')[1]),index)>VIEW_WINDOW+1&&node!==view.active){node.remove();view.variants.delete(key);}
    for(const [i,node] of view.upperVariants)if(frameGap(i,index)>VIEW_WINDOW+1&&node!==view.upperActive){node.remove();view.upperVariants.delete(i);}
  }
  function draw(bus,route,bs,index){
    const frame=data.frames[index],scale=VEHICLE_LENGTH/data.nominalLengthPixels,size=data.frameSize*scale,kind=PERF.openBusRoof?'cutaway':'roof';
    let view=bus.__citaroView;
    if(!view||view.body.parentNode!==bus){
      if(!bs.__citaroClipId)bs.__citaroClipId='citaro-cabin-'+(++serial);
      const body=el('g',{'data-citaro-body':''}),image=el('g',{'data-citaro-images':'',transform:'scale('+scale+')','pointer-events':'none'}),defs=el('defs'),clip=el('clipPath',{id:bs.__citaroClipId,clipPathUnits:'userSpaceOnUse'}),polygon=el('polygon');
      clip.appendChild(polygon);defs.appendChild(clip);body.appendChild(defs);body.appendChild(image);bus.appendChild(body);
      const foreground=el('g',{'data-citaro-upper':'',transform:'scale('+scale+')','pointer-events':'none'});
      body.appendChild(foreground);
      view=bus.__citaroView={body,image,size,variants:new Map(),foreground,upperVariants:new Map(),upperActive:null,active:null,polygon,dots:new Map(),index:-1,kind:null,color:null,tint:null};
    }
    if(view.color!==route.color){
      // A new colour (a retiring bus turns grey) binds new views; views are
      // never retargeted (see above).
      for(const node of view.variants.values())node.remove();
      for(const node of view.upperVariants.values())node.remove();
      view.variants.clear();view.upperVariants.clear();view.active=view.upperActive=null;view.index=-1;
      view.color=route.color;view.tint=tintOf(route.color);
      // Upper-body glass stays dark; the full roof and cutaway floor retain
      // their existing tint. Never tint passenger destination dots.
      if(view.tint){view.image.removeAttribute('filter');view.foreground.removeAttribute('filter');}
      else{view.image.setAttribute('filter','url(#'+ensureBusTintFilter(route.color)+')');view.foreground.setAttribute('filter','url(#'+ensureBusTintFilter(route.color,true)+')');}
    }
    if(view.index!==index)bindNearbyViews(view,index);
    if(view.index!==index){
      view.body.setAttribute('transform','translate('+(-frame.rearAxle[0]*scale)+','+(-frame.rearAxle[1]*scale)+')');
      view.polygon.setAttribute('points',frame.opening.map(p=>(p[0]*scale).toFixed(4)+','+(p[1]*scale).toFixed(4)).join(' '));
    }
    if(view.index!==index||view.kind!==kind){
      const next=view.variants.get(kind+':'+index);
      if(view.active){view.active.setAttribute('visibility','hidden');view.active.removeAttribute('data-citaro-frame');view.active.removeAttribute('data-citaro-roof');}
      next.setAttribute('visibility','visible');next.setAttribute('data-citaro-frame',index);next.setAttribute('data-citaro-roof',kind==='cutaway'?'cutaway':'full');view.active=next;
      if(view.upperActive){view.upperActive.setAttribute('visibility','hidden');view.upperActive.removeAttribute('data-citaro-upper-frame');view.upperActive=null;}
      if(kind==='cutaway'){const upper=view.upperVariants.get(index);upper.setAttribute('visibility','visible');upper.setAttribute('data-citaro-upper-frame',index);view.upperActive=upper;}
    }
    const shown=bs.seatShown||[],travelers=bs.seatDisplayTraveler||bs.seatTraveler||[];
    for(let i=0;i<NUM_DOTS;i++){
      let dot=view.dots.get(i);
      if(kind==='roof'||!PERF.passengerDots||!shown[i]||!frame.slots[i]){if(dot){dot.remove();view.dots.delete(i);}continue;}
      if(!dot){dot=el('circle',{r:PASSENGER_DOT_R,stroke:PASSENGER_DOT_STROKE,'stroke-width':PASSENGER_DOT_STROKE_W,'clip-path':'url(#'+bs.__citaroClipId+')','data-citaro-passenger':i});view.body.insertBefore(dot,view.foreground);view.dots.set(i,dot);}
      const slot=frame.slots[i],dest=travelers[i]&&travelers[i].destPlace;
      if(view.index!==index||!dot.hasAttribute('cx')){dot.setAttribute('cx',slot[0]*scale);dot.setAttribute('cy',slot[1]*scale);}
      const fill=dest&&PLACE_COLORS[dest]||'#9FB4C4';if(dot.getAttribute('fill')!==fill)dot.setAttribute('fill',fill);
    }
    view.index=index;view.kind=kind;
  }
  window.cityBusSprites={status,active,frameIndex,residualAngle,draw};
  // The shared SVG image resources finish loading before native rendering starts.
  // A view switch changes only an in-document reference, never an image URL.
  const banks=new Map();
  function loadBank(tint){
    if(!banks.has(tint))banks.set(tint,Promise.all(['roof','cutaway','upper'].flatMap(kind=>data.frames.map((frame,index)=>new Promise(resolve=>{
      const image=el('image',{id:frameRef(kind,index,tint).slice(1),x:-256,y:-256,width:512,height:512,'data-citaro-resource':tint||'untinted'});
      image.onload=()=>resolve(true);image.onerror=()=>{status.failed.push(asset(kind,index,tint));resolve(false);};
      image.setAttribute('href',asset(kind,index,tint));bankDefs.appendChild(image);
    })))).then(results=>results.every(Boolean)));
    return banks.get(tint);
  }
  // The untinted fallback is preloaded too, so a bus in any other colour is
  // never drawn before its frames exist. Images are decoded only when painted.
  const fetchBanks=()=>Promise.all([...baked].map(loadBank).concat([loadBank(null)])).then(results=>{status.ready=results.every(Boolean);});
  // The map's own pictures go first: no bus is drawn before a route exists,
  // and these 576 frames would otherwise share the connection with the
  // scenery a new player is waiting for. Fifteen seconds at most.
  const asked=Date.now();
  function wait(){
    const scenery=window.cityTexturesStatus;
    if(!scenery||scenery.core||scenery.failed.length||Date.now()-asked>15000)fetchBanks();
    else setTimeout(wait,100);
  }
  // The scenery's script runs after this one: look once the page's scripts have all run.
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',wait);else wait();
})();
