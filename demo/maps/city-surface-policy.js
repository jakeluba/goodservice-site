/* Visual interpretation of existing surface classes; never assigns map functions. */
(function(){
 'use strict';
 window.cityPavedSurfacePolicy=function(c){
  if(c.surfaceType===6)return {role:'footpath',palette:c.theme==='industrial'?['concrete-field','paving-field']:['paving-field']};
  if(c.theme==='industrial')return {role:'service-yard',palette:['gravel','concrete-courtyard','gravel']};
  if(c.theme==='civic')return {role:'civic-forecourt',palette:['stone-paving','plaza-paving']};
  if(c.theme==='commercial')return {role:'commercial-forecourt',palette:['concrete-courtyard','tiled-courtyard']};
  if(c.theme==='residential')return {role:'residential-court',palette:['brick-courtyard','pebble-courtyard']};
  if(c.waterEdges)return {role:'waterside-hardstanding',palette:['stone-paving']};
  if(c.area>=6&&!c.roadEdges)return {role:'open-plaza',palette:['plaza-paving','stone-paving']};
  return {role:'unassigned-hardstanding',palette:['gravel','concrete-courtyard']};
 };
})();
