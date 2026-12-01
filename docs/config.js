// Settings for the Small Joys web map.
// After you deploy the Apps Script (see "Web map setup.md"), paste its web app URL below.
// While scriptUrl is empty, the map runs in demo mode and edits stay in your own browser.
window.SMALL_JOYS_CONFIG = {
  scriptUrl: 'https://script.google.com/macros/s/AKfycbyptjUfqPfX3WdqQVpTHGOUNjG_2zSRcGzK0LqlYPiiFNyUo8E4TZ_UX10tBJjYRM8z/exec',

  title: 'Mapping Small Joys',

  // Where the map opens: [latitude, longitude] and zoom level.
  // Default: American University main campus.
  center: [38.9369, -77.0888],
  zoom: 17,

  // Optional: the area students can map in, as [[south, west], [north, east]] in
  // latitude/longitude. Shapes outside it are rejected, the area outside is shaded,
  // and the map can't be panned far away. Leave as null to allow anywhere.
  // Example (around American University): [[38.9310, -77.0965], [38.9490, -77.0780]]
  // To enforce it on the sheet too, set EDIT_BOUNDS in the Apps Script to the same box.
  editBounds: [[38.9310, -77.0965], [38.9490, -77.0780]],

  // The basemap the map opens with. Students can switch it in the top bar.
  // Choices: 'streets' (OpenStreetMap), 'light' (light gray), 'imagery' (aerial photo),
  //          'topo' (Esri topographic), 'none' (blank background)
  // Pick one that looks different from your scanned FieldPapers map.
  basemap: 'light',

  // How often (in seconds) each browser checks the sheet for classmates' edits.
  pollSeconds: 15,

  // Optional: a georeferenced scan of a paper map for students to trace over.
  // See "Adding a scanned paper map" in "Web map setup.md". Leave as null for none.
  //
  // image:  path to a PNG or JPG inside the docs folder
  // extent: the extent QGIS shows in Layer Properties > Information for an EPSG:3857 layer,
  //         pasted as-is, e.g. '-8584612.11,4710601.70 : -8583797.56,4711284.82'
  //         (or use bounds: [[south, west], [north, east]] in latitude/longitude instead)
  // tiles:  alternatively, an XYZ tile URL like 'https://example.org/{z}/{x}/{y}.png'
  //
  // overlay: {
  //   name: 'Demo paper map',
  //   image: 'overlays/demo_map.jpg',
  //   extent: '-8584612.11,4710601.70 : -8583797.56,4711284.82',
  //   opacity: 0.7
  // },
  overlay: null
};
