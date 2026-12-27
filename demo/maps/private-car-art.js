/* Appearance only. No traffic RNG, route, speed, demand or collision changes. */
(function(){
 'use strict';
 const sprites=window.cityCarSprites,data=sprites.data,NS='http://www.w3.org/2000/svg';
 const status={ready:false,failed:false},banks=new Map();
 const el=(name,attrs)=>{const n=document.createElementNS(NS,name);for(const [k,v]of Object.entries(attrs||{}))n.setAttribute(k,v);return n;};
 // Local appearance RNG is independent of Math.random used by traffic demand.
 function appearance(car){
  if(car.visualAppearance)return car.visualAppearance;
  const key=[car.id,car.originPlace,car.destPlace,car.spawnedAt,car.origin?.building?.col,car.origin?.building?.row].join('|');
  let seed=2166136261;for(let i=0;i<key.length;i++){seed^=key.charCodeAt(i);seed=Math.imul(seed,16777619);}
  const random=()=>{seed=(seed+0x6D2B79F5)|0;let t=Math.imul(seed^(seed>>>15),1|seed);t^=t+Math.imul(t^(t>>>7),61|t);return ((t^(t>>>14))>>>0)/4294967296;};
  const pick=weights=>{const entries=Object.entries(weights);let r=random()*entries.reduce((s,e)=>s+e[1],0);for(const [id,w]of entries){r-=w;if(r<0)return id;}return entries.at(-1)[0];};
  const config=data.appearance,model=pick(config.weights),profile=config.profiles[config.models[model].profile];let family=pick(profile);if(family==='other')family=pick(config.other);
  return car.visualAppearance={model,family,colour:config.palette[family]};
 }
 function nativeMode(){return status.ready&&PERF.busSprite;}
 function dimensions(car){
  const m=data.models[appearance(car).model],scale=TILE/6;
  return {vehicleLength:m.length*scale,vehicleWidth:m.width*scale,rearAxleOffset:m.axles[0]*scale};
 }
 function attach(group,car,length,width){
  const a=appearance(car),vector=el('rect',{x:-length/2,y:-width/2,width:length,height:width,rx:1.3,fill:a.colour,stroke:'#242b29','stroke-width':.7,'data-car-vector':''});
  group.appendChild(vector);group.setAttribute('data-car-model',a.model);group.setAttribute('data-car-colour',a.colour);
  group.__privateCarArt={vector,view:null,ready:false,bank:null,disposed:false};
 }
 function ensureView(group,car){
  const state=group.__privateCarArt;if(state.view)return;
  const a=appearance(car),key=a.model+':'+a.colour;let bank=banks.get(key);
  if(!bank){
   // Baked sheets when shipped (no run-time recolouring); otherwise compose.
   let prepared;
   if(sprites.hasSheets)prepared=sprites.sheet(a.model,a.colour);
   else{const m=data.models[a.model],budget=m.runtimeBudget,dpr=budget.detailTilePx/TILE*budget.maxZoom*budget.devicePixelRatio;prepared=sprites.prepare(a.model,a.colour,TILE,dpr);}
   bank={prepared,refs:0};banks.set(key,bank);
  }
  bank.refs++;state.bank=bank;state.bankKey=key;state.view=sprites.createSVG(bank.prepared);state.view.node.setAttribute('display','none');group.appendChild(state.view.node);
  state.view.ready.then(()=>{if(!state.disposed)state.ready=true;}).catch(()=>{if(!state.disposed)state.failed=true;});
 }
 function update(group,car,pose){
  const s=group.__privateCarArt;if(!s)return false;
  if(nativeMode()&&!s.failed)ensureView(group,car);
  if(nativeMode()&&s.ready&&!s.failed){
   const m=data.models[appearance(car).model],rearRef=pose.ref+m.axles[0]*TILE/6;
   const rear=pointAtDistance(car.path,rearRef),angle=headingAngleDeg(headingVectorAtDistance(car.path,rearRef));
   group.removeAttribute('transform');s.vector.setAttribute('display','none');s.view.node.removeAttribute('display');const viewAngle=typeof vehicleLeanViewAngle==='function'?vehicleLeanViewAngle(car,angle,car.speed,gameClockMs()):angle;s.view.update({x:rear.x,y:rear.y,angle,viewAngle});
   // What the shadow starts from (maps/vehicle-shadows.js).
   s.shown={frame:sprites.frameIndex(viewAngle),model:appearance(car).model,x:rear.x,y:rear.y,angle,ahead:-m.axles[0]*TILE/6};group.setAttribute('data-car-textured','true');
  }else{
   s.shown=null;s.vector.removeAttribute('display');if(s.view)s.view.node.setAttribute('display','none');
   group.setAttribute('transform','translate('+pose.x+','+pose.y+') rotate('+pose.angle+')');group.removeAttribute('data-car-textured');
  }
  return true;
 }
 function destroy(group){
  const s=group&&group.__privateCarArt;if(!s||s.disposed)return;s.disposed=true;
  if(s.view)s.view.destroy();if(s.bank&&--s.bank.refs===0)banks.delete(s.bankKey);delete group.__privateCarArt;
 }
 // With baked sheets the source layers are not needed at run time.
 const ready=(sprites.hasSheets?Promise.resolve():sprites.load('assets/cars/')).then(()=>{status.ready=true;}).catch(()=>{status.failed=true;});
 window.drawPrivateCarBody=attach;window.updatePrivateCarBody=update;window.destroyPrivateCarBody=destroy;
 window.privateCarDimensions=dimensions;
 // The picture a car is drawn with now, or null: {frame, model, x, y, angle, ahead}.
 window.privateCarShown=group=>group&&group.__privateCarArt&&group.__privateCarArt.shown||null;
 window.cityPrivateCarArt={status,ready,appearance,dimensions,activeBanks:()=>banks.size};
})();
