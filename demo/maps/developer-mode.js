/* Developer mode: diagnostics + human-authored map-skill editor.
 *
 * Loaded after the core game script so it can reuse the existing debug-times
 * toggle without moving gameplay/scoring code into this module.
 */
(function() {
  "use strict";

  const STAGES = [
    ["", "Unspecified"],
    ["introduce", "Introduce"],
    ["verify", "Verify"],
    ["contrast", "Contrast"],
    ["combine", "Combine"],
  ];

  let serverWritable = false;
  let panel = null;
  let demandLayer = null;

  // The developer button is for the team, not for players (cold tutorial
  // review, 2026-11-20). It shows only on a browser that has opened the game
  // once with ?dev=1; ?dev=0 hides it again. toggleDeveloperMode() itself
  // stays available to tools and tests.
  const DEV_KEY = "goodService.developer";
  function developerAccess() {
    let asked = null;
    try { asked = new URLSearchParams(location.search).get("dev"); } catch (_) {}
    try {
      if (asked === "1") localStorage.setItem(DEV_KEY, "1");
      if (asked === "0") localStorage.removeItem(DEV_KEY);
      return localStorage.getItem(DEV_KEY) === "1";
    } catch (_) {
      return asked === "1";
    }
  }
  function applyDeveloperAccess() {
    const access = developerAccess();
    const button = document.getElementById("debugToggleBtn");
    if (button) button.hidden = !access;
    // The settings panel's test switches (junction markers, performance) are
    // for the team too (owner, 2026-11-24).
    const tools = document.getElementById("settingsDeveloper");
    if (tools) tools.hidden = !access;
  }
  applyDeveloperAccess();
  // For the team's tools outside this file (the network search, owner
  // 2026-11-26).
  window.developerAccess = developerAccess;

  function syncDemandLayer() {
    const map = document.getElementById("map");
    if (!map || !demandLayer) return;
    ["viewBox", "preserveAspectRatio"].forEach(function(name) {
      const value = map.getAttribute(name);
      if (value) demandLayer.setAttribute(name, value);
      else demandLayer.removeAttribute(name);
    });
    const ctm = demandLayer.getScreenCTM();
    if (ctm && typeof mapTextUserSizeForScale === "function") {
      const scale = (Math.hypot(ctm.a, ctm.b) + Math.hypot(ctm.c, ctm.d)) / 2;
      demandLayer.style.fontSize = mapTextUserSizeForScale(scale) + "px";
    }
  }

  function refreshBuildingDemandLabels() {
    const active = typeof showDebugTimes !== "undefined" && showDebugTimes;
    if (demandLayer) {
      demandLayer.replaceChildren();
      demandLayer.style.display = active ? "" : "none";
    }
    if (!active || typeof BUILDINGS === "undefined" || !window.cityPlotDemand) return;
    if (!demandLayer) {
      const map = document.getElementById("map"), wrap = document.getElementById("mapWrap");
      if (!map || !wrap) return;
      demandLayer = svgNS("svg");
      demandLayer.id = "developerDemandLayer";
      demandLayer.setAttribute("aria-label", "Allocated building demand: arrivals plus departures");
      demandLayer.style.cssText = "position:absolute;top:0;left:0;width:100%;height:100%;pointer-events:none;z-index:4;font-family:var(--mono,monospace);font-weight:600";
      wrap.appendChild(demandLayer);
      new ResizeObserver(syncDemandLayer).observe(wrap);
      new MutationObserver(syncDemandLayer).observe(map, {attributes:true,attributeFilter:["viewBox","preserveAspectRatio"]});
    }
    // Reuse the final OD allocation. These display-only shares neither change
    // demand nor multiply a parcel's activity when it contains an annex.
    const textured = window.cityTexturesStatus && window.cityTexturesStatus.ready && PERF.roofTexture &&
      !(window.schematicModeEnabled && window.schematicModeEnabled());
    const scene = textured ? window.cityScenePlan() : null;
    BUILDINGS.forEach(function(b) {
      const key = [b.col,b.row,b.w||1,b.h||1].join(",");
      const demand = window.cityPlotDemand(b), p = scene && scene.lots[key];
      const buildings = p ? [{id:p.id,x:p.cx,y:p.cy,area:p.worldW*p.worldH*window.cityBuildingOccupiedFraction(p.id)}]
        .concat(p.objects.filter(o=>window.cityTextureAssetInfo(o.id).category === "building")
          .map(o=>({id:o.id,x:o.x+o.w/2,y:o.y+o.h/2,area:o.w*o.h*window.cityBuildingOccupiedFraction(o.id)})))
        : [{id:"plot",x:(b.col+(b.w||1)/2)*TILE,y:(b.row+(b.h||1)/2)*TILE,area:1}];
      const area = buildings.reduce((sum,building)=>sum+building.area,0);
      buildings.forEach(function(building, index) {
        const value = area > 0 ? demand.activity*building.area/area : 0;
        const text = svgNS("text");
        text.setAttribute("x", building.x); text.setAttribute("y", building.y);
        text.setAttribute("text-anchor", "middle"); text.setAttribute("dominant-baseline", "central");
        text.setAttribute("fill", "#fff2a8"); text.setAttribute("stroke", "#101b21");
        text.setAttribute("stroke-width", "3"); text.setAttribute("stroke-linejoin", "round");
        text.setAttribute("paint-order", "stroke"); text.setAttribute("vector-effect", "non-scaling-stroke");
        text.setAttribute("data-developer-demand", value);
        text.setAttribute("data-developer-demand-plot", key);
        text.setAttribute("data-developer-demand-building", building.id+":"+index);
        text.textContent = "D " + (value>0 && value<.1 ? "<0.1" : Number(value.toFixed(1)));
        demandLayer.appendChild(text);
      });
    });
    syncDemandLayer();
  }

  function currentLevelSpec() {
    if (typeof sessionLevelPicks === "undefined" ||
        typeof currentLevelIndex === "undefined") return null;
    return sessionLevelPicks[currentLevelIndex] || null;
  }

  function currentTarget(levelSpec) {
    if (!levelSpec) return null;
    if (levelSpec.mapId !== undefined && levelSpec.mapId !== null) {
      return { kind: "map", key: String(levelSpec.mapId) };
    }
    if (levelSpec.mapSeed !== undefined && levelSpec.mapSeed !== null) {
      return { kind: "seed", key: String(levelSpec.mapSeed) };
    }
    return null;
  }

  function annotationFor(levelSpec) {
    if (typeof mapSkillAnnotationForLevel !== "function") return null;
    return mapSkillAnnotationForLevel(levelSpec);
  }

  function skillData() {
    if (typeof MAP_SKILLS_DATA === "undefined") {
      return { skills: {}, maps: {}, seeds: {} };
    }
    return MAP_SKILLS_DATA;
  }

  function escapeText(value) {
    return String(value === undefined || value === null ? "" : value);
  }

  function ensurePanel() {
    if (panel) return panel;
    const mapWrap = document.getElementById("mapWrap");
    if (!mapWrap) return null;

    panel = document.createElement("div");
    panel.id = "developerPanel";
    panel.className = "info-panel developer-panel hidden";
    panel.innerHTML =
      '<div class="developer-panel-head">' +
        '<p class="card-title">Developer mode</p>' +
        '<button class="action-btn" id="closeDeveloperBtn" type="button" aria-label="Close developer mode" title="Close developer mode">×</button>' +
      '</div>' +
      '<div class="developer-meta">' +
        '<span id="developerMapId">Map —</span>' +
        '<span id="developerMapSeed">Seed —</span>' +
      '</div>' +
      '<label class="developer-skill-option"><input id="developerDoubleTraffic" type="checkbox"> Car traffic ×2</label>' +
      '<label class="developer-skill-option"><input id="developerDragAnchors" type="checkbox"> Route-drag anchors</label>' +
      '<label class="developer-skill-option"><input id="developerScheduleLabels" type="checkbox"> Anchor departure labels (TGT/LRD)</label>' +
      '<p class="developer-subtitle">Building labels: allocated arrivals + departures. Buildings sharing a plot split its demand by occupied area.</p>' +
      '<p class="developer-subtitle">Skills</p>' +
      '<div id="developerSkillList" class="developer-skill-list"></div>' +
      '<div class="developer-field-row">' +
        '<label for="developerFocus">Focus</label>' +
        '<select id="developerFocus"></select>' +
      '</div>' +
      '<div class="developer-field-row">' +
        '<label for="developerStage">Stage</label>' +
        '<select id="developerStage"></select>' +
      '</div>' +
      '<label class="developer-note-label" for="developerNote">Notes</label>' +
      '<textarea id="developerNote" rows="4" placeholder="Why this map teaches these skills…"></textarea>' +
      '<div class="developer-actions">' +
        '<button class="action-btn ok" id="developerSaveBtn" type="button">Save</button>' +
        '<button class="action-btn" id="developerCopyBtn" type="button">Copy entry</button>' +
        '<button class="action-btn" id="developerPlaytestBtn" type="button">Copy playtest log</button>' +
      '</div>' +
      '<p id="developerSaveState" class="developer-save-state"></p>';
    mapWrap.appendChild(panel);

    panel.querySelector("#developerDoubleTraffic").addEventListener("change",function(){
      if(window.privateCarTraffic)privateCarTraffic.setDebugDoubleTraffic(this.checked);
    });
    panel.querySelector("#developerDragAnchors").addEventListener("change",function(){
      if(typeof setRouteDragAnchors==="function")setRouteDragAnchors(this.checked);
    });
    panel.querySelector("#developerScheduleLabels").addEventListener("change",function(){
      if(typeof setLayoverScheduleLabels==="function")setLayoverScheduleLabels(this.checked);
    });

    const stage = panel.querySelector("#developerStage");
    STAGES.forEach(function(item) {
      const option = document.createElement("option");
      option.value = item[0];
      option.textContent = item[1];
      stage.appendChild(option);
    });

    panel.querySelector("#closeDeveloperBtn").addEventListener("click", function() {
      if (typeof showDebugTimes !== "undefined" && showDebugTimes) {
        toggleDeveloperMode();
      } else {
        panel.classList.add("hidden");
      }
    });
    panel.querySelector("#developerSaveBtn").addEventListener("click", saveAnnotation);
    panel.querySelector("#developerCopyBtn").addEventListener("click", copyAnnotation);
    panel.querySelector("#developerPlaytestBtn").addEventListener("click", copyPlaytestLog);
    return panel;
  }

  function selectedSkills() {
    const root = ensurePanel();
    if (!root) return [];
    return Array.from(root.querySelectorAll('input[data-skill-key]:checked'))
      .map(function(input) { return input.getAttribute("data-skill-key"); });
  }

  function refreshFocusOptions(preferred) {
    const root = ensurePanel();
    if (!root) return;
    const select = root.querySelector("#developerFocus");
    const selected = selectedSkills();
    const keep = preferred !== undefined ? preferred : select.value;
    select.innerHTML = "";

    const blank = document.createElement("option");
    blank.value = "";
    blank.textContent = "None";
    select.appendChild(blank);

    const defs = skillData().skills || {};
    selected.forEach(function(key) {
      const option = document.createElement("option");
      option.value = key;
      option.textContent = defs[key] ? defs[key].title : key;
      select.appendChild(option);
    });
    select.value = selected.indexOf(keep) >= 0 ? keep : "";
  }

  function buildSkillList(annotation) {
    const root = ensurePanel();
    if (!root) return;
    const list = root.querySelector("#developerSkillList");
    const defs = skillData().skills || {};
    const selected = new Set((annotation && annotation.skills) || []);
    list.innerHTML = "";

    Object.keys(defs).forEach(function(key) {
      const label = document.createElement("label");
      label.className = "developer-skill-option";
      const input = document.createElement("input");
      input.type = "checkbox";
      input.setAttribute("data-skill-key", key);
      input.checked = selected.has(key);
      input.addEventListener("change", function() { refreshFocusOptions(); });

      const text = document.createElement("span");
      const title = document.createElement("strong");
      title.textContent = defs[key].title || key;
      const lesson = document.createElement("small");
      lesson.textContent = defs[key].lesson || "";
      text.appendChild(title);
      text.appendChild(lesson);

      label.appendChild(input);
      label.appendChild(text);
      list.appendChild(label);
    });
  }

  function editorPayload() {
    const root = ensurePanel();
    const levelSpec = currentLevelSpec();
    const target = currentTarget(levelSpec);
    if (!root || !target) return null;

    const skills = selectedSkills();
    let focus = root.querySelector("#developerFocus").value || "";
    if (skills.indexOf(focus) < 0) focus = "";
    return {
      target: target.kind,
      key: target.key,
      skills: skills,
      focus: focus,
      stage: root.querySelector("#developerStage").value || "",
      note: root.querySelector("#developerNote").value || "",
    };
  }

  function setSaveState(message, tone) {
    const root = ensurePanel();
    if (!root) return;
    const el = root.querySelector("#developerSaveState");
    el.textContent = message || "";
    el.setAttribute("data-tone", tone || "");
  }

  function refreshDeveloperPanel() {
    const root = ensurePanel();
    if (!root) return;

    const levelSpec = currentLevelSpec();
    root.querySelector("#developerDoubleTraffic").checked=!!(window.privateCarTraffic&&privateCarTraffic.debugDoubleTraffic);
    const target = currentTarget(levelSpec);
    const annotation = annotationFor(levelSpec) || {
      skills: [], focus: "", stage: "", note: ""
    };

    root.querySelector("#developerMapId").textContent =
      "Map " + (levelSpec && levelSpec.mapId !== undefined ? levelSpec.mapId : "—");
    root.querySelector("#developerMapSeed").textContent =
      "Seed " + (levelSpec && levelSpec.mapSeed !== undefined ? levelSpec.mapSeed : "—");

    buildSkillList(annotation);
    refreshFocusOptions(annotation.focus || "");
    root.querySelector("#developerStage").value = annotation.stage || "";
    root.querySelector("#developerNote").value = annotation.note || "";

    const save = root.querySelector("#developerSaveBtn");
    save.disabled = !serverWritable || !target;
    root.querySelector("#developerCopyBtn").disabled = !target;

    if (!target) {
      setSaveState("This map has neither a stable map ID nor map seed.", "bad");
    } else if (serverWritable) {
      setSaveState(
        target.kind === "map"
          ? "Saving writes maps/skills.js for map " + target.key + "."
          : "Candidate annotation will be stored by map seed " + target.key + ".",
        "good"
      );
    } else {
      setSaveState(
        "Read-only. Start developer_server.py to save; Copy entry still works.",
        ""
      );
    }
  }

  function applySavedAnnotation(payload) {
    const data = skillData();
    const entry = {
      skills: payload.skills.slice(),
      focus: payload.focus || "",
      stage: payload.stage || "",
      note: payload.note || "",
    };
    const bucket = payload.target === "map" ? data.maps : data.seeds;
    bucket[payload.key] = entry;
    const levelSpec = currentLevelSpec();
    if (levelSpec) levelSpec.skillAnnotation = entry;
  }

  async function saveAnnotation() {
    const payload = editorPayload();
    if (!payload) return;
    if (!serverWritable) {
      setSaveState("Read-only: run developer_server.py before saving.", "bad");
      return;
    }

    const button = ensurePanel().querySelector("#developerSaveBtn");
    button.disabled = true;
    setSaveState("Saving…", "");
    try {
      const response = await fetch("/api/map-skills", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = await response.json().catch(function() { return {}; });
      if (!response.ok || !body.ok) {
        throw new Error(body.error || ("HTTP " + response.status));
      }
      applySavedAnnotation(payload);
      setSaveState("Saved to maps/skills.js.", "good");
    } catch (err) {
      setSaveState("Save failed: " + (err && err.message ? err.message : err), "bad");
    } finally {
      button.disabled = !serverWritable || !currentTarget(currentLevelSpec());
    }
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text);
    }
    return new Promise(function(resolve, reject) {
      try {
        const area = document.createElement("textarea");
        area.value = text;
        area.style.position = "fixed";
        area.style.left = "-10000px";
        document.body.appendChild(area);
        area.select();
        const ok = document.execCommand("copy");
        area.remove();
        if (!ok) throw new Error("copy command was rejected");
        resolve();
      } catch (err) {
        reject(err);
      }
    });
  }

  async function copyAnnotation() {
    const payload = editorPayload();
    if (!payload) return;
    const entry = {
      skills: payload.skills,
      focus: payload.focus,
      stage: payload.stage,
      note: payload.note,
    };
    const snippet = JSON.stringify({ [payload.key]: entry }, null, 2);
    try {
      await copyText(snippet);
      setSaveState(
        "Copied " + (payload.target === "map" ? "map" : "seed") + " entry.",
        "good"
      );
    } catch (err) {
      setSaveState("Copy failed: " + (err && err.message ? err.message : err), "bad");
    }
  }

  // The playtest log (maps/playtest-log.js) as JSON: refusals per map and
  // reason id, the networks the player built on each map, and the buses that
  // stood still for minutes with what they waited for.
  // docs/PLAYTEST_SHEET.md says how to collect them.
  async function copyPlaytestLog() {
    const log = window.GoodServicePlaytestLog;
    if (!log) { setSaveState("No playtest log on this page.", "bad"); return; }
    const data = log.snapshot();
    let total = 0;
    Object.keys(data.refusals).forEach(function(m) {
      Object.keys(data.refusals[m]).forEach(function(k) { total += Number(data.refusals[m][k]) || 0; });
    });
    // The networks kept per map (what the player built), when there are any.
    const nets = data.networks || {}, netMaps = Object.keys(nets).filter(function(m) { return nets[m] && nets[m].seen && nets[m].seen.length; });
    let kept = 0;
    netMaps.forEach(function(m) { kept += nets[m].seen.length; });
    const holds = data.holds || {}, holdMaps = Object.keys(holds).filter(function(m) { return holds[m] && holds[m].list && holds[m].list.length; });
    let held = 0;
    holdMaps.forEach(function(m) { held += holds[m].list.length; });
    try {
      await copyText(JSON.stringify(data, null, 2));
      setSaveState("Copied playtest log: " + total + (total === 1 ? " refusal" : " refusals") + " on " +
        Object.keys(data.refusals).length + (Object.keys(data.refusals).length === 1 ? " map" : " maps") +
        (kept ? "; " + kept + (kept === 1 ? " network" : " networks") + " on " + netMaps.length + (netMaps.length === 1 ? " map" : " maps") : "") +
        (held ? "; " + held + (held === 1 ? " bus hold" : " bus holds") + " on " + holdMaps.length + (holdMaps.length === 1 ? " map" : " maps") : "") + ".", "good");
    } catch (err) {
      setSaveState("Copy failed: " + (err && err.message ? err.message : err), "bad");
    }
  }

  async function detectDeveloperServer() {
    if (!/^https?:$/.test(location.protocol)) {
      serverWritable = false;
      refreshDeveloperPanel();
      return;
    }
    try {
      const response = await fetch("/api/map-skills/status", { cache: "no-store" });
      const body = await response.json();
      serverWritable = !!(response.ok && body && body.writable);
    } catch (_) {
      serverWritable = false;
    }
    refreshDeveloperPanel();
  }

  // The local developer server is asked about only once developer mode is
  // on: asking on every load put two 404 errors in every player's console
  // (course player, 2026-11-23).
  let serverProbed = false;
  function probeServerOnce() { if (!serverProbed) { serverProbed = true; detectDeveloperServer(); } }
  window.toggleDeveloperMode = function() {
    if (typeof toggleDebugTimes === "function") toggleDebugTimes();
    const active = typeof showDebugTimes !== "undefined" && !!showDebugTimes;
    if (active) probeServerOnce();
    const root = ensurePanel();
    if (root) {
      root.classList.toggle("hidden", !active);
      if (active) refreshDeveloperPanel();
    }
    const button = document.getElementById("debugToggleBtn");
    if (button) {
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", active ? "true" : "false");
    }
    // Developer overlays never outlive their visible controls.
    if (!active && root) {
      ["developerDragAnchors", "developerScheduleLabels"].forEach(function(id) {
        const box = root.querySelector("#" + id);
        if (box && box.checked) { box.checked = false; box.dispatchEvent(new Event("change")); }
      });
    }
  };

  const originalRefreshLevelLabel =
    typeof refreshLevelLabel === "function" ? refreshLevelLabel : null;
  if (originalRefreshLevelLabel) {
    window.refreshLevelLabel = function() {
      originalRefreshLevelLabel();
      refreshBuildingDemandLabels();
      if (typeof showDebugTimes !== "undefined" && showDebugTimes) {
        refreshDeveloperPanel();
      }
    };
  }

  const originalRenderMap = typeof renderMap === "function" ? renderMap : null;
  if (originalRenderMap) {
    window.renderMap = function() {
      const result = originalRenderMap.apply(this, arguments);
      refreshBuildingDemandLabels();
      return result;
    };
  }

  const button = document.getElementById("debugToggleBtn");
  if (button) {
    button.setAttribute("aria-label", "Developer mode");
    button.setAttribute("title", "Developer mode");
    button.setAttribute("aria-pressed", "false");
  }
  ensurePanel();
  if (typeof showDebugTimes !== "undefined" && showDebugTimes) probeServerOnce();
})();
