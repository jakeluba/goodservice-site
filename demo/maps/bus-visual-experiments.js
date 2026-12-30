/* Visual extension loader. The existing bus/UI experiments live in the core
   file; the rest are loaded from here in order. The Solution space chart that
   used to follow this list went on 2026-12-25 (maps/your-networks.js). */
document.write('<script src="maps/bus-visual-experiments-core.js?v=nostrip-20261223a"><\/script>');
document.write('<script src="maps/graphics-quality.js?v=budget-20261130a"><\/script>');
document.write('<script src="maps/private-car-data.js?v=cars-20261025a"><\/script>');
if(location.protocol==='file:')document.write('<script src="assets/cars/offline-atlases.js?v=cars-20261025a"><\/script>');
document.write('<script src="maps/private-car-sheets.js?v=sheets-20261105a"><\/script>');
document.write('<script src="maps/private-car-sprites.js?v=tier-20261211a"><\/script>');
document.write('<script src="maps/private-car-art.js?v=shadow-edge-20261227a"><\/script>');

document.write('<script src="maps/private-car-traffic.js?v=merge-20261227c"><\/script>');

document.write('<script src="maps/passenger-arrival-process.js?v=merge-20261215a"><\/script>');
document.write('<script src="maps/passenger-stop-layout.js?v=oneview-figures-20261223a"><\/script>');
document.write('<script src="maps/passenger-patience.js?v=nobadge-bubblejump-20261227a"><\/script>');
document.write('<script src="maps/passenger-figures.js?v=bubblejump-20261226a"><\/script>');  // the realistic view's little people; ?figures=0 for the dots
document.write('<script src="maps/view-mode-policy.js?v=oneview-20261223a"><\/script>');
document.write('<script src="maps/map-view-controls.js?v=keepview-boardpan-20261229b"><\/script>');
document.write('<script src="maps/map-labels.js?v=oneview-20261223a"><\/script>');
document.write('<script src="maps/schematic-label-layout.js?v=boardaway-20261229a"><\/script>');
document.write('<script src="maps/route-draw-feedback.js?v=drawbar-20261228a"><\/script>');
document.write('<script src="maps/route-served-rings.js?v=stopnames-20261225a"><\/script>');
document.write('<script src="maps/unserved-places-summary.js?v=nobadge-20261226a"><\/script>');
document.write('<script src="maps/your-networks.js?v=keys-20261229a"><\/script>');
