/* Appearance only. angle uses the bus convention: 0=east, clockwise positive. */
(function(){
 'use strict';
 const data=window.cityCarSpriteData,resources=new Map(),cache=new Map(),limit=8;
 const retire=p=>{p.evicted=true;if(p.svgResources&&!p.svgResources.views){p.svgResources.bank.remove();p.svgResources=null;}};
 const canvas=(w,h=w)=>Object.assign(document.createElement('canvas'),{width:w,height:h});
 const frameIndex=angle=>((Math.round((Number(angle)+90)/11.25)%32)+32)%32;
 const residualAngle=(angle,index)=>((Number(angle)-(index*11.25-90)+180)%360+360)%360-180;
 async function load(base='./',runtime=true){
  resources.clear();for(const p of cache.values())retire(p);cache.clear();
  await Promise.all(Object.entries(data.models).flatMap(([id,m])=>['paint','detail','paint-mask'].map(async kind=>{const im=new Image(),key=id+':'+kind;im.src=window.cityCarRuntimeAtlases?.[key]||base+id+'-'+kind+'.png';await im.decode();if(im.width!==m.runtimeFrameSize*8||im.height!==m.runtimeFrameSize*4)throw Error('Invalid car atlas '+key);resources.set(key,im);})));
 }
 function prepare(id,color,tilePixels=56,dpr=2){
  if(!/^#[\da-f]{6}$/i.test(color))throw Error('Use a six-digit hex paint colour');
  const key=[id,color,tilePixels,dpr].join('|');if(cache.has(key)){const entry=cache.get(key);cache.delete(key);cache.set(key,entry);return entry;}
  const m=data.models[id];if(!m)throw Error('Unknown car model: '+id);
  const cssSize=512/m.ppm/6*tilePixels,pixels=Math.ceil(cssSize*dpr),frames=[];
  const rgb=color.slice(1).match(/../g).map(v=>parseInt(v,16));
  for(const f of m.frames){const paint=resources.get(id+':paint'),detail=resources.get(id+':detail'),mask=resources.get(id+':paint-mask');if(!paint||!detail||!mask)throw Error('Call and await cityCarSprites.load() first');
   const n=m.runtimeFrameSize,sx=f.index%8*n,sy=Math.floor(f.index/8)*n,c=canvas(pixels),g=c.getContext('2d');g.drawImage(mask,sx,sy,n,n,0,0,pixels,pixels);const coverage=g.getImageData(0,0,pixels,pixels).data;g.clearRect(0,0,pixels,pixels);g.drawImage(paint,sx,sy,n,n,0,0,pixels,pixels);const rgba=g.getImageData(0,0,pixels,pixels);for(let k=0;k<rgba.data.length;k+=4){for(let ch=0;ch<3;ch++)rgba.data[k+ch]=Math.round(rgba.data[k+ch]*rgb[ch]/255);rgba.data[k+3]=coverage[k+3];}g.putImageData(rgba,0,0);
   // Complementary semantic layers add to one coverage mask. This preserves
   // glass, tyres, lamps and trim exactly, including antialiased boundaries.
   g.globalCompositeOperation='lighter';g.drawImage(detail,sx,sy,n,n,0,0,pixels,pixels);g.globalCompositeOperation='source-over';frames.push(c);
  }
  const entry={key,frames,cssSize,tilePixels,dpr,model:m,svgResources:null,evicted:false};cache.set(key,entry);while(cache.size>limit){const first=cache.keys().next().value;retire(cache.get(first));cache.delete(first);}return entry;
 }
 // Baked colour sheets (tools/car-sheets.cjs, maps/private-car-sheets.js): the
 // game draws these and never recolours at run time. One tier per launch:
 // "lite" (half resolution) on budget devices, "full" otherwise; set
 // localStorage lineDispatchCarSheets to "full"/"lite" to override. Not by
 // DPR: zoom reaches 400%, and lite is sharp only to 200% at DPR 1
 // (DECISIONS.md 2026-12-01).
 const sheets=window.cityCarSheets||null,sheetCache=new Map(),idle=new Map(),IDLE_LIMIT=24;
 const sheetTier=(()=>{
  if(!sheets)return null;
  try{const o=localStorage.getItem('lineDispatchCarSheets');if(sheets.tiers[o])return o;}catch(_){}
  const mem=navigator.deviceMemory,cores=navigator.hardwareConcurrency;
  return (mem?mem<=4:cores&&cores<=4)?'lite':'full';
 })();
 function sheet(id,color){
  const key=id+'|'+color.toLowerCase();let entry=sheetCache.get(key);if(entry)return entry;
  const m=data.models[id],info=sheets&&sheets.tiers[sheetTier].models[id];if(!m||!info)throw Error('No baked sheet for car model '+id);
  entry={key,url:sheets.base+sheetTier+'/'+id+'-'+color.slice(1).toLowerCase()+'.webp',framePx:info.framePx,cssSize:info.cssSize,model:m,sheet:true,svgResources:null,evicted:false};
  sheetCache.set(key,entry);return entry;
 }
 // A sheet no car shows is kept (most recent first) so returning cars do not
 // flash their placeholder; beyond IDLE_LIMIT the oldest is released.
 function releaseIdle(entry){
  idle.delete(entry.key);idle.set(entry.key,entry);
  while(idle.size>IDLE_LIMIT){const k=idle.keys().next().value,e=idle.get(k);idle.delete(k);if(e.svgResources&&!e.svgResources.views){e.svgResources.bank.remove();e.svgResources=null;}}
 }
 function draw(ctx,prepared,{x=0,y=0,angle=0}={}){
  const i=frameIndex(angle),f=prepared.model.frames[i],scale=prepared.cssSize/512;
  ctx.save();ctx.translate(x,y);ctx.rotate(residualAngle(angle,i)*Math.PI/180);
  ctx.drawImage(prepared.frames[i],-f.rearAxle[0]*scale,-f.rearAxle[1]*scale,prepared.cssSize,prepared.cssSize);ctx.restore();
 }
 const NS='http://www.w3.org/2000/svg';let serial=0;
 function el(tag,attrs={}){const n=document.createElementNS(NS,tag);for(const [k,v]of Object.entries(attrs))n.setAttribute(k,v);return n;}
 function createSVG(prepared){
  const root=el('g'),body=el('g'),variants=[];root.appendChild(body);
  if(!prepared.svgResources&&prepared.sheet){const bank=el('svg',{width:0,height:0,'aria-hidden':'true'}),defs=el('defs'),id='car-sprites-'+(++serial),n=prepared.framePx;bank.style.cssText='position:absolute;overflow:hidden;pointer-events:none';bank.appendChild(defs);document.body.appendChild(bank);
   // Each frame is its cell of the one sheet image, cropped by a viewBox.
   prepared.model.frames.forEach((f,i)=>{const cell=el('svg',{id:id+'-'+i,width:512,height:512,viewBox:(f.index%8*n)+' '+(Math.floor(f.index/8)*n)+' '+n+' '+n,preserveAspectRatio:'none',overflow:'hidden'});cell.appendChild(el('image',{href:prepared.url,width:8*n,height:4*n}));defs.appendChild(cell);});
   const probe=new Image();probe.src=prepared.url;
   prepared.svgResources={bank,id,ready:probe.decode(),views:0};
  }
  if(!prepared.svgResources){const bank=el('svg',{width:0,height:0,'aria-hidden':'true'}),defs=el('defs'),pending=[],id='car-sprites-'+(++serial);bank.style.cssText='position:absolute;overflow:hidden;pointer-events:none';bank.appendChild(defs);document.body.appendChild(bank);
   prepared.frames.forEach((c,i)=>{const resource=el('image',{id:id+'-'+i,x:0,y:0,width:512,height:512});pending.push(new Promise((resolve,reject)=>{resource.onload=resolve;resource.onerror=()=>reject(Error('Car SVG resource failed'));}));resource.setAttribute('href',c.toDataURL('image/png'));defs.appendChild(resource);});
   prepared.svgResources={bank,id,ready:Promise.all(pending),views:0};
  }
  const shared=prepared.svgResources;shared.views++;if(prepared.sheet)idle.delete(prepared.key);
  // Views switch by visibility only (retargeting use.href can flash); only
  // the views near the heading stay bound, as in maps/citaro-bus.js.
  const WINDOW=2,gap=(a,b)=>{const d=Math.abs(a-b)%32;return Math.min(d,32-d);};
  function bindNear(index){
   for(let d=-WINDOW;d<=WINDOW;d++){const i=((index+d)%32+32)%32;if(!variants[i]){variants[i]=el('use',{href:'#'+shared.id+'-'+i,visibility:'hidden'});body.appendChild(variants[i]);}}
   for(let i=0;i<32;i++)if(variants[i]&&gap(i,index)>WINDOW+1&&i!==previous){variants[i].remove();variants[i]=null;}
  }
  let previous=-1;
  let destroyed=false;
  return {node:root,ready:shared.ready,destroy(){if(destroyed)return;destroyed=true;root.remove();shared.views--;if(prepared.sheet){if(!shared.views)releaseIdle(prepared);return;}if(prepared.evicted&&!shared.views){shared.bank.remove();prepared.svgResources=null;}},update({x=0,y=0,angle=0,viewAngle=angle}={}){const i=frameIndex(viewAngle),f=prepared.model.frames[i],s=prepared.cssSize/512;
   root.setAttribute('transform','translate('+x+' '+y+') rotate('+residualAngle(angle,i)+')');
   if(i!==previous){bindNear(i);if(previous>=0)variants[previous].setAttribute('visibility','hidden');variants[i].setAttribute('visibility','visible');body.setAttribute('transform','translate('+(-f.rearAxle[0]*s)+' '+(-f.rearAxle[1]*s)+') scale('+s+')');previous=i;}
  }};
 }
 window.cityCarSprites={data,load,prepare,draw,createSVG,frameIndex,residualAngle,cacheLimit:limit,sheet,sheetTier,hasSheets:!!sheets};
})();
