/* Place names (DECISIONS.md, 2026-11-23, "Place names"). Data only.

   Each climate has a pool of [name, weight] from the North American region
   that matches it: temperate = Midwest and Northeast, mediterranean =
   coastal California, boreal = northern towns. The weight is how common the
   name is among that region's bus stops (docs/research/PLACE_NAMES_RESEARCH.md;
   tools/research-stop-names.py prints the scores).

   The game draws a map's names from its pool (drawPlaceNames in
   game_with_real_city-8.html). Changing a pool renames places on every map
   of that climate. No name may start with I or O: I1 and O1 read as 11 and 01. */
window.PLACE_NAME_POOLS = {
  temperate: [
    ["Ashland", 2.7], ["Arlington", 2.2], ["Adams", 1.8],
    ["Broadway", 10.5], ["Broad", 8.1], ["Belmont", 2.5],
    ["Central", 6.5], ["Cedar", 3.8], ["Capitol", 3.3],
    ["Delmar", 1.8], ["Douglas", 1.7], ["Division", 1.5],
    ["Euclid", 4.0], ["Evergreen", 2.7], ["Erie", 1.9],
    ["Forest", 2.7], ["Franklin", 2.6], ["Fulton", 1.2],
    ["Grand", 7.8], ["Greenfield", 5.6], ["Grant", 1.9],
    ["Hamilton", 7.7], ["Highland", 4.4], ["Harrison", 3.3],
    ["Jefferson", 4.6], ["Jackson", 2.3], ["James", 1.7],
    ["King", 2.5], ["Kimball", 1.1], ["Kennedy", 1.0],
    ["Lincoln", 8.3], ["Lee", 3.1], ["Liberty", 2.8],
    ["Main", 14.2], ["Madison", 5.1], ["Michigan", 4.2],
    ["Noble", 1.3], ["Nevada", 1.2], ["Norton", 1.0],
    ["Penn", 3.6], ["Pulaski", 3.1], ["Plymouth", 2.9],
    ["Ridge", 4.6], ["River", 3.9], ["Roosevelt", 2.8],
    ["State", 9.3], ["Sherman", 2.0], ["Sheridan", 1.9],
    ["Taylor", 2.4], ["Tremont", 1.3], ["Teutonia", 2.7],
    ["Vine", 3.7], ["Van Dyke", 2.2], ["Virginia", 1.1],
    ["Washington", 9.9], ["Warren", 6.1], ["Walnut", 4.1]
  ],
  mediterranean: [
    ["Atlantic", 6.1], ["Avalon", 4.1], ["Alameda", 1.8],
    ["Broadway", 14.0], ["Bundy", 4.4], ["Balboa", 2.5],
    ["Carson", 5.5], ["Centinela", 4.8], ["Cabrillo", 3.1],
    ["Del Amo", 4.5], ["De la Guerra", 1.7], ["Del Norte", 0.8],
    ["El Camino", 4.4], ["Encina", 1.7], ["Euclid", 2.0],
    ["Figueroa", 6.8], ["Foothill", 4.5], ["Fremont", 4.1],
    ["Grand", 11.6], ["Garden", 2.4], ["Glenoaks", 1.7],
    ["Hollister", 10.8], ["Highland", 2.2], ["Hawthorne", 1.7],
    ["Jefferson", 2.8], ["Junipero", 1.7], ["Jackson", 1.5],
    ["King", 1.7], ["Kester", 0.7], ["Kelton", 0.5],
    ["Lincoln", 9.2], ["La Brea", 1.5], ["La Cumbre", 1.5],
    ["Main", 20.0], ["Mission", 9.5], ["Magnolia", 4.6],
    ["National", 3.9], ["Normandie", 1.8], ["Nordhoff", 1.0],
    ["Pico", 12.6], ["Pacific", 5.5], ["Palo Verde", 3.0],
    ["Rosecrans", 3.6], ["Redondo", 2.7], ["Ramona", 1.3],
    ["Sunset", 6.2], ["Santa Fe", 7.0], ["Sepulveda", 4.2],
    ["Temple", 4.1], ["Torrey Pines", 2.1], ["Tamarack", 0.8],
    ["Vermont", 5.7], ["Valley", 5.4], ["Vista", 3.7],
    ["Washington", 8.6], ["Wilshire", 8.3], ["Willow", 4.3]
  ],
  boreal: [
    ["Arctic", 11.1], ["Alsek", 6.0], ["Arrowhead", 5.5],
    ["Boundary", 3.2], ["Balsam", 1.6], ["Bragaw", 5.7],
    ["Centennial", 4.7], ["Cordova", 3.8], ["Churchill", 3.0],
    ["Douglas", 13.8], ["Debarr", 7.1], ["Dimond", 3.8],
    ["Edward", 8.2], ["Egan", 2.3], ["Evergreen", 1.7],
    ["Falcon", 8.0], ["Franklin", 4.1], ["Forest", 1.2],
    ["Glacier", 48.3], ["Grand", 10.7], ["Grove", 3.6],
    ["Hillcrest", 4.1], ["Haines", 2.6], ["Heron", 2.6],
    ["James", 8.8], ["Jewel Lake", 3.4], ["Jordan", 2.9],
    ["Klondike", 1.7], ["Kenai", 0.8], ["Kenwood", 4.0],
    ["Lake Otis", 8.2], ["Lewes", 5.1], ["Logan", 0.7],
    ["Mendenhall", 31.9], ["Muldoon", 7.1], ["Minnesota", 7.6],
    ["Northern", 1.8], ["Nisutlin", 1.7], ["Normandy", 1.7],
    ["Providence", 3.1], ["Ponderosa", 1.7], ["Pine", 1.5],
    ["Quartz", 7.7],
    ["Range", 14.5], ["Riverside", 9.1], ["Raspberry", 1.2],
    ["Superior", 16.6], ["Spenard", 8.2], ["Spring", 2.3],
    ["Tudor", 8.6], ["Taku", 1.9], ["Topsail", 2.5],
    ["Victoria", 4.3], ["Vista", 1.9], ["Vickers", 2.3],
    ["Woodland", 6.4], ["Walsh", 6.4], ["Water", 1.7]
  ]
};
