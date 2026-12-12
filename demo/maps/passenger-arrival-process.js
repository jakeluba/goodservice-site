/* Authoritative traveler arrival timing.

   Passenger demand/routing remain owned by the core game:
     - PLACE_ORIGIN_DEMAND supplies each origin's at-PAR PT demand rate;
     - privateCarTraffic scales total demand by 1.5 and selects the mode per trip;
     - sampleDestinationPlace() preserves the OD demand distribution;
     - bestOriginEventAtClock() chooses the timetable-aware origin platform;
     - tryLateBoarding() preserves the existing open-door boarding behaviour.

   This module replaces only the old regular fractional-credit timing with a
   homogeneous Poisson process. Each origin carries one absolute next-arrival
   time; exponential inter-arrival times make the process independent of frame
   rate while preserving the requested demand rate in expectation.

   It is loaded before the core script, then installed on window.load after all
   core bindings exist. Stops start empty: there is no initial backlog, and
   arrivals run from level start whether or not a network exists yet (a
   passenger without a plan waits at a stop of their place, uncapped). */
(function() {
  "use strict";

  const MODEL_NAME = "homogeneous-poisson";
  let nextArrivalMsByPlace = new Map();
  let ratesByPlace = new Map();
  let waitingPopulation = null;

  function requireCore() {
    const missing = [];
    if (typeof spawnTravelers !== "function") missing.push("spawnTravelers");
    if (typeof gameClockMs !== "function") missing.push("gameClockMs");
    if (typeof sampleDestinationPlace !== "function") missing.push("sampleDestinationPlace");
    if (typeof bestOriginEventAtClock !== "function") missing.push("bestOriginEventAtClock");
    if (typeof tryLateBoarding !== "function") missing.push("tryLateBoarding");
    if (missing.length) {
      throw new Error("Passenger arrival process cannot attach; missing core bindings: " + missing.join(", "));
    }
  }

  function msPerSimHour() {
    return PAD_SECONDS_PER_MIN * 60 * 1000;
  }

  function sampleInterarrivalMs(ratePerHour) {
    if (!(ratePerHour > 0) || !Number.isFinite(ratePerHour)) {
      throw new Error("Passenger arrival rate must be finite and positive, got " + ratePerHour);
    }
    // If Math.random() happens to return exactly zero, clamp only that endpoint:
    // an exponential variate must be > 0, and zero would otherwise mean +Inf.
    const u = Math.max(Number.MIN_VALUE, Math.random());
    return -Math.log(u) * msPerSimHour() / ratePerHour;
  }

  function clockMinutesAt(gameMs) {
    return mod(gameMs / 1000 / PAD_SECONDS_PER_MIN, 60.0);
  }

  function originRate(place) {
    const rate = Number(PLACE_ORIGIN_DEMAND[place] || 0);
    if (!Number.isFinite(rate) || rate < 0) {
      throw new Error("Invalid passenger origin demand for " + place + ": " + rate);
    }
    return rate * (window.privateCarTraffic ?
      (privateCarTraffic.demandMultiplier?privateCarTraffic.demandMultiplier():1.5) : 1);
  }

  function spawnOne(place, spawnMs, decisionClock) {
    const destPlace = sampleDestinationPlace(place);
    if (!destPlace) return false;

    if (window.privateCarTraffic && window.privateCarTraffic.chooseCar(place,destPlace,spawnMs)) return true;

    const choice = bestOriginEventAtClock(place, destPlace, decisionClock);
    const stops = GRAPH.places[place] || [];
    const originStop = choice ? choice.event.stop : stops[Math.floor(Math.random() * stops.length)];
    if (!originStop) return false;

    travelerIdCounter++;
    if (!WAITING_TRAVELERS[originStop]) WAITING_TRAVELERS[originStop] = [];
    const traveler = {
      id: travelerIdCounter,
      originPlace: place,  // mode choice reads first-bus waits by trip
      destPlace: destPlace,
      spawnedAt: spawnMs,
      targetEventId: choice ? choice.eid : null
    };
    WAITING_TRAVELERS[originStop].push(traveler);
    travelersDirty = true;
    tryLateBoarding(traveler, originStop);
    return true;
  }

  function resetForPopulation(population) {
    if (window.privateCarTraffic) (window.privateCarTraffic.syncPopulation||window.privateCarTraffic.reset)();
    waitingPopulation = population;
    nextArrivalMsByPlace = new Map();
    ratesByPlace = new Map();
  }

  function syncPopulationIdentity() {
    // The core replaces WAITING_TRAVELERS only when a level loads; network
    // edits keep the population (DECISIONS.md "Persistent passengers"). Use
    // that same boundary rather than wrapping loadLevel here.
    if (WAITING_TRAVELERS !== waitingPopulation) {
      resetForPopulation(WAITING_TRAVELERS);
    }
  }

  function poissonSpawnTravelers(_dt) {
    syncPopulationIdentity();
    const nowMs = gameClockMs();

    Object.keys(GRAPH.places).forEach(function(place) {
      const rate = originRate(place);
      if (rate <= 0) {
        nextArrivalMsByPlace.delete(place);
        ratesByPlace.delete(place);
        return;
      }

      // First call after a level load: an empty stop, then a fresh exponential
      // wait from this instant (Poisson increments are memoryless).
      let nextMs = nextArrivalMsByPlace.get(place);
      if (!Number.isFinite(nextMs)) {
        nextMs = nowMs + sampleInterarrivalMs(rate);
      } else if (nextMs>nowMs && ratesByPlace.get(place)!==rate) {
        // Apply a live debug-rate change to the remaining exponential wait,
        // without clearing existing vehicles/passengers or emitting a burst.
        nextMs=nowMs+(nextMs-nowMs)*ratesByPlace.get(place)/rate;
      }
      ratesByPlace.set(place,rate);

      // A long but still foreground frame may span several arrivals. Process
      // every scheduled event at its own game-clock time rather than reducing
      // the frame to one probability roll. This is what makes arrival counts
      // independent of rendering frequency.
      while (nextMs <= nowMs) {
        spawnOne(place, nextMs, clockMinutesAt(nextMs));
        nextMs += sampleInterarrivalMs(rate);
      }
      nextArrivalMsByPlace.set(place, nextMs);
    });
  }

  window.addEventListener("load", function() {
    requireCore();
    resetForPopulation(WAITING_TRAVELERS);
    spawnTravelers = poissonSpawnTravelers;
    window.PASSENGER_ARRIVAL_MODEL = MODEL_NAME;
  });
})();
