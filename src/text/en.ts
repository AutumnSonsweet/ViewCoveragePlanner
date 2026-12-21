/**
 * The same in English, in the terms of photogrammetry and of 3D software. Everything starts with
 * a capital and goes on without: menus, buttons, labels and titles alike. Buttons are verbs.
 */
import { count, many } from './format.ts';
import type { Words } from './zh.ts';

const cameras = (n: number) => many(n, 'camera');
/** "replan" as it goes into a button: first or after something else. */
const then = (what: string, again: string) => `${what} and ${again}`;

export const en: Words = {
  name: 'View Coverage Planner',
  other: '中文',
  list: (items) => items.join(', '),
  clauses: (items) => items.join('; '),

  page: {
    menu: 'Menu',
    toolbar: 'Toolbar',
    workspace: 'Workspace',
    workspaceHeight: 'Workspace height',
    parameters: 'Parameters',
    preset: 'Preset',
    goal: 'Goal',
    goalViews: 'Cameras',
    goalCoverage: 'Coverage',
    views: 'Number of cameras',
    coverage: 'Target coverage, percent',
    maxIncidence: 'Max incidence',
    limited: 'Limit positions',
    limits: 'Limits on camera positions',
    elevation: 'Elevation',
    elevationFrom: 'Min elevation, degrees',
    elevationTo: 'Max elevation, degrees',
    azimuth: 'Azimuth',
    azimuthFrom: 'Start azimuth, degrees',
    azimuthTo: 'End azimuth, degrees',
    distance: 'Distance',
    distanceFrom: 'Min distance, R',
    distanceTo: 'Max distance, R',
    advanced: 'Advanced',
    reset: 'Reset',
    exact: 'Always use all cameras',
    of: 'Surface',
    ofExterior: 'Exterior',
    ofReachable: 'Visible within limits',
    ofAll: 'All surfaces',
    maxViews: 'Max cameras',
    rule: 'Visibility',
    ruleSight: 'Unoccluded',
    ruleIncidence: 'Unoccluded + incidence',
    transparent: 'Transparency',
    transparentOpaque: 'Treat as opaque',
    transparentIgnore: 'Ignore',
    fov: 'Field of view',
    frameAll: 'Whole model in every image',
    cavities: 'Allow cameras in cavities',
    sides: 'Faces counted',
    sidesFront: 'Front',
    sidesEither: 'Either side',
    sidesBoth: 'Both sides separately',
    resolution: 'Image size',
    width: 'Image width, pixels',
    height: 'Image height, pixels',
    pixels: 'px',
    density: 'Min density',
    pixelsPerR: 'px/R',
    candidates: 'Candidates',
    samples: 'Sample points',
    checkSamples: 'Check points',
    seed: 'Seed',
    leftWidth: 'Width of the left column',
    model: 'Model',
    overlap: 'Image overlap',
    up: 'Up',
    upAxis: 'Up axis',
    dropHere: 'Drop a model file here, or',
    tableHeight: 'Height of the camera list',
    cameras: 'Cameras',
    cameraList: 'List of cameras',
    listedAs: 'Show as',
    list: 'List',
    shots: 'Thumbnails',
    rightWidth: 'Width of the right column',
    result: 'Result',
    letGo: 'Drop to import',
  },

  menus: {
    file: 'File',
    edit: 'Edit',
    view: 'View',
    workflow: 'Workflow',
    tools: 'Tools',
    help: 'Help',
  },
  commands: {
    import: 'Import model',
    sample: 'Open sample model',
    openPlan: 'Open plan',
    savePlan: 'Save plan',
    report: 'Export report',
    export: 'Export cameras',
    previous: 'Previous camera',
    next: 'Next camera',
    deselect: 'Clear selection',
    defaults: 'Reset parameters',
    home: 'Reset view',
    front: 'Front view',
    back: 'Back view',
    left: 'Left view',
    right: 'Right view',
    top: 'Top view',
    bottom: 'Bottom view',
    cameras: 'Show cameras',
    coverage: 'Show image overlap',
    grid: 'Show grid',
    start: 'Plan cameras',
    cancel: 'Cancel processing',
    evaluate: 'Evaluate cameras',
    render: 'Render images',
    commandLine: 'Copy as command line',
    flip: 'Flip normals',
    layout: 'Reset layout',
    keys: 'Keyboard shortcuts',
    about: 'About',
  },
  cancel: 'Cancel',
  close: 'Close',

  status: {
    copied: 'Command line copied to the clipboard',
    notCopied: 'Cannot write to the clipboard',
    noWebGl: 'WebGL 2 is off in this browser: no 3D view. Planning still works',
    noWebGlHere: 'WebGL 2 is off in this browser',
    sample: 'Sample model. Drop your own file here, or',
    seconds: (seconds) => `Took ${seconds} s`,
    candidates: (n) => many(n, 'candidate camera'),
    samples: (n, check) => `${many(n, 'sample point')}, ${many(check, 'check point')}`,
    during: (title, step) => `${title}: ${step}`,
    opening: (name) => `Importing ${name}`,
    openingPlan: 'Opening plan',
    evaluating: 'Evaluating cameras',
    planning: 'Planning cameras',
    rendering: 'Rendering images',
    nextImport: 'Next: import a model',
    wrong: 'Correct the marked parameter to plan',
    nextPlan: 'Next: click “Plan cameras”',
    changedEvaluated: 'Parameters changed. Evaluate the cameras again to update',
    changed: 'Parameters changed. Click “Plan cameras” to update',
    nowhere: 'No feasible camera position. Change the parameters and replan',
    sampleDone: 'Sample model planned. Next: import your own model',
    accounting: 'Finding out why areas are missed',
    evaluated: 'Evaluation done. Next: see “Result” for what is missed and why',
    nextExport: (views) => `Next: export the cameras, or render ${many(views, 'image')}`,
  },
  steps: {
    read: 'Reading model',
    inspect: 'Checking mesh',
    prepare: 'Building BVH',
    sampling: 'Sampling surface',
    visibility: 'Testing visibility',
    aiming: 'Testing surface-aimed candidates',
    searching: 'Adding candidates',
    selecting: 'Selecting cameras',
    verifying: 'Checking on separate points',
    accounting: 'Sorting missed areas by cause',
    limits: 'Testing the effect of each limit',
    comparing: 'Computing uniform coverage',
    colouring: 'Computing image overlap',
    rendering: 'Rendering',
  },

  problems: {
    import: (why) => `Import failed: ${why}`,
    importFile: (name, why) => `Import failed: ${name}: ${why}`,
    tooLarge: (megabytes, most) =>
      `${megabytes} MB is over the ${most} MB limit of the web version. Use the command line`,
    sample: 'Cannot load the sample model',
    plan: (why) => `Planning failed: ${why}`,
    evaluate: (why) => `Evaluation failed: ${why}`,
    causes: (why) => `Cannot tell why areas are missed: ${why}`,
    export: (why) => `Export failed: ${why}`,
    render: (why) => `Rendering failed: ${why}`,
    rendered: (but) => `Rendering done. ${but}`,
    openPlan: (name, why) => `Cannot open plan: ${name}: ${why}`,
    notAPlan: 'not a plan saved by this tool',
    emptyPlan: 'the plan has no cameras',
    otherPlan: (file) => `the plan is for ${file}. Import that model first, then open the plan`,
    reevaluated: 'coverage differs from the file, so the cameras were evaluated again',
    notOnPage: (options) =>
      `${options.join(', ')} cannot be set in the web version and will be dropped when you replan`,
    about: (name, what) => `${name}: ${what}`,
    noFiles: 'no files',
    severalModels: (n, names) =>
      `${n} model files (${names.join(', ')}${n > names.length ? ', …' : ''}). Import one at a time`,
    noModel: (formats) => `no model file (supported: ${formats})`,
    missing: (names, n) =>
      `Missing ${many(n, 'texture')}: ${names.join(', ')}${n > names.length ? ', …' : ''}. Import them together with the model`,
    unreadable: 'cannot read the file. It may have been moved or changed',
    notCameras: 'the file is too large to be a camera file',
    noCardMemory: 'out of video memory',
    noModelOpen: 'no model',
    basis: 'KTX2 textures are not supported here. Use solid shading',
    noMaterials: 'cannot read the materials. Use solid shading',
    noThread: 'a worker thread did not start',
    noWorker: 'a worker thread did not start. Reload the page',
    broken: (message) => `processing error (${message})`,
    bug: (message) => `internal error (${message})`,
    noArea: 'every face has zero area, so there is no surface to cover',
    allTransparent:
      'every face is transparent, so there is no surface to cover. Set “Transparency” to “Treat as opaque”',
    tooManyTriangles: (n, most) =>
      `${count(n)} faces is over the ${count(most)} limit of the web version. Use the command line`,
    moreGiven: 'fewer cameras asked for than already exist',
    tooMuch: 'candidates × sample points is too large for memory',
    invalid: (what) => `invalid parameter (${what})`,
    noMemory: 'out of memory',
  },

  models: {
    empty: 'empty file',
    otherFormat: (extension, formats) => `.${extension} is not supported (supported: ${formats})`,
    unknownFormat: (formats) => `unknown format (supported: ${formats})`,
    notThatFormat: (extension, formats) =>
      `the content is neither .${extension} nor another supported format (${formats})`,
    truncatedStl: 'incomplete file, or not STL: less data than the header states',
    truncated: 'incomplete file: less data than the header states',
    malformed: 'damaged file',
    malformedAt: (detail) => `damaged file (${detail})`,
    unsupported: (what) => `${what} is not supported`,
    missingFile: (name) => `cannot find ${name}, which the file refers to`,
    importTogether: (missing) => `${missing}. Import them together`,
    noTriangles: 'no triangles',
    tooManyTriangles: (n, most) => `${n} faces, over the limit of ${most}`,
  },

  remarks: {
    inward:
      'Normals point inward, so the exterior surface is not counted. Click “Flip normals” in the “Tools” menu',
    flipped: 'Normals flipped',
    inconsistent: (edges) =>
      `${many(edges, 'edge')} with opposite normals on either side: part of the surface is not counted. Under “Advanced”, set “Faces counted” to “Either side”`,
    boundary: (edges) => `${many(edges, 'boundary edge')}: the mesh is open`,
    nonManifold: (edges) =>
      `${many(edges, 'non-manifold edge')}: inside and outside may be undecided there`,
    duplicate: (faces) => `${many(faces, 'duplicate face')}: area counted more than once`,
    degenerate: (faces) => `${many(faces, 'degenerate face')}: no area counted`,
    invalid: (faces) => `${many(faces, 'face')} with invalid coordinates ignored`,
    transparent: (faces) => `${many(faces, 'face')} with transparent materials`,
    otherFormat: (extension, format) => `Named .${extension} but contains ${format}; read as such`,
    badIndices: (faces) => `${many(faces, 'face')} with missing vertices ignored`,
    nonTriangles: (primitives) => `${many(primitives, 'point or line primitive')} ignored`,
    restPose: (meshes) =>
      `${many(meshes, 'mesh', 'meshes')} with a skin or morph targets read in rest pose`,
    incomplete: 'The file may be truncated; only complete faces were read',
    instanced: 'Uses GPU instancing; only one copy of the mesh was read',
  },

  tree: {
    none: 'No model',
    mesh: 'Mesh',
    size: (triangles, watertight) =>
      `${many(triangles, 'face')}, ${watertight ? 'watertight' : 'not watertight'}`,
    given: 'Existing',
    remove: 'Remove',
    file: (name, n) => `${name}, ${cameras(n)}`,
    keptOf: (name) => `Existing cameras of ${name}`,
    cameras: (n) => `Cameras (${n})`,
    camera: (n) => `Camera ${n}`,
    azimuth: (degrees) => `Az. ${degrees}`,
    elevation: (degrees) => `El. ${degrees}`,
  },
  table: {
    none: 'After planning, the position and coverage of each camera are listed here.',
    camera: 'Camera',
    azimuth: 'Azimuth',
    elevation: 'Elevation',
    distance: 'Distance',
    added: 'Added',
    total: 'Total',
    inR: (distance, radius) => `${distance} R (R: bounding sphere radius, ${radius})`,
    given: 'existing',
    inCavity: 'in cavity',
    marked: (camera, marks) => `${camera} (${marks.join(', ')})`,
    shotName: (which) => `Cam ${which}`,
    shot: (added, total) => `Adds ${added}, ${total} in total`,
  },
  tabs: {
    camera: 'Camera view',
    cameraOf: (n) => `Camera ${n} view`,
    keys: 'Left drag: rotate　Wheel: zoom　Right drag: pan　Click: select camera',
    cameraKeys: (width, height, fov) =>
      `${width} × ${height} px　Field of view ${fov}　↑ ↓ Switch camera`,
  },

  phone: {
    menu: 'Menu',
    parameters: 'Parameters',
    result: 'Result',
    cameras: 'Cameras',
    panel: 'Panel height',
    previous: 'Previous camera',
    next: 'Next camera',
    back: 'Back',
    covered: 'Exterior coverage',
    sample: 'Sample model',
    changed: 'Parameters changed, result not updated',
  },

  form: {
    presets: { orbit: 'Orbit', turntable: 'Turntable', free: 'Free' },
    preset: (name, views) => `${name}, ${cameras(views)}`,
    custom: (name) => `Custom (${name})`,
    limits: { elevation: 'Elevation', azimuth: 'Azimuth', distance: 'Distance' },
    limit: (name, from, to) => `${name} ${from} to ${to}`,
    several: (names) => `${names.length} limits`,
    anywhere: 'Any direction',
    noTransparent: 'None in model',
    unlimited: 'No limit',
    automatic: (distance) => `Auto, ${distance} R`,
    free: (inside, farthest) =>
      `Cameras can stand anywhere outside the model${inside ? ' and in its cavities' : ''}, up to ${farthest}\u00a0R from the surface (R: bounding sphere radius). Images may not show the whole model.`,
    distance: (radius, fit) =>
      `R: bounding sphere radius${radius ? `, ${radius}` : ''}. With no limit, ${fit}\u00a0R is used, which just fits the whole model.`,
    changed: (n) => `\u00a0(${n} changed)`,
  },
  typed: {
    number: (from, to) => `Must be between ${from} and ${to}`,
    whole: (from, to) => `Must be a whole number between ${from} and ${to}`,
    coverage: 'Must be greater than 1 and at most 100',
    density: 'Must be 0 or more',
    resolution: 'Width and height must be whole numbers between 1 and 65,536',
    bounds: 'Enter min and max',
    azimuthBounds: 'Enter start and end',
    elevation: 'Must be between −90 and 90',
    order: 'Min is greater than max',
    azimuthOrder: 'Start must be less than end',
    azimuthAcross: (from, to) =>
      `Start must be less than end. To go across 180°, enter ${from} to ${to}`,
    azimuthRange: 'The range must not exceed 360 degrees',
    positive: 'Must be greater than 0',
    tooNear: (fit) =>
      `Max is below ${fit} R, too close to fit the whole model. For close-ups, clear “Whole model in every image” under “Advanced”`,
    inside: 'Max must be greater than 1 R: cameras stay outside the bounding sphere',
  },

  result: {
    none: 'After planning, the coverage, how it grows with the number of cameras, and why areas are missed are shown here.',
    pending: 'Processing',
    checked: (error) => `Checked on separate points, ±${error}% (95% confidence)`,
    all: (share) => `All surfaces, including interior: ${share}`,
    comparison: (views, share) => `A new plan of ${cameras(views)} reaches ${share}`,
    outside: (list) =>
      `${list.length === 1 ? 'Camera' : 'Cameras'} ${list.join(', ')} outside the current position limits`,
    reached: (coverage) => `Target coverage of ${coverage}% reached`,
    ranOut: (views) => `No gain in coverage after camera ${views}`,
    notReached: (coverage) => `Target coverage of ${coverage}% not reached`,
    again: (view) => `From camera ${view} on, areas are seen again from other angles`,
    notReachedWith: (views, coverage) =>
      `Target coverage of ${coverage}% not reached with ${cameras(views)}`,
    exterior: (views) => `Exterior coverage, ${cameras(views)}`,
    curve: 'Coverage by number of cameras',
    missed: (share) => `Missed ${share}`,
    most: (share) => `Max within current limits: ${share}`,
    cavities: (share, n) => `Coverage in cavities: ${share}, ${cameras(n)} inside`,
    why: 'Why areas are missed',
    scattered: 'What is missed is scattered; no cause reaches 0.05%.',
    whole: 'The exterior surface is fully covered.',
    inner: (share) => `Not exterior surface ${share}`,
    show: 'Show on the model',
    nowhere: 'No feasible camera position',
    nothingSeen: 'Within the current limits no camera sees any surface.',
    inward: 'The normals of the mesh point inward.',
    flip: 'Flip normals and replan',
    thisPlan: 'This plan',
    existing: 'Existing',
    uniform: 'Uniform',
    chart: (views, ends) => `Coverage with ${cameras(views)}: ${ends.join(', ')}`,
    readout: (views, plan, uniform) =>
      `${cameras(views)}: this plan ${plan}${uniform ? `, uniform ${uniform}` : ''}`,
  },

  causes: {
    incidence: 'Incidence angle too large',
    elevation: 'Outside elevation range',
    azimuth: 'Outside azimuth range',
    distance: 'Outside distance range',
    density: 'Pixel density too low',
    position: 'Blocked by position limits',
    several: 'Blocked by several limits',
    'not-searched': 'Missed by candidates',
    budget: 'Too few cameras',
    sealed: 'Enclosed inside',
    'no-sight': 'In cavities',
    unresolved: 'Inside or outside undecided',
  },
  findings: {
    replan: 'replan',
    reevaluate: 're-evaluate',
    locate: 'Locate on model',
    incidence: (degrees) => `Visible, but only at incidence angles above ${degrees}.`,
    setIncidence: (degrees, again) => then(`Set to ${degrees}`, again),
    anyIncidence: (again) => then('Remove incidence limit', again),
    elevation: (from, to) => `Not visible from elevations ${from} to ${to}.`,
    fromBelow: (from) => `Min elevation is ${from}: not visible from below.`,
    fromAbove: (to) => `Max elevation is ${to}: not visible from above.`,
    widening: (why, to, more) => `${why} Widening to ${to} adds about ${more}.`,
    widen: (to, again) => then(`Widen to ${to}`, again),
    azimuth: (from, to) => `Not visible from azimuths ${from} to ${to}.`,
    distance: (from, to) => `Not visible from distances ${from} to ${to} R.`,
    autoDistance: (again) => then('Use auto distance', again),
    density: (least) => `Visible, but with less than ${least} px/R.`,
    enlarge: (width, height, again) => then(`Set to ${width} × ${height}`, again),
    position: 'Visible only without the position limits.',
    anywhere: (again) => then('Remove position limits', again),
    several: 'Removing any one limit is not enough to see it.',
    anyhow: (again) => then('Remove all limits', again),
    notSearched: 'Visible within the current limits, but no candidate camera sees it.',
    moreCandidates: (n, again) => then(`Use ${count(n)} candidates`, again),
    existing: 'Missed by the existing cameras; more cameras can see it.',
    keep: (views) => `Keep and add up to ${cameras(views)}`,
    sealed: 'Enclosed by the exterior surface. No camera can see it.',
    cavityMissed: 'Not visible from outside, and missed by cameras in cavities.',
    cavity: 'Not visible from outside. Cameras in cavities may see it.',
    enter: (again) => then('Allow cavities', again),
    unresolved: 'The mesh has gaps or overlaps here.',
    atMost: (views) => `Reached the max of ${cameras(views)}. More cameras still add coverage.`,
    raiseMost: (views, again) => then(`Raise max to ${views}`, again),
    crumbs: 'More cameras add almost nothing; what is left is scattered.',
    noSamples: 'More cameras add nothing: there are no sample points here.',
    moreSamples: (n, again) => then(`Use ${count(n)} points`, again),
    moreCameras: (more, share) => `${many(more, 'more camera')} would add ${share}.`,
    reachedAnd: (more) => `Target coverage reached. ${more}`,
    setCameras: (views) => `Plan ${cameras(views)}`,
  },

  dialogs: {
    keysCancel: 'Cancel processing, clear selection',
    keysStep: 'Previous, next camera',
    keysStepWhere: '↑ ↓ (in the workspace or camera list)',
    keysMove: 'Rotate, pan, zoom',
    keysMoveWith: 'Left drag, right drag, wheel',
    version: (version) => `Version ${version}, MIT License.`,
    local: 'Models are processed in your browser and never uploaded.',
    credits:
      'Sample model: Marble Bust 01 by Rico Cilliers, Poly Haven, CC0. 3D view by three.js, MIT License.',
    notices: 'Third-party notices',
    source: 'Source code',
    inward: 'Normals point inward',
    inwardText:
      'All normals of this model point inward. With front faces counted, its exterior surface is left out.',
    leave: 'Keep as is',
    camerasFile: 'Camera file',
    choose: 'Choose files',
    noFile: 'None chosen',
    camerasFiles:
      'cameras.json, a plan, transforms.json, or cameras.txt and images.txt of COLMAP (choose both).',
    onlyEvaluate: 'Evaluate coverage and what is missed',
    keepTarget: (coverage) => `Keep and add cameras, target coverage ${coverage}%`,
    keepTotal: 'Keep and add cameras, total',
    total: 'Total number of cameras',
    totalWrong: (least) => `The total must be a whole number between ${least} and 1,000`,
    begin: 'Start',
    place: (place) => `“Limit positions” will be set as in that plan: ${place}.`,
    placeAnywhere: 'no limits',
    placeCavities: 'no limits, cameras can be in cavities',
    format: 'Format',
    file: 'File',
    cameras: 'Cameras',
    exported: (views, width, height) => `${cameras(views)}, ${width} × ${height} px`,
    export: 'Export',
    shading: 'Shading',
    shadings: { material: 'Material', plain: 'Solid', coverage: 'Image overlap' },
    background: 'Background',
    clear: 'Transparent',
    solid: 'Color',
    backgroundColour: 'Background color',
    images: 'Images',
    rendered: (views, width, height) => `${many(views, 'PNG file')}, ${width} × ${height} px`,
    renderedSize:
      'This is the planned image size. To change it, set it under “Advanced” and replan.',
    render: 'Render',
  },

  formats: {
    json: 'JSON (cameras.json, can be evaluated with this tool)',
    blender: 'Blender script (cameras.py)',
    gltf: 'glTF 2.0 (cameras.gltf, camera nodes only)',
    colmap: 'COLMAP text model (sparse/0/*.txt, for RealityScan)',
    nerf: 'transforms.json (instant-ngp, nerfstudio)',
    bundler: 'Bundler v0.3 (bundle.out + list.txt, for Metashape)',
  },
  cameras: {
    orthographic: (camera, format) =>
      `camera ${camera} is orthographic; ${format} has perspective cameras only`,
    otherAspect: (camera, size, format) =>
      `the aspect ratio of camera ${camera} does not match the image size ${size}; cameras in ${format} share one image size`,
    noArray: 'no cameras array',
    emptyArray: 'the cameras array is empty',
    at: (camera, what) => `camera ${camera}: ${what}`,
    atLine: (file, line, what) => `${file} line ${line}: ${what}`,
    notAnObject: 'not an object',
    notThree: (name) => `${name} must be three numbers`,
    notANumber: (name) => `${name} must be a number`,
    projection: 'projection must be perspective or orthographic',
    noScale: 'orthographic camera without ortho_scale',
    notFinite: 'contains a number that is not finite',
    noDirection: 'position equals target',
    noUp: 'up is a zero vector',
    fieldOfView: 'fov_y must be between 0 and 180',
    aspect: 'aspect must be greater than 0',
    scale: 'ortho_scale must be greater than 0',
    clips: 'clip_start must be at least 0 and less than clip_end',
    needsBoth: (name) => `${name} is missing; both files are needed`,
    binary: 'COLMAP .bin files are not supported. Export them as text with COLMAP first',
    oneFile: 'only one JSON file at a time',
    notJson: 'not valid JSON',
    none: 'no cameras',
    badNumbers: 'invalid values',
    distorted: 'Lens distortion is ignored',
    offCentre: 'The principal point is off-center and treated as centered',
    unsupported: (model) => `${model} cameras are not supported`,
    notAMatrix: 'transform_matrix must be a 4 × 4 matrix',
    noFocal: 'fl_x or camera_angle_x is missing',
    incomplete: 'parameters are missing',
    notAPose: 'expected a quaternion and a translation',
    noCamera: (id) => `no camera ${id} in cameras.txt`,
    zeroQuaternion: 'the quaternion is zero',
    otherModel: 'The cameras are for a model of another size or position',
    otherModelOf: (file) => `The cameras are for a model of another size or position (${file})`,
    astray: (n, astray) =>
      `${astray} of ${cameras(n)} do not point at this model; they may be for another one`,
  },

  report: {
    surfaces: {
      all: 'All surfaces',
      exterior: 'Exterior surface',
      reachable: 'Visible within limits',
    },
    reasons: {
      sealed: 'Enclosed inside',
      'no-sight': 'In cavities',
      unresolved: 'Inside or outside undecided',
      constraints: 'Blocked by the limits',
      budget: 'Too few cameras',
      'not-searched': 'Missed by candidates',
    },
    advices: {
      sealed: 'No camera can see it; not part of the exterior surface',
      'no-sight':
        'Not visible from outside, not part of the exterior surface; to cover it, use --preset free --allow-cavities',
      unresolved: 'The mesh has gaps or overlaps here; not part of the exterior surface',
      constraints:
        'Relax --elevation, --distance, --max-incidence or --min-density, or use --preset free',
      budget: 'Use more cameras',
      'not-searched': 'Raise --candidates',
    },
    changeCameras: 'Move the cameras or add more',
    moreSamples: 'No sample points for selection fell here; raise --samples',
    layouts: {
      uniform: 'Uniform',
      ring: 'Single ring',
      tetrahedron: 'Tetrahedron, 4 cameras',
      'six-sides': 'Six sides, 6 cameras',
      'cube-corners': 'Cube corners, 8 cameras',
      icosahedron: 'Icosahedron, 12 cameras',
    },
    layoutAt: (layout, elevation) => `${layout} (elevation ${elevation}°)`,
    sources: { given: 'Existing', planned: 'Selected', extra: 'Extra' },
    yes: 'Yes',
    no: 'No',

    title: (file) => `Coverage report: ${file}`,
    covered: (share, interval) =>
      `${share} of the exterior surface (95% confidence interval ${interval})`,
    evaluated: (views, covered) =>
      `The ${many(views, 'existing camera')} ${views === 1 ? 'covers' : 'cover'} ${covered}.`,
    comparison: (share) => ` A new plan of as many cameras covers ${share}.`,
    nothing:
      'No plan found: within the current limits no camera sees any surface. Relax the limits under “Parameters”; if the normals point inward, add --flip-normals.',
    found: (views, covered) =>
      `Plan found: ${many(views, 'camera')} ${views === 1 ? 'covers' : 'cover'} ${covered}.`,
    atLeast: (views, share, interval) =>
      ` ${share} of the exterior surface is seen by at least ${cameras(views)} (${interval}).`,
    asked: (views, of, share) => {
      const what = {
        all: 'all surfaces',
        exterior: 'the exterior surface',
        reachable: 'what is visible within limits',
      }[of];
      return `${share} of ${what} seen${views > 1 ? ` by at least ${cameras(views)}` : ''}`;
    },
    reached: (asked) => `Target reached: ${asked}.`,
    notReached: (asked, most, got) =>
      `Target not reached: asked for ${asked}; the plan found with up to ${most} cameras has ${got}.`,
    ranOut: (views) => `More cameras add no coverage after camera ${views}.`,
    notFilled: (candidates, views) =>
      ` There are only ${candidates} candidate cameras, not enough for ${views}.`,
    filled: (views) => ` The other ${views} see areas again from other angles.`,

    remarks: {
      otherFormat: (extension, format) =>
        `Named .${extension} but contains ${format}; read as ${format}.`,
      badIndices: (faces) => `${many(faces, 'face')} with missing vertices ignored.`,
      nonTriangles: (primitives) => `${many(primitives, 'point or line primitive')} ignored.`,
      restPose: (meshes) =>
        `${many(meshes, 'mesh', 'meshes')} with a skin or morph targets read in rest pose.`,
      incomplete:
        'The ASCII STL has no proper end and may be truncated; only complete faces were read.',
      instanced: 'The file uses GPU instancing; only one copy of the mesh was read.',
      transparent: (faces, area) =>
        `${many(faces, 'face')} with transparent, masked or transmissive materials, area ${area}: plan and evaluate treat them as opaque; --transparent ignore leaves them out.`,
      transparentOpaque: (faces, area) =>
        `${many(faces, 'face')} with transparent, masked or transmissive materials, area ${area}, treated as opaque: they occlude and are to be covered; --transparent ignore leaves them out.`,
      transparentIgnored: (faces, area) =>
        `${many(faces, 'face')} with transparent, masked or transmissive materials, area ${area}, ignored: they neither occlude nor count as surface.`,
      invalid: (faces) => `${many(faces, 'face')} with non-finite coordinates ignored.`,
      degenerate: (faces) =>
        `${many(faces, 'degenerate face')} (zero area): no area counted, and they do not occlude.`,
      duplicate: (faces) =>
        `${many(faces, 'duplicate face')}: their area is counted more than once in all surfaces.`,
      boundary: (edges) =>
        `${many(edges, 'boundary edge')}, the mesh is open: what can be seen through the openings counts as exterior surface; of a single-sided sheet only the front counts, use --sides either or both for the back.`,
      nonManifold: (edges) =>
        `${many(edges, 'non-manifold edge')}: occlusion is not affected; inside and outside may be undecided there, see “Inside or outside undecided”.`,
      inconsistent: (edges) =>
        `${many(edges, 'edge')} with opposite normals on either side: with --sides front, faces that point inward are never seen and coverage is too low; use --sides either.`,
      inward:
        'All normals point inward: with --sides front the exterior surface is never seen; flip them with --flip-normals.',
    },
    mesh: {
      format: 'Format',
      units: 'Units',
      metres: 'meters',
      noUnits: 'not given in the file',
      faces: 'Faces',
      vertices: 'Vertices',
      welded: (vertices, welded) => `${vertices} (${welded} at distinct positions)`,
      components: 'Connected components',
      area: 'Surface area',
      bounds: 'Bounding box',
      watertight: 'Watertight',
      consistent: 'Consistent normals',
      normals: 'Normals',
      flipped: 'flipped',
      boundary: 'Boundary edges',
      nonManifold: 'Non-manifold edges',
      degenerate: 'Degenerate faces',
      duplicate: 'Duplicate faces',
    },
    settings: {
      preset: 'Camera preset',
      presets: { orbit: 'Orbit', turntable: 'Turntable', free: 'Free' },
      azimuth: 'Azimuth (degrees)',
      elevation: 'Elevation (degrees)',
      range: (from, to) => `${from} to ${to}`,
      distance: 'Distance',
      standoff: 'Standoff distance of surface-aimed cameras',
      frameAll: 'Whole model in every image',
      camera: 'Camera',
      orthographic: 'orthographic',
      perspective: (fov) => `perspective, vertical field of view ${fov}°`,
      resolution: 'Image size (pixels)',
      maxIncidence: 'Max incidence angle (degrees)',
      minDensity: 'Min pixel density',
      density: (least) => `${least} pixels per unit length`,
      unlimited: 'no limit',
      sides: 'Faces counted',
      sidesNames: { front: 'front', either: 'either side', both: 'both sides separately' },
      overlap: 'Required overlap',
      atLeast: (views) => `at least ${views} camera${views === 1 ? '' : 's'} per point`,
      transparent: 'Transparent materials',
      ignored: 'ignored',
      opaque: 'treated as opaque',
      candidates: 'Candidate cameras',
      around: (around, aimed) => `${around} around the model, ${aimed} aimed at the surface`,
      researched: (n) => `, ${n} added in a second search`,
      noRoom: (places) => `; no room for a camera in front of ${many(places, 'more place')}`,
      samples: 'Sample points',
      sampled: (chosen, check) => `${chosen} for selection, ${check} for checking`,
      seed: 'Seed',
    },

    coverage: 'Coverage',
    denominator: 'Surface',
    area: 'Area',
    coveredArea: 'Covered area',
    interval: '95% confidence interval',
    inCavities: 'In cavities',
    coverageNote: (samples, most) =>
      `Coverage is measured by ray casting on ${samples} separate points that were not used to select cameras. Exterior surface: what can be seen in a straight line from outside the model, whatever the limits on cameras. Visible within limits: the part of the exterior surface that some camera within the limits under “Parameters” can see, ${most} of the exterior surface. Both are lower bounds found by search. The confidence interval covers sampling error only.`,
    overlap: 'Overlap',
    overlapHead: 'Overlap (cameras per point)',
    ofExterior: 'Share of exterior',
    atLeastHead: (views) => `Coverage by at least ${cameras(views)}`,
    atLeastNote: (views) =>
      `Cameras were selected for at least ${cameras(views)} per point: once a point is seen ${views} times, seeing it again counts for nothing. “Missed” below means seen by no camera.`,
    missed: 'Missed',
    nothingMissed: 'Every check point is covered.',
    reason: 'Cause',
    ofAll: 'Share of all surfaces',
    advice: 'What to do',
    cameras: 'Cameras',
    source: 'Source',
    kind: 'Type',
    azimuth: 'Azimuth',
    elevation: 'Elevation',
    distance: 'Distance',
    added: 'Added',
    total: 'Total',
    inCavity: 'In cavity',
    aimed: 'Surface-aimed',
    around: 'Around',
    camerasNote:
      'Azimuth, elevation and distance are relative to the point the cameras look at. Added and total are shares of the exterior surface. Full camera poses are in the camera file.',
    camerasNoteFree:
      'Azimuth, elevation and distance are relative to the center point; surface-aimed cameras look at a point on the surface instead (target in the camera file). Added and total are shares of the exterior surface. Full camera poses are in the camera file.',
    outside: (list) =>
      `Existing ${list.length === 1 ? 'camera' : 'cameras'} ${list.join(', ')} outside the current limits (within the bounding sphere, in a cavity, or out of the azimuth or elevation range); what they see still counts.`,
    curve: 'Coverage by number of cameras',
    views: 'Cameras',
    exteriorCoverage: 'Exterior coverage',
    curveAtLeast: (views) => `Seen by at least ${views}`,
    bound: (share, views, bound) =>
      `On the points used for selection, the cameras cover an estimated ${share} of all surfaces; no choice of ${views} from these candidates can cover more than ${bound}.`,
    baselines: 'Compared with common layouts',
    layout: 'Layout',
    givenCameras: 'Existing cameras',
    foundPlan: 'Plan found',
    otherSet: 'New plan',
    baselinesNote:
      'All layouts use the same lens and the same check points; where a range of distances is allowed, the nearest.',
    model: 'Model',
    item: 'Item',
    value: 'Value',
    parameters: 'Parameters',
  },

  summary: {
    model: (file, format, triangles) => `Model: ${file} (${format}, ${triangles} faces)`,
    inspected: (file) => `Model: ${file}`,
    cameras: (n) => `Cameras: ${n}`,
    coverage: (of, share) => `Coverage (${of.toLowerCase()}): ${share}`,
    exteriorAtLeast: (views) => `exterior surface, at least ${cameras(views)}`,
    missed: (reasons) => `Missed (share of all surfaces): ${reasons.join(', ')}`,
    transparent: (faces, how) => `Transparent materials: ${many(faces, 'face')}, ${how}`,
    comparison: (views, share) => `New plan of ${cameras(views)} (exterior surface): ${share}`,
    target: (share, reached) => `Target: ${share}, ${reached ? 'reached' : 'not reached'}`,
    camerasFile: (file) => `Camera file: ${file}`,
    report: (file) => `Report: ${file}`,
    remark: (remark) => `Note: ${remark}`,
    exported: (folder, formats) => `Exported: ${folder} (${formats.join(', ')})`,
    notExported: 'Exported: nothing, there are no cameras',
  },

  cli: {
    see: "run 'node src/cli/main.ts --help' for usage",
    internal: 'internal error',
    unknownCommand: (name) => `unknown command ${name}`,
    noCommand: 'missing command',
    noModel: 'missing model file',
    tooMany: (argument) => `unexpected argument ${argument}`,
    notForInspect: (option) => `--${option} cannot be used with inspect`,
    noValue: (option) => `--${option} takes no value`,
    atLeast: (given, min) => `--${given}: must be a number not less than ${min}`,
    between: (given, min, max) => `--${given}: must be a number between ${min} and ${max}`,
    wholeBetween: (given, min, max) =>
      `--${given}: must be a whole number between ${min} and ${max}`,
    oneOf: (given, allowed) => `--${given}: must be one of ${allowed.join(', ')}`,
    range: (given) => `--${given}: must be MIN:MAX with MIN not greater than MAX`,
    azimuthForm: (given) =>
      `--${given}: must be MIN:MAX with MIN not greater than MAX (write a range across ±180 as 170:190)`,
    rangeOrOne: (given) =>
      `--${given}: must be MIN:MAX with MIN not greater than MAX, or one number`,
    resolution: (value) => `--resolution ${value}: must be WIDTHxHEIGHT, such as 1920x1080`,
    notWithFree: (option) =>
      `--${option} cannot be used with --preset free, which has no limits on azimuth, elevation and distance`,
    azimuth: (value) => `--azimuth ${value}: must span more than 0 and at most 360 degrees`,
    elevation: (value) => `--elevation ${value}: must be between -90 and 90`,
    distance: (value) => `--distance ${value}: must be greater than 0`,
    needs: (option, other) => `--${option} needs --${other}`,
    notBoth: (option, other) => `--${option} and --${other} cannot be used together`,
    evaluateNeeds: 'evaluate needs --cameras FILE',
    onlyFor: (option, command) => `--${option} can only be used with ${command}`,
    coverage: (value) =>
      `--coverage ${value}: must be a percentage greater than 1 and at most 100, such as 95`,
    minViews: (least, option, most) => `--min-views ${least} is greater than --${option} ${most}`,
    noFormat: '--export: missing format',
    unknownFormat: (format, formats) =>
      `--export ${format}: must be one or more of ${formats.join(', ')}, separated by commas`,
    noOrthographic: (format) =>
      `--export ${format} does not support orthographic cameras (--ortho)`,
    aim: (value) => `--aim ${value}: must be X,Y,Z`,
    unknownOption: (option) => `unknown option ${option}`,
    valueMissing: (option) => `option ${option} needs a value`,
    valueNotTaken: (option) => `option ${option} takes no value`,
    configNotObject: '--config: must be a JSON object',
    configUnknown: (name) => `--config: unknown option ${name}`,
    configValue: (name) => `--config: ${name} must be a string, a number or a boolean`,
    noFolder: (why) => `cannot create folder: ${why}`,
    notWritten: (why) => `cannot write: ${why}`,
    noSuchFolder: 'folder does not exist',
    noArea: 'every face has zero area, so there is no surface to cover',
    allTransparent:
      'every face with an area is transparent; with --transparent ignore there is no surface to cover',
    moreGiven:
      '--views is less than the number of cameras in --cameras; plan keeps those, so ask for at least as many',
    tooLarge: (size) =>
      `the visibility matrix of candidates × sample points (${size}) is over 2 GB; lower --candidates or --samples`,
    badCamera: (why) => `unusable camera (${why})`,
    minViewsGiven: (least, file) =>
      `--min-views ${least} is greater than the number of cameras in ${file}`,
    azimuthRange: '--azimuth: must span more than 0 and at most 360 degrees',
    elevationRange: '--elevation: must be between -90 and 90, with MIN not greater than MAX',
    distanceOrder: '--distance: MIN is greater than MAX',
    distanceFrame: (times) =>
      `the maximum of --distance is too close to fit the whole model (from ${times} times the bounding sphere radius); raise it, or add --no-frame-all`,
    distanceInside:
      'the maximum of --distance is inside the bounding sphere of the model; cameras must be outside it',
    badLens: (why) => `unusable lens parameters (${why})`,
    isFolder: 'is a folder, not a file',
    tooBig: (size, most) =>
      `file is ${size}, over the limit of ${most} (change it with --max-size)`,
    bytes: (bytes) => many(bytes, 'byte'),
    notFound: 'file does not exist',
    noAccess: 'permission denied',
    noMemory: 'file is too large to read into memory',
    system: 'system error',
    systemCode: (code) => `system error ${code}`,
  },

  usage: (formats) => `Usage: node src/cli/main.ts <command> <model file> [options]

Commands:
  plan        plan camera positions; write a camera file and a report
  evaluate    evaluate the cameras in --cameras as they are
  inspect     only check the model

Model files: .glb .gltf .obj .ply .stl

Goal (plan):
  --views N              number of cameras, for the most exterior coverage (default 12)
  --exact                use all N cameras even when coverage stops growing
  --coverage PCT         target coverage in percent, with as few cameras as possible
  --of all|exterior|reachable
                         surface that --coverage is measured on: all surfaces, the exterior
                         surface, or what is visible within the limits (default exterior;
                         exterior: visible in a straight line from outside the model)
  --max-views N          most cameras to use for --coverage (default 64)
  --min-views K          cameras that must see each point (overlap, default 1); applies to the
                         selection and to --coverage
  --cameras FILE         existing cameras (see "Camera file" below); plan keeps them and adds
                         more, evaluate only evaluates them
  --no-compare           for evaluate: do not plan as many new cameras for comparison

Camera positions:
  --preset orbit|turntable|free
                         orbit: all around, elevation -90:90 (default); turntable: elevation
                         0:60; free: any azimuth, elevation and distance outside the model,
                         plus cameras aimed at points all over the surface; orbit on the web
                         page also limits elevation to -10:70 and max incidence to 70
  --allow-cavities       with free: cameras may also be in cavities (holes and gaps); surface
                         seen there is counted separately
  --azimuth MIN:MAX      azimuth, degrees (default -180:180); write across 180° as 150:210
  --elevation MIN:MAX    elevation, degrees (default: the range of --preset)
  --distance D|MIN:MAX   distance from camera to aim point, model units (default: just far
                         enough to fit the whole model)
  --no-frame-all         do not require the whole model in every image (for close-ups with
                         --distance)
  --aim X,Y,Z            aim point (default: center of the bounding box)
  --up y|z               up axis (default y)

Lens and image:
  --fov DEG              vertical field of view (default 40)
  --lens MM              focal length; with --sensor gives the field of view, instead of --fov
  --sensor MM            sensor width (default 36)
  --ortho                orthographic cameras
  --resolution WxH       image size, pixels (default 1024x1024)

Visibility:
  --max-incidence DEG    max incidence angle, between line of sight and surface normal
                         (default 90: in frame and unoccluded is enough)
  --min-density PX       min pixels per unit length, along the most oblique direction
                         (default 0: no limit)
  --sides front|either|both
                         front: front faces only; either: seen from either side counts; both:
                         front and back counted as separate surfaces (default front)
  --flip-normals         flip the normals of the model, when they point inward
  --transparent opaque|ignore
                         transparent materials: opaque: they occlude and are to be covered
                         (default); ignore: they do neither

Computation:
  --candidates N         candidate cameras (default 1000)
  --samples N            surface sample points for selecting cameras (default 50000)
  --check-samples N      separate points for measuring coverage (default 100000)
  --seed N               random seed (default 1); same input and seed, same result
  --threads N            threads (default: up to 4)
  --max-size MB          largest model file to read (default 1024)

Output:
  -o, --output FILE      camera file (default <model>.vcp.json in the current folder)
  --report FILE          report (default <model>.vcp.md in the current folder)
  --export LIST          also export the cameras in these formats, separated by commas:
${formats}
  --export-dir DIR       folder for the exports (default <model>.vcp in the current folder)
  -q, --quiet            no progress on stderr
  --progress text|json   progress on stderr: text for people (default); json: one JSON object
                         per line, for scripts
  --lang zh|en           language of the output and the report (default: the system's)
  --config FILE          read options from a JSON file, named as here without --; options on the
                         command line take precedence
  -h, --help             show this help

Camera file (--cameras):
  JSON written by this tool; transforms.json; the folder of a COLMAP text model or its
  images.txt; or a list written by hand: [{"position": [x, y, z], "target": [x, y, z]}, ...]
  Optional keys: up, fov_y (vertical field of view, degrees), aspect, projection (perspective or
  orthographic), ortho_scale, clip_start, clip_end; what is left out is taken from the lens
  options, other keys are not read
`,
};
