/** Every word people read, in Chinese. The page follows Agisoft Metashape's Chinese edition. */
import type { Cause, Step } from '../app/session.ts';
import type { MissReason } from '../core/plan.ts';
import { count } from './format.ts';

const SURFACES = { all: '全部表面', exterior: '外表面', reachable: '当前限制下可拍' };

export const zh = {
  name: '视角覆盖规划器',
  /** What the switch to the other language says, in that language. */
  other: 'English',
  list: (items: readonly (string | number)[]) => items.join('、'),
  clauses: (items: string[]) => items.join('；'),

  /** Written into the elements of index.html that are marked with these names. */
  page: {
    menu: '菜单',
    toolbar: '工具栏',
    workspace: '工作区',
    workspaceHeight: '工作区高度',
    parameters: '规划参数',
    preset: '预设',
    goal: '优化目标',
    goalViews: '固定相机数',
    goalCoverage: '目标覆盖率',
    views: '相机数',
    coverage: '目标覆盖率，百分比',
    maxIncidence: '最大入射角',
    limited: '限制相机位置',
    limits: '相机位置的限制',
    elevation: '俯仰角',
    elevationFrom: '俯仰角下限，度',
    elevationTo: '俯仰角上限，度',
    azimuth: '方位角',
    azimuthFrom: '方位角起点，度',
    azimuthTo: '方位角终点，度',
    distance: '拍摄距离',
    distanceFrom: '拍摄距离下限，R',
    distanceTo: '拍摄距离上限，R',
    advanced: '高级',
    reset: '恢复默认',
    exact: '补满相机数',
    of: '计算范围',
    ofExterior: '外表面',
    ofReachable: '当前限制下可拍的面',
    ofAll: '全部表面',
    maxViews: '相机数上限',
    rule: '可见性判据',
    ruleSight: '入镜且无遮挡',
    ruleIncidence: '入镜、无遮挡，限入射角',
    transparent: '透明材质',
    transparentOpaque: '视为不透明',
    transparentIgnore: '忽略',
    fov: '视场角 FOV',
    frameAll: '每张图都包含整个模型',
    cavities: '允许相机进入空腔',
    sides: '计入的面',
    sidesFront: '正面',
    sidesEither: '正面或反面',
    sidesBoth: '正反面分别计算',
    resolution: '图像尺寸',
    width: '图像宽度，像素',
    height: '图像高度，像素',
    pixels: '像素',
    density: '像素密度 ≥',
    pixelsPerR: '像素/R',
    candidates: '候选相机',
    samples: '采样点',
    checkSamples: '验证采样点',
    seed: '随机种子',
    leftWidth: '左栏宽度',
    model: '模型',
    overlap: '覆盖次数',
    up: '朝上',
    upAxis: '朝上的轴',
    dropHere: '把模型文件拖到这里，或',
    tableHeight: '相机表高度',
    cameras: '相机',
    cameraList: '相机列表',
    listedAs: '显示方式',
    list: '列表',
    shots: '缩略图',
    rightWidth: '右栏宽度',
    result: '结果',
    letGo: '松开鼠标，导入模型',
  },

  menus: {
    file: '文件',
    edit: '编辑',
    view: '视图',
    workflow: '工作流程',
    tools: '工具',
    help: '帮助',
  },
  commands: {
    import: '导入模型',
    sample: '打开示例模型',
    openPlan: '打开方案',
    savePlan: '保存方案',
    report: '导出报告',
    export: '导出相机参数',
    previous: '上一台相机',
    next: '下一台相机',
    deselect: '取消选择',
    defaults: '恢复默认参数',
    home: '重置视图',
    front: '前视图',
    back: '后视图',
    left: '左视图',
    right: '右视图',
    top: '顶视图',
    bottom: '底视图',
    cameras: '显示相机',
    coverage: '显示覆盖次数',
    grid: '显示网格线',
    start: '开始规划',
    cancel: '取消计算',
    evaluate: '评估现有相机',
    render: '批量渲染',
    commandLine: '复制为命令行',
    flip: '翻转法线',
    layout: '恢复面板布局',
    keys: '快捷键',
    about: '关于',
  },
  cancel: '取消',
  close: '关闭',

  /** The line at the foot of the window, and what is over the view. */
  status: {
    copied: '命令行已复制到剪贴板',
    notCopied: '无法写入剪贴板',
    noWebGl: '浏览器未启用 WebGL 2，无法显示三维视图；规划不受影响',
    noWebGlHere: '浏览器未启用 WebGL 2',
    sample: '当前为示例模型。把自己的模型文件拖入窗口，或',
    seconds: (seconds: string) => `耗时 ${seconds} s`,
    candidates: (n: number) => `候选相机 ${count(n)}`,
    samples: (n: number, check: number) => `采样点 ${count(n)}，验证采样点 ${count(check)}`,
    during: (title: string, step: string) => `${title}：${step}`,
    opening: (name: string) => `正在导入 ${name}`,
    openingPlan: '正在打开方案',
    evaluating: '正在评估',
    planning: '正在规划',
    rendering: '正在渲染',
    nextImport: '下一步：导入模型',
    wrong: '参数有误，改正后才能规划',
    nextPlan: '下一步：单击“开始规划”',
    changedEvaluated: '参数已修改，可重新评估现有相机',
    changed: '参数已修改，单击“开始规划”更新结果',
    nowhere: '没有可行的相机位置，修改参数后重新规划',
    sampleDone: '示例模型已完成规划。下一步：导入自己的模型',
    accounting: '正在统计未覆盖的原因',
    evaluated: '评估完成。下一步：在“结果”中查看未覆盖的原因',
    nextExport: (views: number) => `下一步：导出相机参数，或批量渲染 ${views} 个视图`,
  },
  steps: {
    read: '读取模型',
    inspect: '检查网格',
    prepare: '建立加速结构',
    sampling: '采样',
    visibility: '候选相机可见性',
    aiming: '对准表面的候选相机',
    searching: '补充候选相机',
    selecting: '选取相机',
    verifying: '独立采样验证',
    accounting: '统计未覆盖原因',
    limits: '统计各项限制的影响',
    comparing: '计算均匀环绕的覆盖率',
    colouring: '计算覆盖次数',
    rendering: '渲染各相机的图像',
  } satisfies Record<Step | 'rendering', string>,

  /** What went wrong with what was asked for. */
  problems: {
    import: (why: string) => `导入失败：${why}`,
    importFile: (name: string, why: string) => `导入失败：${name}：${why}`,
    tooLarge: (megabytes: number, most: number) =>
      `${megabytes} MB，超过网页版的上限 ${most} MB，可改用命令行版`,
    sample: '示例模型无法加载',
    plan: (why: string) => `规划失败：${why}`,
    evaluate: (why: string) => `评估失败：${why}`,
    causes: (why: string) => `未覆盖原因统计失败：${why}`,
    export: (why: string) => `导出失败：${why}`,
    render: (why: string) => `渲染失败：${why}`,
    rendered: (but: string) => `渲染完成。${but}`,
    openPlan: (name: string, why: string) => `打开方案失败：${name}：${why}`,
    notAPlan: '不是本工具保存的方案',
    emptyPlan: '方案中没有相机',
    otherPlan: (file: string) => `方案对应的模型是 ${file}，先导入该模型，再打开方案`,
    reevaluated: '覆盖率与文件中记录的不同，已按现有相机重新评估',
    notOnPage: (options: string[]) =>
      `${options.join('、')} 在网页中没有对应的参数，重新规划时不使用`,
    about: (name: string, what: string) => `${name}：${what}`,
    noFiles: '没有文件',
    severalModels: (n: number, names: string[]) =>
      `包含 ${n} 个模型文件（${names.join('、')}${n > names.length ? ' 等' : ''}），一次只能导入一个`,
    noModel: (formats: string) => `没有模型文件（支持 ${formats}）`,
    missing: (names: string[], n: number) =>
      `缺少贴图 ${names.join('、')}${n > names.length ? ` 等 ${n} 个文件` : ''}，应与模型文件一起导入`,
    unreadable: '文件无法读取，可能已被移动或修改',
    notCameras: '文件过大，不是相机文件',
    noCardMemory: '显存不足',
    noModelOpen: '没有模型',
    basis: '贴图为 KTX2 格式，不支持按模型材质渲染，可改用素模',
    noMaterials: '模型材质无法读取，可改用素模',
    noThread: '计算线程没有启动',
    noWorker: '计算线程没有启动，请刷新页面',
    broken: (message: string) => `计算出错（${message}）`,
    bug: (message: string) => `程序出错（${message}）`,
    noArea: '所有面的面积都是零，没有可拍的表面',
    allTransparent: '所有面都使用透明材质，没有可拍的表面；“透明材质”应改为“视为不透明”',
    tooManyTriangles: (n: number, most: number) =>
      `${count(n)} 个三角面，超过网页版的上限 ${count(most)}，可改用命令行版`,
    moreGiven: '相机数少于已有的相机',
    tooMuch: '候选相机数 × 采样点数过大，内存不足',
    invalid: (what: string) => `参数无效（${what}）`,
    noMemory: '内存不足',
  },

  /** Why a file cannot be read as a model, to go after its name. */
  models: {
    empty: '空文件',
    otherFormat: (extension: string, formats: string) =>
      `不支持的格式 .${extension}（支持 ${formats}）`,
    unknownFormat: (formats: string) => `认不出格式（支持 ${formats}）`,
    notThatFormat: (extension: string, formats: string) =>
      `内容不是 .${extension}，也不是其他支持的格式（${formats}）`,
    truncatedStl: '文件不完整，或不是 STL：数据比文件头声明的少',
    truncated: '文件不完整：数据比文件头声明的少',
    malformed: '文件损坏',
    malformedAt: (detail: string) => `文件损坏（${detail}）`,
    unsupported: (what: string) => `不支持 ${what}`,
    missingFile: (name: string) => `找不到它引用的文件 ${name}`,
    importTogether: (missing: string) => `${missing}，应与模型文件一起导入`,
    noTriangles: '没有三角面',
    tooManyTriangles: (n: string, most: number) => `${n} 个面，超过上限 ${most}`,
  },

  /** What the check of the mesh found, as the page says it. */
  remarks: {
    inward: '法线整体朝内，外表面不会计入。单击“工具”菜单中的“翻转法线”',
    flipped: '法线已翻转',
    inconsistent: (edges: number) =>
      `${count(edges)} 条边两侧的法线方向相反，部分表面不会计入。在“高级”中把“计入的面”改为“正面或反面”`,
    boundary: (edges: number) => `${count(edges)} 条边界边，网格有开口`,
    nonManifold: (edges: number) => `${count(edges)} 条非流形边，该处内外可能无法判定`,
    duplicate: (faces: number) => `${count(faces)} 个重叠面，面积重复计入`,
    degenerate: (faces: number) => `${count(faces)} 个退化面，不计面积`,
    invalid: (faces: number) => `${count(faces)} 个面的坐标无效，已忽略`,
    transparent: (faces: number) => `${count(faces)} 个面使用透明材质`,
    otherFormat: (extension: string, format: string) =>
      `扩展名为 .${extension}，内容为 ${format}，已按内容读取`,
    badIndices: (faces: number) => `${count(faces)} 个面引用了不存在的顶点，已忽略`,
    nonTriangles: (primitives: number) => `${count(primitives)} 组点或线图元没有表面，已忽略`,
    restPose: (meshes: number) => `${count(meshes)} 个网格带蒙皮或变形目标，按静止姿态读取`,
    incomplete: '文件可能被截断，只读取了完整的面',
    instanced: '使用了 GPU 实例化，只读取一份网格',
  },

  tree: {
    none: '没有模型',
    mesh: '网格',
    size: (triangles: number, watertight: boolean) =>
      `${count(triangles)} 个三角面，${watertight ? '水密' : '不水密'}`,
    given: '已有相机',
    remove: '移除',
    file: (name: string, cameras: number) => `${name}，${cameras} 台`,
    /** The cameras there were before the plan of a file. */
    keptOf: (name: string) => `${name} 的已有相机`,
    cameras: (n: number) => `相机（${n}）`,
    camera: (n: number | string) => `相机 ${n}`,
    azimuth: (degrees: string) => `方位角 ${degrees}`,
    elevation: (degrees: string) => `俯仰角 ${degrees}`,
  },
  table: {
    none: '规划完成后，这里列出每台相机的位置和覆盖率。',
    camera: '相机',
    azimuth: '方位角',
    elevation: '俯仰角',
    distance: '距离',
    added: '新增覆盖',
    total: '累计覆盖',
    inR: (distance: string, radius: string) => `${distance} R（R：模型包围球半径，${radius}）`,
    given: '已有',
    inCavity: '空腔内',
    marked: (camera: number, marks: string[]) => `${camera}（${marks.join('，')}）`,
    /** Below a small picture, beside what the camera adds. */
    shotName: (which: string) => `相机 ${which}`,
    shot: (added: string, total: string) => `新增覆盖 ${added}，累计 ${total}`,
  },
  tabs: {
    camera: '相机视图',
    cameraOf: (n: number) => `相机 ${n} 视图`,
    keys: '左键旋转　滚轮缩放　右键平移　单击选择相机',
    cameraKeys: (width: number, height: number, fov: string) =>
      `${width} × ${height} 像素　视场角 ${fov}　↑ ↓ 切换相机`,
  },

  /** On a phone. */
  phone: {
    menu: '菜单',
    parameters: '参数',
    result: '结果',
    cameras: '相机',
    panel: '面板高度',
    previous: '上一台相机',
    next: '下一台相机',
    back: '返回模型',
    covered: '外表面覆盖率',
    sample: '示例模型',
    changed: '参数已修改，结果未更新',
  },

  form: {
    presets: { orbit: '绕物拍摄', turntable: '转台拍摄', free: '自由拍摄' },
    preset: (name: string, views: number) => `${name}，${views} 台相机`,
    custom: (name: string) => `自定义（${name}）`,
    limits: { elevation: '俯仰角', azimuth: '方位角', distance: '拍摄距离' },
    limit: (name: string, from: string, to: string) => `${name} ${from} ~ ${to}`,
    several: (names: string[]) => names.join('、'),
    anywhere: '方向不限',
    noTransparent: '无透明材质',
    unlimited: '不限',
    automatic: (distance: string) => `自动，${distance} R`,
    free: (cavities: boolean, farthest: string) =>
      `相机可以在模型外${cavities ? '和空腔内' : ''}的任意位置，离表面最远 ${farthest}\u00a0R（R：模型包围球半径）。不保证每张图都包含整个模型。`,
    distance: (radius: string | null, fit: string) =>
      `R：模型包围球半径${radius ? `，${radius}` : ''}。不限制拍摄距离时取 ${fit}\u00a0R，刚好拍全模型。`,
    changed: (n: number) => `（已修改 ${n} 项）`,
  },
  /** What is wrong with what was typed. */
  typed: {
    number: (from: string, to: string) => `应为 ${from} 到 ${to} 之间的数`,
    whole: (from: string, to: string) => `应为 ${from} 到 ${to} 之间的整数`,
    coverage: '应大于 1，不超过 100',
    density: '应为不小于 0 的数',
    resolution: '宽和高应为 1 到 65,536 之间的整数',
    bounds: '应填写下限和上限',
    azimuthBounds: '应填写起点和终点',
    elevation: '应在 −90 到 90 之间',
    order: '下限大于上限',
    azimuthOrder: '起点应小于终点',
    azimuthAcross: (from: string, to: string) => `起点应小于终点；跨过 180° 时填 ${from} ~ ${to}`,
    azimuthRange: '范围不应超过 360 度',
    positive: '应大于 0',
    tooNear: (fit: string) =>
      `上限小于 ${fit} R，画面放不下整个模型。要拍近景，在“高级”中取消“每张图都包含整个模型”`,
    inside: '上限应大于 1 R，相机不能进入包围球',
  },

  result: {
    none: '规划完成后，这里显示覆盖率、覆盖率随相机数的变化，以及未覆盖的原因。',
    pending: '正在统计',
    checked: (error: string) => `独立采样验证，误差 ±${error}%（95% 置信度）`,
    all: (share: string) => `全部表面（含内表面）${share}`,
    comparison: (views: number, share: string) => `重新规划 ${views} 台相机可达到 ${share}`,
    outside: (cameras: number[]) => `相机 ${cameras.join('、')} 不在当前的位置限制内`,
    reached: (coverage: number) => `已达到目标覆盖率 ${coverage}%`,
    ranOut: (views: number) => `第 ${views} 台之后，覆盖率不再提高`,
    notReached: (coverage: number) => `未达到目标覆盖率 ${coverage}%`,
    again: (view: number) => `第 ${view} 台起从别的角度再拍一遍`,
    notReachedWith: (views: number, coverage: number) =>
      `${views} 台相机以内未达到目标覆盖率 ${coverage}%`,
    exterior: (views: number) => `外表面覆盖率　${views} 台相机`,
    curve: '覆盖率随相机数的变化',
    missed: (share: string) => `未覆盖 ${share}`,
    most: (share: string) => `当前限制下最多能拍到 ${share}`,
    cavities: (share: string, cameras: number) =>
      `空腔内的表面覆盖率 ${share}，${cameras} 台相机在空腔内`,
    why: '未覆盖的原因',
    scattered: '未覆盖的区域很零散，各项原因都不到 0.05%。',
    whole: '外表面全部覆盖。',
    inner: (share: string) => `不计入外表面 ${share}`,
    show: '在模型上显示',
    nowhere: '没有可行的相机位置',
    nothingSeen: '当前限制下的相机拍不到任何表面。',
    inward: '网格的法线朝内。',
    flip: '翻转法线，重新规划',
    thisPlan: '本方案',
    existing: '现有相机',
    uniform: '均匀环绕',
    chart: (views: number, ends: string[]) => `${views} 台相机的覆盖率：${ends.join('，')}`,
    readout: (views: number, plan: string, uniform: string | null) =>
      `${views} 台相机：本方案 ${plan}${uniform ? `，均匀环绕 ${uniform}` : ''}`,
  },

  causes: {
    incidence: '入射角超限',
    elevation: '超出俯仰角范围',
    azimuth: '超出方位角范围',
    distance: '超出拍摄距离范围',
    density: '像素密度不足',
    position: '受位置限制',
    several: '受多项限制',
    'not-searched': '候选相机未覆盖',
    budget: '相机数不足',
    sealed: '封闭在内部',
    'no-sight': '空腔内',
    unresolved: '内外无法判定',
  } satisfies Record<Cause, string>,
  /** What is behind each cause, and the buttons that do something about it. */
  findings: {
    replan: '重新规划',
    reevaluate: '重新评估',
    locate: '在模型上定位',
    incidence: (degrees: string) => `可见，但入射角都大于 ${degrees}。`,
    setIncidence: (degrees: string, again: string) => `改为 ${degrees} ${again}`,
    anyIncidence: (again: string) => `不限入射角，${again}`,
    elevation: (from: string, to: string) => `俯仰角 ${from} ~ ${to}，在此范围内无法拍到。`,
    fromBelow: (from: string) => `俯仰角下限 ${from}，无法从下方拍到。`,
    fromAbove: (to: string) => `俯仰角上限 ${to}，无法从上方拍到。`,
    widening: (why: string, to: string, more: string) => `${why}放宽到 ${to}，可多覆盖约 ${more}。`,
    widen: (to: string, again: string) => `放宽到 ${to}，${again}`,
    azimuth: (from: string, to: string) => `方位角 ${from} ~ ${to}，在此范围内无法拍到。`,
    distance: (from: number, to: number) => `拍摄距离 ${from} ~ ${to} R，在此范围内无法拍到。`,
    autoDistance: (again: string) => `改为自动距离，${again}`,
    density: (least: number) => `可见，但像素密度低于 ${least} 像素/R。`,
    enlarge: (width: number, height: number, again: string) =>
      `图像改为 ${width} × ${height}，${again}`,
    position: '取消位置限制后才能拍到。',
    anywhere: (again: string) => `取消位置限制，${again}`,
    several: '只取消其中一项限制，仍无法拍到。',
    anyhow: (again: string) => `取消位置限制，不限入射角，${again}`,
    notSearched: '当前限制下可以拍到，但没有候选相机拍到。',
    moreCandidates: (n: number, again: string) => `候选相机改为 ${count(n)} 台，${again}`,
    existing: '现有相机没有拍到，增加相机可以拍到。',
    keep: (views: number) => `保留并补拍至 ${views} 台相机`,
    sealed: '被外表面包住，相机无法拍到。',
    cavityMissed: '从模型外面看不到，相机在空腔内也没有拍到。',
    cavity: '从模型外面看不到，相机进入空腔才可能拍到。',
    enter: (again: string) => `允许相机进入空腔，${again}`,
    unresolved: '该处网格有缝隙或重叠。',
    atMost: (views: number) => `已达到相机数上限 ${views} 台，增加相机还能提高覆盖率。`,
    raiseMost: (views: number, again: string) => `上限改为 ${views} 台，${again}`,
    crumbs: '增加相机几乎不能再提高覆盖率，剩余区域很零碎。',
    noSamples: '增加相机不能再提高覆盖率，这些区域没有采样点。',
    moreSamples: (n: number, again: string) => `采样点改为 ${count(n)}，${again}`,
    moreCameras: (more: number, share: string) => `再增加 ${more} 台相机，可多覆盖 ${share}。`,
    reachedAnd: (more: string) => `已达到目标覆盖率。${more}`,
    setCameras: (views: number) => `改为 ${views} 台相机`,
  },

  dialogs: {
    keysCancel: '取消计算、取消选择',
    keysStep: '上一台、下一台相机',
    keysStepWhere: '↑ ↓（在工作区或相机表中）',
    keysMove: '旋转、平移、缩放',
    keysMoveWith: '左键、右键、滚轮',
    version: (version: string) => `版本 ${version}，MIT 许可。`,
    local: '模型只在本机的浏览器中处理，不会上传。',
    credits:
      '示例模型：Marble Bust 01，Rico Cilliers，Poly Haven，CC0。三维显示使用 three.js，MIT 许可。',
    notices: '第三方许可',
    source: '源代码',
    inward: '法线朝内',
    inwardText: '该模型的法线整体朝内，按正面计算时外表面不会计入。',
    leave: '保持不变',
    camerasFile: '相机文件',
    choose: '选择文件',
    noFile: '未选择',
    camerasFiles:
      'cameras.json、方案文件、transforms.json，或 COLMAP 的 cameras.txt 和 images.txt（一起选）。',
    onlyEvaluate: '仅评估覆盖率和未覆盖的原因',
    keepTarget: (coverage: number) => `保留并补拍，目标覆盖率 ${coverage}%`,
    keepTotal: '保留并补拍，相机总数',
    total: '相机总数',
    totalWrong: (least: number) => `相机总数应为 ${least} 到 1,000 之间的整数`,
    begin: '开始',
    place: (place: string) => `“限制相机位置”将改为与该方案一致：${place}。`,
    placeAnywhere: '不限制',
    placeCavities: '不限制，相机可以进入空腔',
    format: '格式',
    file: '文件',
    cameras: '相机',
    exported: (views: number, width: number, height: number) =>
      `${views} 台，${width} × ${height} 像素`,
    export: '导出',
    shading: '着色',
    shadings: { material: '模型材质', plain: '素模', coverage: '覆盖次数' },
    background: '背景',
    clear: '透明',
    solid: '纯色',
    backgroundColour: '背景颜色',
    images: '图像',
    rendered: (views: number, width: number, height: number) =>
      `${views} 张 PNG，${width} × ${height} 像素`,
    renderedSize: '尺寸即规划时的图像尺寸，可在“高级”中修改后重新规划。',
    render: '渲染',
  },

  /** The formats cameras are exported in, by id. */
  formats: {
    json: 'JSON（cameras.json，可用本工具评估）',
    blender: 'Blender 脚本（cameras.py）',
    gltf: 'glTF 2.0（cameras.gltf，只有相机节点）',
    colmap: 'COLMAP 文本模型（sparse/0/*.txt，RealityScan 可导入）',
    nerf: 'transforms.json（instant-ngp、nerfstudio）',
    bundler: 'Bundler v0.3（bundle.out + list.txt，Metashape 可导入）',
  } as Record<string, string>,
  /** What is wrong with a file of cameras, or with cameras for a format. */
  cameras: {
    orthographic: (camera: number, format: string) =>
      `第 ${camera} 个相机是正交相机，${format} 只有透视相机`,
    otherAspect: (camera: number, size: string, format: string) =>
      `第 ${camera} 个相机的宽高比和图像尺寸 ${size} 不同，${format} 的相机共用一个图像尺寸`,
    noArray: '没有 cameras 数组',
    emptyArray: 'cameras 数组是空的',
    at: (camera: number, what: string) => `第 ${camera} 个相机: ${what}`,
    atLine: (file: string, line: number, what: string) => `${file} 第 ${line} 行: ${what}`,
    notAnObject: '不是对象',
    notThree: (name: string) => `${name} 应为三个数`,
    notANumber: (name: string) => `${name} 应为数`,
    projection: 'projection 应为 perspective 或 orthographic',
    noScale: '正交相机缺少 ortho_scale',
    notFinite: '含有非有限数',
    noDirection: 'position 和 target 重合',
    noUp: 'up 是零向量',
    fieldOfView: 'fov_y 应在 0 到 180 之间',
    aspect: 'aspect 应大于 0',
    scale: 'ortho_scale 应大于 0',
    clips: 'clip_start 应不小于 0 且小于 clip_end',
    needsBoth: (name: string) => `缺少 ${name}，两个文件要一起给`,
    binary: 'COLMAP 的 .bin 不支持，先用 COLMAP 导出为文本格式',
    oneFile: '一次只能读一个 JSON 文件',
    notJson: '不是合法的 JSON',
    none: '没有相机',
    badNumbers: '数值无效',
    distorted: '镜头畸变未计入',
    offCentre: '主点不在画面中心，按居中计算',
    unsupported: (model: string) => `不支持 ${model} 相机`,
    notAMatrix: 'transform_matrix 应为 4 × 4 的矩阵',
    noFocal: '缺少 fl_x 或 camera_angle_x',
    incomplete: '参数不全',
    notAPose: '应为四元数和平移',
    noCamera: (id: string) => `cameras.txt 里没有相机 ${id}`,
    zeroQuaternion: '四元数为零',
    otherModel: '相机文件对应的模型与当前模型的大小或位置不同',
    otherModelOf: (file: string) => `相机文件对应的模型（${file}）与当前模型的大小或位置不同`,
    astray: (cameras: number, astray: number) =>
      `${cameras} 台相机中有 ${astray} 台没有对准当前模型，可能属于另一个模型`,
  },

  report: {
    surfaces: SURFACES,
    reasons: {
      sealed: '封闭在内部',
      'no-sight': '空腔内',
      unresolved: '内外无法判定',
      constraints: '受当前限制',
      budget: '相机数不足',
      'not-searched': '候选相机未覆盖',
    } satisfies Record<MissReason, string>,
    advices: {
      sealed: '相机无法拍到，不计入外表面',
      'no-sight': '从模型外面看不到，不计入外表面；要拍用 --preset free --allow-cavities',
      unresolved: '网格在该处有缝隙或重叠，不计入外表面',
      constraints:
        '放宽 --elevation、--distance、--max-incidence 或 --min-density，或用 --preset free',
      budget: '增加相机数',
      'not-searched': '加 --candidates',
    } satisfies Record<MissReason, string>,
    changeCameras: '调整或增加相机',
    moreSamples: '选取相机的采样点没有落在这些地方，加 --samples',
    layouts: {
      uniform: '均匀分布',
      ring: '环拍一圈',
      tetrahedron: '正四面体，4 台',
      'six-sides': '前后左右上下，6 台',
      'cube-corners': '立方体八角，8 台',
      icosahedron: '正二十面体，12 台',
    } as Record<string, string>,
    layoutAt: (layout: string, elevation: string) => `${layout}（俯仰 ${elevation}°）`,
    sources: { given: '给定', planned: '选出', extra: '补足' },
    yes: '是',
    no: '否',

    title: (file: string) => `覆盖报告：${file}`,
    covered: (share: string, interval: string) =>
      `拍到外表面的 ${share}（95% 置信区间 ${interval}）`,
    evaluated: (views: number, covered: string) => `给定的 ${views} 台相机${covered}。`,
    comparison: (share: string) => `同样台数另选一组，找到的方案拍到 ${share}。`,
    nothing:
      '没有找到方案：当前限制下的相机拍不到任何表面。放宽“参数”里的限制；法线朝内的模型加 --flip-normals。',
    found: (views: number, covered: string) => `找到的方案：${views} 台相机，${covered}。`,
    atLeast: (views: number, share: string, interval: string) =>
      `至少 ${views} 台相机拍到的占外表面的 ${share}（${interval}）。`,
    asked: (views: number, of: keyof typeof SURFACES, share: string) =>
      `${views > 1 ? `至少 ${views} 台相机` : ''}拍到${SURFACES[of]}的 ${share}`,
    reached: (asked: string) => `达到目标：${asked}。`,
    notReached: (asked: string, most: number | undefined, got: string) =>
      `未达到目标：要求${asked}，${most} 台相机以内找到的方案是 ${got}。`,
    ranOut: (views: number) => `第 ${views} 台之后，增加相机不再提高覆盖率。`,
    notFilled: (candidates: unknown, views: number) =>
      `候选相机只有 ${candidates} 台，补不满 ${views} 台。`,
    filled: (views: number) => `其余 ${views} 台用来补满，从别的角度再拍一遍。`,

    remarks: {
      otherFormat: (extension: string, format: string) =>
        `扩展名是 .${extension}，内容是 ${format}，按内容读取。`,
      badIndices: (faces: number) => `${faces} 个面引用了不存在的顶点，已忽略。`,
      nonTriangles: (primitives: number) => `${primitives} 组点或线图元没有表面，已忽略。`,
      restPose: (meshes: number) => `${meshes} 个网格带蒙皮或变形目标，按静止姿态读取。`,
      incomplete: 'ASCII STL 没有完整的结尾，文件可能被截断；只读入了完整的面。',
      instanced: '文件用了 GPU 实例化，只读取了一份网格。',
      transparent: (faces: number, area: string) =>
        `${faces} 个面用了透明、镂空或透射材质，面积 ${area}：plan 和 evaluate 默认视为不透明，--transparent ignore 忽略它们。`,
      transparentOpaque: (faces: number, area: string) =>
        `${faces} 个面用了透明、镂空或透射材质，面积 ${area}，视为不透明：照常遮挡，也照常要拍；--transparent ignore 忽略它们。`,
      transparentIgnored: (faces: number, area: string) =>
        `${faces} 个面用了透明、镂空或透射材质，面积 ${area}，忽略：不遮挡视线，也不计入表面。`,
      invalid: (faces: number) => `${faces} 个面的坐标不是有限数，已忽略。`,
      degenerate: (faces: number) => `${faces} 个退化面（面积为零）：不计面积，也不挡视线。`,
      duplicate: (faces: number) => `${faces} 个重叠面：面积重复计入全部表面。`,
      boundary: (edges: number) =>
        `${edges} 条边界边，网格不封闭：从开口能看到的里面也算外表面；单层面片只有正面计入，背面要拍用 --sides either 或 both。`,
      nonManifold: (edges: number) =>
        `${edges} 条非流形边：不影响遮挡计算；该处内外可能无法判定，面积列在“内外无法判定”。`,
      inconsistent: (edges: number) =>
        `${edges} 条边两侧的面法线朝向相反：--sides front 时朝里的面拍不到，覆盖率偏低，建议 --sides either。`,
      inward: '法线整体朝内：--sides front 时外表面全都拍不到，加 --flip-normals 翻转。',
    },
    mesh: {
      format: '格式',
      units: '单位',
      metres: '米',
      noUnits: '文件未注明',
      faces: '面数',
      vertices: '顶点数',
      welded: (vertices: number, welded: number) => `${vertices}（同位置合并后 ${welded}）`,
      components: '连通部分',
      area: '表面积',
      bounds: '包围盒',
      watertight: '水密',
      consistent: '法线一致',
      normals: '法线',
      flipped: '已翻转',
      boundary: '边界边',
      nonManifold: '非流形边',
      degenerate: '退化面',
      duplicate: '重叠面',
    },
    settings: {
      preset: '相机预设',
      presets: { orbit: '绕物', turntable: '转台', free: '自由' },
      azimuth: '方位角（度）',
      elevation: '俯仰角（度）',
      range: (from: string, to: string) => `${from} 到 ${to}`,
      distance: '拍摄距离',
      standoff: '对准表面的相机离表面',
      frameAll: '每张图都包含整个模型',
      camera: '相机',
      orthographic: '正交',
      perspective: (fov: string) => `透视，垂直视场角 ${fov}°`,
      resolution: '图像尺寸（像素）',
      maxIncidence: '最大入射角（度）',
      minDensity: '像素密度下限',
      density: (least: unknown) => `${least} 像素每单位长度`,
      unlimited: '不限',
      sides: '计入的面',
      sidesNames: { front: '正面', either: '正面或反面', both: '正反面分别计算' },
      overlap: '重叠度要求',
      atLeast: (views: unknown) => `每处至少 ${views} 台相机`,
      transparent: '透明材质',
      ignored: '忽略',
      opaque: '视为不透明',
      candidates: '候选相机',
      around: (around: number, aimed: number) => `${around} 个环绕，${aimed} 个对准表面`,
      researched: (cameras: number) => `，补搜 ${cameras} 个`,
      noRoom: (places: number) => `；另有 ${places} 处表面前方没有相机可放的位置`,
      samples: '采样点',
      sampled: (chosen: unknown, check: unknown) => `选取相机 ${chosen}，验证 ${check}`,
      seed: '随机种子',
    },

    coverage: '覆盖率',
    denominator: '分母',
    area: '面积',
    coveredArea: '拍到的面积',
    interval: '95% 置信区间',
    inCavities: '空腔内',
    coverageNote: (samples: number, most: string) =>
      `覆盖率在 ${samples} 个独立采样点上用光线求交统计，这些点没有参与选取相机。外表面：从模型外面沿直线能看到的面，和相机的限制无关。当前限制下可拍：外表面里，在下面“参数”的限制下有相机能拍到的部分，占外表面的 ${most}。这两项是搜索得到的下限。置信区间只反映抽样误差。`,
    overlap: '重叠度',
    overlapHead: '重叠度（拍到的相机数）',
    ofExterior: '占外表面',
    atLeastHead: (views: number) => `至少 ${views} 台相机拍到的覆盖率`,
    atLeastNote: (views: number) =>
      `选取相机时按“每处至少 ${views} 台相机”算：一处被拍到 ${views} 次以后，再拍到它不再算收益。下面“未覆盖”按至少 1 台算。`,
    missed: '未覆盖',
    nothingMissed: '采样点全部拍到。',
    reason: '原因',
    ofAll: '占全部表面',
    advice: '处理',
    cameras: '相机',
    source: '来源',
    kind: '类型',
    azimuth: '方位角',
    elevation: '俯仰角',
    distance: '距离',
    added: '新增',
    total: '累计',
    inCavity: '空腔内',
    aimed: '对准表面',
    around: '环绕',
    camerasNote:
      '方位、俯仰和距离是相机相对注视点的位置。新增和累计按外表面计。完整的相机参数在相机文件里。',
    camerasNoteFree:
      '方位、俯仰和距离是相机相对注视点的位置；对准表面的相机看的是表面上的点（相机文件里的 target），这三列仍相对注视点。新增和累计按外表面计。完整的相机参数在相机文件里。',
    outside: (cameras: number[]) =>
      `第 ${cameras.join('、')} 台给定相机不符合当前的位置限制（在包围球以内、在空腔内，或方位、俯仰越界）；它们拍到的外表面仍计入覆盖率。`,
    curve: '覆盖率随相机数的变化',
    views: '相机数',
    exteriorCoverage: '外表面覆盖率',
    curveAtLeast: (views: number) => `至少 ${views} 台拍到`,
    bound: (share: string, views: number, bound: string) =>
      `选取相机时在自己的采样点上估计拍到全部表面的 ${share}；这批候选相机里任取 ${views} 台，不会超过 ${bound}。`,
    baselines: '和常见布局比',
    layout: '布局',
    givenCameras: '给定的相机',
    foundPlan: '找到的方案',
    otherSet: '另选一组（找到的方案）',
    baselinesNote: '各布局用同一镜头、同一批独立采样点；距离有范围时取最近的一档。',
    model: '模型',
    item: '项目',
    value: '值',
    parameters: '参数',
  },

  /** The lines printed by the command line when a run ends. */
  summary: {
    model: (file: string, format: string, triangles: number) =>
      `模型: ${file}（${format}，${triangles} 面）`,
    inspected: (file: string) => `模型: ${file}`,
    cameras: (n: number) => `相机: ${n}`,
    coverage: (of: string, share: string) => `覆盖率（${of}）: ${share}`,
    exteriorAtLeast: (views: number) => `外表面，至少 ${views} 台`,
    missed: (reasons: string[]) => `未覆盖（占全部表面）: ${reasons.join('，')}`,
    transparent: (faces: number, how: string) => `透明材质: ${faces} 面，${how}`,
    comparison: (views: number, share: string) => `另选 ${views} 台（外表面）: ${share}`,
    target: (share: string, reached: boolean) => `目标: ${share}，${reached ? '已达到' : '未达到'}`,
    camerasFile: (file: string) => `相机文件: ${file}`,
    report: (file: string) => `报告: ${file}`,
    remark: (remark: string) => `注意: ${remark}`,
    exported: (folder: string, formats: string[]) => `导出: ${folder}（${formats.join('、')}）`,
    notExported: '导出: 没有相机，没有写出',
  },

  /** What the command line says is wrong. */
  cli: {
    see: '用 node src/cli/main.ts --help 查看用法',
    internal: '内部错误',
    unknownCommand: (name: string) => `未知命令 ${name}`,
    noCommand: '缺少命令',
    noModel: '缺少模型文件',
    tooMany: (argument: string) => `多余的参数 ${argument}`,
    notForInspect: (option: string) => `--${option} 不用于 inspect`,
    noValue: (option: string) => `--${option} 不带值`,
    atLeast: (given: string, min: number) => `--${given}: 应为不小于 ${min} 的数`,
    between: (given: string, min: number, max: number) =>
      `--${given}: 应为 ${min} 到 ${max} 之间的数`,
    wholeBetween: (given: string, min: number, max: number) =>
      `--${given}: 应为 ${min} 到 ${max} 之间的整数`,
    oneOf: (given: string, allowed: readonly string[]) =>
      `--${given}: 应为 ${allowed.join('、')} 之一`,
    range: (given: string) => `--${given}: 应为 MIN:MAX，MIN 不大于 MAX`,
    azimuthForm: (given: string) =>
      `--${given}: 应为 MIN:MAX，MIN 不大于 MAX（跨过 ±180 的范围写成如 170:190）`,
    rangeOrOne: (given: string) => `--${given}: 应为 MIN:MAX 或一个数，MIN 不大于 MAX`,
    resolution: (value: string) => `--resolution ${value}: 应为 宽x高，如 1920x1080`,
    notWithFree: (option: string) =>
      `--${option} 不用于 --preset free：自由预设不限方位、俯仰和距离`,
    azimuth: (value: string) => `--azimuth ${value}: 范围应大于 0、不超过 360 度`,
    elevation: (value: string) => `--elevation ${value}: 应在 -90 到 90 之间`,
    distance: (value: string) => `--distance ${value}: 应大于 0`,
    needs: (option: string, other: string) => `--${option} 要和 --${other} 一起给`,
    notBoth: (option: string, other: string) => `--${option} 和 --${other} 只能给一个`,
    evaluateNeeds: 'evaluate 需要 --cameras FILE',
    onlyFor: (option: string, command: string) => `--${option} 只用于 ${command}`,
    coverage: (value: string) => `--coverage ${value}: 应为百分数，大于 1、不超过 100，如 95`,
    minViews: (least: number, option: string, most: number) =>
      `--min-views ${least} 大于 --${option} ${most}`,
    noFormat: '--export: 缺少格式',
    unknownFormat: (format: string, formats: string[]) =>
      `--export ${format}: 应为 ${formats.join('、')} 中的一个或几个，逗号分开`,
    noOrthographic: (format: string) => `--export ${format} 不支持正交相机（--ortho）`,
    aim: (value: string) => `--aim ${value}: 应为 X,Y,Z`,
    unknownOption: (option: string) => `未知选项 ${option}`,
    valueMissing: (option: string) => `选项 ${option} 缺少值`,
    valueNotTaken: (option: string) => `选项 ${option} 不带值`,
    configNotObject: '--config: 应为一个 JSON 对象',
    configUnknown: (name: string) => `--config: 未知选项 ${name}`,
    configValue: (name: string) => `--config: ${name} 的值应为字符串、数或布尔值`,
    noFolder: (why: string) => `无法建立目录：${why}`,
    notWritten: (why: string) => `无法写入：${why}`,
    noSuchFolder: '目录不存在',
    noArea: '所有面的面积都是零，没有可拍的表面',
    allTransparent: '有面积的面都是透明材质，--transparent ignore 之后没有可拍的表面',
    moreGiven: '--views 小于 --cameras 里已有的相机数；plan 会保留已有相机，--views 要不少于它们',
    tooLarge: (size: string) =>
      `候选相机 × 采样点（${size}）的可见性矩阵超过 2 GB；减小 --candidates 或 --samples`,
    badCamera: (why: string) => `相机不可用（${why}）`,
    minViewsGiven: (least: number, file: string | null) =>
      `--min-views ${least} 大于 ${file} 里的相机数`,
    azimuthRange: '--azimuth: 范围应大于 0、不超过 360 度',
    elevationRange: '--elevation: 应在 -90 到 90 之间，且下限不大于上限',
    distanceOrder: '--distance: 下限大于上限',
    distanceFrame: (times: string) =>
      `--distance 的上限不够拍全整个模型（包围球半径的 ${times} 倍起）；加大距离，或加 --no-frame-all`,
    distanceInside: '--distance 的上限在模型的包围球以内；相机要在包围球以外',
    badLens: (why: string) => `镜头参数不可用（${why}）`,
    isFolder: '是目录，不是文件',
    tooBig: (size: string, most: string) => `文件 ${size}，超过上限 ${most}（--max-size 可调）`,
    bytes: (bytes: number) => `${bytes} 字节`,
    notFound: '文件不存在',
    noAccess: '没有权限',
    noMemory: '文件过大，无法读入内存',
    system: '系统错误',
    systemCode: (code: string) => `系统错误 ${code}`,
  },

  /** @param formats those cameras can be exported in, a line to each */
  usage: (formats: string) => `用法: node src/cli/main.ts <命令> <模型文件> [选项]

命令:
  plan        规划相机位置，写出相机文件和报告
  evaluate    评估 --cameras 里的相机，不改动它们
  inspect     只检查模型

模型文件: .glb .gltf .obj .ply .stl

目标（plan）:
  --views N              相机数，求外表面覆盖率最高（默认 12）
  --exact                覆盖率不再提高时也补满 N 台
  --coverage PCT         目标覆盖率（百分数），求相机最少
  --of all|exterior|reachable
                         --coverage 的计算范围：全部表面、外表面、当前限制下可拍的面
                         （默认 exterior；外表面：从模型外沿直线能看到的面）
  --max-views N          --coverage 最多用几台（默认 64）
  --min-views K          每处至少要几台拍到（重叠度，默认 1）；选取相机按它算，--coverage 也按它算
  --cameras FILE         已有相机（见下面“相机文件”）；plan 保留并补拍，evaluate 只评估
  --no-compare           evaluate 时不另选同样台数作对比

限制相机位置:
  --preset orbit|turntable|free
                         orbit 四周上下都可放，俯仰角 -90:90（默认）；turntable 俯仰角 0:60；
                         free 不限方位角、俯仰角和距离，另加对准表面各处的相机，都在模型外面；
                         网页上的绕物拍摄另把俯仰角限制在 -10:70、最大入射角 70
  --allow-cavities       free 时相机也可以进入空腔（孔洞和缝隙里面）；空腔内拍到的表面单独统计
  --azimuth MIN:MAX      方位角，度（默认 -180:180）；跨过 180° 写成 150:210
  --elevation MIN:MAX    俯仰角，度（默认取 --preset 的范围）
  --distance D|MIN:MAX   拍摄距离：相机到注视点，模型单位（默认取刚好拍全的距离）
  --no-frame-all         不要求每张图都包含整个模型（配合 --distance 拍近景）
  --aim X,Y,Z            注视点（默认包围盒中心）
  --up y|z               朝上的轴（默认 y）

镜头和图像:
  --fov DEG              垂直视场角（默认 40）
  --lens MM              焦距，和 --sensor 一起换算视场角，取代 --fov
  --sensor MM            传感器宽度（默认 36）
  --ortho                正交相机
  --resolution WxH       图像尺寸，像素（默认 1024x1024）

可见性判据:
  --max-incidence DEG    最大入射角：视线和表面法线的夹角（默认 90，入镜且无遮挡即可）
  --min-density PX       像素密度下限：每单位长度多少像素，按最斜方向算（默认 0，不限）
  --sides front|either|both
                         front 只算正面；either 正反面看到都算；both 正反面各算一份面积（默认 front）
  --flip-normals         翻转模型的法线，用于法线朝内的模型
  --transparent opaque|ignore
                         透明材质：opaque 视为不透明，照常遮挡、照常要拍（默认）；
                         ignore 忽略，不遮挡也不计入表面

计算:
  --candidates N         候选相机数（默认 1000）
  --samples N            选取相机用的表面采样点数（默认 50000）
  --check-samples N      验证采样点数，和上面的互相独立（默认 100000）
  --seed N               随机种子（默认 1）；同样的输入和种子给出同样的结果
  --threads N            线程数（默认不超过 4）
  --max-size MB          模型文件大小上限（默认 1024）

输出:
  -o, --output FILE      相机文件（默认 <模型名>.vcp.json，写在当前目录）
  --report FILE          报告（默认 <模型名>.vcp.md，写在当前目录）
  --export LIST          另把相机参数导出成这些格式，逗号分开：
${formats}
  --export-dir DIR       导出到的目录（默认 <模型名>.vcp，在当前目录）
  -q, --quiet            不在 stderr 上写进度
  --progress text|json   stderr 上的进度：text 给人看（默认）；json 每行一个 JSON 对象，给脚本和界面读
  --lang zh|en           输出和报告的语言（默认按系统语言）
  --config FILE          从 JSON 文件读选项，键名同上（不带 --）；命令行上的优先
  -h, --help             显示本说明

相机文件（--cameras）:
  本工具写出的 JSON；transforms.json；COLMAP 文本模型的目录，或其中的 images.txt；
  或手写的数组：[{"position": [x, y, z], "target": [x, y, z]}, ...]
  可选的键：up、fov_y（垂直视场角，度）、aspect、projection（perspective 或 orthographic）、
  ortho_scale、clip_start、clip_end；没写的取命令行上的镜头参数，其余的键不读
`,
};

export type Words = typeof zh;
