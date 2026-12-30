/* Live traffic only. DEMAND remains the certified, at-PAR transit reference.
   Total arrivals = 1.5 * DEMAND; each trip takes transit with a per-trip share
   (see transitShare below, DECISIONS.md 2026-11-05), 2/3 on the PAR network.
   Artwork can supply window.drawPrivateCarBody(group, car, length, width). */
(function() {
  "use strict";
  let cars = [], population = null, accessByPlace = null, drives = null, driveways = null, regular = null, kerbs = null, kerbCache = new Map(), routeCache = new Map();
  let counts = {car:0, transit:0, arrived:0, unroutable:0, thinned:0};
  let accessOwners = new Map(),driveLocks=null;
  let recovery=freshRecovery();
  let debugDoubleTraffic=false;
  const busLaneCache=new WeakMap();
  const mergeConflictCache=new WeakMap();
  const key = t => t[0]+","+t[1];
  const pick = a => a[Math.floor(Math.random()*a.length)];
  // Shared gameplay defaults, not specifications for the seven generic bodies.
  const drivingProfile=Object.freeze({maxSpeedKmh:50,accessSpeedKmh:10,
    accelerationMps2:3,serviceDecelerationMps2:4,emergencyDecelerationMps2:8,
    pullAwayJerkMps3:2,lateralAccelerationMps2:2.5,minRearAxleRadiusMetres:3,
    giveWayCrawlKmh:3});
  let motion=null;
  function carMotion() {
    if(!motion){const scale=TILE/6;motion=Object.freeze({
      maxSpeed:drivingProfile.maxSpeedKmh/3.6*scale,accessSpeed:drivingProfile.accessSpeedKmh/3.6*scale,
      accel:drivingProfile.accelerationMps2*scale,decel:drivingProfile.serviceDecelerationMps2*scale,
      emergencyDecel:drivingProfile.emergencyDecelerationMps2*scale,jerk:drivingProfile.pullAwayJerkMps3*scale,
      lateralAccel:drivingProfile.lateralAccelerationMps2*scale,minRadius:drivingProfile.minRearAxleRadiusMetres*scale,
      giveWayCrawl:drivingProfile.giveWayCrawlKmh/3.6*scale});}
    return motion;
  }

  // Per-trip mode choice (DECISIONS.md "Per-trip mode choice on a
  // Norwegian-fitted curve"). A trip's transit share is a logistic in its
  // transit/car journey-time ratio through Lunke, Fearnley & Aarhaug's
  // anchors (60% at ratio 1.0, 30% at 1.5). PAR stands in for a good network:
  // its ratio is set so every pair of the PAR network gets exactly 2/3, which
  // keeps live transit arrivals at the certified DEMAND reference.
  const logit=p=>Math.log(p/(1-p));
  const MODE_SLOPE=(logit(.6)-logit(.3))/0.5;
  const MODE_MIDPOINT=1+logit(.6)/MODE_SLOPE;
  const PAR_RATIO=MODE_MIDPOINT-logit(2/3)/MODE_SLOPE;
  const shareAtRatio=r=>1/(1+Math.exp(MODE_SLOPE*(r-MODE_MIDPOINT)));
  // The last scored network's per-pair ratios, kept while a new edit is
  // rescored (PAR_RATIO, i.e. the PAR split, before the level's first score).
  let scoredSplit=null,scoredSource=null,waitObservation=null,levelStartMs=0,stopPlaceOf=null,stopPlaceGraph=null;
  let planSource=null,planned=new Map(),servedAt=new Map();
  function parOdTimes() {
    const lv=typeof sessionLevelPicks!=="undefined"?sessionLevelPicks[currentLevelIndex]:null;
    return lv&&lv._parOdTimes||null;
  }
  // The reference average: PAR, or on a free-play map (no PAR) its fixed
  // expectation from map statistics (freePlayExpectation in the game), whose
  // per-pair times stand in for PAR's in parOdTimes.
  function referenceAverage() {
    if(PAR>0)return PAR;
    const lv=typeof sessionLevelPicks!=="undefined"?sessionLevelPicks[currentLevelIndex]:null;
    return lv&&lv._expectedAvg>0?lv._expectedAvg:null;
  }
  function refreshScoredSplit() {
    const reference=referenceAverage();
    if(!networkScoringIsCurrent()||!lastFeasibleResult||!(reference>0)||!(lastFeasibleResult.avgTravelTime>0))return;
    if(lastFeasibleResult===scoredSource)return;
    scoredSource=lastFeasibleResult;
    const own=lastFeasibleResult.odTravelTimes,par=parOdTimes(),byPair=new Map();
    if(own&&par)for(const key in own)if(par[key]>0)byPair.set(key,PAR_RATIO*own[key]/par[key]);
    // Without per-pair times, every pair follows the network-wide ratio.
    scoredSplit={byPair,fallback:PAR_RATIO*lastFeasibleResult.avgTravelTime/reference};
  }
  // Whether the live timetable (scored or provisional) plans any departure
  // for this trip. Plan existence does not depend on the clock; cached per
  // published passenger policy.
  function tripHasService(originPlace,destPlace,key) {
    if(planSource!==lastFeasibleResult){planSource=lastFeasibleResult;planned=new Map();}
    if(!planned.has(key))planned.set(key,typeof bestOriginEventAtClock==="function"&&!!bestOriginEventAtClock(originPlace,destPlace,0));
    return planned.get(key);
  }
  function stopPlaces() {
    if(stopPlaceGraph!==GRAPH){
      stopPlaceGraph=GRAPH;stopPlaceOf={};
      for(const [place,stops] of Object.entries(GRAPH.places||{}))for(const stop of stops)stopPlaceOf[stop]=place;
    }
    return stopPlaceOf;
  }
  // For a trip with no service: how long its oldest traveller has waited for
  // a first bus (at, or walking between, stops of its origin place), or, if
  // nobody waits, since its queue last emptied or the level loaded. Never
  // from before the trip's last arrival that still found service. Observed
  // once per game-clock frame.
  function observeWaits(nowMs) {
    if(waitObservation&&waitObservation.at===nowMs)return waitObservation;
    const placeOf=stopPlaces(),oldest=new Map();
    // At its origin a traveller has waited since it spawned; at a transfer
    // stop (tripOrigin, set when the transfer walk began) since that walk.
    const note=(t,place)=>{
      if(!t)return;
      const transfer=!t.originPlace&&t.tripOrigin;
      if(!transfer&&t.originPlace!==place)return;
      const since=transfer?t.transferSince:t.spawnedAt;
      if(!Number.isFinite(since))return;
      const key=(transfer?t.tripOrigin:place)+"|"+t.destPlace;
      if(!(oldest.get(key)<=since))oldest.set(key,since);
    };
    for(const stop in WAITING_TRAVELERS)for(const t of WAITING_TRAVELERS[stop]||[])note(t,placeOf[stop]);
    for(const w of (typeof WALKING_TRAVELERS!=="undefined"?WALKING_TRAVELERS:[]))
      if(placeOf[w.fromStop]===placeOf[w.toStop])note(w.traveler,placeOf[w.fromStop]);
    const emptySince=waitObservation?waitObservation.emptySince:new Map();
    if(waitObservation)for(const key of waitObservation.oldest.keys())if(!oldest.has(key))emptySince.set(key,nowMs);
    waitObservation={at:nowMs,oldest,emptySince};
    return waitObservation;
  }
  // served: only the oldest traveller still waiting counts (a crowded stop).
  function waitedMinutes(key,served) {
    const nowMs=gameClockMs(),seen=observeWaits(nowMs);
    if(served)return seen.oldest.has(key)?Math.max(0,nowMs-seen.oldest.get(key))/1000/PAD_SECONDS_PER_MIN:0;
    const queued=seen.oldest.has(key)?seen.oldest.get(key):
      Math.max(levelStartMs,seen.emptySince.get(key)??-Infinity);
    const since=Math.max(queued,servedAt.get(key)??-Infinity);
    return Math.max(0,nowMs-since)/1000/PAD_SECONDS_PER_MIN;
  }
  // A trip's ratio is its last scored one (the PAR ratio before the first
  // score). An observed wait longer than that trip time stands in for it, so
  // an unserved or crowded stop stops filling up: with no service, the time
  // since the queue began; with service, the oldest traveller still waiting.
  function transitShare(originPlace,destPlace) {
    refreshScoredSplit();
    const key=originPlace+"|"+destPlace;
    let ratio=PAR_RATIO;
    if(scoredSplit){const r=scoredSplit.byPair.get(key);ratio=r!==undefined?r:scoredSplit.fallback;}
    const par=parOdTimes(),parMinutes=par&&par[key];
    const served=tripHasService(originPlace,destPlace,key);
    if(served)servedAt.set(key,gameClockMs());
    if(parMinutes>0)ratio=Math.max(ratio,PAR_RATIO*waitedMinutes(key,served)/parMinutes);
    return shareAtRatio(ratio);
  }
  // Debug "cars x2" thins a doubled stream: transit keeps its normal rate.
  // The bus share a trip from origin to dest would have at a trip time of so
  // many minutes (the happiness meter's car trips; also built on the page for
  // a car trip the simulation reports from a worker, maps/sim-remote.js).
  function carTripShareAt(originPlace,destPlace) {
    const par=parOdTimes(),parMinutes=par&&par[originPlace+"|"+destPlace];
    return minutes=>shareAtRatio(parMinutes>0?PAR_RATIO*minutes/parMinutes:PAR_RATIO);
  }
  function demandMultiplier() {
    return debugDoubleTraffic?3:1.5;
  }
  function reset() {
    cars.forEach(c => { if(c.element) {if(window.destroyPrivateCarBody)window.destroyPrivateCarBody(c.element,c);c.element.remove();} });
    cars=[]; accessOwners=new Map(); population=WAITING_TRAVELERS; accessByPlace=null; drives=null; driveways=null; regular=null; driveLocks=null; kerbs=null; kerbCache=new Map(); routeCache=new Map(); searches=new Map(); searchesFor=null;
    counts={car:0,transit:0,arrived:0,unroutable:0,thinned:0};
    routeCosts=null;routeDraws=0x9e3779b9;
    startingTrafficStatus='empty';
    recovery=freshRecovery();
    scoredSplit=null;scoredSource=null;waitObservation=null;planSource=null;planned=new Map();servedAt=new Map();
    levelStartMs=typeof gameClockMs==="function"?gameClockMs():0;
  }
  function sync() { if(population!==WAITING_TRAVELERS) {reset();restoreStartingTraffic();} }

  // Offline snapshots never carry junction or private-access reservations.
  // Bump this version when changing physics or the snapshot interpretation.
  const STARTING_TRAFFIC_VERSION=7;  // 7: cars route by estimated time (roadRoute costs)
  let startingTrafficStatus='empty';
  function startingTrafficSignature() {
    const lv=sessionLevelPicks[currentLevelIndex];
    const source=JSON.stringify([STARTING_TRAFFIC_VERSION,lv.cityTiles,lv.realBuildings,
      lv.graph,lv.demand,lv.gridNodes,lv.edgePaths,lv.giveWayRules,lv.trafficLights,lv.junctionConnections,lv.laneChangeConnectors,
      // Computed visual sizes use Math.sin and can differ by a few ulps
      // between Node and browsers. Only physical footprints belong here.
      BUILDINGS.map(b=>[b.col,b.row,b.w,b.h,b.place,b.demandShares]),drivingProfile,
      Object.entries(window.cityCarSpriteData?.models||{}).map(([id,m])=>[id,m.length,m.width,m.axles])]);
    let hash=2166136261;
    for(let i=0;i<source.length;i++)hash=Math.imul(hash^source.charCodeAt(i),16777619);
    return (hash>>>0).toString(16);
  }
  function gateKey(a) {
    const b=a.building;
    return a.gate===b?'building:'+b.col+','+b.row+','+b.w+','+b.h:
      'kerb:'+a.road.join(',')+':'+a.points.map(p=>p.x+','+p.y).join(';');
  }
  function canonicalAccess(a) {return {...a,gate:typeof a.gate==='string'?a.gate:gateKey(a)};}
  // Drives of neighbouring buildings can share off-road cells. One car at a
  // time may use the shared stretch, so their gates take one access lock:
  // otherwise a car can enter one drive while another leaves the other and
  // the two meet head-on, where neither can pass or back out.
  function gateId(gate) {
    return typeof gate==='string'?gate:gate&&gate.col!==undefined?'building:'+gate.col+','+gate.row+','+gate.w+','+gate.h:gate;
  }
  function accessLock(gate) {
    const k=gateId(gate);
    return typeof k!=='string'?k:driveLocks&&driveLocks.get(k)||k;
  }
  function buildDriveLocks() {
    const parent=new Map(),find=k=>{while(parent.get(k)!==k)k=parent.get(k);return k;},owner=new Map();
    for(const place of Object.keys(accessByPlace))for(const {building:b,alternatives} of accessByPlace[place])for(const a of alternatives) {
      if(a.gate!==b)continue;const k=accessLock(b);if(!parent.has(k))parent.set(k,k);
      for(const p of a.points){const x=Math.floor(p.x/TILE),y=Math.floor(p.y/TILE),cell=x+','+y;
        if(ROAD_CELLS.has(cell)||x>=b.col&&x<b.col+(b.w||1)&&y>=b.row&&y<b.row+(b.h||1))continue;
        if(!owner.has(cell))owner.set(cell,k);else{const r=find(owner.get(cell)),q=find(k);if(r!==q)parent.set(q<r?r:q,q<r?q:r);}}
    }
    driveLocks=new Map([...parent.keys()].map(k=>[k,find(k)]));
  }
  function makeCar(originPlace,destPlace,spawnedAt,origin) {
    return {id:travelerIdCounter+1,originPlace,destPlace,spawnedAt,origin,
      dist:0,speed:0,accelRate:0,driverSeed:Math.imul((travelerIdCounter+1)^0x9e3779b9,2654435761)>>>0,
      driverRest:1,driverReady:false,driverWait:null,committedLightStopDist:null,giveWayHolding:false,redLightBoxHold:false};
  }
  function snapshotSafe(c) {
    const p=c.path,margin=p.vehicleLength+TILE;
    return c.released&&c.dist>departureClearDist(c)+TILE&&c.dist<p.roadEnd-margin&&
      !c.mergeReservation&&!c.approachReservation&&!c.turnReservation&&!c.accessWaiting&&
      !(p.junctionMovements||[]).some(m=>c.dist>m.lineDist-margin&&c.dist<m.clearDist+margin)&&
      !p.turns.some(t=>c.dist>t.entryDist-margin&&c.dist<t.exitDist+margin);
  }
  function captureStartingTraffic() {
    const point=p=>({x:p.x/TILE,y:p.y/TILE});
    const access=a=>({building:BUILDINGS.indexOf(a.building),gate:canonicalAccess(a).gate,road:a.road,
      points:a.points.map(point),kind:a.kind,kerbDistance:a.kerbDistance,
       ...(a.crossesRoad?{crossesRoad:true}:{}),
      obstacles:(a.obstacles||[]).map(o=>({...o,x:o.x/TILE,y:o.y/TILE,w:o.w/TILE,h:o.h/TILE}))});
    return {version:STARTING_TRAFFIC_VERSION,signature:startingTrafficSignature(),cars:cars.filter(snapshotSafe).map(c=>({
      originPlace:c.originPlace,destPlace:c.destPlace,origin:access(c.origin),destination:access(c.destination),
      cells:c.path.cells,dist:c.dist/TILE,speed:c.speed/TILE,appearance:c.visualAppearance}))};
  }
  function restoreStartingTraffic() {
    const saved=typeof sessionLevelPicks==='undefined'?null:sessionLevelPicks[currentLevelIndex]?.startingTraffic;
    startingTrafficStatus='empty';
    if(!saved)return;
    if(saved.version!==STARTING_TRAFFIC_VERSION||saved.signature!==startingTrafficSignature()) {
      startingTrafficStatus='stale';return;
    }
    const access=a=>({...a,building:BUILDINGS[a.building],points:a.points.map(p=>({x:p.x*TILE,y:p.y*TILE})),
      obstacles:(a.obstacles||[]).map(o=>({...o,x:o.x*TILE,y:o.y*TILE,w:o.w*TILE,h:o.h*TILE}))});
    // Publish the batch only after validation, without consuming passenger IDs
    // if a snapshot is malformed. No routing or simulation happens on load.
    const restored=[];
    try {
      for(const s of saved.cars) {
        const c=makeCar(s.originPlace,s.destPlace,gameClockMs(),access(s.origin));
        c.id+=restored.length;c.destination=access(s.destination);c.visualAppearance=s.appearance;
        c.driverSeed=Math.imul(c.id^0x9e3779b9,2654435761)>>>0;
        c.path=tripPath(c.origin,c.destination,s.cells,window.privateCarDimensions(c));
        c.dist=s.dist*TILE;c.speed=s.speed*TILE;c.released=true;c.driverRest=0;c.driverReady=c.speed>0;c.status='driving';
        if(!c.origin.building||!c.destination.building||!c.path.turningFeasible||
          !Number.isFinite(c.dist)||!Number.isFinite(c.speed)||c.speed<0||c.speed>carMotion().maxSpeed||!snapshotSafe(c))throw Error('Invalid starting car');
        if(restored.some(other=>roadFootprintsOverlap(roadVehicleFootprint(c.path,c.dist),
          roadVehicleFootprint(other.path,other.dist))))throw Error('Overlapping starting cars');
        restored.push(c);
      }
    } catch(_) {startingTrafficStatus='invalid';return;}
    cars.push(...restored);travelerIdCounter+=restored.length;counts.car+=restored.length;
    startingTrafficStatus='restored';
  }

  // A kerb point crosses straight from a pavement cell onto a usable lane.
  // The cells crossed from tile in direction dir, ending on a usable lane.
  function crossing(tile,dir,blocked) {
    const cells=[];
    for(let distance=0;distance<16;distance++) {
      const t=[tile[0]+dir[0]*distance,tile[1]+dir[1]*distance],st=surfaceTypeAt(t[0],t[1]);
      if(blocked.has(key(t))||![SURFACE_ROAD,0,3,5,6].includes(st)) return null;
      cells.push(t);
      if(st!==SURFACE_ROAD) {
        // A straight ray can still follow a pavement beside a parallel road
        // before reaching a bend/cap. Only cross that strip, never drive along it.
        const next=[t[0]+dir[0],t[1]+dir[1]],side=[-dir[1],dir[0]];
        if(!ROAD_CELLS.has(key(next))&&[-1,1].some(sign=>
          ROAD_CELLS.has(key([t[0]+side[0]*sign,t[1]+side[1]*sign]))&&
          ROAD_CELLS.has(key([next[0]+side[0]*sign,next[1]+side[1]*sign]))))return null;
        continue;
      }
      // Never traverse a road to find a second access lane.
      return laneEntry(t,dir) ? cells : null;
    }
    return null;
  }
  const DIRS=[[0,-1],[0,1],[-1,0],[1,0]];
  function blockedCells() {
    const blocked=new Set();
    for(const b of BUILDINGS) for(let y=b.row;y<b.row+(b.h||1);y++)
      for(let x=b.col;x<b.col+(b.w||1);x++) blocked.add(x+","+y);
    for(const t of (TREES||[])) blocked.add(t.col+","+t.row);
    // Street furniture (lamps, signs, signal poles, shelters) stands on its tile.
    if(window.cityStreetArtworkPlan) for(const p of window.cityStreetArtworkPlan().props) blocked.add(p.col+","+p.row);
    return blocked;
  }
  // The first road tile may be a straight, bend or junction. Cross the
  // pavement into its lane; road controls do not disqualify private access.
  function laneEntry(t,dir) {
    if(surfaceTypeAt(t[0],t[1])!==SURFACE_ROAD) return false;
    const cell=cellAt(t[0],t[1]);
    const across=n=>(n[0]-t[0])*dir[0]+(n[1]-t[1])*dir[1]===0;
    return !!cell && (tileNeighborsOut(t[0],t[1]).some(across)||
      DIRS.some(d=>d[0]*dir[0]+d[1]*dir[1]===0&&
        tileNeighborsOut(t[0]+d[0],t[1]+d[1]).some(n=>n[0]===t[0]&&n[1]===t[1])));
  }
  // Crossing a pavement beside a road is fine; driving along it is not.
  function alongRoadside(a,b) {
    const side=[-(b[1]-a[1]),b[0]-a[0]];
    return [-1,1].some(sign=>ROAD_CELLS.has(key([a[0]+side[0]*sign,a[1]+side[1]*sign]))&&
      ROAD_CELLS.has(key([b[0]+side[0]*sign,b[1]+side[1]*sign])));
  }
  const DRIVE_MAX_TILES=16;
  // A drive is ranked in tiles of length. A turn, and a road entry that is
  // not a plain lane in the middle of a block, each count as extra tiles.
  // Measured on maps 2001 and 4004 with a hatchback and a pickup: a car can
  // leave a drive on any plain lane tile (98-100%), but on the first tile
  // after a junction or bend only about 60% of arrivals can turn in (98%
  // one tile further on). The tile before a junction only has its stop line
  // and crossing against it.
  // A drive joins the road beside it: each tile it runs along a road that
  // lies within three tiles to one side costs extra. So does each tile it
  // runs along a footpath; crossing one is free.
  // Drives join: a tile travelled along a drive that is already planned, the
  // way that drive goes, counts as less than half a tile and has none of
  // these two costs.
  const DRIVE_SHARED_TILE=.4;
  const DRIVE_TURN_COST=2,DRIVE_BEFORE_JUNCTION_COST=2,DRIVE_ALONG_ROAD_COST=3,DRIVE_ALONG_FOOTPATH_COST=3,DRIVE_BUS_STOP_COST=4,DRIVE_AFTER_JUNCTION_COST=6,DRIVE_JUNCTION_COST=8;
  function alongRoad(a,b) {
    const side=[-(b[1]-a[1]),b[0]-a[0]];
    for(const sign of [-1,1])for(let k=1;k<=3;k++)
      if(ROAD_CELLS.has(key([a[0]+side[0]*sign*k,a[1]+side[1]*sign*k]))&&ROAD_CELLS.has(key([b[0]+side[0]*sign*k,b[1]+side[1]*sign*k])))return true;
    return false;
  }
  // A plain lane tile: one way through, no junction choice and no control.
  function plainLane(t) {
    const cell=cellAt(t[0],t[1]),exits=tileNeighborsOut(t[0],t[1]);
    if(!ROAD_CELLS.has(key(t))||!cell||cell.tileRuleMode!==1||cell.controlCode!==CONTROL_NONE||exits.length!==1)return null;
    const step=[exits[0][0]-t[0],exits[0][1]-t[1]],before=[t[0]-step[0],t[1]-step[1]];
    return tileNeighborsOut(before[0],before[1]).some(n=>n[0]===t[0]&&n[1]===t[1])?step:null;
  }
  // Extra length for where a drive, arriving in direction dir, meets road
  // tile t: a junction box, a bend or lane end, a bus stop, or the lane tile
  // just after or just before one of the first two.
  function entryCost(t,dir,stops) {
    const step=plainLane(t);
    if(!step||step[0]*dir[0]+step[1]*dir[1]!==0)return DRIVE_JUNCTION_COST;
    return (stops.has(key(t))?DRIVE_BUS_STOP_COST:0)+
      (plainLane([t[0]-step[0],t[1]-step[1]])?0:DRIVE_AFTER_JUNCTION_COST)+
      (plainLane([t[0]+step[0],t[1]+step[1]])?0:DRIVE_BEFORE_JUNCTION_COST);
  }
  function busStopCells() {
    const stops=new Set();
    if(typeof stopFootprintCells!=="function"||typeof isStop!=="function")return stops;
    for(const id of Object.keys(GRID_NODES))if(isStop(id))for(const t of stopFootprintCells(id))stops.add(key(t));
    return stops;
  }
  // The cheapest drive from one start tile beside a building to a lane: any
  // direction over free ground, turning where needed. A car needs almost a
  // tile of straight run before and after each corner (buildCarTurns), and
  // joining the lane is a corner too. The car starts half a tile inside its
  // plot, a full tile before the start tile, so a drive may turn on that
  // first tile (which is what lets it join a lane passing its plot); it needs
  // two tiles between corners, and never turns on its last tile before the
  // road. run counts tiles since the last corner, or since the start.
  // A drive has a longest length, and cost is not length (a shared tile is
  // cheap, a tile along a road dear), so a cheaper way to a tile may be too
  // long to go on from. Ways of different length are therefore kept apart.
  function shortestDrive(start,dir,blocked,stops,planned) {
    if(laneEntry(start,dir)) return {cells:[start],length:1,turns:0,cost:1+entryCost(start,dir,stops)};
    const free=t=>!blocked.has(key(t))&&[0,3,5,6].includes(surfaceTypeAt(t[0],t[1]));
    if(!free(start)) return null;
    const best=new Map(),previous=new Map(),queue=[{t:start,d:dir,length:1,turns:0,run:1,extra:0}];
    const place=s=>key(s.t)+">"+s.d.join(",")+">"+s.run,id=s=>place(s)+">"+s.length,cost=s=>s.length+DRIVE_TURN_COST*s.turns+s.extra;
    // best: for a tile, heading and run, the lowest cost found at each length.
    const costs=s=>{const k=place(s);let list=best.get(k);if(!list)best.set(k,list=new Array(DRIVE_MAX_TILES+1).fill(Infinity));return list;};
    costs(queue[0])[1]=1;previous.set(id(queue[0]),null);
    let found=null;
    while(queue.length) {
      // The cheapest next, then the shortest, then the first found.
      let first=0;
      for(let i=1;i<queue.length;i++)if((cost(queue[i])-cost(queue[first])||queue[i].length-queue[first].length)<0)first=i;
      const s=queue.splice(first,1)[0],here=id(s);
      if(costs(s)[s.length]!==cost(s)) continue;
      // Entering the road costs at least one more shared tile.
      if(found&&cost(s)+DRIVE_SHARED_TILE>=found.cost) break;
      for(const d of DIRS) {
        if(d[0]===-s.d[0]&&d[1]===-s.d[1]) continue;
        const turn=d[0]!==s.d[0]||d[1]!==s.d[1];
        if(turn&&s.run<(s.turns?2:1)) continue;
        const n=[s.t[0]+d[0],s.t[1]+d[1]],onRoad=ROAD_CELLS.has(key(n));
        const shared=planned.get(key(s.t))===d.join(",");
        const next={t:n,d,length:s.length+1,turns:s.turns+turn,run:turn?1:Math.min(2,s.run+1),extra:s.extra+(shared?DRIVE_SHARED_TILE-1:onRoad?0:
          (alongRoad(s.t,n)?DRIVE_ALONG_ROAD_COST:0)+
          (surfaceTypeAt(n[0],n[1])===SURFACE_FOOTPATH&&surfaceTypeAt(s.t[0],s.t[1])===SURFACE_FOOTPATH?DRIVE_ALONG_FOOTPATH_COST:0))};
        if(onRoad) {
          const total=!turn&&laneEntry(n,d)?cost(next)+entryCost(n,d,stops):Infinity;
          if(total<(found?found.cost:Infinity)) {
            const cells=[n];let step=here;
            while(step){const [t]=step.split(">");cells.push(t.split(",").map(Number));step=previous.get(step);}
            found={cells:cells.reverse(),length:next.length,turns:next.turns,cost:total};
          }
          continue;
        }
        if(next.length>DRIVE_MAX_TILES||!free(n)||alongRoadside(s.t,n)) continue;
        // Beaten by a way to the same tile that is no longer and no dearer.
        const known=costs(next),price=cost(next);
        let beaten=false;
        for(let length=1;length<=next.length&&!beaten;length++)beaten=known[length]<=price;
        if(beaten) continue;
        known[next.length]=price;previous.set(id(next),here);queue.push(next);
      }
    }
    return found;
  }
  // A drive reaches a side of its building beside the entrance in the middle
  // of that side, not at a corner: about a quarter of the side from the
  // middle, at least one tile on a side of three or more. Which half is fixed
  // per building.
  function gateCost(b,index,span) {
    if(span<3)return 0;
    const middle=(span-1)/2,offset=index-middle,target=Math.max(1,Math.round(span/4));
    const far=((b.col*7+b.row*13)&1)?offset<0:offset>0;
    return .25*Math.abs(Math.abs(offset)-target)+(far?.01:0);
  }
  function parkingAccess(b,blocked) {
    if(!window.cityParkingPlan||!window.cityLotSurface||!window.cityBuildingAccessPlan)return null;
    const front=window.cityBuildingAccessPlan().fronts[[b.col,b.row,b.w||1,b.h||1].join(',')];
    if(window.cityLotSurface(b,front)!=='parking-surface')return null;
    const parking=window.cityParkingPlan(b,front);
    if(!parking||parking.points.length<2)return null;
    const points=parking.points.map(([x,y])=>({x,y})),end=points.at(-1),previous=points.at(-2);
    const road=[Math.floor(end.x/TILE),Math.floor(end.y/TILE)],dir=[Math.sign(end.x-previous.x),Math.sign(end.y-previous.y)];
    if(!laneEntry(road,dir))return null;
    // The visual aisle is six metres wide. Align its centreline with the
    // traffic lane without adding a tiny extra turn at the kerb; complete
    // body/lot-obstacle checks below decide whether the offset is usable.
    const centre=cellCenter(...road),dx=centre.x-end.x,dy=centre.y-end.y;
    points.forEach(p=>{p.x+=dx;p.y+=dy;});
    const own=t=>t[0]>=b.col&&t[0]<b.col+(b.w||1)&&t[1]>=b.row&&t[1]<b.row+(b.h||1);
    for(let i=1;i<points.length;i++){
      const a=points[i-1],z=points[i],count=Math.ceil(Math.hypot(z.x-a.x,z.y-a.y)/(TILE*.25));let previousTile;
      for(let n=0;n<=count;n++){
        const t=[Math.floor((a.x+(z.x-a.x)*n/count)/TILE),Math.floor((a.y+(z.y-a.y)*n/count)/TILE)];
        const surface=surfaceTypeAt(...t);if(surface===null||surface===undefined||surface===2)return null;
        if(blocked.has(key(t))&&!own(t))return null;
        if(previousTile&&!own(t)&&!ROAD_CELLS.has(key(t))&&alongRoadside(previousTile,t))return null;
        previousTile=t;
      }
    }
    const lot=window.cityBuildingLotPlan?window.cityBuildingLotPlan(b,front):null;
    const obstacles=[parking.main,...parking.bays,...(lot?lot.objects.map(o=>o.bounds):[])].filter(Boolean);
    return {building:b,gate:b,road,points,kerbDistance:0,kind:'parking',obstacles};
  }
  // Every building has at most one drive: the cheapest from a free tile
  // touching it (length, turns, how it meets the road, where it meets the
  // building). Paved map tiles have no special role. Drives depend on the
  // map alone, so scenery can read them while it plans the plots.
  function regularDrives() {
    if(regular)return regular;
    const blocked=blockedCells(),stops=busStopCells();
    regular=new Map();
    // planned: each off-road tile of the drives planned so far, and the way
    // the drive leaves it.
    const plan=(b,planned)=>{
      const w=b.w||1,h=b.h||1,seeds=[];
      for(let x=b.col;x<b.col+w;x++) for(const [row,dy] of [[b.row-1,-1],[b.row+h,1]])
        seeds.push({tile:[x,row],dir:[0,dy],gate:gateCost(b,x-b.col,w)});
      for(let y=b.row;y<b.row+h;y++) for(const [col,dx] of [[b.col-1,-1],[b.col+w,1]])
        seeds.push({tile:[col,y],dir:[dx,0],gate:gateCost(b,y-b.row,h)});
      let best=null;
      for(const {tile,dir,gate} of seeds) {
        const drive=shortestDrive(tile,dir,blocked,stops,planned);
        if(!drive) continue;
        const rank=[drive.cost+gate,drive.length];
        if(best&&!(rank[0]<best.rank[0]||rank[0]===best.rank[0]&&rank[1]<best.rank[1])) continue;
        // The car starts half a tile inside the plot, in line with the start
        // tile: a full tile of straight run before that tile.
        const door=cellCenter(tile[0]-dir[0],tile[1]-dir[1]);
        best={rank,cells:drive.cells,access:{building:b,gate:b,road:drive.cells[drive.cells.length-1],
          points:[door,...drive.cells.map(c=>cellCenter(c[0],c[1]))],kerbDistance:0}};
      }
      return best;
    };
    // First every building's drive on its own. Then each again, the
    // costliest first, free to join the other buildings' drives; and once
    // more, so that an early one can join a later one. A back building's
    // long drive becomes the lane its neighbours share.
    const order=BUILDINGS.map(b=>({b,best:plan(b,new Map())})),chosen=new Map(order.filter(o=>o.best).map(o=>[o.b,o.best]));
    const queue=order.filter(o=>o.best).sort((x,y)=>y.best.rank[0]-x.best.rank[0]).map(o=>o.b);
    for(let round=0;round<2;round++)for(const b of queue) {
      const planned=new Map();
      for(const [other,drive] of chosen)if(other!==b)drive.cells.slice(0,-1).forEach((c,i)=>{
        if(!planned.has(key(c)))planned.set(key(c),[drive.cells[i+1][0]-c[0],drive.cells[i+1][1]-c[1]].join(","));});
      chosen.set(b,plan(b,planned));
    }
    for(const {b} of order)regular.set(b,chosen.has(b)?chosen.get(b).access:null);
    return regular;
  }
  // Which cars can drive a car park's lane, out to and in from a few road
  // tiles nearby: 'all' when the largest body can, 'none' when the smallest
  // cannot, else 'some'; null when the car models are not loaded. A larger
  // body only clips more. This runs when the accesses are first built, so it
  // tries a few short direct routes, not the trip planner.
  function laneUse(lane,entries) {
    const data=window.cityCarSpriteData&&window.cityCarSpriteData.models;
    if(!data||!Object.keys(data).length||typeof window.privateCarDimensions!=="function")return null;
    const bySize=Object.keys(data).sort((a,b)=>data[a].length*data[a].width-data[b].length*data[b].width);
    const away=t=>Math.abs(t[0]-lane.road[0])+Math.abs(t[1]-lane.road[1]);
    const targets=[...new Set(entries.flatMap(e=>e.alternatives).map(a=>key(a.road)))].map(k=>k.split(",").map(Number))
      .filter(t=>away(t)>6).sort((a,b)=>away(a)-away(b)).slice(0,8);
    const drives=(model,inbound)=>{
      const dims=window.privateCarDimensions({visualAppearance:{model}});
      // Trips may also join or leave the far lane of a plain two-way street.
      return [lane,oppositeLaneAccess(lane)].some(access=>access&&targets.some(t=>{
        const point={gate:{},road:t,points:[cellCenter(t[0],t[1])],kerbDistance:0};
        const cells=inbound?roadRoute(t,access.road):roadRoute(access.road,t);
        return !!cells&&cells.length>1&&tripPath(inbound?point:access,inbound?access:point,cells,dims).turningFeasible;
      }));
    };
    const fits=model=>drives(model,false)&&drives(model,true);
    return fits(bySize[bySize.length-1])?'all':fits(bySize[0])?'some':'none';
  }
  function buildAccess() {
    const blocked=blockedCells(),regularDrive=regularDrives(),entries=[];
    accessByPlace={};drives=[];driveways=[];
    for(const b of BUILDINGS) {
      const best=regularDrive.get(b),parking=parkingAccess(b,blocked);
      entries.push({building:b,alternatives:[...(parking?[parking]:[]),...(best?[best]:[])]});
    }
    // A building has one access. Its car park's lane replaces its drive when
    // every car can use the lane, and is dropped when none can. Only when
    // some cars fit and some do not does the building keep both.
    for(const entry of entries) {
      const [lane,drive]=entry.alternatives;
      if(!drive||lane.kind!=='parking')continue;
      const use=laneUse(lane,entries);
      if(use==='all')entry.alternatives.pop();
      else if(use==='none')entry.alternatives.shift();
    }
    for(const {building:b,alternatives} of entries) {
      for(const a of alternatives){drives.push(a.points);driveways.push({building:b,kind:a.kind||'drive',road:a.road,points:a.points});}
      // Buildings without a drive still generate trips: they use the kerb.
      const shares=window.cityPlotDemand ? window.cityPlotDemand(b).shares : b.demandShares;
      const places=b.place ? [b.place] : Object.keys(shares||{}).filter(p=>shares[p]>0);
      for(const place of places) (accessByPlace[place]||(accessByPlace[place]=[])).push({building:b,alternatives});
    }
    buildDriveLocks();
  }
  // Kerb points: a free pavement cell crossed straight onto a usable lane,
  // like a one-cell drive with no building behind it.
  // A tile a planted tree stands on is not free (owner, 2026-12-23: "since
  // we've put roadside trees some cars drive through them when accessing a
  // building"). The street trees stand on the pavement tiles at the kerb, a
  // quarter of all kerb points. Where they stand is the planting plan's to
  // say, and that takes seconds to work out, so the game reads a list made
  // from it beforehand (maps/kerb-trees.js, tools/kerb-trees.cjs). Drives
  // need none of this: the planting keeps off them.
  function plantedCells() {
    const lv=typeof sessionLevelPicks==='undefined'?null:sessionLevelPicks[currentLevelIndex];
    const entry=lv&&window.cityKerbTrees&&window.cityKerbTrees.maps[String(lv.mapId)];
    return new Set(entry&&entry.tiles?entry.tiles.split(' '):[]);
  }
  function buildKerbs() {
    const blocked=blockedCells(),planted=plantedCells();
    kerbs=[];
    for(let row=CITY_TILES.minRow;row<=CITY_TILES.maxRow;row++)
      for(let col=CITY_TILES.minCol;col<=CITY_TILES.maxCol;col++) {
        if(blocked.has(col+","+row) || planted.has(col+","+row) || ![0,3,5,6].includes(surfaceTypeAt(col,row))) continue;
        for(const dir of DIRS) {
          const cells=crossing([col,row],dir,blocked);
          if(!cells || cells.length!==2) continue;
          const kerb={x:(col+.5-dir[0]*.5)*TILE,y:(row+.5-dir[1]*.5)*TILE};
          kerbs.push({tile:[col,row],road:cells[1],points:[kerb,...cells.map(c=>cellCenter(c[0],c[1]))]});
        }
      }
  }
  // A building with no drive that routes uses the nearest kerb point that
  // does. Its trips start and end there; the gap to the building is not
  // simulated.
  const KERB_CANDIDATES=24;
  function kerbAlternatives(b) {
    if(kerbCache.has(b)) return kerbCache.get(b);
    if(!kerbs) buildKerbs();
    const cx=b.col+(b.w||1)/2,cy=b.row+(b.h||1)/2;
    const near=kerbs.map(k=>({k,d:Math.hypot(k.tile[0]+.5-cx,k.tile[1]+.5-cy)}))
      .sort((x,y)=>x.d-y.d).slice(0,KERB_CANDIDATES);
    const result=near.map(({k,d})=>({building:b,gate:k,road:k.road,points:k.points,kerbDistance:d}));
    kerbCache.set(b,result);return result;
  }
  // The far lane is an extra connection to the same gate. Only cross an
  // ordinary two-way street with one straight lane in each direction.
  const LEFT_IN_PENALTY=12;
  const oppositeLaneAccesses=new WeakMap();
  function oppositeLaneAccess(access) {
    if(oppositeLaneAccesses.has(access))return oppositeLaneAccesses.get(access);
    const [x,y]=access.road,near=access.points.at(-1),previous=access.points.at(-2);
    let opposite=null;
    if(previous){
      const dx=Math.sign(near.x-previous.x),dy=Math.sign(near.y-previous.y);
      const far=[x+dx,y+dy],right=[-dy,dx];
      const straight=(lane,sign)=>{
        const [u,v]=lane,cell=cellAt(u,v);
        if(!ROAD_CELLS.has(key(lane))||!cell||cell.tileRuleMode!==1||cell.controlCode!==CONTROL_NONE)return false;
        const [sx,sy]=right.map(d=>d*sign),before=[u-sx,v-sy],after=[u+sx,v+sy];
        const exits=tileNeighborsOut(u,v);
        return exits.length===1&&key(exits[0])===key(after)&&
          tileNeighborsOut(...before).some(t=>key(t)===key(lane))&&tileMovementAllowed(before,lane,after);
      };
      // A car waiting to turn left in must not stand in a junction box (map
      // 1006, north of S04: it blocked a bus turning there, which held the car
      // leaving that drive): the street must be plain one cell either side.
      const plain=([u,v])=>{const cell=cellAt(u,v);
        return ROAD_CELLS.has(key([u,v]))&&cell&&cell.tileRuleMode===1&&cell.controlCode===CONTROL_NONE&&tileNeighborsOut(u,v).length===1;};
      const clearOfJunction=[1,-1].every(s=>[access.road,far].every(([u,v])=>plain([u+right[0]*s,v+right[1]*s])));
      if(Math.abs(dx)+Math.abs(dy)===1&&!ROAD_CELLS.has(key([x+2*dx,y+2*dy]))&&
        straight(access.road,1)&&straight(far,-1)&&clearOfJunction){
        opposite={...access,road:far,points:[...access.points,cellCenter(...far)],crossesRoad:true,nearAccess:access};
      }
    }
    oppositeLaneAccesses.set(access,opposite);
    return opposite;
  }
  function routeBetween(origin,destination,accept=()=>true) {
    for(const a of origin.alternatives) for(const b of destination.alternatives) {
      const routes=[];
      for(const from of [a,oppositeLaneAccess(a)]) for(const to of [b,oppositeLaneAccess(b)]) {
        if(!from||!to)continue;
        const cells=roadRoute(from.road,to.road);
        // One road cell with a crossing is a drive straight across to the
        // facing drive: no road leg and no turn that yields to the far lane.
        if(cells&&(cells.length>1||!from.crossesRoad&&!to.crossesRoad))routes.push({a:from,b:to,cells});
      }
      // Turning left in waits in the through lane, so among this access pair's
      // lane connections it must save more than LEFT_IN_PENALTY cells. Access
      // pairs keep their order (parking before drive). Turning left out waits in the drive.
      const cost=r=>(r.cells.cost!=null?r.cells.cost:r.cells.length)+r.a.points.length+r.b.points.length+(r.b.crossesRoad?LEFT_IN_PENALTY:0);
      routes.sort((x,y)=>cost(x)-cost(y));
      for(const candidate of routes)if(accept(candidate))return candidate;
    }
    // Fall back to kerbs, nearest first.
    const as=origin.alternatives.concat(kerbAlternatives(origin.building));
    const bs=destination.alternatives.concat(kerbAlternatives(destination.building));
    const pairs=[];
    for(const a of as) for(const b of bs) if(a.kerbDistance||b.kerbDistance) pairs.push([a,b]);
    pairs.sort((x,y)=>(x[0].kerbDistance+x[1].kerbDistance)-(y[0].kerbDistance+y[1].kerbDistance));
    for(const [a,b] of pairs) {const cells=roadRoute(a.road,b.road),candidate=cells&&{a,b,cells};if(candidate&&accept(candidate)) return candidate;}
    return null;
  }

  // Route cost (owner, 2026-12-13; docs/FREE_PLAY.md stage 5): a car takes
  // the quickest route by its estimate, not the one with the fewest tiles.
  // In tiles of driving at cruise speed (6 m a tile, 50 km/h: about 2.3
  // tiles a second, 24.8 a game minute), each tile costs 1, and on top:
  //   a turn ROUTE_TURN (slowing to corner and pulling away again);
  //   entering a traffic light's approach the light's mean wait (red for
  //     1.7 of its 2.7 minutes, half that red on average);
  //   entering a give-way approach ROUTE_GIVE_WAY;
  //   a stop the current network serves ROUTE_ACTIVE_STOP (a bus may be
  //     dwelling there), and where a route lays over, the expected wait
  //     behind it: the share of the hour a bus lays over there times half
  //     the layover;
  //   each car standing still on the tile when the route is planned
  //     ROUTE_STOPPED_CAR (live queues).
  // Like drivers, only some plan afresh (owner): a route asked again is
  // re-planned with chance ROUTE_REPLAN and otherwise remembered. The chance
  // comes from the car module's own seeded sequence, so runs stay
  // reproducible and the game's Math.random draws do not move. The fixed
  // costs are rebuilt when the timetable changes, which forgets every route.
  // Cars already on the road keep their route.
  const ROUTE_TURN=4,ROUTE_GIVE_WAY=4,ROUTE_ACTIVE_STOP=4,ROUTE_STOPPED_CAR=5,ROUTE_REPLAN=0.3;
  let routeCosts=null,routeDraws=0x9e3779b9;
  function routeDraw() {  // mulberry32
    routeDraws=(routeDraws+0x6D2B79F5)|0;let t=Math.imul(routeDraws^(routeDraws>>>15),1|routeDraws);
    t=(t+Math.imul(t^(t>>>7),61|t))^t;return ((t^(t>>>14))>>>0)/4294967296;
  }
  function tilesPerGameMinute() { return carMotion().maxSpeed/TILE*PAD_SECONDS_PER_MIN; }
  function routeCostTables() {
    const lv=typeof sessionLevelPicks!=='undefined'?sessionLevelPicks[currentLevelIndex]:null;
    const live=typeof lastFeasibleResult!=='undefined'&&lastFeasibleResult&&lastFeasibleResult.contexts||null;
    const epoch=[lv&&lv.mapId,typeof scoringNetworkSignature!=='undefined'?scoringNetworkSignature:'',live?live.length:0].join('|');
    if(routeCosts&&routeCosts.epoch===epoch)return routeCosts;
    routeCache=new Map();
    const perMin=tilesPerGameMinute(),add=(m,k,v)=>m.set(k,(m.get(k)||0)+v),extra=new Map();
    // Traffic lights and give-ways: their approach tiles (fixed per map).
    const lights=Object.values((lv&&lv.trafficLights)||{});
    const cycle=lights.length?TRAFFIC_LIGHT_CYCLE_MIN:1,red=lights.length?cycle-TRAFFIC_LIGHT_PHASE_MIN-TRAFFIC_LIGHT_AMBER_MIN:0;
    const lightWait=(red/cycle)*(red/2)*perMin;
    for(const tl of lights)for(const phase of [tl.phase1,tl.phase2])
      for(const ap of phase||[])for(const t of ap.tiles||[])add(extra,key(t),lightWait);
    for(const gw of Object.values((lv&&lv.giveWayRules)||{}))for(const ap of gw.approaches||[])
      for(const t of ap.tiles||[])add(extra,key(t),ROUTE_GIVE_WAY);
    // The current network's stops, and its layovers.
    if(live)for(const rc of live){
      if(!rc||!rc.route||!(rc.frequency>0))continue;
      for(const stop of stopsOn(rc.route)){const g=GRID_NODES[stop];if(g)add(extra,key([g[0],g[1]]),ROUTE_ACTIVE_STOP);}
      const lay=layoverMinutes(rc),anchors=[rc.route.anchor1,rc.route.anchor2];
      anchors.forEach((a,i)=>{const g=a&&GRID_NODES[a],l=lay[i]||0;if(!g||!(l>0))return;
        add(extra,key([g[0],g[1]]),Math.min(1,rc.frequency*l/60)*(l/2)*perMin);});
    }
    return routeCosts={epoch,extra};
  }
  // Cars standing still now, by tile (counted when a route is planned).
  function stoppedCars() {
    const m=new Map();
    for(const c of cars){
      if(!c.path||!(c.speed<=0.01)||c.status==='arrived')continue;
      const p=pointAtDistance(c.path,c.dist);if(!p)continue;
      const k=key([Math.floor(p.x/TILE),Math.floor(p.y/TILE)]);m.set(k,(m.get(k)||0)+ROUTE_STOPPED_CAR);
    }
    return m;
  }

  // Quickest path by routeCostTables, with the SAME local movement masks and
  // full junction-connection commitments as buses. No bus-stop/closed-loop
  // rules and car-sized turn spacing. Paired cap corners become one U-turn.
  // The cells carry their cost (cells.cost).
  // A search from one tile is kept while the costs and the cars standing
  // still are as they were, and taken up again for the next target: the
  // order in which it takes its states does not depend on the target, so it
  // finds what a new search would. A car's trip tries up to four access pairs
  // for each pair of alternatives, mostly from the same tiles; after an edit
  // (the cache emptied) one step on 16501 spent up to 1.6 s in new searches.
  let searches=new Map(),searchesFor=null,searchesQueued=null;
  const sameCounts=(a,b)=>{if(!a||a.size!==b.size)return false;for(const [k,v] of a)if(b.get(k)!==v)return false;return true;};
  function roadRoute(from,to) {
    const costs=routeCostTables();
    const cacheKey=key(from)+">"+key(to);
    if(routeCache.has(cacheKey)&&routeDraw()>=ROUTE_REPLAN) return routeCache.get(cacheKey);
    const queued=stoppedCars();
    if(searchesFor!==costs||!sameCounts(searchesQueued,queued)){searches=new Map();searchesFor=costs;searchesQueued=queued;}
    const minRun=Math.ceil(2*minimumCompactTangent()/TILE);
    let search=searches.get(key(from));
    if(!search){
      search={states:[{tile:from,prev:null,connection:[],parent:-1,turnRun:minRun,turnSign:0,cost:0}],done:new Set(),heap:[0],first:new Map()};
      searches.set(key(from),search);
    }
    const {states,done,heap,first}=search;
    // Binary heap of state indices by cost (ties: the order states were
    // made, as the breadth-first search had).
    const less=(a,b)=>states[a].cost<states[b].cost||(states[a].cost===states[b].cost&&a<b);
    const push=i=>{heap.push(i);let k=heap.length-1;while(k>0){const p=(k-1)>>1;if(!less(heap[k],heap[p]))break;[heap[k],heap[p]]=[heap[p],heap[k]];k=p;}};
    const pop=()=>{const top=heap[0],last=heap.pop();if(heap.length){heap[0]=last;let k=0;for(;;){const l=2*k+1,r=l+1;let m=k;
      if(l<heap.length&&less(heap[l],heap[m]))m=l;if(r<heap.length&&less(heap[r],heap[m]))m=r;if(m===k)break;[heap[k],heap[m]]=[heap[m],heap[k]];k=m;}}return top;};
    const idOf=(s)=>key(s.prev||s.tile)+">"+key(s.tile)+"|"+s.turnRun+","+s.turnSign+"|"+s.connection.map(c=>c.join(":")).sort().join(",");
    const target=key(to);
    while(!first.has(target)&&heap.length) {
      const i=pop(),state=states[i],cur=state.tile,id=idOf(state);
      if(done.has(id)) continue;
      done.add(id);
      // A private destination may leave a valid connection partway through
      // the junction. Road-to-road steps still follow that same connection.
      // The first state to reach each tile ends the search for it; it is
      // taken on, for the targets after it.
      const ck=key(cur);
      if(!first.has(ck))first.set(ck,i);
      for(const next of tileNeighborsOut(cur[0],cur[1])) {
        if(state.prev && !tileMovementAllowed(state.prev,cur,next)) continue;
        const turns=state.prev&&((cur[0]-state.prev[0])!==(next[0]-cur[0])||(cur[1]-state.prev[1])!==(next[1]-cur[1]));
        const sign=state.prev?Math.sign((cur[0]-state.prev[0])*(next[1]-cur[1])-(cur[1]-state.prev[1])*(next[0]-cur[0])):0;
        if(turns&&state.turnRun<minRun&&!(state.turnRun===1&&sign===state.turnSign))continue;
        const turnRun=turns?1:Math.min(minRun,state.turnRun+1);
        const turnSign=turns?sign:turnRun===minRun?0:state.turnSign;
        const connection=advanceConnectionCommitment(state.connection,cur,next);
        if(connection===null) continue;
        const nk=key(next),cost=state.cost+1+(turns?ROUTE_TURN:0)+(costs.extra.get(nk)||0)+(queued.get(nk)||0);
        const s={tile:next,prev:cur,connection,parent:i,turnRun,turnSign,cost};
        if(done.has(idOf(s))) continue;
        states.push(s); push(states.length-1);
      }
    }
    const end=first.has(target)?first.get(target):-1;
    let cells=null;
    if(end>=0) {cells=[];for(let i=end;i>=0;i=states[i].parent) cells.push(states[i].tile);cells.reverse();cells.cost=states[end].cost;}
    routeCache.set(cacheKey,cells); return cells;
  }

  // Two-lane 90-degree reference: right turns use the inner 0..1-tile
  // lane, left turns the outer 1..2-tile lane around the SAME bend centre.
  // Samples describe the rear axle, as do rendering and collision footprints.
  function laneTurn(path,index,available,right,options={}) {
    const corner=path.points[index],a=path.segVecs[index-1],b=path.segVecs[index];
    const nominal=TILE*(right ? .5 : 1.5),margin=options.margin===undefined?TILE*.02:options.margin;
    const inner=(right?0:TILE)+margin,outer=(right?TILE:2*TILE)-margin;
    const width=path.vehicleWidth/2,rear=-path.vehicleLength/2-path.rearAxleOffset;
    const front=path.vehicleLength/2-path.rearAxleOffset;
    const centre={x:corner.x-a.x*nominal+b.x*nominal,y:corner.y-a.y*nominal+b.y*nominal};
    function make(tangent,first,second) {
      const start={x:corner.x-a.x*tangent,y:corner.y-a.y*tangent},end={x:corner.x+b.x*tangent,y:corner.y+b.y*tangent};
      // One quintic Bezier. Collinear end handles give zero curvature at
      // both joins; a convex control polygon prevents an S-bend/inflection.
      const controls=[start,
        {x:start.x+a.x*tangent*first,y:start.y+a.y*tangent*first},
        {x:start.x+a.x*tangent*second,y:start.y+a.y*tangent*second},
        {x:end.x-b.x*tangent*second,y:end.y-b.y*tangent*second},
        {x:end.x-b.x*tangent*first,y:end.y-b.y*tangent*first},end];
      function evaluate(points,t) {
        const work=points.map(p=>({...p}));
        for(let n=work.length-1;n>0;n--)for(let j=0;j<n;j++) {
          work[j].x+=(work[j+1].x-work[j].x)*t;work[j].y+=(work[j+1].y-work[j].y)*t;
        }
        return work[0];
      }
      const velocity=controls.slice(1).map((p,i)=>({x:5*(p.x-controls[i].x),y:5*(p.y-controls[i].y)}));
      const acceleration=velocity.slice(1).map((p,i)=>({x:4*(p.x-velocity[i].x),y:4*(p.y-velocity[i].y)}));
      const samples=[];
      for(let i=0;i<=96;i++) {
        const t=i/96,p=evaluate(controls,t),v=evaluate(velocity,t),acc=evaluate(acceleration,t);
        let theta=Math.atan2(v.y,v.x),previous=samples[samples.length-1];
        if(previous){while(theta-previous.theta>Math.PI)theta-=2*Math.PI;while(theta-previous.theta< -Math.PI)theta+=2*Math.PI;}
        samples.push({...p,theta,kappa:(v.x*acc.y-v.y*acc.x)/Math.pow(Math.hypot(v.x,v.y),3)});
      }
      return {samples,controls};
    }
    function inside(x,y) {
      const dx=x-centre.x,dy=y-centre.y,u=dx*a.x+dy*a.y,v=dx*b.x+dy*b.y,epsilon=1e-5;
      const lane=u<0 ? v<=-inner+epsilon&&v>=-outer-epsilon : v>0 ? u>=inner-epsilon&&u<=outer+epsilon :
        Math.hypot(u,v)>=inner-epsilon&&Math.hypot(u,v)<=outer+epsilon;
      return lane && ROAD_CELLS.has(Math.floor(x/TILE)+','+Math.floor(y/TILE));
    }
    function fits(samples) {
      if(options.minRadius&&samples.some(p=>Math.abs(p.kappa)>1/options.minRadius))return false;
      for(const p of samples) {
        const ux=Math.cos(p.theta),uy=Math.sin(p.theta);
        const count=Math.max(1,Math.ceil(path.vehicleLength/(TILE*.15)));
        for(let k=0;k<=count;k++) for(const lateral of [-width,0,width]) {
          const longitudinal=rear+(front-rear)*k/count;
          if(!inside(p.x+ux*longitudinal-uy*lateral,p.y+uy*longitudinal+ux*lateral)) return false;
        }
        // The nearest inner edge lies at the axle, inside the body span.
        if(!inside(p.x-uy*width,p.y+ux*width)||!inside(p.x+uy*width,p.y-ux*width))return false;
      }
      return true;
    }
    const maximum=Math.min(available,options.maxTangent||nominal+TILE*.8);
    const minimum=options.minTangent||TILE*(right ? .4 : .9);
    // Which tangents fit the lane is patchy (the body only just fits it), so
    // a coarse search can step over every fitting window; options.tangentStep
    // searches down from the longest tangent in fine steps instead.
    const trials=options.tangentStep?Math.max(24,Math.ceil((maximum-minimum)/options.tangentStep)):24;
    for(let trial=0;trial<=trials;trial++) for(const first of options.firstHandles||[.28,.4,.52]) for(const second of options.secondHandles||[.72,.88,1]) {
      const tangent=maximum-(maximum-minimum)*trial/trials;
      if(tangent>available || tangent<minimum)continue;
      const {samples,controls}=make(tangent,first,second);
      if(!fits(samples))continue;
      // Resample the single spline by geometric length for even movement.
      // Keep the core's existing distance/control axis.
      const lengths=[0];for(let i=1;i<samples.length;i++)lengths.push(lengths[i-1]+Math.hypot(samples[i].x-samples[i-1].x,samples[i].y-samples[i-1].y));
      const uniform=[];let j=0;
      for(let i=0;i<=96;i++) {
        const d=lengths[lengths.length-1]*i/96;
        while(j<samples.length-2&&lengths[j+1]<d)j++;
        const f=(d-lengths[j])/(lengths[j+1]-lengths[j]||1),p=samples[j],q=samples[j+1];
        uniform.push({x:p.x+(q.x-p.x)*f,y:p.y+(q.y-p.y)*f,theta:p.theta+(q.theta-p.theta)*f,kappa:p.kappa+(q.kappa-p.kappa)*f});
      }
      return {entryDist:path.cellDist[index]-tangent,exitDist:path.cellDist[index]+tangent,
        spline:{degree:5,controls},samples:uniform,kind:right?'right':'left',laneFit:true,radius:Math.min(...samples.map(p=>Math.abs(p.kappa)>1e-9?1/Math.abs(p.kappa):Infinity)),centre,innerRadius:inner,outerRadius:outer};
    }
    return null;
  }
  function controlledJunctionTurn(path,index) {
    const d=path.cellDist[index];
    return (path.junctionMovements||[]).some(m=>m.lineDist-TILE<=d&&m.clearDist+TILE>=d);
  }
  // A car's turn claims its swept path before entering only where nothing
  // else orders the traffic: junction cells with no give-way, main-road or
  // signal control. At a controlled junction a car enters when the junction
  // rules let it and follows the car ahead through the turn, like a driver;
  // keeping the box clear (keepBoxClearStop) stops it entering behind a
  // stopped vehicle, and collision avoidance keeps the bodies apart.
  function carClaimsTurn(path,index) {
    return !controlledJunctionTurn(path,index)&&conflictTurn(path,index);
  }
  function conflictTurn(path,index) {
    if(controlledJunctionTurn(path,index))return true;
    if(typeof isJunctionCell!=="function")return false;
    return path.points.slice(Math.max(0,index-1),index+2).some(p=>{
      const cell=cellAt(Math.floor(p.x/TILE),Math.floor(p.y/TILE));return cell&&isJunctionCell(cell);
    });
  }
  function busMinimumRearRadius() {
    const outer=BUS_MIN_OUTER_RADIUS_TILES*TILE;
    // A rectangular collision body is conservative compared with the rounded
    // front corners of the real bus. Respect both scaled manufacturer limits.
    return Math.max(BUS_MIN_REAR_AXLE_RADIUS_TILES*TILE,
      Math.sqrt(Math.max(0,outer*outer-ROTATION_OFFSET*ROTATION_OFFSET))-VEHICLE_WIDTH/2);
  }
  // One asymmetric ninth-degree Bezier, fitted against private left turns.
  // The short outward swing uses lane-marking space; road edges remain hard
  // boundaries. Different entry/exit spans clear the perpendicular queue.
  // Four collinear controls at either end make both curvature and its
  // derivative zero at the straight joins: steering starts/ends gently.
  // The first shape's exit runs 2.2 tiles into the new road so steering
  // unwinds over a longer stretch: curvature falls evenly to the straight
  // instead of in the last few pixels, where the 1.57-tile exit made buses
  // crawl at about 5 km/h. Within a tile of the corner it stays within 1 px of
  // the curve fitted against the waiting queues; the entry handles are
  // unchanged. Where the exit road is too short for it, the 1.57-tile shape
  // still fits, so the turn never falls back to the generic bend there.
  const BUS_RIGHT_TURN_SHAPES=[
    [[-2.71515,0],[-2.35831,0],[-1.75613,0],[-1.48625,0],
      [-1.06854,-.24361],[.05194,-.069],[0,.16626],[0,1.52492],[0,1.78882],[0,2.2]],
    [[-2.71515,0],[-2.35831,0],[-1.75613,0],[-1.48625,0],
      [-.91218,-.48161],[-.14098,.10526],[0,.33533],[0,1.15],[0,1.3],[0,1.56789]]];
  function busRightTurn(path,index,before,after) {
    for(const shape of BUS_RIGHT_TURN_SHAPES){const turn=busRightTurnShape(path,index,before,after,shape);if(turn)return turn;}
    return null;
  }
  function busRightTurnShape(path,index,before,after,shape) {
    const entry=-shape[0][0]*TILE,exit=shape.at(-1)[1]*TILE,minRadius=busMinimumRearRadius();
    // Actual road bounds determine the fit at junctions and ordinary bends.
    if(before+1e-6<entry||after+1e-6<exit)return null;
    const corner=path.points[index],a=path.segVecs[index-1],b=path.segVecs[index];
    const controls=shape
      .map(([u,v])=>({x:corner.x+TILE*(u*a.x+v*b.x),y:corner.y+TILE*(u*a.y+v*b.y)}));
    function evaluate(points,t) {
      const work=points.map(p=>({...p}));
      for(let n=work.length-1;n>0;n--)for(let i=0;i<n;i++) {
        work[i].x+=(work[i+1].x-work[i].x)*t;work[i].y+=(work[i+1].y-work[i].y)*t;
      }
      return work[0];
    }
    const velocity=controls.slice(1).map((p,i)=>({x:9*(p.x-controls[i].x),y:9*(p.y-controls[i].y)}));
    const acceleration=velocity.slice(1).map((p,i)=>({x:8*(p.x-velocity[i].x),y:8*(p.y-velocity[i].y)}));
    const raw=[],lengths=[0];
    for(let i=0;i<=512;i++) {
      const t=i/512,p=evaluate(controls,t),v=evaluate(velocity,t),acc=evaluate(acceleration,t);
      let theta=Math.atan2(v.y,v.x);const previous=raw.at(-1);
      if(previous){while(theta-previous.theta>Math.PI)theta-=2*Math.PI;while(theta-previous.theta< -Math.PI)theta+=2*Math.PI;
        lengths.push(lengths.at(-1)+Math.hypot(p.x-previous.x,p.y-previous.y));}
      raw.push({...p,theta,kappa:(v.x*acc.y-v.y*acc.x)/Math.pow(Math.hypot(v.x,v.y),3)});
    }
    // Route spacing alone does not bound a spline's steering curvature.
    if(raw.some(p=>!Number.isFinite(p.kappa)||Math.abs(p.kappa)>1/minRadius))return null;
    const samples=[];let j=0;
    for(let i=0;i<=256;i++) {
      const d=lengths.at(-1)*i/256;while(j<raw.length-2&&lengths[j+1]<d)j++;
      const f=(d-lengths[j])/(lengths[j+1]-lengths[j]||1),p=raw[j],q=raw[j+1];
      samples.push({x:p.x+(q.x-p.x)*f,y:p.y+(q.y-p.y)*f,theta:p.theta+(q.theta-p.theta)*f,kappa:p.kappa+(q.kappa-p.kappa)*f});
    }
    for(const p of samples) {
      const ux=Math.cos(p.theta),uy=Math.sin(p.theta),offset=ROTATION_OFFSET-VEHICLE_LENGTH/2;
      const body={x:p.x+ux*offset,y:p.y+uy*offset,ux,uy,halfLength:VEHICLE_LENGTH/2,halfWidth:VEHICLE_WIDTH/2};
      const dx=Math.abs(ux)*body.halfLength+Math.abs(uy)*body.halfWidth;
      const dy=Math.abs(uy)*body.halfLength+Math.abs(ux)*body.halfWidth;
      for(let y=Math.floor((body.y-dy)/TILE);y<=Math.floor((body.y+dy)/TILE);y++)
        for(let x=Math.floor((body.x-dx)/TILE);x<=Math.floor((body.x+dx)/TILE);x++)
          if(!ROAD_CELLS.has(x+','+y)&&roadFootprintsOverlap(body,{x:(x+.5)*TILE,y:(y+.5)*TILE,ux:1,uy:0,halfLength:TILE/2,halfWidth:TILE/2}))return null;
    }
    const junction=conflictTurn(path,index);
    return {entryDist:path.cellDist[index]-entry,exitDist:path.cellDist[index]+exit,
      samples,spline:{degree:9,controls},kind:'right',busJunctionFit:junction,busBendFit:!junction,
      radius:1/Math.max(...raw.map(p=>Math.abs(p.kappa)))};
  }
  function busTurns(path) {
    const indices=[];
    for(let i=1;i<path.segVecs.length;i++){
      const a=path.segVecs[i-1],b=path.segVecs[i];
      if(a.x!==b.x||a.y!==b.y)indices.push(i);
    }
    if(!indices.length)return path.turns;
    const closed=path.cells&&path.cells.length>2&&key(path.cells[0])===key(path.cells[path.cells.length-1]);
    const bus={...path,vehicleLength:VEHICLE_LENGTH,vehicleWidth:VEHICLE_WIDTH,rearAxleOffset:VEHICLE_LENGTH/2-ROTATION_OFFSET};
    const turns=[];
    indices.forEach((index,n)=>{
      const a=path.segVecs[index-1],b=path.segVecs[index],d=path.cellDist[index],original=(path.cornerTurns||path.turns)[n];
      if(Math.abs(a.x*b.x+a.y*b.y)>1e-6){turns.push(original);return;}
      const right=a.x*b.y-a.y*b.x>0;
      const before=n?d-path.cellDist[indices[n-1]]:closed?d+path.totalLength-path.cellDist[indices.at(-1)]:d;
      const after=n<indices.length-1?path.cellDist[indices[n+1]]-d:closed?path.totalLength-d+path.cellDist[indices[0]]:path.totalLength-d;
      const available=Math.min(before,after)*.49,corner=path.points[index];
      let cache=busLaneCache.get(ROAD_CELLS);if(!cache){cache=new Map();busLaneCache.set(ROAD_CELLS,cache);}
      // The fit uses the free length only through these, so equal turns share
      // an entry (edit-cost study, 2026-12-14; a reshape's transition paths
      // missed 370-780 ms of fits at 4x CPU on 4004): a left turn through its
      // longest tangent, min(available, maxTangent below); a right turn
      // through which shapes busRightTurnShape lets start (its before/after
      // check, with before*.49 and after*.49 as passed).
      const cacheKey=[corner.x,corner.y,a.x,a.y,b.x,b.y,
        right?BUS_RIGHT_TURN_SHAPES.map(shape=>before*.49+1e-6< -shape[0][0]*TILE||after*.49+1e-6<shape.at(-1)[1]*TILE?0:1).join(''):Math.min(available,TILE*4.5),
        right&&conflictTurn(path,index)].join(',');
      if(!cache.has(cacheKey)) {
        const fitted=right?busRightTurn(path,index,before*.49,after*.49):laneTurn(bus,index,available,false,{margin:0,minRadius:busMinimumRearRadius(),maxTangent:TILE*4.5,minTangent:TILE*1.2,tangentStep:TILE*.02,
          firstHandles:[.2,.28,.4,.52],secondHandles:[.88,1]});
        cache.set(cacheKey,fitted?{...fitted,entryDist:fitted.entryDist-d,exitDist:fitted.exitDist-d}:null);
      }
      const template=cache.get(cacheKey),fitted=template?{...template,entryDist:template.entryDist+d,exitDist:template.exitDist+d}:null;
      const turn=fitted?{...fitted,busLaneFit:!right}:original;turns.push(turn);
      if(closed&&turn.entryDist<0)turns.push({...turn,entryDist:turn.entryDist+path.totalLength,exitDist:turn.exitDist+path.totalLength});
      if(closed&&turn.exitDist>path.totalLength)turns.push({...turn,entryDist:turn.entryDist-path.totalLength,exitDist:turn.exitDist-path.totalLength});
    });
    // A lane change is one sideways shift (withLaneShifts, the game's).
    turns.sort((a,b)=>a.entryDist-b.entryDist);
    return typeof withLaneShifts==='function'?withLaneShifts(path,turns):turns;
  }
  function carCorneringCap(path,distance) {
    const radius=turnRadiusAtDistance(path,distance);
    return isFinite(radius)?Math.sqrt(carMotion().lateralAccel*radius):Infinity;
  }
  let compactTangent=null;
  function minimumCompactTangent() {
    if(compactTangent===null){
      const turn=buildTurnSamples({x:0,y:0},{x:1,y:0},{x:0,y:1});
      compactTangent=Math.max(TILE*.45,turn.tangentDist*carMotion().minRadius*Math.max(...turn.samples.map(p=>Math.abs(p.kappa)))*1.01);
    }
    return compactTangent;
  }
  function buildCarTurns(path) {
    const corners=[],turns=[],cd=path.cellDist;
    let pairedIndex=-1;
    path.turningFeasible=true;
    for(let i=1;i<path.segVecs.length;i++) {
      const a=path.segVecs[i-1],b=path.segVecs[i],dot=a.x*b.x+a.y*b.y;
      if(dot<.999999&&dot>-.999999)corners.push(i);
    }
    corners.forEach((index,n)=>{
      if(!path.turningFeasible||index===pairedIndex)return;
      const a=path.segVecs[index-1],b=path.segVecs[index],corner=path.points[index],d=cd[index];
      const next=corners[n+1];
      if(next===index+1&&index!==path.crossingDeparture&&next!==path.crossingArrival&&
        a.x*path.segVecs[next].x+a.y*path.segVecs[next].y<-.999999){
        const turn=carUTurn(path,index,next,n?cd[corners[n-1]]:path.roadStart,
          n+2<corners.length?cd[corners[n+2]]:path.roadEnd);
        if(!turn){path.turningFeasible=false;return;}
        turns.push(turn);pairedIndex=next;return;
      }
      const before=n ? (d-cd[corners[n-1]])*.49 : d;
      const after=n<corners.length-1 ? (cd[corners[n+1]]-d)*.49 : path.totalLength-d;
      const onRoad=d>path.roadStart+1e-6&&d<path.roadEnd-1e-6;
      let available=Math.min(before,after,onRoad?d-path.roadStart:Infinity,onRoad?path.roadEnd-d:Infinity);
      // A rear-axle spline must not start turning the body into a junction
      // while its front is still waiting at that junction's priority line.
      const rotationOffset=path.vehicleLength/2-(path.rearAxleOffset||0);
      for(const movement of path.junctionMovements||[]) if(movement.lineDist<=d&&movement.clearDist>=d)
        available=Math.min(available,d-movement.lineDist+rotationOffset);
      if(available+1e-6<carMotion().minRadius){path.turningFeasible=false;return;}
      const right=a.x*b.y-a.y*b.x>0;
      const fitted=onRoad&&Math.abs(a.x*b.x+a.y*b.y)<1e-6 ? laneTurn(path,index,available,right,{minRadius:carMotion().minRadius}) : null;
      if(fitted){turns.push({...fitted,conflictClaim:carClaimsTurn(path,index)});return;}
      // Private accesses need enough room for the same steering limit as roads.
      const turn=buildTurnSamples(corner,a,b),required=Math.max(TILE*.45,turn.tangentDist*carMotion().minRadius*Math.max(...turn.samples.map(p=>Math.abs(p.kappa)))*1.01);
      if(available+1e-6<required){path.turningFeasible=false;return;}
      const tangent=required,scale=tangent/turn.tangentDist;
      const yieldToRoad=!right&&index===path.crossingArrival;
      turns.push({entryDist:d-tangent,exitDist:d+tangent,kind:right?'right':'left',laneFit:false,
        conflictClaim:yieldToRoad||carClaimsTurn(path,index),yieldToRoad,
        samples:turn.samples.map(s=>({x:corner.x+(s.x-corner.x)*scale,y:corner.y+(s.y-corner.y)*scale,theta:s.theta,kappa:s.kappa/scale}))});
    });
    return turns;
  }
  function carUTurn(path,index,next,previousDist,nextDist) {
    const a=path.segVecs[index-1],b=path.segVecs[index],p=path.points[index],q=path.points[next];
    const radius=Math.hypot(q.x-p.x,q.y-p.y)/2,sign=Math.sign(a.x*b.y-a.y*b.x);
    if(radius+1e-6<carMotion().minRadius)return null;
    const available=Math.min((path.cellDist[index]-previousDist)*.49,(nextDist-path.cellDist[next])*.49);
    for(let lead=Math.min(TILE*1.5,available);lead>=TILE*.25;lead-=TILE*.1){
      const centre={x:(p.x+q.x)/2-a.x*lead,y:(p.y+q.y)/2-a.y*lead},samples=[];
      // One rational cubic Bezier represents an exact semicircle. Arc-length
      // sampling avoids the radius error of two separately fitted 90° turns.
      for(let i=0;i<=192;i++){
        const t=Math.PI*i/192;
        samples.push({x:centre.x-b.x*radius*Math.cos(t)+a.x*radius*Math.sin(t),
          y:centre.y-b.y*radius*Math.cos(t)+a.y*radius*Math.sin(t),
          theta:Math.atan2(a.y,a.x)+sign*t,kappa:sign/radius});
      }
      const start=samples[0],end=samples.at(-1),turn={entryDist:path.cellDist[index]-lead,
        exitDist:path.cellDist[next]+lead,kind:sign>0?'right':'left',laneFit:false,conflictClaim:true,
        splineType:'rational-cubic-bezier',controls:[start,{x:start.x+2*radius*a.x,y:start.y+2*radius*a.y},
          {x:end.x+2*radius*a.x,y:end.y+2*radius*a.y},end],weights:[1,1/3,1/3,1],samples};
      if(carTurnBodyFits(path,turn))return turn;
    }
    return null;
  }
  function tripPath(origin,destination,cells,dimensions) {
    // Controls come from the road route. Private approaches have no bus stops
    // or invented traffic lights. Offset the existing road control distances.
    const road=cells.length>1 ? buildRoutePath(cells) :
      {totalLength:0,giveWays:[],trafficLightStops:[],junctionMovements:[]};
    if(cells.length>1&&typeof buildJunctionMovements==='function'){
      // A destination on the road itself (one point, no drive) has no
      // private exit: the trip ends in the lane, as before driveway exits.
      // An opposite-lane access ends with both lanes; its exit is before the near one.
      const exitIndex=destination.crossesRoad?-3:-2;
      const exit=destination.points.length>-exitIndex-1?destination.points.at(exitIndex):null;
      road.junctionMovements=buildJunctionMovements(cells,road.cellDist,exit?[exit.x/TILE-.5,exit.y/TILE-.5]:null);
    }
    const points=[];
    function append(p) {const q=points[points.length-1];if(!q||Math.hypot(q.x-p.x,q.y-p.y)>1e-6) points.push(p);}
    origin.points.forEach(append);
    const roadStart=points.slice(1).reduce((s,p,i)=>s+Math.hypot(p.x-points[i].x,p.y-points[i].y),0);
    const crossingDeparture=origin.crossesRoad ? points.length-1 : -1;
    cells.slice(1).forEach(t=>append(cellCenter(t[0],t[1])));
    const arrivalIndex=points.length-1;
    destination.points.slice().reverse().forEach(append);
    const crossingArrival=destination.crossesRoad ? arrivalIndex : -1;
    const cellDist=[0],segVecs=[];
    for(let i=1;i<points.length;i++) {
      const dx=points[i].x-points[i-1].x,dy=points[i].y-points[i-1].y,len=Math.hypot(dx,dy);
      cellDist.push(cellDist[i-1]+len);segVecs.push({x:dx/len,y:dy/len});
    }
    const accessCells=new Set();
    for(const access of [origin,destination]){
      for(const p of access.points)accessCells.add(Math.floor(p.x/TILE)+','+Math.floor(p.y/TILE));
      for(let i=1;i<access.points.length;i++){
        const a=access.points[i-1],b=access.points[i],count=Math.ceil(Math.hypot(b.x-a.x,b.y-a.y)/(TILE*.25));
        for(let n=1;n<count;n++)accessCells.add(Math.floor((a.x+(b.x-a.x)*n/count)/TILE)+','+Math.floor((a.y+(b.y-a.y)*n/count)/TILE));
      }
      const b=access.building;
      if(b)for(let y=b.row;y<b.row+(b.h||1);y++)for(let x=b.col;x<b.col+(b.w||1);x++)accessCells.add(x+','+y);
    }
    const path={open:true,...dimensions,motion:carMotion(),accessCells,points,cellDist,segVecs,turns:[],cells,crossingDeparture,crossingArrival,
      accessObstacles:[...(origin.obstacles||[]),...(destination.obstacles||[])],
      totalLength:cellDist[cellDist.length-1],roadStart,roadEnd:roadStart+road.totalLength,
      giveWays:road.giveWays.map(g=>({...g,stopDist:g.stopDist+roadStart})),
      trafficLightStops:road.trafficLightStops.map(g=>({...g,stopDist:g.stopDist+roadStart})),
      junctionMovements:road.junctionMovements.map(g=>({...g,lineDist:g.lineDist+roadStart,junctionEntryDist:g.junctionEntryDist+roadStart,clearDist:g.clearDist+roadStart}))};
    path.turns=buildCarTurns(path);
    if(path.turningFeasible&&!path.turns.every(turn=>carTurnBodyFits(path,turn)))path.turningFeasible=false;
    if(path.turningFeasible&&path.accessObstacles.length){
      for(const [from,to]of [[0,roadStart+path.vehicleLength],[path.roadEnd-path.vehicleLength,path.totalLength]])
        for(let d=Math.max(0,from);d<=Math.min(to,path.totalLength);d+=roadCollisionStep(path))
          if(!accessBodyFits(path,roadVehicleFootprint(path,d))){path.turningFeasible=false;break;}
    }
    return path;
  }
  function accessBodyFits(path,body) {
    return !(path.accessObstacles||[]).some(o=>roadFootprintsOverlap(body,
      {x:o.x+o.w/2,y:o.y+o.h/2,ux:1,uy:0,halfLength:o.w/2,halfWidth:o.h/2}));
  }
  function carTurnBodyFits(path,turn) {
    for(let i=0;i<turn.samples.length*2-1;i++){
      const a=turn.samples[Math.floor(i/2)],b=turn.samples[Math.ceil(i/2)];
      const p=i%2?{x:(a.x+b.x)/2,y:(a.y+b.y)/2,theta:(a.theta+b.theta)/2}:a;
      const ux=Math.cos(p.theta),uy=Math.sin(p.theta),body={x:p.x-ux*(path.rearAxleOffset||0),y:p.y-uy*(path.rearAxleOffset||0),
        ux,uy,halfLength:path.vehicleLength/2,halfWidth:path.vehicleWidth/2};
      if(!accessBodyFits(path,body))return false;
      const dx=Math.abs(ux)*body.halfLength+Math.abs(uy)*body.halfWidth,dy=Math.abs(uy)*body.halfLength+Math.abs(ux)*body.halfWidth;
      for(let y=Math.floor((body.y-dy)/TILE);y<=Math.floor((body.y+dy)/TILE);y++)for(let x=Math.floor((body.x-dx)/TILE);x<=Math.floor((body.x+dx)/TILE);x++)
        if(!ROAD_CELLS.has(x+','+y)&&!path.accessCells.has(x+','+y)&&roadFootprintsOverlap(body,
          {x:(x+.5)*TILE,y:(y+.5)*TILE,ux:1,uy:0,halfLength:TILE/2,halfWidth:TILE/2}))return false;
    }
    return true;
  }
  function chooseCar(originPlace,destPlace,spawnedAt) {
    sync();
    // One draw decides the mode; low draws are cars, so a draw of 0 is always
    // a car (tests rely on that). In the doubled debug stream an arrival is a
    // car with probability 1-share, transit with share/2, and otherwise not a
    // trip: the PT rate is unchanged and cars are exactly twice as frequent.
    const share=transitShare(originPlace,destPlace),u=Math.random();
    if(debugDoubleTraffic&&u>=1-share/2){counts.thinned++;return true;}
    if(u>=1-share){counts.transit++;return false;}
    // A driver the network pushed off the bus counts as an unhappy passenger
    // (maps/passenger-happiness.js; DECISIONS.md 2026-12-20).
    // It is passed the bus share this trip would have at a given trip time.
    if(window.GoodServiceHappiness&&window.GoodServiceHappiness.noteCarTrip)
      window.GoodServiceHappiness.noteCarTrip(originPlace,destPlace,share,carTripShareAt(originPlace,destPlace));
    if(!accessByPlace) buildAccess();
    const origin=pick(accessByPlace[originPlace]||[]);const destination=pick(accessByPlace[destPlace]||[]);
    const car=makeCar(originPlace,destPlace,spawnedAt,origin);
    const dimensions=window.privateCarDimensions ? window.privateCarDimensions(car) :
      {vehicleLength:TILE*.75,vehicleWidth:TILE*.32,rearAxleOffset:0};
    let path=null;
    // A driver never silently becomes a transit rider. A trip with no road
    // route even via kerbs is counted, not kept as a car that never moves.
    const route=origin&&destination ? routeBetween(origin,destination,candidate=>{
      // Not from one drive into a neighbour sharing it: the trip never reaches
      // the road, and leaving and arriving through one lock deadlocked with a
      // car following it out (map 3001).
      if(accessLock(candidate.a.gate)===accessLock(candidate.b.gate))return false;
      const built=tripPath(candidate.a,candidate.b,candidate.cells,dimensions);
      if(!built.turningFeasible)return false;path=built;return true;
    }) : null;
    counts.car++;
    if(!route) {counts.unroutable++;return true;}
    travelerIdCounter++;
    car.origin=canonicalAccess(route.a);car.destination=canonicalAccess(route.b);
    car.path=path;
    car.status="departing";
    cars.push(car);
    return true;
  }
  function appendObstacles(obstacles,records=null) {
    sync();
    for(const c of records||cars) {
      const gp=c.path;if(!gp || !c.released) continue;
      const points=busBodyPoints(gp,c.dist,false);
      obstacles.push({key:"car:"+c.id,routeId:"car:"+c.id,path:gp,dist:c.dist,speed:c.speed,acceleration:c.speed>.01?(c.measuredAcceleration||0):0,laneRestAhead:c.tier==='lane'?c.laneRestAhead:undefined,
        stopped:c.speed<=0.01,giveWayHolding:c.giveWayHolding,redLightBoxHold:c.redLightBoxHold,committedLightStopDist:c.committedLightStopDist,turnHold:!!c.turnHold||!!c.reversing,
        accessHolding:!!c.accessWaiting&&c.speed<=.01&&c.dist>=gp.roadStart&&isFinite(c.accessHoldAt)&&c.dist>=c.accessHoldAt-.05,
        privateApproach:!c.mergeReservation&&c.dist<=departureStopDist(c)+1e-6,
        points,trimmedPoints:points,footprint:roadVehicleFootprint(gp,c.dist)});
      if(c.mergeReservation) obstacles.push(mergeObstacle(c));
      if(c.approachReservation) obstacles.push(mergeObstacle(c,c.approachReservation));
      if(c.turnReservation) obstacles.push(mergeObstacle(c,c.turnReservation));
    }
    gridlockClaim(obstacles);
  }
  function spawnBlocked(path,dist) {
    sync();const body=roadVehicleFootprint(path,dist);
    const claims=[];gridlockClaim(claims);
    return claims.some(o=>reservationOverlaps(o.reservation,body))||cars.some(c=>c.path && c.released &&
      (roadFootprintsOverlap(body,roadVehicleFootprint(c.path,c.dist),ROAD_VEHICLE_GAP)||
       c.mergeReservation&&reservationOverlaps(c.mergeReservation,body,c.dist)||
       c.approachReservation&&reservationOverlaps(c.approachReservation,body,c.dist)||
       c.turnReservation&&reservationOverlaps(c.turnReservation,body,c.dist)));
  }
  function sweptReservation(c,from,clearDist) {
    const gp=c.path,footprints=[];
    let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
    let previous=null;
    const step=Math.max(roadCollisionStep(gp),TILE*.15);
    for(let d=from;d<clearDist+step;d+=step) {
      const pose=roadVehicleFootprint(gp,Math.min(d,clearDist));
      let b=pose;
      if(previous) {
        // Claim the band between poses too: isolated samples leave small holes
        // where two opposed departures can both acquire incompatible merges.
        const angle=Math.atan2(previous.ux*pose.uy-previous.uy*pose.ux,previous.ux*pose.ux+previous.uy*pose.uy);
        const heading=Math.atan2(previous.uy,previous.ux)+angle/2,ux=Math.cos(heading),uy=Math.sin(heading);
        let loU=Infinity,hiU=-Infinity,loV=Infinity,hiV=-Infinity;
        for(const p of [previous,pose])for(const a of [-1,1])for(const z of [-1,1]) {
          const x=p.x+a*p.ux*p.halfLength-z*p.uy*p.halfWidth;
          const y=p.y+a*p.uy*p.halfLength+z*p.ux*p.halfWidth;
          const u=x*ux+y*uy,v=-x*uy+y*ux;
          loU=Math.min(loU,u);hiU=Math.max(hiU,u);loV=Math.min(loV,v);hiV=Math.max(hiV,v);
        }
        const pad=Math.hypot(pose.halfLength,pose.halfWidth)*(1-Math.cos(angle/2))+
          Math.hypot(pose.x-previous.x,pose.y-previous.y)/2*Math.tan(Math.abs(angle)/4)+TILE*.005;
        const u=(loU+hiU)/2,v=(loV+hiV)/2;
        b={x:u*ux-v*uy,y:u*uy+v*ux,ux,uy,halfLength:(hiU-loU)/2+pad,halfWidth:(hiV-loV)/2+pad};
      }
      b.frontDist=Math.min(d,clearDist);footprints.push(b);previous=pose;
      const x=Math.abs(b.ux)*b.halfLength+Math.abs(b.uy)*b.halfWidth;
      const y=Math.abs(b.uy)*b.halfLength+Math.abs(b.ux)*b.halfWidth;
      minX=Math.min(minX,b.x-x);maxX=Math.max(maxX,b.x+x);minY=Math.min(minY,b.y-y);maxY=Math.max(maxY,b.y+y);
      if(d>=clearDist)break;
    }
    return {from,clearDist,footprints,body:{x:(minX+maxX)/2,y:(minY+maxY)/2,ux:1,uy:0,halfLength:(maxX-minX)/2,halfWidth:(maxY-minY)/2}};
  }
  // A car turning left in never yields to a vehicle queued behind it in its
  // own lane (often for the same drive): it cannot pass until this car moves,
  // so yielding to it is a deadlock. That vehicle's path runs into this car
  // heading the same way; crossing traffic reaches it at an angle and counts.
  function followsCar(c,o) {
    if(!o.path||o.key==='car:'+c.id)return false;
    const ahead=distanceAheadTo(o.path,o.dist,pointAtDistance(c.path,c.dist),(roadVehicleWidth(c.path)+roadVehicleWidth(o.path))/2);
    if(!isFinite(ahead))return false;
    const mine=roadVehicleFootprint(c.path,c.dist),theirs=roadVehicleFootprint(o.path,o.dist+ahead);
    return mine.ux*theirs.ux+mine.uy*theirs.uy>.9;
  }
  function turnClearDist(path,turn,offset) {
    if(!turn.yieldToRoad)return turn.exitDist+offset;
    // The spline can finish before the tail has crossed the oncoming lane.
    const roadClear=path.roadEnd+1.5*TILE+path.vehicleLength+ROAD_VEHICLE_GAP;
    return Math.min(path.totalLength,Math.max(turn.exitDist+offset,roadClear));
  }
  function departureClearDist(c) {
    const gp=c.path,offset=gp.vehicleLength/2-(gp.rearAxleOffset||0);
    const turn=gp.turns.find(t=>Math.abs((t.entryDist+t.exitDist)/2-gp.roadStart)<.01);
    return Math.max(gp.roadStart+gp.vehicleLength,(turn?turn.exitDist:gp.roadStart)+offset)+ROAD_VEHICLE_GAP;
  }
  function departureSweep(c) {return sweptReservation(c,0,departureClearDist(c));}
  // Opposed properties still coordinate their exits, without asking road
  // traffic to honour a car's future route from a distant building.
  function privateDepartureConflict(c,intent,other) {
    if(gridlockIgnores(c,'car:'+other.id))return false;
    if(other===c||!other.released||accessLock(other.origin.gate)===accessLock(c.origin.gate)||other.dist>departureClearDist(other))return false;
    const claimed=other.departureSweep||(other.departureSweep=departureSweep(other));
    if(!roadFootprintsOverlap(intent.body,claimed.body,ROAD_VEHICLE_GAP))return false;
    return other.dist<=lastJunctionSweepConflict(intent.footprints,claimed.footprints);
  }
  function privateDepartureClear(c,intent) {return !cars.some(other=>privateDepartureConflict(c,intent,other));}
  // Where a live bus body leaves the road cells: a compact left turn (no room
  // for the wide fit) swings the front over the outer kerb. A car leaving a
  // driveway there would block the bus while waiting for it to pass.
  const busOverhangs=new WeakMap(),busPathIds=new WeakMap();let busPathSerial=0;
  function offRoad(body,gap) {
    const dx=Math.abs(body.ux)*body.halfLength+Math.abs(body.uy)*body.halfWidth+gap;
    const dy=Math.abs(body.uy)*body.halfLength+Math.abs(body.ux)*body.halfWidth+gap;
    for(let y=Math.floor((body.y-dy)/TILE);y<=Math.floor((body.y+dy)/TILE);y++)for(let x=Math.floor((body.x-dx)/TILE);x<=Math.floor((body.x+dx)/TILE);x++)
      if(!ROAD_CELLS.has(x+','+y)&&roadFootprintsOverlap(body,{x:(x+.5)*TILE,y:(y+.5)*TILE,ux:1,uy:0,halfLength:TILE/2,halfWidth:TILE/2},gap))return true;
    return false;
  }
  function busOverhang(gp) {
    if(!busOverhangs.has(gp)){
      const out=[];
      for(const t of gp.turns||[])for(let d=t.entryDist;d<=t.exitDist+VEHICLE_LENGTH;d+=TILE*.1){
        const body=roadVehicleFootprint(gp,gp.open?d:((d%gp.totalLength)+gp.totalLength)%gp.totalLength);
        if(offRoad(body,0))out.push(body);
      }
      busOverhangs.set(gp,out);
    }
    return busOverhangs.get(gp);
  }
  function liveBusPaths() {
    let key='';const paths=[];
    const live=(typeof routes!=='undefined'?routes:[]).concat(typeof RETIRING_ROUTES!=='undefined'?RETIRING_ROUTES:[]);
    for(const r of live){
      const gp=r&&r.route&&r.route.gridPath;if(!gp)continue;
      if(!busPathIds.has(gp))busPathIds.set(gp,++busPathSerial);
      key+=busPathIds.get(gp)+',';paths.push(gp);
    }
    return {key,paths};
  }
  function liveBusOverhangs() {
    const live=liveBusPaths(),list=[];
    for(const gp of live.paths)for(const b of busOverhang(gp))list.push(b);
    return {key:live.key,list};
  }
  // A bus turn can also sweep over the place where a car waits at a traffic
  // light: the compact left turn swings the bus front a pixel into the
  // clearance of a car at the opposite line (1005, 2026-12-07: the bus stopped
  // for the car, the car had a red light and then the bus across its lane,
  // and only gridlock recovery parted them). The car waits just short of the
  // sweep (standBack on its light, read by advanceRoadVehicle), as a
  // departing car does above. Not a sweep: a turn the bus makes out of the
  // car's own lane, and bus bodies heading the car's way (the next lane of
  // the same road); following handles those.
  const busSwings=new WeakMap();
  function busSwing(gp) {
    if(!busSwings.has(gp)){
      const out=[];
      for(const t of gp.turns||[]){
        const lanes=new Set(),poses=[];
        gp.cells.forEach((cell,i)=>{for(const lap of gp.open?[0]:[0,gp.totalLength,-gp.totalLength]){
          const d=gp.cellDist[i]+lap;if(d>=t.entryDist-2*TILE&&d<=t.exitDist+VEHICLE_LENGTH)lanes.add(cell[0]+','+cell[1]);}});
        for(let d=t.entryDist;d<=t.exitDist+VEHICLE_LENGTH;d+=2)
          poses.push(roadVehicleFootprint(gp,gp.open?d:((d%gp.totalLength)+gp.totalLength)%gp.totalLength));
        out.push({lanes,poses});
      }
      busSwings.set(gp,out);
    }
    return busSwings.get(gp);
  }
  function lightStandBack(gp) {
    const lights=gp&&gp.trafficLightStops;
    if(!lights||!lights.length)return;
    const live=liveBusPaths(),STAND_BACK_MAX=VEHICLE_LENGTH;
    if(gp.standBackBuses===live.key)return;
    gp.standBackBuses=live.key;
    for(const t of lights){
      const line=roadVehicleFootprint(gp,t.stopDist);
      const lane=Math.floor((line.x+line.ux*line.halfLength)/TILE)+','+Math.floor((line.y+line.uy*line.halfLength)/TILE);
      const poses=[];
      for(const bus of live.paths)for(const turn of busSwing(bus)){
        if(turn.lanes.has(lane))continue;
        for(const p of turn.poses)if(p.ux*line.ux+p.uy*line.uy<=.9&&Math.abs(p.x-line.x)+Math.abs(p.y-line.y)<=STAND_BACK_MAX+2*VEHICLE_LENGTH)poses.push(p);
      }
      const swept=d=>{const body=roadVehicleFootprint(gp,d);return poses.some(p=>roadFootprintsOverlap(body,p,ROAD_VEHICLE_GAP));};
      let back=0;
      if(poses.length&&swept(t.stopDist)){
        back=1;while(back<=STAND_BACK_MAX&&swept(t.stopDist-back))back++;
        // No clear place within a bus length: the line stays where it is.
        back=back>STAND_BACK_MAX?0:back+ROAD_VEHICLE_GAP;
      }
      t.standBack=back;
    }
  }
  function departureStopDist(c) {
    const gp=c.path;
    if(!(gp.roadStart>0))return -Infinity;
    const overhang=liveBusOverhangs();
    if(c.departureLinePath===gp&&c.departureLineBuses===overhang.key)return c.departureLine;
    let stop=0;
    for(let d=0;d<=departureClearDist(c);d+=roadCollisionStep(gp)) {
      const body=roadVehicleFootprint(gp,d),dx=Math.abs(body.ux)*body.halfLength+Math.abs(body.uy)*body.halfWidth+ROAD_VEHICLE_GAP;
      const dy=Math.abs(body.uy)*body.halfLength+Math.abs(body.ux)*body.halfWidth+ROAD_VEHICLE_GAP;
      let touches=false;
      for(let y=Math.floor((body.y-dy)/TILE);y<=Math.floor((body.y+dy)/TILE);y++)for(let x=Math.floor((body.x-dx)/TILE);x<=Math.floor((body.x+dx)/TILE);x++)
        if(ROAD_CELLS.has(x+','+y)&&roadFootprintsOverlap(body,{x:(x+.5)*TILE,y:(y+.5)*TILE,ux:1,uy:0,halfLength:TILE/2,halfWidth:TILE/2},ROAD_VEHICLE_GAP))touches=true;
      if(touches||overhang.list.some(b=>roadFootprintsOverlap(body,b,ROAD_VEHICLE_GAP)))break;
      stop=d;
    }
    c.departureLinePath=gp;c.departureLineBuses=overhang.key;c.departureLine=Math.max(0,stop-ROAD_VEHICLE_GAP);
    return c.departureLine;
  }
  // A busy building's departures leave one behind another, like a car park
  // exit: a departing car may follow the previous one into the drive once
  // that one is pulling out (it holds its departure sweep) and clear of the
  // gate, unless an arrival is approaching the gate. Never behind a car still
  // waiting at the merge line: its turn out could then swing into the
  // follower. Followers stop at the merge line until their own departure
  // sweep is clear. Arrivals get the gate only when every departure has merged.
  function canFollowOut(c,owner) {
    const last=cars.find(x=>x.id===owner.last);
    // Only out of the same gate: a car leaving a neighbouring building whose
    // drive shares cells with this one must wait for its own departure sweep.
    if(!last||gateId(last.origin.gate)!==gateId(c.origin.gate)||!last.released||!(last.mergeReservation||last.approachReservation||last.followedOut)) return false;
    // A car at the gate sits wholly inside the drive (its body is clamped to
    // the path start), so compare the bodies themselves, with room to spare.
    if(roadFootprintsOverlap(roadVehicleFootprint(c.path,0),roadVehicleFootprint(last.path,last.dist),2*ROAD_VEHICLE_GAP)) return false;
    // Where a bus front swings over the drive, come out only to merge in one go.
    const start=roadVehicleFootprint(c.path,0);
    if(liveBusOverhangs().list.some(b=>roadFootprintsOverlap(start,b,ROAD_VEHICLE_GAP))) return false;
    return !cars.some(x=>x.released&&x.destination&&accessLock(x.destination.gate)===accessLock(c.origin.gate)&&
      x.dist>=x.path.roadStart&&x.path.roadEnd-x.dist<=LOOKAHEAD_DISTANCE);
  }
  function mergeObstacle(c,reservation=c.mergeReservation) {
    const pullingOut=reservation===c.mergeReservation,privateApproach=reservation===c.approachReservation;
    const remaining=reservation.footprints.filter(p=>p.frontDist>=c.dist-1e-6);
    reservation={...reservation,fullFootprints:reservation.footprints,footprints:remaining.length?remaining:[roadVehicleFootprint(c.path,c.dist)]};
    return {key:"car:"+c.id,routeId:"car:"+c.id,path:c.path,dist:c.dist,speed:0,stopped:true,
      points:[],trimmedPoints:[],footprint:reservation.body,reservation,pullingOut,
      privateApproach};
  }
  function reservationOverlaps(reservation,body,from=-Infinity) {
    return roadFootprintsOverlap(body,reservation.body,ROAD_VEHICLE_GAP)&&
      reservation.footprints.some(p=>(p.frontDist===undefined||p.frontDist>=from)&&roadFootprintsOverlap(body,p,ROAD_VEHICLE_GAP));
  }
  function canReserveDeparture(c,reservation,obstacles) {
    for(const o of obstacles) {
      if(o.key==="car:"+c.id||!o.path)continue;
      const body=o.footprint||roadVehicleFootprint(o.path,o.dist);
      let braking=stoppingDistance(o.speed,roadVehicleServiceDecel(o.path))+Math.max(0,o.speed)*.1;
      // Being blocked can only shorten this forecast, so test the distance
      // with the unblocked one before asking the costly blocked question.
      let reach=braking;
      for(const m of o.path.junctionMovements||[])
        if(o.dist>movementEntryDistance(o.path,m)&&o.dist<=movementClearDistance(o.path,m))
          reach=Math.max(reach,movementClearDistance(o.path,m)-o.dist);
      if(Math.hypot(body.x-reservation.body.x,body.y-reservation.body.y)>
        Math.hypot(body.halfLength,body.halfWidth)+Math.hypot(reservation.body.halfLength,reservation.body.halfWidth)+reach+TILE)continue;
      // A vehicle inside a junction is committed to the rest of its way
      // through it (turning vehicles no longer reserve that sweep ahead).
      // A stopped queue/arrival cannot finish its future junction movement
      // until its blocker clears. Its current body and reservations still
      // count, but forecasting it through an occupied driveway deadlocks
      // the departure it is explicitly waiting for.
      // A stopped one goes on only as far as the vehicle ahead of it lets it:
      // forecasting it through that vehicle deadlocked a departure on 3005
      // (2026-12-13; its leader was an arrival waiting for this very drive).
      let committed=0;
      for(const m of gridlockIgnores(c,o.key)||stationaryPriorityBlocked(o,obstacles)?[]:o.path.junctionMovements||[])
        if(o.dist>movementEntryDistance(o.path,m)&&o.dist<=movementClearDistance(o.path,m))
          committed=Math.max(committed,movementClearDistance(o.path,m)-o.dist);
      if(committed>0&&o.speed<=.01)
        committed=Math.min(committed,Math.max(0,blockingDistanceAhead(o.path,o.dist,obstacles,o.key,o.routeId,o.serviceStopNid)-o.dist));
      braking=Math.max(braking,committed);
      if(Math.hypot(body.x-reservation.body.x,body.y-reservation.body.y)>
        Math.hypot(body.halfLength,body.halfWidth)+Math.hypot(reservation.body.halfLength,reservation.body.halfWidth)+braking+TILE)continue;
      if(roadFootprintsOverlap(reservation.body,body,ROAD_VEHICLE_GAP)&&
        reservation.footprints.some(p=>roadObstacleOverlaps(p,o,ROAD_VEHICLE_GAP)))return false;
      for(let d=roadCollisionStep(o.path);d<=braking;d+=roadCollisionStep(o.path))
        if(reservationOverlaps(reservation,roadVehicleFootprint(o.path,roadPathDistance(o.path,o.dist+d))))return false;
    }
    return true;
  }
  function canReserveMerge(c,reservation,obstacles,minimumSeconds=0) {
    if(!canReserveDeparture(c,reservation,obstacles))return false;
    // Compare each approaching path with the part of our manoeuvre it actually
    // crosses, just as junction yielding does. A long reservation is not a
    // reason to wait after our body has cleared this particular traffic stream.
    const reaction=roadDriverReactionSeconds(c);
    let cache=mergeConflictCache.get(reservation);
    if(!cache){cache=new WeakMap();mergeConflictCache.set(reservation,cache);}
    for(const o of obstacles) {
      if(o.key==='car:'+c.id||!o.path||o.reservation||o.privateApproach)continue;
      if(o.path.open&&(o.dist<o.path.roadStart||o.dist>o.path.roadEnd))continue;
      if(gridlockIgnores(c,o.key)||stationaryPriorityBlocked(o,obstacles))continue;
      if(!cache.has(o.path)) {
        const from=o.path.open&&isFinite(o.path.roadStart)?o.path.roadStart:0;
        const to=o.path.open&&isFinite(o.path.roadEnd)?Math.min(o.path.totalLength,o.path.roadEnd+roadVehicleLength(o.path)):o.path.totalLength;
        const ranges=[],margin=TILE*.025;
        for(const body of junctionBodySweep(o.path,from,to))if(reservationOverlaps(reservation,body)){
          const last=ranges.at(-1),start=Math.max(from,body.frontDist-margin),end=Math.min(to,body.frontDist+margin);
          const clearDist=lastJunctionSweepConflict([body],reservation.footprints);
          if(last&&start<=last.end+1e-6){last.end=end;last.clearDist=Math.max(last.clearDist,clearDist);}
          else ranges.push({start,end,clearDist});
        }
        cache.set(o.path,ranges);
      }
      const cur=roadPathDistance(o.path,o.dist);
      for(const range of cache.get(o.path)) {
        const d=cur>=range.start&&cur<=range.end?0:o.path.open?(cur<range.start?range.start-cur:Infinity):mod(range.start-cur,o.path.totalLength);
        const seconds=Math.max(minimumSeconds,junctionClearSeconds(c.path,c,range.clearDist)+
          (range.clearDist>c.dist?reaction:0)+.5);
        // Assess observed movement, not hypothetical acceleration through a queue.
        // Stopped bodies and stopping envelopes were checked above.
        const arrival=observedTrafficArrivalSeconds(d,o.speed,o.acceleration||0,(o.path.motion||{}).maxSpeed||MAX_SPEED);
        if(!isFinite(seconds)||arrival<=seconds)return false;
      }
    }
    return true;
  }
  function mergeClear(c,obstacles) {
    const gp=c.path;
    // Reserve the approach and the first car-length of lane before entering.
    const clearance=ROAD_VEHICLE_GAP;
    for(let d=gp.roadStart;d<=gp.roadStart+roadVehicleLength(gp)+clearance;d+=roadCollisionStep(gp)) {
      const p=pointAtDistance(gp,d),body=roadVehicleFootprint(gp,d);
      for(const o of obstacles) {
        if(o.key==="car:"+c.id) continue;
        if(o.path && roadFootprintsOverlap(body,o.footprint||roadVehicleFootprint(o.path,o.dist),clearance)) return false;
        const radius=o.path ? (roadVehicleWidth(gp)+roadVehicleWidth(o.path))/2+clearance : SAFETY_RADIUS;
        if(!o.path && o.points.some(q=>Math.hypot(p.x-q.x,p.y-q.y)<radius)) return false;
        if(o.path && distanceAheadTo(o.path,o.dist,p,radius)<=stoppingDistance(o.speed,roadVehicleServiceDecel(o.path))+clearance) return false;
      }
    }
    return true;
  }
  // Where an arriving car stops on the road while its entrance is taken.
  function accessStopDist(c) {return Math.max(c.path.roadStart,c.path.roadEnd-TILE*.5-ROAD_VEHICLE_GAP);}
  function occupiedAccessStopDist(c,owner) {
    if(!owner.departing)return accessStopDist(c);
    const ids=owner.ids.join(',');
    if(c.accessStopOwner===owner&&c.accessStopIds===ids)return c.occupiedAccessStop;
    const claims=owner.ids.map(id=>cars.find(other=>other.id===id)).filter(Boolean)
      .map(other=>other.departureSweep||(other.departureSweep=departureSweep(other)));
    let stop=accessStopDist(c);
    while(stop>c.path.roadStart&&claims.some(claim=>reservationOverlaps(claim,roadVehicleFootprint(c.path,stop))))
      stop=Math.max(c.path.roadStart,stop-roadCollisionStep(c.path));
    c.accessStopOwner=owner;c.accessStopIds=ids;c.occupiedAccessStop=stop;
    return stop;
  }
  function reserveAccess() {
    for(const c of cars) {
      if(c.mergeReservation&&c.dist>c.mergeReservation.clearDist)c.mergeReservation=null;
      if(c.turnReservation&&c.dist>c.turnReservation.clearDist)c.turnReservation=null;
    }
    const merged=car=>!car||!car.path||(!car.mergeReservation&&car.dist-car.path.vehicleLength>car.path.roadStart+ROAD_VEHICLE_GAP);
    for(const [building,owner] of accessOwners) {
      if(owner.departing) {
        owner.ids=owner.ids.filter(id=>!merged(cars.find(c=>c.id===id)));
        if(!owner.ids.length) accessOwners.delete(building); else owner.id=owner.ids[0];
      } else {
        owner.ids=owner.ids.filter(id=>cars.some(c=>c.id===id));
        if(!owner.ids.length) accessOwners.delete(building); else owner.id=owner.ids[0];
      }
    }
    // An arrival keeps its entrance only once committed: it can no longer
    // stop before it. Until then the entrance goes to the approaching car
    // nearest its entrance stop, so a car already waiting there is never
    // held for one that is itself stuck (behind it, or in its way).
    for(const [gate,owner] of accessOwners) {
      if(owner.departing) continue;
      owner.ids=owner.ids.filter(id=>{const car=cars.find(c=>c.id===id);
        return accessStopDist(car)-car.dist<=stoppingDistance(car.speed,carMotion().decel)+1e-6;});
      if(!owner.ids.length) accessOwners.delete(gate); else owner.id=owner.ids[0];
    }
    // Approaching arrivals reserve a free entrance before a new car emerges.
    const incoming=cars.filter(c=>c.path && c.released && c.dist>=c.path.roadStart &&
      c.path.roadEnd-c.dist<=LOOKAHEAD_DISTANCE).sort((a,b)=>(accessStopDist(a)-a.dist)-(accessStopDist(b)-b.dist)||a.id-b.id);
    // Arrivals may follow one another in from the same road cell: they move
    // the same way along the shared drive, so they cannot meet head-on, and
    // one car at a time on a long shared drive kept the others standing in
    // the lane, a bus behind them, for minutes (DECISIONS.md 2026-12-01).
    // A departure still waits until every one of them is in.
    for(const c of incoming){
      const lock=accessLock(c.destination.gate),owner=accessOwners.get(lock),entry=arrivalEntry(c);
      if(!owner) accessOwners.set(lock,{id:c.id,departing:false,ids:[c.id],entry});
      else if(!owner.departing&&owner.entry===entry&&!owner.ids.includes(c.id)) owner.ids.push(c.id);
    }
  }
  function arrivalEntry(c) {const a=c.destination;return String(a.road)+'|'+(a.points&&a.points[0]?a.points[0].x+','+a.points[0].y:'');}
  // Whether this car may use its arrival entrance under the lock's owner.
  function ownsArrival(owner,c) {return owner.id===c.id||!owner.departing&&owner.ids.includes(c.id);}
  // Traffic's own clock: the sum of update() steps, so equal to game time in
  // play and also correct when tests step the traffic directly.
  const DEPARTURE_REACTION_MS=250;let trafficTimeMs=0;
  // Separate driver randomness from demand generation; trials clone these primitives.
  function driverRandom(c) {
    c.driverSeed=(Math.imul(c.driverSeed||1,1664525)+1013904223)>>>0;
    return c.driverSeed/4294967296;
  }
  function driverReady(c,dt,canMove) {
    // Time a standing car spent without a full step (see update()). It only
    // counts once the driver had already seen the way clear at a step: until
    // then the driver has not noticed, so the countdown starts when a step sees it.
    const credit=c.driverCredit||0;c.driverCredit=0;
    if(c.driverSeed===undefined||c.driverReady)return true;
    if(!canMove)return false;
    if(c.driverWait===null||c.driverWait===undefined)c.driverWait=.35+driverRandom(c)*.9;
    if(c.driverNoticed)c.driverWait-=credit;
    // A driver who saw the way clear at a 250 ms check (see update()) noticed
    // it on average half a check late; the reaction is that much shorter, so
    // the average move-off delay (0.8 s) is unchanged.
    else {c.driverNoticed=true;if(c.lateCheck)c.driverWait-=STANDING_STEP_MS/2000;}
    c.driverWait=Math.max(0,c.driverWait-dt);
    return c.driverReady=c.driverWait<=1e-6;
  }
  function stepCar(c,dt,obstacles,mergeObstacles) {
      if(c.driverSeed!==undefined){
        if(c.speed>.01){c.driverRest=0;c.driverReady=true;c.driverWait=null;c.driverNoticed=false;}
        else {c.driverRest=(c.driverRest||0)+dt;if(c.driverRest>=.5){
          c.driverReady=false;
          // Choose once on stopping; count down only after lawful space opens.
          // The driveway gap forecast can then include this driver's actual delay.
          if(c.driverWait===null||c.driverWait===undefined)c.driverWait=.35+driverRandom(c)*.9;
        }}
      }
      const control=gridlockControl('car:'+c.id);
      if(control&&control.reverse){stepReverse(c,control.reverse,dt,obstacles);return;}
      if(control&&control.hold){c.speed=0;c.accelRate=0;return;}
      if(control)mergeObstacles=mergeObstacles.filter(o=>!o.reservation||!control.ignore.has(String(o.key)));
      const gp=c.path;if(!gp) return;
      const mergeLine=departureStopDist(c);
      if(!c.released) {
        const owner=accessOwners.get(accessLock(c.origin.gate));
        const approach=c.departureApproach||(c.departureApproach=sweptReservation(c,0,Math.max(0,mergeLine)));
        if(owner&&owner.departing&&canFollowOut(c,owner)) {
          owner.ids.push(c.id);owner.last=c.id;c.followedOut=true;c.released=true;
        } else if(owner&&owner.id!==c.id) {c.accessWaiting=true;return;}
        else {
          // A driver waiting to pull out notices a gap after a short reaction
          // time instead of re-checking the whole exit sweep every frame,
          // which dominated gridlocks. Traffic time, so frame rate does not
          // change it; braking and moving traffic are unaffected.
          const now=trafficTimeMs;
          if(c.nextDepartureCheck>now){c.accessWaiting=true;return;}
          const intent=c.departureSweep||(c.departureSweep=departureSweep(c)),reservation=mergeLine>0?approach:intent;
          if(!privateDepartureClear(c,intent)||!(mergeLine>0?canReserveDeparture(c,reservation,mergeObstacles):canReserveMerge(c,reservation,mergeObstacles))){c.accessWaiting=true;c.nextDepartureCheck=now+DEPARTURE_REACTION_MS;return;}
          if(mergeLine>0)c.approachReservation=reservation;else c.mergeReservation=reservation;
          accessOwners.set(accessLock(c.origin.gate),{id:c.id,departing:true,ids:[c.id],last:c.id});
          mergeObstacles.push(mergeObstacle(c,reservation));
          c.released=true;
        }
      }
      const arrivalOwner=accessOwners.get(accessLock(c.destination.gate));
      const arrivalBlocked=arrivalOwner && !ownsArrival(arrivalOwner,c);
      const accessStopAt=arrivalBlocked ? occupiedAccessStopDist(c,arrivalOwner) : Infinity;
      c.accessHoldAt=accessStopAt;
      c.accessWaiting=!!arrivalBlocked;
      const dynamics=carMotion(),brake=(distance,speed)=>brakingSpeedLimit(distance,speed,dynamics.decel);
      let target=dynamics.maxSpeed;
      if(c.dist<gp.roadStart+gp.vehicleLength)target=Math.min(target,dynamics.accessSpeed);
      target=Math.min(target,brake(gp.roadEnd-c.dist-c.speed*dt,dynamics.accessSpeed));
      for(let d=0;d<=CORNERING_LOOKAHEAD;d+=CORNERING_SAMPLE_STEP) {
        const cap=carCorneringCap(gp,c.dist-gp.vehicleLength/2+(gp.rearAxleOffset||0)+d);
        target=Math.min(target,brake(d,cap));
      }
      target=Math.min(target,brake(gp.totalLength-c.dist,0));
      target=Math.min(target,brake(Math.max(0,accessStopAt-c.dist),0));
      // Claim the lane only near the kerb, after yielding to road traffic.
      if(!c.mergeReservation&&c.dist<=mergeLine+1e-6&&c.dist>=mergeLine-TILE*.25) {
        const sweep=c.mergeSweep||(c.mergeSweep=sweptReservation(c,mergeLine,departureClearDist(c)));
        if(canReserveMerge(c,sweep,mergeObstacles)){c.mergeReservation=sweep;c.approachReservation=null;mergeObstacles.push(mergeObstacle(c));}
        else if(c.origin.crossesRoad&&c.origin.nearAccess&&c.speed<=.01)turnRightIfLanesStopped(c,sweep,mergeObstacles);
      }
      const hold=c.dist<=mergeLine && !c.mergeReservation;
      if(hold) target=Math.min(target,brake(mergeLine-c.dist,0));
      const offset=gp.vehicleLength/2-(gp.rearAxleOffset||0);
      const nextTurn=!c.turnReservation&&(c.mergeReservation||c.dist>mergeLine)&&gp.turns.find(t=>t.conflictClaim&&t.exitDist+offset>c.dist+1e-6&&t.entryDist+offset-c.dist<=LOOKAHEAD_DISTANCE);
      const turnEntry=nextTurn?nextTurn.entryDist+offset:Infinity;
      const turnEnd=nextTurn&&turnClearDist(gp,nextTurn,offset);
      const turnSweep=nextTurn&&(c.dist>turnEntry+1e-6?sweptReservation(c,c.dist,turnEnd):
        nextTurn.sweep||(nextTurn.sweep=sweptReservation(c,turnEntry,turnEnd)));
      const turnClear=!turnSweep||(nextTurn.yieldToRoad
        ? canReserveMerge(c,turnSweep,mergeObstacles.filter(o=>!followsCar(c,o)))
        : canReserveDeparture(c,turnSweep,mergeObstacles));
      c.turnHold=!turnClear;
      // Time held by standing traffic: held by moving traffic or a reservation
      // alone, it starts again (review of #435).
      if(!turnClear&&nextTurn.yieldToRoad&&c.destination.crossesRoad&&c.destination.nearAccess&&c.speed<=.01){
        c.leftInStanding=heldByStanding(c,turnSweep,mergeObstacles.filter(o=>!followsCar(c,o)))?(c.leftInStanding||0)+dt:0;
        if(c.leftInStanding>=LEFT_IN_PATIENCE_SECONDS&&turnInFromNearSide(c))return;
      } else c.leftInStanding=0;
      if(!turnClear)target=Math.min(target,brake(Math.max(0,turnEntry-ROAD_VEHICLE_GAP-c.dist),0));
      const oldDist=c.dist;
      lightStandBack(gp);
      let next=advanceRoadVehicle(c,gp,dt,obstacles,"car:"+c.id,"car:"+c.id,null,target);
      if(!turnClear)next=Math.min(next,Math.max(c.dist,turnEntry-ROAD_VEHICLE_GAP));
      else if(turnSweep&&next>turnEntry+1e-6) {
        c.turnReservation=turnSweep;mergeObstacles.push(mergeObstacle(c,turnSweep));
      }
      c.dist=Math.max(c.dist,Math.min(gp.totalLength,accessStopAt,hold?Math.min(next,mergeLine):next));
      if(isFinite(accessStopAt) && c.dist>=accessStopAt-.05) {c.speed=0;c.accelRate=0;}
      if(hold && c.dist>=mergeLine-0.05) {c.dist=mergeLine;c.speed=0;c.accelRate=0;}
      if(oldDist<=mergeLine && c.dist>mergeLine) mergeObstacles.push({key:"car:"+c.id,
        path:gp,dist:gp.roadStart,speed:c.speed,points:busBodyPoints(gp,gp.roadStart+gp.vehicleLength,false),
        footprint:roadVehicleFootprint(gp,gp.roadStart+gp.vehicleLength)});
      c.status=c.dist<gp.roadStart ? "departing" : c.dist<=gp.roadEnd ? "driving" : "arriving";
      if(c.dist>=gp.totalLength-0.05) {c.status="arrived";counts.arrived++;if(c.element){if(window.destroyPrivateCarBody)window.destroyPrivateCarBody(c.element,c);c.element.remove();}}
  }
  // A standing car takes a full step (collision lookahead, junction rules,
  // reservations) only every STANDING_STEP_MS, or as soon as its driver's
  // move-off delay runs out. In between it stays put and only its rest time
  // and reaction credit advance. Other vehicles still see it every frame.
  // Only rested drivers (standing 0.5 s, see driverReady): a short stop has
  // no reaction delay to absorb the late check. Cars waiting for a gap or a
  // turn, and gridlock recovery's cars, always step.
  const STANDING_STEP_MS=250;
  function waitingForGap(c) {
    const p=c.path;
    if(c.turnHold||c.accessWaiting||c.dist<p.roadStart)return true;
    // At the front of a junction approach (it stops up to SAFETY_RADIUS short
    // of the line; the car queued behind it is a car length further back) or
    // inside the box.
    for(const m of p.junctionMovements||[])
      if(c.dist>=m.lineDist-SAFETY_RADIUS-TILE*.4&&c.dist<=movementClearDistance(p,m))return true;
    return false;
  }
  // A bus whose rear axle is still in a turn swings its rear overhang out
  // over the rest of that turn. Cars see that swing as the bus's claim, as
  // they see a turning car's turnReservation, so a car following it into the
  // same exit stops clear of the overhang instead of just behind the bus's
  // current rear, where the bus would then have to stop for it. Only the
  // overhang behind the rear axle is claimed: ahead of it the bus yields to
  // traffic as usual. A car the bus will meet in that turn is exempt: the
  // bus is waiting for it, so it must stay free to drive on.
  // A stopped bus claims nothing: it may stand there for a whole dwell, and
  // a car can cross its future swing and leave before it moves. Cars only:
  // buses never see it, and it is space, not a junction movement.
  const busClaimPaths=new WeakMap();
  function busTurnClaims(obstacles) {
    const out=[];let cars=null;
    for(const o of obstacles){
      if(!o.path||o.reservation||!o.state||!(o.speed>.01)||String(o.key).startsWith('car:')||!(o.path.turns||[]).length)continue;
      const gp=o.path,off=gp.vehicleWidth?roadVehicleLength(gp)/2-(gp.rearAxleOffset||0):ROTATION_OFFSET;
      const into=t=>gp.open?o.dist-(t.entryDist+off):mod(o.dist-(t.entryDist+off),gp.totalLength);
      const t=gp.turns.find(t=>into(t)>1e-6&&into(t)<t.exitDist-t.entryDist);
      if(!t)continue;
      const end=o.dist+t.exitDist-t.entryDist-into(t),overhang=(roadVehicleLength(gp)-off)/2,footprints=[],exempt=new Set();
      cars=cars||obstacles.filter(c=>!c.reservation&&c.path&&String(c.key).startsWith('car:')).map(c=>({key:String(c.key),body:c.footprint||roadVehicleFootprint(c.path,c.dist)}));
      let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
      // The poses first, then each car against them only when it is within
      // reach of all of them together: roadFootprintsOverlap's own exact
      // early reject, taken over the poses' bounding box (same set; 16501
      // profile, 2026-12-23: these pair tests were most of 4% of a step).
      const poses=[];
      for(let d=o.dist,step=roadCollisionStep(gp);d<end+step;d+=step){const at=Math.min(d,end);poses.push(roadVehicleFootprint(gp,at));poses[poses.length-1].at=at;}
      let px0=Infinity,px1=-Infinity,py0=Infinity,py1=-Infinity,pr=0;
      for(const q of poses){px0=Math.min(px0,q.x);px1=Math.max(px1,q.x);py0=Math.min(py0,q.y);py1=Math.max(py1,q.y);pr=Math.max(pr,q.halfLength+q.halfWidth);}
      for(const c of cars){
        const r=(pr+c.body.halfLength+c.body.halfWidth+ROAD_VEHICLE_GAP)*(1+1e-9);
        if(c.body.x<px0-r||c.body.x>px1+r||c.body.y<py0-r||c.body.y>py1+r)continue;
        for(const q of poses)if(roadFootprintsOverlap(q,c.body,ROAD_VEHICLE_GAP)){exempt.add(c.key);break;}
      }
      for(const pose of poses){
        // The body behind the rear axle: the pose's centre shifted back.
        const shift=pose.halfLength-overhang,b={x:pose.x-pose.ux*shift,y:pose.y-pose.uy*shift,ux:pose.ux,uy:pose.uy,
          halfLength:overhang,halfWidth:pose.halfWidth,frontDist:pose.at};
        footprints.push(b);
        const x=Math.abs(b.ux)*b.halfLength+Math.abs(b.uy)*b.halfWidth,y=Math.abs(b.uy)*b.halfLength+Math.abs(b.ux)*b.halfWidth;
        minX=Math.min(minX,b.x-x);maxX=Math.max(maxX,b.x+x);minY=Math.min(minY,b.y-y);maxY=Math.max(maxY,b.y+y);
      }
      const body={x:(minX+maxX)/2,y:(minY+maxY)/2,ux:1,uy:0,halfLength:(maxX-minX)/2,halfWidth:(maxY-minY)/2};
      if(!busClaimPaths.has(gp))busClaimPaths.set(gp,Object.create(gp,{junctionMovements:{value:[]}}));
      out.push({key:o.key,routeId:o.routeId,path:busClaimPaths.get(gp),dist:o.dist,speed:0,stopped:true,busTurn:true,exempt,
        points:[],trimmedPoints:[],footprint:body,reservation:{from:o.dist,clearDist:end,footprints,body}});
    }
    return out;
  }
  // What one car sees: every obstacle but the bus claims it is exempt from.
  function carView(key,list) {
    return list.some(o=>o.busTurn&&o.exempt.has(key))?list.filter(o=>!(o.busTurn&&o.exempt.has(key))):list;
  }
  // stepCar adds its new claims to the merge list for the cars after it.
  function stepCarSeen(c,dt,obstacles,merge) {
    const key='car:'+c.id,own=carView(key,merge),before=own.length;
    stepCar(c,dt,carView(key,obstacles),own);
    if(own!==merge)merge.push(...own.slice(before));
  }
  // One step of every car, in one go (update) or in slices across display
  // frames (updateBegin, then updateSome until it returns true, then
  // updateFinish; DECISIONS.md 2026-12-13 "Fixed 20 Hz step"). The slices run
  // exactly the same statements in the same order, so a sliced step ends in
  // the same state as update(); nothing may change the traffic in between
  // (the game finishes a sliced step before any edit, flushSimulationStep).
  // ---- The lane model (two-tier traffic, docs/FREE_PLAY.md "Cars at 256
  // tiles"). A car in it sees only the vehicle ahead of it in its lane (the
  // same tile and direction along its path), the traffic lights, and a
  // junction someone is crossing from another side (first come, first
  // served): no footprints, no sweeps, no pair tests. Off unless switched on
  // (setLaneModel): 'all' puts every car in it (step 2 of that plan).
  // 'tiers' keeps full physics for the cars on tiles the buses mark
  // (busMarkedTiles), and for TIER_HOLD_MS after they leave them.
  // 'auto' (the default): the two tiers on a free-play map at least
  // TIERS_FROM_TILES across, full physics everywhere else (owner, 2026-12-18;
  // docs/FREE_PLAY.md, two-tier traffic). setLaneModel('off') forces full physics.
  // Off by default from 2026-12-19 until the junction rules of 2026-12-21
  // (DECISIONS.md): since then 16501 stays under 5 min on seeds 1-10 in
  // both modes (docs/FREE_PLAY.md, "the stall chains").
  let laneMode='auto';const TIERS_FROM_TILES=100;
  function laneModeNow(){
    if(laneMode!=='auto')return laneMode;
    const t=typeof CITY_TILES!=='undefined'?CITY_TILES:null,big=!!t&&Math.max(t.maxCol-t.minCol+1,t.maxRow-t.minRow+1)>=TIERS_FROM_TILES;
    return big&&typeof isFreePlay==='function'&&isFreePlay()?'tiers':'off';
  }
  // zone (diagnostics): {ahead, approach} in tiles, the size of the full-physics zone.
  // boxSlack (diagnostics): tiles at the end of a junction box a lane car may
  // still stand in when it enters (0: it must clear the whole box).
  function setLaneModel(mode,zone){laneMode=mode==='all'||mode==='tiers'||mode==='auto'?mode:'off';
    if(zone&&zone.ahead>0)TIER_AHEAD_TILES=zone.ahead;if(zone&&zone.approach>=0)TIER_APPROACH=zone.approach;
    if(zone&&zone.boxSlack>=0)LANE_BOX_SLACK=zone.boxSlack*TILE;}
  let LANE_BOX_SLACK=0;
  // Seven tiles round a junction: a bus gives way to cars up to its look-ahead
  // (6.2 tiles) away, and with three a car it waited for still drove by the
  // lane model, which held the car for the bus (16501, 2026-12-19).
  // In tiles, not px: this file loads before the game defines TILE, and a
  // TILE here threw on load in the browser, so there were no cars at all
  // there from 2026-12-17 to 2026-12-23 (the headless harness defines TILE
  // first; diagnostics/free_play_realtime.cjs found it).
  let TIER_AHEAD_TILES=10,TIER_APPROACH=7;const TIER_HOLD_MS=3000;
  // The tiles where a car can matter to a bus soon: each bus's path ahead,
  // and the tiles round every junction it enters on that stretch.
  function busMarkedTiles(obstacles){
    const set=new Set();
    for(const o of obstacles){
      if(!o||o.reservation||o.busTurn||!o.path||!o.path.points||!isFinite(o.dist)||String(o.key).startsWith('car:'))continue;
      const gp=o.path,L=gp.totalLength,start=laneDist(gp,o.dist);
      for(let s=0;s<=TIER_AHEAD_TILES*TILE;s+=TILE*.25){
        const q=!gp.open?(start+s)%L:Math.min(start+s,L),p=pointAtDistance(gp,q);
        set.add(Math.floor(p.x/TILE)+','+Math.floor(p.y/TILE));
      }
      for(const m of gp.junctionMovements||[]){
        // From TIER_AHEAD_TILES before its line until the bus has cleared the
        // movement: a bus half way through a long turn no longer marked the
        // junction, and a car from the side drove into its sweep (16501, 2026-12-19).
        let ahead=m.lineDist-start;if(!gp.open&&ahead<-L/2)ahead+=L;else if(!gp.open&&ahead>L/2)ahead-=L;
        if(ahead>TIER_AHEAD_TILES*TILE||-ahead>movementClearDistance(gp,m)-m.lineDist+TILE)continue;
        const p=pointAtDistance(gp,Math.min(m.junctionEntryDist,L)),cx=Math.floor(p.x/TILE),cy=Math.floor(p.y/TILE);
        for(let dx=-TIER_APPROACH;dx<=TIER_APPROACH;dx++)for(let dy=-TIER_APPROACH;dy<=TIER_APPROACH;dy++)set.add((cx+dx)+','+(cy+dy));
      }
    }
    return set;
  }
  function committedToJunction(c,d){
    const reach=stoppingDistance(Math.max(0,c.speed),carMotion().decel)+(TILE/2);
    for(const mv of c.path.junctionMovements||[]){
      if(d>movementClearDistance(c.path,mv))continue;
      // In the box, or moving and unable to stop short of the line; a car
      // standing at the line is not committed.
      if(d>mv.lineDist||c.speed>.01&&mv.lineDist-d<=reach)return true;
    }
    return false;
  }
  // Whether a car takes a full step now. A car leaving full physics drops the
  // reservations it held, so it never keeps claiming a turn it no longer weighs.
  function fullTier(c,job){
    if(job.laneMode==='all')return false;
    if(gridlockControl('car:'+c.id))return true;
    const d=Math.max(0,Math.min(c.dist,c.path.totalLength)),p=pointAtDistance(c.path,d);
    if(job.marked.has(Math.floor(p.x/TILE)+','+Math.floor(p.y/TILE)))c.fullUntil=trafficTimeMs+TIER_HOLD_MS;
    let full=trafficTimeMs<(c.fullUntil||0);
    // Not while it is closer to another body than full physics allows: a car
    // passing in front of one waiting to cross comes that close, harmless in
    // the lane model, and full physics then held both for good (16501,
    // 2026-12-19). It is handed over once clear.
    if(full&&c.tier==='lane'&&job.lanes&&laneBodyNear(c.path,d,'car:'+c.id,job.lanes))full=false;
    // Nor back while committed to a junction: in its box, or nearer its line
    // than it can stop. The lane model drops the reservations that let it go
    // and, seeing the junction taken, stopped it dead at the line (13 of the
    // 17 dead stops in the 2 s after a handback; 16501, 2026-12-22,
    // diagnostics/tier_handover_check.cjs).
    if(!full&&c.tier==='full'&&committedToJunction(c,d))full=true;
    if(!full&&c.tier!=='lane'){c.turnReservation=null;c.approachReservation=null;if(c.released)c.mergeReservation=null;}
    const tier=full?'full':'lane';if(c.tier!==tier)c.tierSince=trafficTimeMs;
    c.tier=tier;
    return full;
  }
  // A path's lane every half tile of its length, worked out once: the tile
  // and the direction of travel (the heading rounded to the eight compass
  // points). Two vehicles share a lane where these agree.
  // LANE_STEP, half a tile, is written TILE/2 where used: TILE is not defined
  // yet when this file loads (see TIER_AHEAD_TILES).
  const laneKeys=new WeakMap();
  // The gap full physics leaves between cars standing in a queue (16501,
  // median 5.0 map units, 2026-12-17; its own minimum is ROAD_VEHICLE_GAP).
  const LANE_STAND_GAP=5;
  function laneKeyAt(gp,d){
    let keys=laneKeys.get(gp);
    if(!keys){
      keys=[];
      for(let s=(TILE/2)/2;s<gp.totalLength+(TILE/2);s+=(TILE/2)){
        const q=Math.min(s,gp.totalLength),p=pointAtDistance(gp,q),h=headingVectorAtDistance(gp,q);
        keys.push(Math.floor(p.x/TILE)+','+Math.floor(p.y/TILE)+':'+Math.round(h.x)+','+Math.round(h.y));
      }
      laneKeys.set(gp,keys);
    }
    return keys[Math.max(0,Math.min(keys.length-1,Math.floor(d/(TILE/2))))];
  }
  function laneDist(gp,dist){return !gp.open?((dist%gp.totalLength)+gp.totalLength)%gp.totalLength:Math.max(0,Math.min(dist,gp.totalLength));}
  // Per step: every vehicle by lane, and who is inside which junction from which side.
  function buildLanes(obstacles){
    const lanes=new Map(),junctions=new Map(),approaching=new Map(),buses=[],bodies=new Map();
    for(const o of obstacles){
      if(!o||o.reservation||o.busTurn||!o.path||!o.path.points||!isFinite(o.dist))continue;
      const gp=o.path,d=laneDist(gp,o.dist),k=laneKeyAt(gp,d),p=pointAtDistance(gp,d);
      // Every body by tile: a lane car never drives into one (laneStep).
      const f=o.footprint||roadVehicleFootprint(gp,d),tk=Math.floor(f.x/TILE)+','+Math.floor(f.y/TILE);
      let at=bodies.get(tk);if(!at)bodies.set(tk,at=[]);at.push({key:String(o.key),body:f,obs:o});
      // Buses are few: a lane car checks each one's body against its own path
      // ahead, whatever lane it is in (a turning bus has another lane key).
      if(!String(o.key).startsWith('car:')){const f=o.footprint||roadVehicleFootprint(gp,d);buses.push({key:String(o.key),x:f.x,y:f.y,halfLength:f.halfLength,halfWidth:f.halfWidth,body:f,speed:o.speed||0,accel:o.acceleration||0});}
      let list=lanes.get(k);if(!list)lanes.set(k,list=[]);
      list.push({key:String(o.key),x:p.x,y:p.y,length:roadVehicleLength(gp),speed:o.speed||0,accel:o.acceleration||0,restAhead:o.laneRestAhead});
      for(const m of gp.junctionMovements||[]){
        // Inside once past the box's entry, as full physics counts it
        // (occupied()), and until two tiles on: a movement's clearance runs on
        // past the box, where a bus at a stop crosses no one's path (full
        // physics weighs only the actual conflict window).
        const end=laneBoxEnd(gp,m);
        if(d>movementEntryDistance(gp,m)+1e-6&&d<=end)enterJunction(junctions,m,String(o.key),o.speed||0,end-d);
        else if(d<=m.lineDist&&m.lineDist-d<=LOOKAHEAD_DISTANCE){
          let list=approaching.get(m.junctionId);if(!list)approaching.set(m.junctionId,list=[]);
          list.push({key:String(o.key),m,eta:(m.lineDist-d)/Math.max(o.speed||0,1)});
        }
      }
    }
    return {lanes,junctions,approaching,buses,bodies};
  }
  function laneBoxEnd(gp,m){return Math.min(movementClearDistance(gp,m),movementEntryDistance(gp,m)+2*TILE);}
  function enterJunction(junctions,m,key,speed,rest){
    let list=junctions.get(m.junctionId);if(!list)junctions.set(m.junctionId,list=[]);
    if(!list.some(e=>e.key===key))list.push({key,m,speed:speed||0,rest:rest===undefined?Infinity:rest});
  }
  // As full physics weighs a vehicle already in the junction: only when one
  // of the two movements gives way to the other, or both turn left from
  // opposite sides (acceptedJunctionOccupancyStop, junctionPriorityStop).
  function laneConflict(a,b){return movementYieldsTo(a,b)||movementYieldsTo(b,a)||opposingLeftConflict(a,b);}
  // A gap a give-way driver accepts: no priority vehicle due at the junction sooner.
  const LANE_GAP_SECONDS=3;
  // Cornering caps along a path, every CORNERING_SAMPLE_STEP, worked out once.
  const laneCaps=new WeakMap();
  function cornerCap(gp,d){
    let caps=laneCaps.get(gp);if(!caps)laneCaps.set(gp,caps=new Map());
    const k=Math.round(d/CORNERING_SAMPLE_STEP);let v=caps.get(k);
    if(v===undefined)caps.set(k,v=carCorneringCap(gp,k*CORNERING_SAMPLE_STEP));
    return v;
  }
  function laneStep(c,dt,world){
    const gp=c.path;if(!gp)return;
    const key='car:'+c.id,m=carMotion(),brake=(distance,speed)=>brakingSpeedLimit(distance,speed,m.decel),len=gp.vehicleLength;
    let d=c.dist,stopAt=gp.totalLength,why='end';
    // What holds a lane car (for diagnostics): the reason of the nearest stop.
    const hold=(at,reason)=>{if(at<stopAt){stopAt=at;why=reason;}};
    // Where to wait for a junction: at its line, or, for a hold that comes
    // too late to stop there even braking at the emergency rate, where that
    // braking ends, though never into the box. Clamped to the line, a car
    // stopped dead from up to 70 px/s (16501, 2026-12-22: 34 such stops an
    // hour; diagnostics/tier_handover_check.cjs).
    // commit (a taken junction or a gap, not the box): a car that cannot stop
    // even before the box's entry goes on, as on amber, and the look-ahead's
    // body checks keep it out of whoever is crossing. Clamped at the entry,
    // it stopped dead from 20 to 40 px/s (16501, 2026-12-23: 8 an hour).
    const reach=d+stoppingDistance(c.speed,m.emergencyDecel)+c.speed*dt;
    const junctionHold=(mv,commit)=>{
      const at=Math.max(d,mv.lineDist-SAFETY_RADIUS),entry=Math.max(at,movementEntryDistance(gp,mv));
      if(reach<=at)return at;
      return commit&&reach>entry&&c.speed>.01?Infinity:Math.min(reach,entry);
    };
    // Into the road only when its lane there is clear.
    if(!c.released){
      // Nor while another body is on it in the drive: a car can appear at a
      // gate where another still stands, and the two drove off as one
      // (16501, 2026-12-19). Full physics lets one car out at a time.
      // Nor while another car has its gate, coming in or going out: the gate
      // is one car's at a time, as in full physics, and a car pulling out met
      // one turning in head-on in the drive (16501, 2026-12-19).
      const lock=accessLock(c.origin.gate),owner=accessOwners.get(lock);
      const busy=(world.lanes.get(laneKeyAt(gp,Math.max(gp.roadStart,0)+(TILE/2)/2))||[]).some(e=>e.key!==key)||laneBodyNear(gp,d,key,world)||!!owner&&owner.id!==c.id;
      if(busy){hold(Math.max(d,gp.roadStart-len),'driveway');c.accessWaiting=true;}
      else {c.released=true;c.accessWaiting=false;accessOwners.set(lock,{id:c.id,departing:true,ids:[c.id],last:c.id});}
    }
    // Into its own gate only when it has it (ownsArrival), as full physics.
    else {
      const owner=accessOwners.get(accessLock(c.destination.gate));
      if(owner&&!ownsArrival(owner,c))hold(Math.max(d,occupiedAccessStopDist(c,owner)),'access');
    }
    let target=m.maxSpeed;
    if(d<gp.roadStart+len)target=Math.min(target,m.accessSpeed);
    target=Math.min(target,brake(gp.roadEnd-d-c.speed*dt,m.accessSpeed));
    for(let s=0;s<=CORNERING_LOOKAHEAD;s+=CORNERING_SAMPLE_STEP)target=Math.min(target,brake(s,cornerCap(gp,d-len/2+(gp.rearAxleOffset||0)+s)));
    // The vehicle ahead in the lane: along our path, the nearest one in the
    // lane we will be in, measured along our heading there.
    let leaderRear=Infinity,leaderSpeed=0,leaderAccel=0,leaderRest,leaderBus=false,lastKey=null;const half=roadVehicleWidth(gp)/2;c.laneLeaderKey=null;
    for(let s=0;s<=LOOKAHEAD_DISTANCE&&d+s<=gp.totalLength;s+=(TILE/2)){
      const k=laneKeyAt(gp,d+s),fresh=k!==lastKey;lastKey=k;
      const list=fresh?world.lanes.get(k):null;if(!list&&!world.buses.length)continue;
      const q=d+s,p=pointAtDistance(gp,q),h=headingVectorAtDistance(gp,q);
      // A bus whose body lies across our path here.
      for(const b of world.buses){
        const dx=b.x-p.x,dy=b.y-p.y,along=dx*h.x+dy*h.y,side=Math.abs(-dx*h.y+dy*h.x);
        if(side>b.halfLength+half||Math.abs(along)>b.halfLength+(TILE/2))continue;
        // Only a bus ahead of us: one close behind is no leader (it waits for
        // us, and holding for it held both for good; 16501, 2026-12-19).
        if(s+along<=0)continue;
        // Its actual body against ours there: a bus standing at a kerbside
        // stop beside our lane is passed, as in full physics.
        if(!roadFootprintsOverlap(roadVehicleFootprint(gp,Math.min(q+(TILE/2)/2,gp.totalLength)),b.body,ROAD_VEHICLE_GAP)&&
           !roadFootprintsOverlap(roadVehicleFootprint(gp,q),b.body,ROAD_VEHICLE_GAP))continue;
        // Its rear behind our front: beside us, not ahead (as for cars above).
        if(q+along-b.halfLength<d)continue;
        const rear=q+along-b.halfLength;
        if(rear<leaderRear){leaderRear=rear;leaderSpeed=b.speed;leaderAccel=b.accel;leaderRest=undefined;leaderBus=true;c.laneLeaderKey=b.key;}
      }
      if(!list)continue;
      for(const e of list){
        if(e.key===key)continue;
        const along=s+(e.x-p.x)*h.x+(e.y-p.y)*h.y;
        if(along<=0)continue;
        const rear=d+along-e.length;
        // Its rear behind our front: beside us (two lanes one way share a
        // key) or overlapping, not ahead. No leader; the body check keeps
        // us apart (16501, 2026-12-19: a car waited for a bus beside it).
        if(rear<d)continue;
        if(rear<leaderRear){leaderRear=rear;leaderSpeed=e.speed;leaderAccel=e.accel;leaderRest=e.restAhead;leaderBus=false;c.laneLeaderKey=e.key;}
      }
      if(isFinite(leaderRear))break;
    }
    // Able to stop short of where the vehicle ahead is now, as full physics
    // follows (advanceRoadVehicle brakes to a halt at blockingDistanceAhead).
    // Matching its speed instead packed lane cars nose to tail at speed, and a
    // bus waiting for a gap in that traffic waited 7.9 minutes (16501 seed 3,
    // 2026-12-19).
    // One that appears too near to stop the gap behind (pulling in ahead):
    // stop where emergency braking ends, short of its rear.
    if(isFinite(leaderRear)){const at=Math.max(d,leaderRear-LANE_STAND_GAP);hold(reach<=at?at:Math.max(d,Math.min(reach,leaderRear-.5)),'leader');target=Math.min(target,brake(Math.max(0,leaderRear-LANE_STAND_GAP-d),0));}
    // Lights, as full physics' dilemma-zone rule: green goes; on amber a car
    // within its service stopping distance (and a quarter tile) commits
    // through that line, and keeps the commitment through the red until it
    // has crossed (committedLightStopDist, shared with full physics).
    if(c.committedLightStopDist!=null&&d>c.committedLightStopDist+1e-6)c.committedLightStopDist=null;
    if(gp.trafficLightStops&&gp.trafficLightStops.length){
      const state=trafficLightState(simClockMinutes());
      for(const t of gp.trafficLightStops){
        if(t.stopDist<d-1e-6||t.stopDist-d>LOOKAHEAD_DISTANCE)continue;
        if(c.committedLightStopDist!=null&&Math.abs(c.committedLightStopDist-t.stopDist)<1e-6)continue;
        const ours=state.phase===t.phase;
        if(ours&&state.color==='green')continue;
        if(ours&&state.color==='amber'&&t.stopDist-d<stoppingDistance(c.speed,m.decel)+TILE*.25){c.committedLightStopDist=t.stopDist;continue;}
        hold(t.stopDist,'light');
      }
    }
    // A junction someone is crossing on a movement that conflicts with ours
    // (laneConflict; at lights also one still clearing the box from another
    // phase, as full physics' clearingSignal, which counts cars only): wait at the line. Lights alone
    // left a car turning left into oncoming traffic, and cross traffic into a
    // car caught in the box at red (16501, 2026-12-19).
    for(const mv of gp.junctionMovements||[]){
      if(d>mv.lineDist||mv.lineDist-d>LOOKAHEAD_DISTANCE)continue;
      const by=(world.junctions.get(mv.junctionId)||[]).find(e=>e.key!==key&&(laneConflict(e.m,mv)||mv.phase!=null&&e.m.phase!=null&&e.m.phase!==mv.phase&&e.key.startsWith('car:'))),taken=!!by;
      if(by)c.laneHoldBy=by;
      const due=!taken&&mv.lineDist-d<=SAFETY_RADIUS+TILE&&(world.approaching.get(mv.junctionId)||[]).some(e=>e.key!==key&&e.eta<LANE_GAP_SECONDS&&movementYieldsTo(mv,e.m));
      if(taken||due)hold(junctionHold(mv,true),taken?'junction':'gap');
    }
    // Keep the box clear (as keepBoxClearStop): do not enter a junction
    // unless the vehicle ahead leaves room for us beyond it.
    if(isFinite(leaderRear))for(const mv of gp.junctionMovements||[]){
      if(d>mv.lineDist||mv.lineDist-d>LOOKAHEAD_DISTANCE||leaderRear<=mv.lineDist)continue;
      // The box, not the movement's whole clearance (laneBoxEnd): a car may
      // stand in the queue beyond a junction while we cross it. Where the
      // vehicle ahead would stand if it braked now, so that a queue stopping
      // as we cross does not leave us in the box.
      // A leader speeding up (a queue moving off at green) is moving away;
      // one standing or slowing is taken where it would come to rest.
      // Where the vehicle ahead comes to rest: standing, where it is; a lane
      // car, the stop it is braking for; a bus braking (for a stop just past
      // the junction), as if to a halt. Anything else (a queue moving off at
      // green, a car slowing for a corner) is moving away, as
      // keepBoxClearStop counts only standing vehicles.
      const rest=leaderSpeed<=.01?leaderRear:leaderRest!==undefined?leaderRear+leaderRest:leaderBus&&leaderAccel<0?leaderRear+stoppingDistance(leaderSpeed,m.decel):Infinity;
      if(rest<laneBoxEnd(gp,mv)-LANE_BOX_SLACK+len+LANE_STAND_GAP)hold(junctionHold(mv),'box');
    }
    // A give-way line is approached at a crawl, as in full physics.
    for(const gw of gp.giveWays||[])if(gw.stopDist>=d-1e-6&&gw.stopDist-d<=LOOKAHEAD_DISTANCE)target=Math.min(target,brake(gw.stopDist-d,m.giveWayCrawl));
    // A body the car would reach within its stopping distance: brake for it
    // now, rather than halt dead on the step that would touch it (the body
    // check below; 16501, 2026-12-22: 22 to 32 such stops an hour). A moving
    // body counts where it will be when we get there (laneBodyHit's probe).
    if(c.speed>.01&&!c.laneEscape){
      const ahead=Math.min(stopAt,d+stoppingDistance(c.speed,m.decel)+c.speed*dt+(TILE/2));
      // A step short of it, or, too late for that even at the emergency
      // rate, where that braking ends, though not past it.
      const reach=d+stoppingDistance(c.speed,m.emergencyDecel)+c.speed*dt;
      for(let q=d+(TILE/2);q<=ahead;q+=(TILE/2))if(laneBodyHit(gp,d,q,key,world,c,Math.max(dt,(q-d)/Math.max(c.speed,TILE*.5)))){const at=Math.max(d,q-(TILE/2));hold(reach<=at?at:Math.min(reach,q),'body ahead');break;}
    }
    target=Math.min(target,brake(Math.max(0,stopAt-d),0));
    c.laneHold=stopAt-d<=(TILE/2)?why:null;
    // Where this car will come to rest, if it is braking for a stop: what a
    // follower keeping the box clear needs to know (laneStep's box rule).
    c.laneRestAhead=stopAt<gp.totalLength&&stopAt-d<=stoppingDistance(c.speed,m.decel)+(TILE/2)?stopAt-d:Infinity;
    // A driver who has stood still sets off after a reaction time.
    if(c.speed<=.01&&target>.01){
      if(c.laneWait===undefined)c.laneWait=.35+driverRandom(c)*.9;
      if(c.laneWait>0){c.laneWait-=dt;c.accelRate=0;return finishLaneStep(c,gp);}
    }
    if(c.speed>.01)c.laneWait=undefined;
    const old=c.speed;
    c.speed=c.speed<target?Math.min(target,c.speed+m.accel*dt):Math.max(target,c.speed-m.emergencyDecel*dt);
    c.accelRate=(c.speed-old)/dt;c.measuredAcceleration=c.accelRate;
    let next=d+(old+c.speed)*.5*dt;
    if(next>=stopAt-.05){next=Math.max(d,stopAt);if(stopAt-d<.05||next<=d){c.speed=0;c.accelRate=0;}}
    // Never into another body: a lane car sees only its own lane, and two
    // cars merging from different lanes could end up in one place, then hold
    // each other for good once full physics took them (16501, 2026-12-18).
    // One it is already within the gap of holds it only from touching it.
    const hit=next>d?laneBodyHit(gp,d,next,key,world,c):null;
    if(hit!==c.laneBodyBy)c.laneBodySince=trafficTimeMs;c.laneBodyBy=hit;
    if(hit){next=d;c.speed=0;c.accelRate=0;c.laneHold='body';}
    else if(next>d){
      // Cars stepped later in this step see where it now is.
      const f=roadVehicleFootprint(gp,Math.min(next,gp.totalLength)),tk=Math.floor(f.x/TILE)+','+Math.floor(f.y/TILE);
      let at=world.bodies.get(tk);if(!at)world.bodies.set(tk,at=[]);at.push({key,body:f});
    }
    // Crossing a line takes the junction for the cars stepped after us.
    for(const mv of gp.junctionMovements||[]){const entry=movementEntryDistance(gp,mv);if(d<=entry+1e-6&&next>entry+1e-6)enterJunction(world.junctions,mv,key,c.speed,laneBoxEnd(gp,mv)-next);}
    c.dist=Math.max(d,Math.min(gp.totalLength,next));
    finishLaneStep(c,gp);
  }
  // Two lane cars that have each waited this long for the other's body (a
  // tangle inside a junction, two in 90 minutes on 16501 seed 3): the lower
  // key drives through the other, which keeps it from a handover until clear.
  const LANE_STANDOFF_MS=4000;
  // probe: only whether a step to next would be held, changing nothing; its
  // value is the time (s) until we get there, and a moving body is taken
  // where it will be then, along its heading. Taken where it is, every car
  // crossing ahead held us, and stopped more cars dead than before
  // (16501, 2026-12-22).
  function laneBodyHit(gp,d,next,key,world,c,probe){
    const mine=roadVehicleFootprint(gp,Math.min(next,gp.totalLength)),now=roadVehicleFootprint(gp,Math.min(d,gp.totalLength));
    // The escape lasts while the two are still within the gap.
    let escaping=false;const done=r=>{if(c&&!escaping&&!probe)c.laneEscape=null;return r;};
    const tx=Math.floor(mine.x/TILE),ty=Math.floor(mine.y/TILE);
    for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++){
      for(const e of world.bodies.get((tx+dx)+','+(ty+dy))||[]){
        // With full physics' own clearance: closer than that, the two hold
        // each other once full physics takes them (16501, 2026-12-19).
        let body=e.body;
        if(probe){const v=e.obs?(e.obs.speed||0):0;if(Math.abs(v)>TILE*.25)body={...body,x:body.x+body.ux*v*probe,y:body.y+body.uy*v*probe};}
        if(e.key===key||!roadFootprintsOverlap(mine,body,ROAD_VEHICLE_GAP))continue;
        if(c&&c.laneEscape===e.key){escaping=true;continue;}
        if(c&&c.laneBodyBy===e.key&&key<e.key&&trafficTimeMs-c.laneBodySince>=LANE_STANDOFF_MS){
          const other=cars.find(x=>'car:'+x.id===e.key);
          if(other&&other.tier==='lane'&&other.laneBodyBy===key&&trafficTimeMs-other.laneBodySince>=LANE_STANDOFF_MS){if(!probe)c.laneEscape=e.key;escaping=true;continue;}
        }
        // The same with a body on full physics that full physics holds for us,
        // whatever the keys: each across the other's way at 62,94, a bus
        // behind them for 7 minutes (16501 seed 1, 2026-12-22).
        if(c&&c.laneBodyBy===e.key&&trafficTimeMs-c.laneBodySince>=LANE_STANDOFF_MS&&fullHeldBy(e,key,gp,d,c,now)){if(!probe)c.laneEscape=e.key;escaping=true;continue;}
        // One already within the gap holds us only from touching it: we can
        // drive out, never further in (a car crept into a bus; 16501, 2026-12-19).
        // So does one behind us, and of two whose paths cross (each ahead of
        // the other) the one with the higher key: two cars each waiting for
        // the other's body stood for good (16501, 2026-12-19).
        // Nor for a vehicle on full physics (a bus, or a car the tiers hold
        // there) that full physics holds for us (blockingDistanceAhead): it
        // waits for us, whatever the keys, and each waited for the other for
        // 7 minutes with a bus behind them (16501 seed 1, 2026-12-22, twice).
        const b=body,ahead=(b.x-now.x)*now.ux+(b.y-now.y)*now.uy>0,mutual=ahead&&(now.x-b.x)*b.ux+(now.y-b.y)*b.uy>0;
        const yields=ahead&&(!mutual||key>e.key)&&!(c&&fullHeldBy(e,key,gp,d,c,now));
        if(yields&&!roadFootprintsOverlap(now,body,ROAD_VEHICLE_GAP))return done(e.key);
        if(roadFootprintsOverlap(mine,body,0)&&!roadFootprintsOverlap(now,body,0))return done(e.key);
      }
    }
    return done(null);
  }
  function fullHeldBy(e,key,gp,d,c,now){
    const o=e.obs;
    if(!o||!o.path||(e.key.startsWith('car:')&&(cars.find(x=>'car:'+x.id===e.key)||{}).tier!=='full'))return false;
    const me={key,routeId:key,path:gp,dist:d,speed:c.speed,footprint:now};
    const stopNid=o.state&&!o.state.dwelling?(o.state.dwellStopNid||null):null;
    const at=blockingDistanceAhead(o.path,o.dist,[o,me],o.key,o.routeId||o.key,stopNid);
    return isFinite(at)&&at-o.dist<TILE*.5;
  }
  function laneBodyNear(gp,d,key,world){
    const mine=roadVehicleFootprint(gp,Math.min(Math.max(d,0),gp.totalLength)),tx=Math.floor(mine.x/TILE),ty=Math.floor(mine.y/TILE);
    for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++)
      for(const e of world.bodies.get((tx+dx)+','+(ty+dy))||[])if(e.key!==key&&roadFootprintsOverlap(mine,e.body,ROAD_VEHICLE_GAP))return true;
    return false;
  }
  function finishLaneStep(c,gp){
    c.status=c.dist<gp.roadStart?"departing":c.dist<=gp.roadEnd?"driving":"arriving";
    if(c.dist>=gp.totalLength-0.05){c.status="arrived";counts.arrived++;if(c.element){if(window.destroyPrivateCarBody)window.destroyPrivateCarBody(c.element,c);c.element.remove();}}
  }
  function update(dt,obstacles) {
    const job=updateBegin(dt,obstacles);
    try{updateSome(job,Infinity);}
    finally{updateFinish(job);}
  }
  function updateBegin(dt,obstacles) {
    const claims=busTurnClaims(obstacles);obstacles.push(...claims);
    const job={dt,obstacles,list:null,index:0,mergeObstacles:null,done:false};
    try{
      trafficTimeMs+=Math.max(0,dt)*1000;
      reserveAccess();
      updateGridlock(dt,obstacles);
      job.mergeObstacles=obstacles.slice();
      job.list=cars;
      job.laneMode=laneModeNow();
      if(job.laneMode!=='off')job.lanes=buildLanes(obstacles);
      if(job.laneMode==='tiers')job.marked=busMarkedTiles(obstacles);
    }catch(e){updateFinish(job,true);throw e;}
    return job;
  }
  // Steps up to n more cars of the job; true once every car has stepped.
  function updateSome(job,n) {
    const dt=job.dt,obstacles=job.obstacles,mergeObstacles=job.mergeObstacles,list=job.list;
    try{
    for(;job.index<list.length&&n>0;n--) {
      const c=list[job.index++];
      if(c.fade!==undefined){fadeStep(c,dt);continue;}
      if(job.lanes&&!fullTier(c,job)){laneStep(c,dt,job.lanes);continue;}
      if(c.released&&c.speed<=.01&&!(c.accelRate>0)&&c.driverRest>=.5&&c.nextStandingStep>trafficTimeMs&&!gridlockControl('car:'+c.id)){
        if(c.driverSeed!==undefined){c.driverRest=(c.driverRest||0)+dt;if(c.driverRest>=.5)c.driverReady=false;}
        c.driverCredit=(c.driverCredit||0)+dt;
        continue;
      }
      c.lateCheck=c.nextStandingStep>0;
      stepCarSeen(c,dt,obstacles,mergeObstacles);c.driverCredit=0;
      // Not while pulling away: the first frames of a ramp are below the speed threshold.
      if(c.released&&c.speed<=.01&&!(c.accelRate>0)&&c.driverRest>=.5&&c.status!=="arrived"&&!gridlockControl('car:'+c.id)&&!waitingForGap(c)){
        // Once the driver has seen the way clear, step again when its reaction ends.
        const counting=!c.driverReady&&c.driverNoticed&&c.driverWait!==null&&c.driverWait!==undefined;
        c.nextStandingStep=trafficTimeMs+(counting?Math.min(STANDING_STEP_MS,c.driverWait*1000):STANDING_STEP_MS);
      } else c.nextStandingStep=0;
    }
    }catch(e){updateFinish(job,true);throw e;}
    return job.index>=list.length;
  }
  // aborted: an exception mid-step (update() used to drop the claims and
  // skip the watchdog then too).
  function updateFinish(job,aborted) {
    if(job.done)return;job.done=true;
    try{if(!aborted){standstillWatchdog(job.dt);cars=cars.filter(c=>c.status!=="arrived");}}
    finally{const obstacles=job.obstacles;for(let i=obstacles.length-1;i>=0;i--)if(obstacles[i].busTurn)obstacles.splice(i,1);}
  }
  // How many cars a step will visit (a slicing estimate only).
  function stepSize(){return cars.length;}
  // Each finished step's positions, drawn between steps (the game's
  // recordSimulationViews). Visual only: nothing in the traffic reads it.
  function recordView() {
    for(const c of cars){
      if(!c.path)continue;
      const v=c.viewTrack;
      if(!v||v.path!==c.path)c.viewTrack={path:c.path,d0:c.dist,d1:c.dist};
      else {v.d0=v.d1;v.d1=c.dist;}
    }
  }
  // Watchdog, the backstop behind gridlock recovery: whatever holds it, a car
  // that has not moved for STANDSTILL_SECONDS fades out (one every
  // WATCHDOG_GAP_SECONDS, longest-standing first, so the head of a stuck
  // queue goes and the queue behind it moves on). Position, not speed, is
  // what counts: a car backing slowly under recovery is moving.
  // Recovery turns a car off another way first (standReroute).
  const STANDSTILL_SECONDS=100,WATCHDOG_GAP_SECONDS=10,STANDSTILL_REROUTE_SECONDS=60;
  function standstillWatchdog(dt) {
    let oldest=null;
    for(const c of cars){
      if(!c.released||c.status==='arrived'||c.fade!==undefined)continue;
      if(c.stillDist===undefined||c.stillPath!==c.path||Math.abs(c.dist-c.stillDist)>TILE*.05){c.stillDist=c.dist;c.stillPath=c.path;c.stillFor=0;c.standRerouted=false;}
      else c.stillFor+=dt;
      if(c.stillFor>=STANDSTILL_SECONDS&&(!oldest||c.stillFor>oldest.stillFor))oldest=c;
    }
    const now=trafficTimeMs/1000;
    if(oldest&&now>=recovery.nextWatchdog){oldest.fade=0;recovery.stats.watchdog++;recovery.nextWatchdog=now+WATCHDOG_GAP_SECONDS;}
  }
  // Recovery uses the same car step, bus controls and pathfinder as ordinary
  // traffic. It never runs a red or moves a bus stop. The one body it may
  // remove is a car still on its own driveway with no way back: it fades out
  // where it appeared, as if it had not left (see updateGridlock).
  const FADE_SECONDS=1.5;
  function fadeStep(c,dt) {
    c.speed=0;c.accelRate=0;c.fade+=dt;
    if(c.fade<FADE_SECONDS)return;
    c.status="arrived";
    if(c.element){if(window.destroyPrivateCarBody)window.destroyPrivateCarBody(c.element,c);c.element.remove();}
  }
  function freshRecovery() {
    return {time:0,nextScan:0,nextWatchdog:0,lease:null,observed:new Map(),cooldown:new Map(),rerouted:new Map(),
      stats:{cycles:0,forward:0,reroutes:0,reverse:0,faded:0,watchdog:0,rejected:0,aborted:0,standReroutes:0}};
  }
  function gridlockControl(key) {
    const l=recovery.lease;
    if(!l||recovery.time>=l.expires||!l.members.has(String(key)))return null;
    if(l.kind==='reverse'){const step=l.steps.find(s=>s.key===String(key));return step?{reverse:step}:l.phase==='backing'?{hold:true}:null;}
    return String(key)===l.key?{ignore:l.members,end:l.end,speed:carMotion().accessSpeed}:{hold:true};
  }
  function gridlockIgnores(c,key) {
    const control=gridlockControl('car:'+c.id);
    return !!control&&!control.hold&&!!control.ignore&&control.ignore.has(String(key));
  }
  function gridlockActors(obstacles) {
    const list=cars.filter(c=>c.path&&c.released&&c.status!=='arrived'&&c.fade===undefined).map(c=>({key:'car:'+c.id,state:c,car:true,path:c.path}));
    for(const o of obstacles)if(o.state&&!o.reservation&&!o.dwelling&&!String(o.key).startsWith('car:'))
      list.push({key:String(o.key),state:o.state,path:o.path,routeId:o.routeId,source:o,
        stop:o.path.stopList&&o.path.stopList.length?nextStopAhead(o.path,o.dist):null});
    return list;
  }
  function gridlockRoadStep(actor,obstacles,dt=.25) {
    const p=actor.car?actor.state.path:actor.path,s={...actor.state,driverReady:true};
    let target=p.motion?p.motion.maxSpeed:MAX_SPEED;
    const offset=p.motion?p.vehicleLength/2-(p.rearAxleOffset||0):ROTATION_OFFSET;
    for(let d=0;d<=CORNERING_LOOKAHEAD;d+=CORNERING_SAMPLE_STEP)
      target=Math.min(target,brakingSpeedLimit(d,p.motion?carCorneringCap(p,s.dist-offset+d):corneringSpeedCap(turnRadiusAtDistance(p,s.dist-offset+d)),roadVehicleServiceDecel(p)));
    if(actor.stop)target=Math.min(target,brakingSpeedLimit(actor.stop.frontDist-s.dist,0));
    if(actor.car)lightStandBack(p);
    let next=advanceRoadVehicle(s,p,dt,actor.car?carView(actor.key,obstacles):obstacles,actor.key,actor.routeId||actor.key,actor.stop&&actor.stop.nid,target);
    if(actor.stop)next=Math.min(next,actor.stop.frontDist);
    return {state:s,dist:next};
  }
  function gridlockGraph(actors,obstacles) {
    const graph=new Map(),groups=new Map(),heldGroups=new Map();
    for(const o of obstacles){const k=String(o.key);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(o);}
    // A standing body that is itself held is no claim on a sweep (as in canReserveDeparture).
    const held=k=>{if(!heldGroups.has(k))heldGroups.set(k,groups.get(k).map(o=>stationaryPriorityBlocked(o,obstacles)?{...o,accessHolding:true}:o));return heldGroups.get(k);};
    for(const a of actors){
      const edges=new Set();graph.set(a.key,edges);
      if(a.state.status==='arrived'||a.state.speed>TILE*.02||gridlockRoadStep(a,[]).dist<=a.state.dist+.001)continue;
      if(a.car){
        const c=a.state,p=c.path,owner=accessOwners.get(accessLock(c.destination.gate));
        if(owner&&!ownsArrival(owner,c)&&c.dist>=(isFinite(c.accessHoldAt)?c.accessHoldAt:accessStopDist(c))-TILE*.1)
          for(const id of owner.ids)edges.add('car:'+id);
        let sweep=null,merge=false,turnYield=false;
        const line=departureStopDist(c);
        if(!c.mergeReservation&&c.dist<=line+.05&&c.dist>=line-TILE*.25){sweep=c.mergeSweep||sweptReservation(c,line,departureClearDist(c));merge=true;}
        else if(c.turnHold){const off=p.vehicleLength/2-(p.rearAxleOffset||0),t=p.turns.find(t=>t.conflictClaim&&t.exitDist+off>c.dist&&t.entryDist+off-c.dist<=LOOKAHEAD_DISTANCE);
          if(t){sweep=sweptReservation(c,Math.max(c.dist,t.entryDist+off),turnClearDist(p,t,off));merge=turnYield=t.yieldToRoad;}}
        if(sweep)for(const k of groups.keys()){if(k===a.key)continue;
          const others=turnYield?held(k).filter(o=>!followsCar(c,o)):held(k);
          if(!(merge?canReserveMerge(c,sweep,others):canReserveDeparture(c,sweep,others)))edges.add(k);
        }
        if(c.dist<=line+.05)for(const other of cars)if(privateDepartureConflict(c,c.departureSweep||departureSweep(c),other))edges.add('car:'+other.id);
      }
      if(gridlockRoadStep(a,obstacles).dist>a.state.dist+.001)continue;
      // Who holds it: each nearby body that alone stops it. Only when none
      // does (a combination holds it), each body whose removal frees it.
      // Removal steps re-evaluate the whole scene, so they are the costly part.
      const near=[],mine=roadVehicleFootprint(a.path,a.state.dist);let single=false;
      for(const [k,group]of groups){if(k===a.key)continue;
        const f=group.find(o=>!o.reservation)||group[0];if(!f.path)continue;
        const body=f.footprint||roadVehicleFootprint(f.path,f.dist);
        if(Math.hypot(body.x-mine.x,body.y-mine.y)>LOOKAHEAD_DISTANCE+TILE*6)continue;
        near.push(k);if(gridlockRoadStep(a,group).dist<=a.state.dist+.001){edges.add(k);single=true;}
      }
      if(!single)for(const k of near)if(gridlockRoadStep(a,obstacles.filter(o=>String(o.key)!==k)).dist>a.state.dist+.001)edges.add(k);
    }
    return graph;
  }
  function gridlockCycles(graph) {
    let n=0;const index=new Map(),low=new Map(),stack=[],on=new Set(),out=[];
    function visit(v){index.set(v,n);low.set(v,n++);stack.push(v);on.add(v);
      for(const w of graph.get(v)||[]){if(!graph.has(w))continue;if(!index.has(w)){visit(w);low.set(v,Math.min(low.get(v),low.get(w)));}else if(on.has(w))low.set(v,Math.min(low.get(v),index.get(w)));}
      if(low.get(v)===index.get(v)){const part=[];let w;do{w=stack.pop();on.delete(w);part.push(w);}while(w!==v);if(part.length>1)out.push(part);}
    }
    for(const k of graph.keys())if(!index.has(k))visit(k);
    return out.sort((a,b)=>b.length-a.length);
  }
  // accept: a test the new way must pass (standReroutes: clear of the layover).
  function gridlockReroutes(c,accept) {
    const p=c.path,off=p.vehicleLength/2-(p.rearAxleOffset||0),out=[];
    if(!c.origin.points||!c.destination.points||!c.destination.road||!p.cells||!p.cells.length)return out;
    if(c.dist<p.roadStart+p.vehicleLength||c.dist>p.roadEnd||c.mergeReservation||c.turnReservation||turnAt(p,c.dist-off))return out;
    let committed=c.dist;
    for(const m of p.junctionMovements)if(movementOccupying(p,c.dist,m))committed=Math.max(committed,movementClearDistance(p,m));
    const start=Math.max(0,Math.floor((c.dist-p.roadStart)/TILE));
    for(let i=start;i<p.cells.length&&i<=start+8&&out.length<2;i++){
      if(p.roadStart+i*TILE<committed)continue;
      const at=p.cells[i],before=p.cells[i-1];
      for(const next of tileNeighborsOut(...at)){
        if(sameTile(next,p.cells[i+1])||before&&!tileMovementAllowed(before,at,next))continue;
        const rest=roadRoute(next,c.destination.road);if(!rest)continue;
        const cells=p.cells.slice(0,i+1).concat(rest);
        if(connectionStateForPrefix(cells)===null||cells.some((t,j)=>j>0&&j<cells.length-1&&!tileMovementAllowed(cells[j-1],t,cells[j+1])))continue;
        const path=tripPath(c.origin,c.destination,cells,{vehicleLength:p.vehicleLength,vehicleWidth:p.vehicleWidth,rearAxleOffset:p.rearAxleOffset});
        if(!path.turningFeasible||path.totalLength<=c.dist)continue;
        const a=roadVehicleFootprint(p,c.dist),b=roadVehicleFootprint(path,c.dist);
        if(Math.hypot(a.x-b.x,a.y-b.y)>1e-5||Math.hypot(a.ux-b.ux,a.uy-b.uy)>1e-5)continue;
        if(accept&&!accept(path))continue;
        out.push(path);if(out.length===2)break;
      }
    }
    return out;
  }
  // A car waiting to turn left out of its drive turns right instead when the
  // outer lane is busy, or when the traffic holding it is standing still: it
  // would otherwise block the drive for arriving cars (owner, 2026-11-21).
  // Inner-lane traffic blocks a right turn as much, so only the outer lane
  // counts: vehicles on it within OUTER_LANE_LOOK cells upstream of the drive,
  // travelling along it towards the drive (not crossing it at a junction).
  const OUTER_LANE_LOOK=8,OUTER_LANE_BUSY=2;
  function outerLaneTraffic(c,obstacles) {
    const [x,y]=c.origin.road,out=tileNeighborsOut(x,y);
    if(out.length!==1)return 0;
    const dx=out[0][0]-x,dy=out[0][1]-y,cells=new Set();
    for(let k=0;k<=OUTER_LANE_LOOK;k++)cells.add((x-dx*k)+','+(y-dy*k));
    const counted=new Set();
    for(const o of obstacles){
      if(!o.path||o.reservation||o.key==='car:'+c.id||counted.has(o.key))continue;
      const p=pointAtDistance(o.path,o.dist),body=o.footprint||roadVehicleFootprint(o.path,o.dist);
      if(cells.has(Math.floor(p.x/TILE)+','+Math.floor(p.y/TILE))&&body.ux*dx+body.uy*dy>.9)counted.add(o.key);
    }
    return counted.size;
  }
  function turnRightIfLanesStopped(c,sweep,obstacles) {
    const blockers=obstacles.filter(o=>o.key!=='car:'+c.id&&!canReserveMerge(c,sweep,[o]));
    const stopped=blockers.length&&!blockers.some(o=>o.reservation||o.speed>.01);
    if(!stopped&&outerLaneTraffic(c,obstacles)<OUTER_LANE_BUSY)return;
    const near=canonicalAccess(c.origin.nearAccess),cells=roadRoute(near.road,c.destination.road);
    if(!cells)return;
    const p=c.path,path=tripPath(near,c.destination,cells,{vehicleLength:p.vehicleLength,vehicleWidth:p.vehicleWidth,rearAxleOffset:p.rearAxleOffset});
    if(!path.turningFeasible||path.totalLength<=c.dist)return;
    const a=roadVehicleFootprint(p,c.dist),b=roadVehicleFootprint(path,c.dist);
    if(Math.hypot(a.x-b.x,a.y-b.y)>1e-5||Math.hypot(a.ux-b.ux,a.uy-b.uy)>1e-5)return;
    applyGridlockRoute(c,path);c.origin=near;
  }
  // The same for a car waiting to turn left in: once a vehicle standing still
  // has held it for LEFT_IN_PATIENCE_SECONDS (a queue across the drive's
  // mouth), it drives on and comes back to the
  // drive's own side. On 5002 such a queue, behind buses at S16, held a car
  // and the bus behind it for over 5 minutes (2026-12-13).
  const LEFT_IN_PATIENCE_SECONDS=20;
  // Held by a vehicle standing still in its way (not a reservation): its body
  // as it stands, not a forecast of where it goes (that needs the vehicles
  // ahead of it, second review of #435). Moving traffic approaching at the
  // same time does not reset the time: the standing one blocks the turn
  // whatever it does (5002, review of #435).
  function heldByStanding(c,sweep,obstacles) {
    return obstacles.some(o=>o.key!=='car:'+c.id&&o.path&&!o.reservation&&o.speed<=.01&&
      roadFootprintsOverlap(sweep.body,o.footprint||roadVehicleFootprint(o.path,o.dist),ROAD_VEHICLE_GAP)&&
      sweep.footprints.some(p=>roadObstacleOverlaps(p,o,ROAD_VEHICLE_GAP)));
  }
  // The new route depends only on the path and the place on it: one that found
  // none is not searched again until the car has moved or changed path.
  function turnInFromNearSide(c) {
    const near=canonicalAccess(c.destination.nearAccess),p=c.path;
    if(!p.cells||!p.cells.length)return false;
    if(c.leftInNoRoute&&c.leftInNoRoute.path===p&&c.leftInNoRoute.dist===c.dist)return false;
    c.leftInNoRoute={path:p,dist:c.dist};
    for(let i=Math.max(0,Math.floor((c.dist-p.roadStart)/TILE));i<p.cells.length;i++){
      const rest=roadRoute(p.cells[i],near.road);if(!rest)continue;
      const cells=p.cells.slice(0,i).concat(rest);
      if(connectionStateForPrefix(cells)===null||cells.some((t,j)=>j>0&&j<cells.length-1&&!tileMovementAllowed(cells[j-1],t,cells[j+1])))continue;
      const path=tripPath(c.origin,near,cells,{vehicleLength:p.vehicleLength,vehicleWidth:p.vehicleWidth,rearAxleOffset:p.rearAxleOffset});
      if(!path.turningFeasible||path.totalLength<=c.dist)continue;
      const a=roadVehicleFootprint(p,c.dist),b=roadVehicleFootprint(path,c.dist);
      if(Math.hypot(a.x-b.x,a.y-b.y)>1e-5||Math.hypot(a.ux-b.ux,a.uy-b.uy)>1e-5)continue;
      applyGridlockRoute(c,path);c.destination=near;c.leftInNoRoute=null;c.leftInStanding=0;return true;
    }
    return false;
  }
  function applyGridlockRoute(c,path) {
    const owner=accessOwners.get(accessLock(c.destination.gate));
    if(owner&&!owner.departing&&owner.ids.includes(c.id)){
      owner.ids=owner.ids.filter(id=>id!==c.id);
      if(!owner.ids.length)accessOwners.delete(accessLock(c.destination.gate));else owner.id=owner.ids[0];
    }
    c.path=path;c.accessWaiting=false;c.accessHoldAt=Infinity;c.accessStopOwner=null;
    c.departureLinePath=null;c.departureApproach=null;c.departureSweep=null;c.mergeSweep=null;
    c.mergeReservation=null;c.approachReservation=null;c.turnReservation=null;c.turnHold=false;
  }
  // Back along the driven spline: orientation and kerb clearance stay unchanged.
  // Limit physical centre travel, since spline parameter distance can vary on bends.
  function reversePosition(path,from,travel) {
    let d=from,body=roadVehicleFootprint(path,d);
    while(d>0&&travel>1e-7){
      const next=Math.max(0,d-TILE*.02),pose=roadVehicleFootprint(path,next),length=Math.hypot(pose.x-body.x,pose.y-body.y);
      if(length>travel)return d+(next-d)*travel/length;
      travel-=length;d=next;body=pose;
    }
    return d;
  }
  // lengths: car lengths each queued car backs (more on later attempts at the same gridlock).
  function reversePlan(actor,actors,obstacles,cycle=[],lengths=1) {
    if(!actor.car)return null;
    const steps=[],pending=[{actor,previous:null}],members=new Set(),byKey=new Map(actors.map(a=>[a.key,a]));
    while(pending.length){
      const item=pending.shift(),a=item.actor;if(members.has(a.key))continue;
      if(steps.length>=8||!a.car||a.state.speed>.01)return null;
      const start=a.state.dist;let end=reversePosition(a.path,start,a.path.vehicleLength*lengths);
      // The queue compresses: a car behind backs only until it is clear of
      // where the car ahead of it will stand.
      const ahead=item.previous&&steps.find(s=>s.key===item.previous);
      if(ahead){const target=roadVehicleFootprint(byKey.get(ahead.key).path,ahead.end);let d=start;
        while(d>end&&roadFootprintsOverlap(roadVehicleFootprint(a.path,d),target,ROAD_VEHICLE_GAP))d=Math.max(end,d-TILE*.02);
        end=d;}
      // Withdrawing from a junction is allowed; backing into a signal junction
      // the car's tail has already left (front past its clear distance) is
      // not, unless its own phase still has right of way: the car stops at its
      // edge, and the cars ahead of it stop where it stands.
      const signals=(a.path.junctionMovements||[]).filter(m=>m.phase!==null&&m.phase!==undefined),signal=signals.length&&trafficLightState(simClockMinutes());
      for(const m of signals){const clear=movementClearDistance(a.path,m);
        if(start>=clear-1e-6&&end<clear&&!(signal.phase===m.phase&&(signal.color==='green'||signal.color==='amber')))end=clear;}
      if(start-end<TILE*.05&&!item.previous)return null;
      const claim=sweptReservation({path:a.path},end,start),body=roadVehicleFootprint(a.path,start);
      // Test the poses it backs into, not where it stands: a car stopped within
      // the gap of the vehicle it is locked against (the usual case: a bus
      // swung its overhang towards it) must not have that vehicle veto backing
      // away from it. The full claim still keeps others out.
      const check=sweptReservation({path:a.path},end,Math.max(end,start-ROAD_VEHICLE_GAP*1.5));
      members.add(a.key);steps.push({key:a.key,start,end,claim,check,previous:item.previous});
      for(const o of obstacles){
        if(o.reservation||members.has(String(o.key))||!reservationOverlaps(check,o.footprint||roadVehicleFootprint(o.path,o.dist)))continue;
        const follower=byKey.get(String(o.key)),other=o.footprint||roadVehicleFootprint(o.path,o.dist);
        // Only the queue behind us can receive a reverse request. Crossing traffic
        // and buses remain hard constraints, never additional recovery participants.
        if(!follower||!follower.car||follower.state.speed>.01||body.ux*other.ux+body.uy*other.uy<.8||
          (other.x-body.x)*body.ux+(other.y-body.y)*body.uy>=0)return null;
        if(!pending.some(p=>p.actor.key===follower.key))pending.push({actor:follower,previous:a.key});
      }
    }
    // The other cycle members are held (that is the loop), so their bodies
    // count but not a forecast through the space we are freeing for them.
    const outside=obstacles.filter(o=>!members.has(String(o.key))&&(!o.reservation||!cycle.includes(String(o.key))))
      .map(o=>cycle.includes(String(o.key))?{...o,accessHolding:true}:o);
    if(steps.some(step=>!canReserveDeparture(byKey.get(step.key).state,step.check,outside)))return null;
    return {kind:'reverse',key:actor.key,steps,lengths};
  }
  function startReverse(plan,cycle,actors) {
    const steps=plan.steps.map(p=>({...p,state:actors.find(a=>a.key===p.key).state,
      previous:p.previous,travel:0,wait:null,speed:0,accel:0,blocked:0,done:false}));
    return {...plan,steps,members:new Set([...cycle,...steps.map(s=>s.key)]),phase:'backing',elapsed:0,expires:recovery.time+40};
  }
  function finishReverse(l) {
    for(const s of l.steps){const c=s.state;c.reversing=false;c.speed=0;c.accelRate=0;
      c.driverRest=1;c.driverReady=false;c.driverWait=null;c.driverNoticed=false;
      recovery.observed.set(s.key,{path:c.path,dist:c.dist,since:recovery.time});
    }
  }
  function reverseClaims(l) {
    return l.steps.filter(s=>s.state.released).map(s=>({key:s.key,path:s.state.path,dist:s.state.dist,speed:0,stopped:true,gridlock:true,
      points:[],trimmedPoints:[],footprint:l.phase==='backing'&&!s.done?s.claim.body:roadVehicleFootprint(s.state.path,s.state.dist),
      reservation:l.phase==='backing'&&!s.done?{...s.claim,fullFootprints:s.claim.footprints,
        footprints:s.claim.footprints.filter(p=>p.frontDist<=s.state.dist+TILE*.15)}:
        {body:roadVehicleFootprint(s.state.path,s.state.dist),footprints:[roadVehicleFootprint(s.state.path,s.state.dist)]}}));
  }
  function tickReverse(l,dt,obstacles) {
    l.elapsed+=dt;
    if(l.phase==='backing'){
      if(l.steps.every(s=>s.done)){l.phase='clearance';l.elapsed=0;}
      else if(l.elapsed>=32*(l.lengths||1))return false;
      // A new arrival cannot be waved through a claimed reverse corridor.
      if(reverseClaims(l).some(claim=>obstacles.some(o=>!o.reservation&&!l.members.has(String(o.key))&&
        reservationOverlaps(claim.reservation,o.footprint||roadVehicleFootprint(o.path,o.dist)))))return false;
    } else if(l.elapsed>=4)return false;
    return true;
  }
  function stepReverse(c,s,dt,obstacles) {
    c.speed=0;c.accelRate=0;c.reversing=true;
    const l=recovery.lease;if(s.done||l.phase!=='backing')return;
    const previous=l.steps.find(p=>p.key===s.previous);
    // The next driver's assessment starts only after a visible backwards cue.
    if(previous&&previous.travel<TILE/6*.05)return;
    if(s.wait===null)s.wait=.8+driverRandom(c)*1.6;
    s.wait-=dt;if(s.wait>0)return;
    const span=c.path.vehicleLength*(l.lengths||1),unit=TILE/6,gap=unit*.06,remaining=Math.max(0,span-s.travel);
    // Free room matters only up to the stopping distance at full reverse speed
    // (target below), plus this step's travel.
    const top=unit*3/3.6,enough=Math.min(remaining,top*top/(2*unit*1.5))+top*dt*2+unit*.05;
    let free=c.dist;
    for(let d=c.dist;d>s.end+1e-6&&c.dist-d<enough;){
      const next=Math.max(s.end,d-unit*.02),body=roadVehicleFootprint(c.path,next);
      if(obstacles.some(o=>String(o.key)!==s.key&&
        (o.reservation?!l.members.has(String(o.key))&&reservationOverlaps(o.reservation,body):
          roadFootprintsOverlap(body,o.footprint||roadVehicleFootprint(o.path,o.dist),gap))))break;
      free=next;d=next;
    }
    const room=Math.max(0,c.dist-free),target=Math.min(top,Math.sqrt(2*unit*1.5*Math.min(room,remaining)));
    const old=s.speed;
    if(s.speed<target){s.accel=Math.min(unit*.6,s.accel+unit*.8*dt);s.speed=Math.min(target,s.speed+s.accel*dt);}
    else {s.accel=0;s.speed=Math.max(target,s.speed-unit*1.5*dt);}
    const next=Math.max(free,s.end,reversePosition(c.path,c.dist,Math.min(remaining,(old+s.speed)*dt/2)));
    const before=roadVehicleFootprint(c.path,c.dist),after=roadVehicleFootprint(c.path,next),moved=Math.hypot(after.x-before.x,after.y-before.y);
    c.dist=next;s.travel+=moved;s.blocked=moved<1e-6?s.blocked+dt:0;
    if(c.dist<=s.end+1e-6||s.travel>=span-1e-6){s.done=true;s.speed=0;}
    else if(s.blocked>=1&&previous&&previous.done){s.done=true;s.speed=0;}
    // Drop future forward claims; the reverse corridor replaces them during this cycle.
    c.turnReservation=null;c.mergeReservation=null;c.approachReservation=null;
  }
  function gridlockClaim(obstacles) {
    const l=recovery.lease;if(!l||obstacles.some(o=>o.gridlock))return;
    if(l.kind==='reverse'){obstacles.push(...reverseClaims(l));return;}
    if(!l.claim)return;
    const s=l.actor.state,reservation={...l.claim,fullFootprints:l.claim.footprints,
      footprints:l.claim.footprints.filter(p=>p.frontDist>=s.dist-1e-6)};
    obstacles.push({key:l.key,routeId:l.key,path:l.actor.path,dist:s.dist,speed:0,stopped:true,
      points:[],trimmedPoints:[],footprint:l.claim.body,reservation,gridlock:true});
  }
  function trialGridlock(action,cycle,obstacles) {
    const saved={cars,accessOwners,counts,recovery,clock:simClockMinutes},clock=simClockMinutes();
    // The copies step every frame (no 250 ms relaxed checks), so they start alert.
    cars=cars.map(c=>({...c,element:null,lateCheck:false,driverCredit:0}));accessOwners=new Map([...accessOwners].map(([k,o])=>[k,{...o,ids:o.ids&&o.ids.slice()}]));counts={...counts};
    recovery={...recovery,lease:null,observed:new Map(recovery.observed)}; // finishReverse writes to it
    const members=new Set([...cycle,...(action&&action.kind==='reverse'?action.steps.map(s=>s.key):[])]),buses=obstacles.filter(o=>members.has(String(o.key))&&o.state&&!o.reservation&&!String(o.key).startsWith('car:')).map(o=>({...o,state:{...o.state}}));
    // A member bus moves in the trial, so its turn claim is rebuilt from its copy.
    const fixed=obstacles.filter(o=>!o.gridlock&&(!members.has(String(o.key))||o.reservation&&!o.busTurn&&!String(o.key).startsWith('car:')));
    function scene(){const obs=fixed.slice(),moving=[];for(const o of buses){const s=o.state;moving.push({...o,dist:s.dist,speed:s.speed,acceleration:s.speed>.01?(s.measuredAcceleration||0):0,stopped:s.speed<=.01,footprint:roadVehicleFootprint(o.path,s.dist),points:busBodyPoints(o.path,s.dist,false),trimmedPoints:busBodyPoints(o.path,s.dist,true)});}obs.push(...moving);appendObstacles(obs,cars.filter(c=>members.has('car:'+c.id)));obs.push(...busTurnClaims(obs).filter(c=>moving.some(o=>o.key===c.key)));return obs;}
    try{
      let all=gridlockActors(scene()),actors=[...members].map(k=>all.find(a=>a.key===k)),selected=action&&actors.find(a=>a.key===action.key);
      if(actors.some(a=>!a))return null;
      if(action&&action.path){applyGridlockRoute(selected.state,action.path);selected.path=action.path;}
      if(action&&action.kind==='fade'){cars=cars.filter(c=>c!==selected.state);actors=actors.filter(a=>a!==selected);}
      const starts=new Map(actors.map(a=>[a.key,a.state.dist]));
      if(action&&action.kind==='forward')recovery.lease={...action,actor:selected,members:new Set(cycle),expires:recovery.time+9};
      if(action&&action.kind==='reverse')recovery.lease=startReverse(action,cycle,all);
      // A reverse trial runs until 8 s after the reversing and its hold end.
      let reached=!(action&&action.kind==='forward'),elapsed=0,settled=Infinity;
      const frames=action&&action.kind==='reverse'?Math.round((32*(action.lengths||1)+4)/.05)+160:240;
      for(let f=0;f<frames&&f<settled;f++){
        elapsed=f*.05;simClockMinutes=()=>clock+elapsed/PAD_SECONDS_PER_MIN;
        if(f===160&&(!action||action.kind!=='reverse')){if(!reached)return null;recovery.lease=null;}
        if(recovery.lease&&recovery.lease.kind==='reverse'&&!tickReverse(recovery.lease,.05,scene())){
          if(recovery.lease.phase==='backing')return null;finishReverse(recovery.lease);recovery.lease=null;settled=f+160;
        }
        reserveAccess();const obs=scene(),merge=obs.slice();
        for(const a of actors){if(a.state.status==='arrived')continue;
          if(a.car)stepCarSeen(a.state,.05,obs,merge);
          else {const step=gridlockRoadStep(a,obs,.05);Object.assign(a.state,step.state,{dist:step.dist});}
        }
        cars=cars.filter(c=>c.status!=='arrived');
        const bodies=scene().filter(o=>!o.reservation);
        for(const a of bodies.filter(o=>members.has(String(o.key))))for(const b of bodies)if(a!==b&&roadFootprintsOverlap(a.footprint||roadVehicleFootprint(a.path,a.dist),b.footprint||roadVehicleFootprint(b.path,b.dist),(action&&action.kind==='reverse'?0:ROAD_VEHICLE_GAP*.5)))return null;
        if(action&&action.kind==='forward'&&selected.state.dist>=action.end-.05){reached=true;recovery.lease=null;}
      }
      const moved=actors.filter(a=>a.state.dist-starts.get(a.key)>TILE*.15||a.state.status==='arrived');
      if(action&&action.kind==='reverse'&&recovery.lease)return null;
      const reversed=new Set(action&&action.kind==='reverse'?action.steps.map(s=>s.key):[]);
      // A forward nudge may free its own driver first while the others still
      // yield to it. Count only progress made AFTER the forced corridor ends;
      // reaching that end and stopping again is not a successful release.
      const independent=action&&action.kind==='forward'&&
        (selected.state.status==='arrived'||selected.state.dist>action.end+TILE*.15);
      return {released:moved.filter(a=>cycle.includes(a.key)&&!reversed.has(a.key)&&(!action||a.key!==action.key)).length+Number(!!independent),cyclic:gridlockCycles(gridlockGraph(actors,scene())).length>0};
    }finally{cars=saved.cars;accessOwners=saved.accessOwners;counts=saved.counts;recovery=saved.recovery;simClockMinutes=saved.clock;}
  }
  // Part of recovery, before the watchdog: at STANDSTILL_REROUTE_SECONDS (far
  // longer than any red) a car tries once to turn off another way
  // (gridlockReroutes). What holds it need be no loop: a road can be shut for
  // a bus's whole layover (16501, S25 just past a junction: a 13-minute hold,
  // three cars faded in 90 minutes; DECISIONS.md, 2026-12-22). The new route
  // keeps the watchdog's stand-still count, so the watchdog still ends a stand.
  // A layover is no red light: its clock says how long the road stays shut.
  // A standing car whose way through the junction ahead is shut by a bus
  // with LAYOVER_REROUTE_SECONDS or more on its layover clock (longer than
  // any red) turns off at once, a way that junction does not shut (round the
  // block, if it is bound for that road), and so does each car of the queue
  // behind it. With no such way and a clock that outlasts the watchdog, it
  // would stand until the watchdog fades it: the watchdog takes it now, in
  // its own order and at its own pace, so that the lane behind it is not
  // shut for 100 s first (5003 seed 1, 2026-12-26: a 20-minute layover just
  // past a junction the loop line passes three times; buses stood 6 to 9
  // minutes behind such cars). Standing a second, not a car creeping up a
  // queue, which comes to rest every few frames.
  const LAYOVER_REROUTE_SECONDS=20,LAYOVER_STAND_SECONDS=1;
  function layoverShutSeconds(path,dist,key,layovers,now) {
    let left=0;
    for(const o of layovers)if(isFinite(keepBoxClearStop(path,dist,[o],key)))left=Math.max(left,(o.state.dwellDepartureAtMs-now)/1000);
    return left;
  }
  function standReroutes(obstacles) {
    const now=gameClockMs();
    let layovers;
    for(const c of cars){
      if(!c.released||c.status==='arrived'||c.fade!==undefined||c.standRerouted||c.stillPath!==c.path)continue;
      const key='car:'+c.id;
      let shut=0;
      if(!(c.stillFor>=STANDSTILL_REROUTE_SECONDS)){
        if(!(c.stillFor>=LAYOVER_STAND_SECONDS))continue;
        if(!layovers)layovers=obstacles.filter(o=>o.state&&o.state.dwelling&&o.path&&!o.reservation&&o.state.dwellDepartureAtMs-now>=LAYOVER_REROUTE_SECONDS*1000);
        if(!layovers.length||!(shut=layoverShutSeconds(c.path,c.dist,key,layovers,now)))continue;
      }
      c.standRerouted=true;
      const path=gridlockReroutes(c,shut?p=>!layoverShutSeconds(p,c.dist,key,layovers,now):null)[0];
      if(path){applyGridlockRoute(c,path);c.stillPath=path;recovery.stats.standReroutes++;}
      else if(shut>=STANDSTILL_SECONDS-c.stillFor)c.stillFor=STANDSTILL_SECONDS;
    }
  }
  function updateGridlock(dt,obstacles) {
    recovery.time+=dt;
    standReroutes(obstacles);
    for(let i=obstacles.length-1;i>=0;i--)if(obstacles[i].gridlock)obstacles.splice(i,1);
    const all=gridlockActors(obstacles),byKey=new Map(all.map(a=>[a.key,a]));
    if(recovery.lease&&recovery.lease.kind==='reverse'){
      const l=recovery.lease;
      if(tickReverse(l,dt,obstacles)){gridlockClaim(obstacles);return;}
      if(l.phase==='backing')recovery.stats.aborted++;
      finishReverse(l);recovery.lease=null;
    }
    if(recovery.lease){const l=recovery.lease,a=byKey.get(l.key);
      if(!a||a.state.dist>=l.end-.05||recovery.time>=l.expires)recovery.lease=null;
      else {
        const remaining={...l.claim,footprints:l.claim.footprints.filter(p=>p.frontDist>=a.state.dist-1e-6)};
        if(obstacles.some(o=>!o.reservation&&!l.members.has(String(o.key))&&reservationOverlaps(remaining,o.footprint||roadVehicleFootprint(o.path,o.dist)))){recovery.stats.aborted++;recovery.lease=null;}
        else {gridlockClaim(obstacles);return;}
      }
    }
    for(const a of all){const was=recovery.observed.get(a.key);
      if(!was||was.path!==a.path||Math.abs(a.state.dist-was.dist)>=TILE*.1)recovery.observed.set(a.key,{path:a.path,dist:a.state.dist,since:recovery.time});
    }
    for(const k of recovery.observed.keys())if(!byKey.has(k))recovery.observed.delete(k);
    for(const k of recovery.rerouted.keys())if(!byKey.has(k))recovery.rerouted.delete(k);
    if(recovery.time<recovery.nextScan)return;recovery.nextScan=recovery.time+1;
    for(const [k,e]of recovery.cooldown)if(recovery.time-e.seen>30)recovery.cooldown.delete(k);
    // A loop must have stood 20 s. That is the old 8 s plus the 12 s an
    // unassisted dry run used to watch for it clearing by itself: the live
    // game now answers that question instead of a costly simulation.
    const stopped=all.filter(a=>a.state.speed<=TILE*.02&&recovery.time-recovery.observed.get(a.key).since>=20);
    if(stopped.length<2)return;
    const cycles=gridlockCycles(gridlockGraph(stopped,obstacles));
    // Each evaluation runs several trial simulations, so one gridlock per
    // scan, and a gridlock that resisted is retried after 8, 16, 32, 64 s.
    // Reverse attempts back one more car length each time, up to three.
    const due=[];
    for(const cycle of cycles){
      const signature=cycle.slice().sort().join('|');let e=recovery.cooldown.get(signature);
      if(!e)recovery.cooldown.set(signature,e={until:0,wait:8,reverses:0,seen:0});
      e.seen=recovery.time;if(e.until<=recovery.time)due.push([cycle,e]);
    }
    for(const [cycle,e] of due.slice(0,1)){
      e.until=recovery.time+e.wait;recovery.stats.cycles++;
      e.wait=Math.min(64,e.wait*2);
      const actors=cycle.map(k=>byKey.get(k)),members=new Set(cycle),outside=obstacles.filter(o=>!members.has(String(o.key)));
      let best=null;
      const forwards=actors.map(a=>{
        const bodyOnly=obstacles.filter(o=>!o.reservation),free=blockingDistanceAhead(a.path,a.state.dist,bodyOnly,a.key,a.routeId||a.key,null);
        return {kind:'forward',key:a.key,actor:a,members,end:Math.min(a.state.dist+TILE*1.5,free-ROAD_VEHICLE_GAP,a.path.totalLength-.1)};
      }).filter(p=>p.end-p.actor.state.dist>TILE*.1).sort((a,b)=>(b.end-b.actor.state.dist)-(a.end-a.actor.state.dist)).slice(0,4);
      for(const plan of forwards){
        plan.claim=sweptReservation({path:plan.actor.path},plan.actor.state.dist,plan.end);
        if(!canReserveMerge({id:plan.actor.state.id,path:plan.actor.path,dist:plan.actor.state.dist,speed:0},plan.claim,outside,9))continue;
        const result=trialGridlock(plan,cycle,obstacles);
        if(result&&result.released&&!result.cyclic&&(!best||result.released>best.score))best={...plan,score:result.released};
      }
      if(best){recovery.lease={...best,expires:recovery.time+9};recovery.stats.forward++;e.wait=8;gridlockClaim(obstacles);return;}
      let attempts=0;
      for(const a of actors.filter(a=>a.car).sort((a,b)=>Number(b.state.accessWaiting)-Number(a.state.accessWaiting))){
        if((recovery.rerouted.get(a.key)||-Infinity)+30>recovery.time)continue;
        for(const path of gridlockReroutes(a.state)){
          // A detour only helps if the car can set off on it: one road step
          // instead of a full trial (a car standing in another's way cannot).
          if(gridlockRoadStep({...a,path,state:{...a.state,path}},obstacles).dist<=a.state.dist+.001)continue;
          if(attempts++>=2)break;const result=trialGridlock({kind:'reroute',key:a.key,path},cycle,obstacles);
          if(result&&result.released&&!result.cyclic){applyGridlockRoute(a.state,path);recovery.rerouted.set(a.key,recovery.time);recovery.stats.reroutes++;e.wait=8;
            const busOnly=obstacles.filter(o=>!String(o.key).startsWith('car:'));obstacles.length=0;obstacles.push(...busOnly);appendObstacles(obstacles);
            delete obstacles.junctionIndex;return;} // rebuilt in place, possibly at the same length
        }
        if(attempts>=2)break;
      }
      const lengths=Math.min(3,1+e.reverses);let reversed=false;
      for(const a of actors.filter(a=>a.car).slice(0,2)){
        const plan=reversePlan(a,all,obstacles,cycle,lengths);if(!plan)continue;
        reversed=true;const result=trialGridlock(plan,cycle,obstacles);
        if(result&&result.released&&!result.cyclic){
          e.reverses++;e.wait=8;recovery.lease=startReverse(plan,cycle,all);recovery.stats.reverse++;gridlockClaim(obstacles);return;
        }
      }
      if(reversed)e.reverses++;
      // Last resort: a car whose body is still on its own driveway and which
      // cannot back out of the way fades out where it appeared. Only if the
      // trial shows that this frees the rest of the loop.
      for(const a of actors){
        const c=a.state;
        if(!a.car||c.dist>=c.path.roadStart+c.path.vehicleLength||reversePlan(a,all,obstacles,cycle,lengths))continue;
        const result=trialGridlock({kind:'fade',key:a.key},cycle,obstacles);
        if(result&&result.released&&!result.cyclic){c.fade=0;recovery.stats.faded++;e.wait=8;return;}
      }
      recovery.stats.rejected++;return;
    }
  }
  // How high a car stands for its shadow, as the parked ones (maps/city-light.js).
  const CAR_SHADOW_METRES=1.4;
  function draw() {
    sync();
    const svg=document.getElementById("mapDynamic");if(!svg) return;
    let layer=svg.querySelector(".private-cars");
    if(!layer) {layer=svgNS("g");layer.setAttribute("class","private-cars");layer.setAttribute("pointer-events","none");svg.insertBefore(layer,svg.firstChild);}
    // On a baked map a car throws a shadow (maps/vehicle-shadows.js).
    const shadows=window.cityVehicleShadows,shaded=!!shadows&&shadows.begin("cars");
    for(const c of cars) {
      if(!c.path || !c.released) continue;
      if(!c.element) {
        const g=svgNS("g");g.setAttribute("data-car-id",c.id);
        const length=c.path.vehicleLength,width=roadVehicleWidth(c.path);
        if(typeof window.drawPrivateCarBody==="function") window.drawPrivateCarBody(g,c,length,width);
        else {const body=svgNS("rect");body.setAttribute("x",-length/2);body.setAttribute("y",-width/2);body.setAttribute("width",length);body.setAttribute("height",width);body.setAttribute("fill","#c6c1ae");body.setAttribute("stroke","#333b40");body.setAttribute("stroke-width",1);g.appendChild(body);}
        c.element=g;
      }
      // Between the last two finished steps (the game's simulationViewDist).
      const view=c.viewTrack,path=view?view.path:c.path;
      const dist=view&&window.simulationViewDist?window.simulationViewDist(view,path,c.dist):c.dist;
      const ref=dist-path.vehicleLength/2,body=roadVehicleFootprint(path,dist);
      const p={x:body.x,y:body.y},angle=headingAngleDeg({x:body.ux,y:body.uy});
      if(!window.updatePrivateCarBody || !window.updatePrivateCarBody(c.element,c,{ref,x:p.x,y:p.y,angle})) c.element.setAttribute("transform","translate("+p.x+","+p.y+") rotate("+angle+")");
      // A drive starts and ends half a tile inside its plot. A car appears
      // as its middle comes out to the plot's edge, and is gone as its front
      // goes in, so it is not seen standing on the building.
      const plot=TILE*.5,own=a=>a&&a.kind!=='parking'&&typeof a.gate==='string'&&a.gate.startsWith('building:');
      let opacity=c.fade!==undefined?Math.max(0,1-c.fade/FADE_SECONDS):1;
      if(own(c.origin))opacity=Math.min(opacity,Math.max(0,ref/plot));
      if(own(c.destination))opacity=Math.min(opacity,Math.max(0,(path.totalLength-dist)/plot));
      if(c.shownOpacity!==opacity){c.shownOpacity=opacity;c.element.setAttribute("opacity",opacity);}
      if(c.element.parentNode!==layer) layer.appendChild(c.element);
      if(shaded){const art=window.privateCarShown?window.privateCarShown(c.element):null;shadows.place("cars",c,p.x,p.y,art?art.angle:angle,c.path.vehicleLength,roadVehicleWidth(c.path),CAR_SHADOW_METRES,opacity,art);}
    }
    if(shaded) shadows.end("cars");
  }
  // liveCars: the array itself, no copy (the sound reads it every frame).
  // A copy's cars (maps/sim-replica.js), drawn as the module's own; the
  // drawing of a car no longer in the list goes (in the page alone the step
  // removes it when the car arrives).
  function adoptCars(list) {
    const kept=new Set(list);
    for(const c of cars)if(c.element&&!kept.has(c)){if(window.destroyPrivateCarBody)window.destroyPrivateCarBody(c.element,c);c.element.remove();c.element=null;}
    cars=list;
  }
  // The traffic clock, for the simulation's copy (maps/sim-replica.js): cars keep
  // times on it, so a page taking the simulation back needs the worker's.
  const trafficTime=()=>trafficTimeMs,setTrafficTime=v=>{trafficTimeMs=+v||0;};
  window.privateCarTraffic={liveCars:()=>cars,adoptCars,carTripShareAt,trafficTime,setTrafficTime,setLaneModel,laneModel:laneModeNow,drivingProfile,carMotion,busTurns,busLeftTurns:busTurns,carCorneringCap,buildTurns:buildCarTurns,chooseCar,reset,syncPopulation:sync,captureStartingTraffic,startingTrafficSignature,appendObstacles,update,updateBegin,updateSome,updateFinish,stepSize,recordView,draw,transitShare,
    modeChoice:Object.freeze({slope:MODE_SLOPE,midpoint:MODE_MIDPOINT,parRatio:PAR_RATIO,shareAtRatio}),spawnBlocked,gridlockControl,driverReady,
    demandMultiplier,setDebugDoubleTraffic:enabled=>{debugDoubleTraffic=!!enabled;},get debugDoubleTraffic(){return debugDoubleTraffic;},
    // Read-only diagnostics for routing/access audits and the artwork thread.
    inspect:()=>({cars:cars.slice(),accessOwners:[...accessOwners].map(([lock,o])=>({lock,...o,ids:o.ids&&o.ids.slice()})),accessLock,startingTraffic:startingTrafficStatus,counts:{...counts},accessByPlace,recovery:{...recovery.stats,active:recovery.lease&&{key:recovery.lease.key,kind:recovery.lease.kind,end:recovery.lease.end,phase:recovery.lease.phase,reversing:recovery.lease.steps&&recovery.lease.steps.length}}}),roadRoute,routeBetween,tripPath,
    // Drive centrelines (px), for scenery that must keep clear of them.
    drivewayPaths:()=>{sync();if(!drives) buildAccess();return drives;},
    // The same accesses with their building, for scenery that draws them.
    driveways:()=>{sync();if(!drives) buildAccess();return driveways;},
    buildingDrive:b=>{sync();return regularDrives().get(b)||null;},
    // The kerb points a trip without a drive may use, for checks.
    kerbPoints:()=>{sync();if(!kerbs) buildKerbs();return kerbs;},accessLock};
})();
