/* Textured US mast-arm signals under the city's fixed 78-degree south camera. */
(function(){
  'use strict';
  const elevation=78*Math.PI/180,cos=Math.cos(elevation),sin=Math.sin(elevation);
  const heights={pole:6.7,tip:6.55,head:4.9};
  // Model visor ends at .27 m; convex glass apex is .397 m.
  const flareDepth=.27-.397;
  // US signal photographs: red, warm amber, blue-green.
  const lightPalette=[
    {flare:'#ff3528',glass:['#ffb6a2','#f52c20','#9b160e']},
    {flare:'#ffb52b',glass:['#fff0b0','#ffb322','#a75b08']},
    {flare:'#27e9bd',glass:['#b6ffe8','#20deb0','#087a61']}
  ];
  function node(parent,tag,attrs={}){
    const el=document.createElementNS('http://www.w3.org/2000/svg',tag);
    for(const [key,value]of Object.entries(attrs))el.setAttribute(key,value);
    parent.appendChild(el);return el;
  }
  function image(parent,id,box,attrs={}){
    return node(parent,'image',{href:window.cityTextureAssetPath(id),x:box.x,y:box.y,width:box.w,height:box.h,preserveAspectRatio:'xMidYMid meet',...attrs});
  }
  function boxAt(id,point,z=0){
    const e=window.cityTextureAssetInfo(id),k=TILE/6,w=e.physicalMetres[0]*k,h=e.physicalMetres[1]*k;
    return {x:point.x+e.groundOffsetMetres[0]*k-w/2,y:point.y-z*cos*k+e.groundOffsetMetres[1]*k-h/2,w,h};
  }
  window.cityTrafficSignalLayout=function(appr,t){
    const v=APPROACH_UNIT[appr.side],d=[-v[0],-v[1]],near=project(t[0]+.5,t[1]+.5);
    const pole=roadsideSignPos(project(t[0]+.5-d[0],t[1]+.5-d[1]),near,0,TILE/2+3,false);
    const head=project(t[0]+.5+d[0]*1.05,t[1]+.5+d[1]*1.05);
    const yaw=((Math.round((Math.atan2(v[1],v[0])*180/Math.PI-90)/90)*90)%360+360)%360;
    const id='us-signal-head-'+yaw,a=yaw*Math.PI/180,k=TILE/6;
    const mount={x:head.x+.132*Math.sin(a)*k,y:head.y-.132*Math.cos(a)*sin*k};
    return {pole,head,yaw,id,box:boxAt(id,head,heights.head),poleBox:boxAt('us-signal-pole',pole),mount,headHeightMetres:heights.head,armHeightMetres:heights.tip,poleHeightMetres:heights.pole};
  };
  function armShape(layout){
    const k=TILE/6,{pole,mount}=layout,points=[],left=[],right=[];
    for(let i=0;i<=24;i++){
      const t=i/24,z=heights.pole+.55*Math.sin(Math.PI*t)+(heights.tip-heights.pole)*t;
      points.push({x:pole.x+(mount.x-pole.x)*t,y:pole.y+(mount.y-pole.y)*t-z*cos*k,r:(.24-.10*t)*k/2});
    }
    points.forEach((p,i)=>{
      const a=points[Math.max(0,i-1)],b=points[Math.min(points.length-1,i+1)],dx=b.x-a.x,dy=b.y-a.y,l=Math.hypot(dx,dy)||1;
      left.push([p.x-dy/l*p.r,p.y+dx/l*p.r]);right.push([p.x+dy/l*p.r,p.y-dx/l*p.r]);
    });
    return 'M'+left.concat(right.reverse()).map(p=>p.join(' ')).join(' L')+' Z';
  }
  // Everything a signal is made of, drawn once: pole, arm, case, and the one
  // bloom and one lit glass that a phase change then moves between the lenses.
  function build(g){
    const defs=node(g,'defs'),heads=[];
    const pattern=node(defs,'pattern',{id:'city-signal-steel',patternUnits:'userSpaceOnUse',width:TILE/6,height:TILE/6});
    image(pattern,'us-signal-steel',{x:0,y:0,w:TILE/6,h:TILE/6});
    lightPalette.forEach(({flare:color,glass},i)=>{
      const gradient=node(defs,'radialGradient',{id:'city-signal-flare-'+i,cx:.5,cy:.5,r:.5,fx:.36,fy:.5});
      [[0,.6],[.12,.38],[.34,.16],[.65,.04],[1,0]].forEach(([offset,opacity])=>node(gradient,'stop',{offset,'stop-color':offset===0?glass[0]:color,'stop-opacity':opacity}));
      // Packed RGB masks identify the visible red, amber and green glass.
      const filter=node(defs,'filter',{id:'city-signal-channel-'+i,'color-interpolation-filters':'sRGB'}),values=Array(20).fill(0);
      values[4]=values[9]=values[14]=1;values[15+i]=1;
      node(filter,'feColorMatrix',{type:'matrix',values:values.join(' ')});
    });
    let index=0;
    Object.values(TRAFFIC_LIGHTS).forEach(rule=>[[1,rule.phase1],[2,rule.phase2]].forEach(([phase,approaches])=>{
      approaches.forEach(appr=>appr.tiles.forEach(t=>{
        const layout=window.cityTrafficSignalLayout(appr,t),{poleBox,box,id}=layout,e=window.cityTextureAssetInfo(id);
        image(g,'us-signal-pole',poleBox,{'data-city-signal-support':'pole','data-city-signal-ground-x':layout.pole.x,'data-city-signal-ground-y':layout.pole.y,style:'filter:brightness(.82) saturate(.65)'});
        const arm=node(g,'path',{d:armShape(layout),fill:'url(#city-signal-steel)',stroke:'#4e5858','stroke-width':TILE*.025/6,'stroke-linejoin':'round','data-city-signal-support':'arm',style:'filter:brightness(.82) saturate(.65)'});
        // Start bloom at the visor rim plane, behind the bulging glass apex.
        const a=layout.yaw*Math.PI/180,depth=flareDepth*e.readabilityScale*TILE/6;
        const at=e.lensCentres.map(c=>{const cx=box.x+c[0]*box.w,cy=box.y+c[1]*box.h;return {cx,cy,fx:cx-depth*Math.sin(a),fy:cy+depth*Math.cos(a)*sin};});
        // Smooth oval, drawn behind the housing; its bright focus sits just ahead of the lens.
        // The forward edge stays .432 tiles from the visor plane, as before.
        const v=APPROACH_UNIT[appr.side],facing=Math.atan2(v[1],v[0])*180/Math.PI;
        const flare=node(g,'ellipse',{cx:TILE*.112,cy:0,rx:TILE*.32,ry:TILE*.25,'pointer-events':'none','data-city-signal-side':appr.side});
        const marker=image(g,id,box,{'data-city-signal-top':appr.side,'data-city-signal-side':appr.side,'data-city-signal-view':layout.yaw});
        const maskId='city-signal-glass-'+index++,mask=node(defs,'mask',{id:maskId,maskUnits:'userSpaceOnUse',x:box.x,y:box.y,width:box.w,height:box.h,'mask-type':'alpha'});
        const lensMask=image(mask,e.lensMask,box);
        const glassId='city-signal-glass-shading-'+index,glass=node(defs,'radialGradient',{id:glassId,gradientUnits:'userSpaceOnUse',r:TILE*.047});
        const stops=[0,.28,1].map(offset=>node(glass,'stop',{offset}));
        const rect=node(g,'rect',{x:box.x,y:box.y,width:box.w,height:box.h,fill:'url(#'+glassId+')',mask:'url(#'+maskId+')','pointer-events':'none'});
        // The higher mast arm occludes the suspended case and its mounting stem.
        g.appendChild(arm);
        heads.push({phase,side:appr.side,facing,at,flare,marker,title:node(marker,'title'),lensMask,glass,stops,rect,lens:-1});
      }));
    }));
    return heads;
  }
  // A phase change touches only the heads whose light changes, and on those
  // only the bloom and the lit glass. Drawing the poles, arms and cases again
  // made them blink on a phone (owner, 2026-12-09).
  window.cityDrawTrafficSignals=function(g,state){
    (g.__signalHeads||(g.__signalHeads=build(g))).forEach(h=>{
      const color=state.phase===h.phase?(state.color==='green'?'#4CAF50':'#F2B233'):'#D5473F';
      const lens=color==='#D5473F'?0:color==='#F2B233'?1:2;
      if(h.lens===lens)return;
      h.lens=lens;
      const {cx,cy,fx,fy}=h.at[lens],set=(el,attrs)=>{for(const key in attrs)el.setAttribute(key,attrs[key]);};
      set(h.flare,{transform:'translate('+fx+' '+fy+') rotate('+h.facing+')',fill:'url(#city-signal-flare-'+lens+')','data-city-signal-flare':color});
      set(h.marker,{'data-city-signal':color});
      set(h.lensMask,{filter:'url(#city-signal-channel-'+lens+')'});
      set(h.glass,{cx:cx-TILE*.008,cy:cy-TILE*.008});
      h.stops.forEach((stop,i)=>stop.setAttribute('stop-color',lightPalette[lens].glass[i]));
      set(h.rect,{'data-city-signal-glass':lens});
      h.title.textContent=h.side+' approach: '+(['red','amber','green'][lens]);
    });
  };
})();
