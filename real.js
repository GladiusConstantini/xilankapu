/* ===========================================================
   REAL — 现实层：村寨（可走动） / 展厅（可走动） / 交互
   =========================================================== */
var REAL = (function(){
'use strict';

var renderer, scene, cam, sun;
var village, hallScene, hallCam;
var homeScene = null, homeView = null;          // v3.4 土家民居室内（可开门进入）
var state = {where:'village'};
/* 室内判定：展厅与民居室内共用相机/渲染通道 */
function indoor(){ return state.where !== 'village'; }
function activeScene(){ return state.where==='home' ? homeScene : (state.where==='hall' ? hallScene : village); }
function activeCam(){ return indoor() ? hallCam : cam; }
/* v4.0 出生点改到「村口石桥」桥心：面朝西，一眼看全青石板街与沿街吊脚楼。
   桥面是硬边实体（RW.walkHeight 的 bridgeWeight → BRIDGE.top=.19），不会陷进水里。 */
var SPAWN = {x:21.1, z:0, yaw:Math.PI/2, pitch:.30, dist:6.6};
/* v5.0 runMode：走路/跑步切换。走路 1.35、跑步 3.10（跑步时 HD 顶点变形的
   vRun 随 speed 自动增大 → 频率快、幅度大；镜头保持身后偏上跟随不变）。 */
var player = {x:SPAWN.x, z:SPAWN.z, y:0, face:0, moving:0, speed:1.35, baseSpeed:1.35, runMode:false};
var WALK_SPEED = 1.35, RUN_SPEED = 3.10;
var yaw = SPAWN.yaw, pitch = SPAWN.pitch, dist = SPAWN.dist;
var fpMode = false;            // V 键：展厅第一人称观察；默认全程第三人称
var keys = {}, frozen = false;

/* v2.2 自然步行：速度/身高决定步频步幅，支撑脚锁地，镜头仅保留轻微节奏感 */
var gait = {phase:0, amp:0, bob:0, sway:0, speed:0};
var guideGait = {phase:0, amp:0, speed:0};
var lastPx = null, lastPz = null;
/* 讲解员领路 + 玩家自动跟随（对照 TOURS / gotoStation） */
var lead = null, auto = null, guideGrp = null;
/* 小周原位（省展馆门外）与回位状态：玩家进馆后小周沿路走回原位，
   出馆兜底对齐，保证玩家逛完出来时她一定站在原位。 */
var GUIDE_HOME = null;      // {x, z, yaw} —— buildVillage 里按初始站位赋值
var guideReturn = null;     // {active:true} 回位中；走完或出馆后置 null
/* 外景五人：小周（讲解员） + 寨老 / 阿婆 / 织锦女工 / 木匠。
   npcGrps[id] = {grp, low, hd, x, z}，低模先入场，HD 网格到位后原位替换。 */
var npcGrps = {};
/* v3.9：外景 NPC 各自归到专属区域——寨老守主房门口、阿婆守织锦铺、
   织女守非遗工坊、木匠守木工棚；都临青石板主街，方便按街区找人。 */
var NPC_DEFS = [
  {id:'zhailao', x:-1.9, z:-2.0,  face:-.7, label:'寨老',      kind:'npc', icon:'❝'},
  {id:'apo',     x:8.0,  z:1.5,   face:-2.1,label:'卖锦阿婆',  kind:'npc', icon:'❝'},
  {id:'zhinv',   x:3.0,  z:6.6,   face:1.1, label:'织锦女工',  kind:'npc', icon:'❝'},
  {id:'mujiang', x:-9.0, z:-4.2,  face:2.6, label:'木匠',      kind:'npc', icon:'❝'},
  {id:'ranjiang',x:7.0,  z:-2.1,  face:0.25,label:'染匠',      kind:'npc', icon:'❝'}   // v6.3 独立染房门口
];
var labelLos = {};        // 标签视域缓存（对照 caveVAF 的"看得见才算数"）
var losFrame = 0;
var fpsWatch = {acc:0, n:0, tier:0};
var playerMesh, playerPivot;
var colliders = [];      // {x0,z0,x1,z1,y0,y1}
var anchors = [];        // 交互点 {id,x,y,z,label,kind}
var domLabels = null;
var clock, elapsed = 0;
var raycaster = null;
var ready = false;
var villageData = {colliders:[], anchors:[], spawn:{x:SPAWN.x,z:SPAWN.z}};
var hallData = {colliders:[], anchors:[], spawn:{x:0,z:4.2}};
/* 织机在展厅的摆位：靠左墙，正面略转向房间中心（游客从门口能看见织娘的手） */
var LOOM = {x:-6.15, z:2.35, rotY:1.15, rig:null};
var hallRig = null;
/* 村寨里需要每帧动一点的东西（鸟、烟），以及"走过的地方"记录 */
var villageFx = {ginkgo:null, hearth:null, t:0};
var spots = {};
var SPOT_IDS = ['path','ginkgo','well','hearth','weaveShed','dryRack','stairs','dyeVat','nightBloom','ferry'];
function visitSpot(id){
  if(SPOT_IDS.indexOf(id) < 0) return spotCount();
  spots[id] = true;
  return spotCount();
}
function spotCount(){
  var c = 0;
  for(var i=0;i<SPOT_IDS.length;i++) if(spots[SPOT_IDS[i]]) c++;
  return c;
}
/* 展陈灯：默认闭馆（只有轮廓光），按下门边开关后逐盏起亮 */
var hallLight = {on:false, t:0, items:[], stripMat:null};
function setHallLight(on){
  hallLight.on = !!on;
  if(hallLight.on && hallLight.t <= .002){   // 第一次开灯：先跳一点，再慢慢补到全亮
    hallLight.t = .06; applyHallLight();
  }
}
function applyHallLight(){
  var t = hallLight.t;
  for(var i=0;i<hallLight.items.length;i++){
    var it = hallLight.items[i];
    it.l.intensity = it.o + (it.n - it.o) * t;
  }
  if(hallLight.stripMat) hallLight.stripMat.emissiveIntensity = .16 + 1.0 * t;
  if(hallLight.buttonMat) hallLight.buttonMat.emissiveIntensity = .22 + 1.15 * t;
}

/* ---------- 地形高度（与 rvillage 一致） ---------- */
var HALL_X = -13.5, HALL_Z = 10.0, HALL_W = 15, HALL_D = 10.5;
var SHELF_Z = -14.0, SHELF_Y = 1.9, STAIRW = 1.8;   // 村后坡台
function groundH(x,z){
  function sm(t){ t=Math.max(0,Math.min(1,t)); return t*t*(3-2*t); }
  /* 台阶过渡宽度平滑化：原来 |x|<STAIRW 硬切 2.9/1.0，会在 x=±1.8 形成高度场断崖，
     地形网格与角色采样在断层处撕裂（最大≈80cm 陷地）。改为连续插值消除断崖。 */
  var w = 1.0 + 1.9 * sm((STAIRW + 0.8 - Math.abs(x)) / 1.6);
  var y = 0;
  y += SHELF_Y * sm((SHELF_Z + w/2 - z)/w);
  y += Math.sin(x*0.23)*0.040 + Math.cos(z*0.29)*0.034;
  y -= 3.2 * sm((z-30.0)/1.9);
  /* v3.9 酉溪：东侧原绿地挖出弯曲河槽（与地形网格同源，避免贴地撕裂）。
     桥面不改地形，由 RW.walkHeight 的 bridgeWeight 硬边抬到桥面，水可从桥下流过。 */
  if(window.RW && RW.riverDepth) y -= RW.riverDepth(x,z);
  return y;
}
/* 统一贴地高度：用地形三角网格的真实插值（与渲染面逐点一致），
   而非解析 groundH。解析值与网格面在起伏/台阶处最大差可达 0.36 单位→陷地。 */
/* v3.7：主房恢复为不可直接进入的实心建筑，室内地板判定整体停用。
   进屋走黑屏转场到独立场景（那里有自己的 y=0 地面），故这里恒 false。 */
function insideMainHouse(x,z){
  return false;
}
function mainHouseFloorY(x,z){
  var inner = 0.70;
  // 门槛过渡：z∈[-3.02,-2.72] 从室外地面渐变到室内地板
  if(z>=-3.02 && z<-2.72){
    var base = (window.RW && RW.walkHeight) ? RW.walkHeight(x,z) : groundH(x,z);
    var t = (-2.72 - z) / .30;                 // 0→1 由外向内
    return base + (inner-base)*t;
  }
  return inner;
}
function groundY(x,z){
  if(insideMainHouse(x,z)) return mainHouseFloorY(x,z);      // v3.6 室内地板优先
  if(window.RW && RW.walkHeight) return RW.walkHeight(x,z);   // 石阶区踩实体台阶顶面，其余三角网格地形
  if(window.RW && RW.terrainHeight) return RW.terrainHeight(x,z);
  return groundH(x,z);
}
/* 是否站在实体地面（石阶/庭院石板/展厅基座/主房室内）——硬边区域要快跟，避免脚陷进实体 */
function onStairs(x,z){
  if(!window.RW) return false;
  if(RW.bridgeWeight && RW.bridgeWeight(x,z)>0.5) return true;  // v3.9 石桥硬边
  if(RW.stairTopHeight && RW.stairTopHeight(x,z)!==null) return true;
  if(RW.paveWeight && RW.paveWeight(x,z)>0.5) return true;
  if(RW.hallBaseWeight && RW.hallBaseWeight(x,z)>0.5) return true;
  if(RW.dockWeight && RW.dockWeight(x,z)>0.5) return true;   // v6.6 对岸码头木栈桥硬边
  return false;
}

/* ---------- 天空 ---------- */
function skyDome(){
  /* v6.1：灰蓝渐变 → 暖灰地平线 + 极淡云层 + 柔和日轮。
     云只占 16% 混合，不回到之前"发花"的状态。 */
  var g = new THREE.SphereGeometry(200, 32, 20);
  var m = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms:{
      top:{value:new THREE.Color(0x6E8090)},
      mid:{value:new THREE.Color(0xA7B2B6)},
      bot:{value:new THREE.Color(0xC6C6BE)},
      sunColor:{value:new THREE.Color(0xFFE6B8)},
      sunDir:{value:new THREE.Vector3(-30,34,30).normalize()}
    },
    vertexShader:'varying vec3 vP; void main(){ vP=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader:[
      'varying vec3 vP;',
      'uniform vec3 top; uniform vec3 mid; uniform vec3 bot;',
      'uniform vec3 sunColor; uniform vec3 sunDir;',
      'float hash(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }',
      'float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);',
      '  float a=hash(i), b=hash(i+vec2(1.0,0.0)), c=hash(i+vec2(0.0,1.0)), d=hash(i+vec2(1.0,1.0));',
      '  return mix(mix(a,b,f.x),mix(c,d,f.x),f.y); }',
      'void main(){',
      '  vec3 d=normalize(vP); float h=d.y;',
      '  vec3 c=mix(bot,mid,smoothstep(-0.10,0.32,h));',
      '  c=mix(c,top,smoothstep(0.24,0.86,h));',
      '  vec2 cuv=d.xz/(max(0.16,h+0.34));',
      '  float n=noise(cuv*7.5)*0.62+noise(cuv*16.0)*0.38;',
      '  float cloud=smoothstep(0.60,0.80,n)*smoothstep(0.02,0.30,h);',
      '  c=mix(c,vec3(0.94,0.95,0.94),cloud*0.12);',
      '  float s=max(0.0,dot(d,normalize(sunDir)));',
      '  c+=sunColor*pow(s,72.0)*0.28+sunColor*pow(s,10.0)*0.045;',
      '  gl_FragColor=vec4(c,1.0);',
      '}'
    ].join('\n')
  });
  return new THREE.Mesh(g,m);
}

/* ---------- 建筑碰撞盒 ---------- */
function addBoxCollider(cx, cz, w, d, rotY, y0, y1){
  var hw = Math.abs(Math.cos(rotY))*w/2 + Math.abs(Math.sin(rotY))*d/2;
  var hd = Math.abs(Math.sin(rotY))*w/2 + Math.abs(Math.cos(rotY))*d/2;
  colliders.push({x0:cx-hw, z0:cz-hd, x1:cx+hw, z1:cz+hd, y0:y0, y1:y1});
}

/* ---------- 展厅建筑（现代、克制、混凝土+玻璃） ---------- */
function exhibitionHall(mb, groundY){
  mb.push(new THREE.Matrix4().makeTranslation(HALL_X, 0, HALL_Z));
  var w = HALL_W, d = HALL_D, h = 5.2;

  // 混凝土基座（略高出地面）
  mb.box(w+2.4, .45, d+2.4, 0, groundY+.22, 0, 'hallConcrete', {uvScale:3.0});
  // 三面墙（清水混凝土）
  mb.box(w, h, .42, 0, groundY+h/2, -d/2, 'hallConcrete', {uvScale:2.6});
  mb.box(.42, h, d, -w/2, groundY+h/2, 0, 'hallConcrete', {uvScale:2.6});
  mb.box(.42, h, d,  w/2, groundY+h/2, 0, 'hallConcrete', {uvScale:2.6});
  // 正面：钢框玻璃幕墙
  var gz = d/2;
  for(var i=0;i<=6;i++){
    var x = -w/2 + i*(w/6);
    mb.box(.14, h, .22, x, groundY+h/2, gz, 'steel');
  }
  mb.box(w, .16, .24, 0, groundY+h-.08, gz, 'steel');
  mb.box(w, .12, .24, 0, groundY+.06, gz, 'steel');
  for(var k=0;k<6;k++){
    var cx = -w/2 + (k+.5)*(w/6);
    mb.box(w/6-.16, h-.28, .05, cx, groundY+h/2, gz, 'glassHall');
  }
  // 内部（透过玻璃要看得见"里面"，不能直接透到天空）
  mb.box(w-.9, .1, d-.9, 0, groundY+.30, 0, 'dark', {uvScale:2.4});
  mb.box(w-1.2, 3.2, .22, 0, groundY+1.9, -d/2+1.1, 'dark', {uvScale:2.4});
  mb.box(3.4, 1.15, 1.6, 0, groundY+1.12, -1.4, 'dark', {uvScale:1.2});   // 展柜剪影
  mb.box(2.2, .9, .9, -4.4, groundY+1.0, 1.2, 'dark', {uvScale:1.2});
  // 入口门洞（深色内凹）
  mb.box(2.6, 2.6, .34, 0, groundY+1.3, gz, 'dark');
  mb.box(3.0, .12, 1.5, 0, groundY+2.72, gz+.62, 'steel');   // 雨篷
  // 深色檐口带（克制的一条横线）
  mb.box(w+1.2, .42, d+1.2, 0, groundY+h+.21, 0, 'dark', {uvScale:3.0});
  mb.box(w+2.2, .14, d+2.2, 0, groundY+h+.46, 0, 'steel', {uvScale:3.0});
  // 台阶
  for(var s=0;s<3;s++) mb.box(5.4, .15, .74, 0, groundY-.075-s*.15, gz+1.5+s*.74, 'pave', {uvScale:1.2});
  mb.pop();
  return {w:w, d:d, h:h, door:[0, gz+1.2]};
}

/* ---------- 村寨 ---------- */
/* ===========================================================
   村寨里的「可停下来的地方」
   依据：《织名》七母题（进谗·守夜·夜窥·误杀·化鸟·命名）、
        《白果花》第一章四场景与四机关（染缸配比用井水 / 踏板点序 / 边款 / 拼样）、
        纸雕地图 NO.06「白果花」骨骼（以银杏叶为母题）。
   原则：村寨里不出现带纹样的织物——纹样只在展厅展品与织境里出现。
   =========================================================== */

/* 白果树（银杏）：村寨地标，也是「寅时开、卯时谢」的那棵树
   采用 ginkgo-v2 精致建模（见 ginkgo_v2.js）：树皮纹理、二歧扇叶、七级分枝、微风。
   旧的低模实现保留在 ginkgoLeafGeo/ginkgoTreeLegacy，未被调用。 */
function ginkgoTree(H){
  if(window.GINKGO_V2 && window.GINKGO_V2.build) return window.GINKGO_V2.build(H);
  return ginkgoTreeLegacy(H);
}
function ginkgoLeafGeo(){
  var s = new THREE.Shape();
  s.moveTo(0, 0);
  s.bezierCurveTo(-.28, .16, -.50, .58, -.45, .92);
  s.bezierCurveTo(-.36, 1.16, -.12, 1.20, -.015, 1.06);   // 叶缘中裂
  s.bezierCurveTo(.10, 1.22, .33, 1.15, .43, .90);
  s.bezierCurveTo(.49, .56, .28, .16, 0, 0);
  return new THREE.ShapeGeometry(s, 9);
}
function ginkgoTreeLegacy(H){
  var g = new THREE.Group();
  var bark  = new THREE.MeshStandardMaterial({color:0x4A4238, roughness:.97});
  var bark2 = new THREE.MeshStandardMaterial({color:0x3E372E, roughness:.98});
  var leafG = new THREE.MeshStandardMaterial({color:0xD2A03C, roughness:.88, side:THREE.DoubleSide, flatShading:true});
  var leafY = new THREE.MeshStandardMaterial({color:0xE3B952, roughness:.84, side:THREE.DoubleSide, flatShading:true});
  var massM = new THREE.MeshStandardMaterial({color:0xC49230, roughness:.96, flatShading:true});

  // 主干：底部粗、有收分
  var tr = new THREE.Mesh(new THREE.CylinderGeometry(.19, .46, H*.56, 10), bark);
  tr.position.y = H*.28; tr.castShadow = true; tr.receiveShadow = true; g.add(tr);
  // 板根（老树脚）
  for(var r=0;r<5;r++){
    var a0 = r/5*6.283 + .4;
    var rt = new THREE.Mesh(new THREE.CylinderGeometry(.05,.12,.50,6), bark2);
    rt.position.set(Math.cos(a0)*.30, .13, Math.sin(a0)*.30);
    rt.rotation.x = Math.cos(a0)*.9; rt.rotation.z = -Math.sin(a0)*.9;
    rt.castShadow = true; g.add(rt);
  }
  // 主枝
  var BR = [[0.30, .50, .62], [2.35, .53, .60], [4.10, .46, .55], [5.30, .50, .58]];
  for(var b=0;b<BR.length;b++){
    var br = new THREE.Mesh(new THREE.CylinderGeometry(.05, .12, 2.3, 6), bark);
    br.position.set(Math.cos(BR[b][0])*1.0, H*BR[b][1], Math.sin(BR[b][0])*1.0);
    br.rotation.z = -Math.cos(BR[b][0])*.62;
    br.rotation.x =  Math.sin(BR[b][0])*.62;
    br.castShadow = true; g.add(br);
  }
  // 冠层：先用几团低模压住体积，再撒小扇形叶
  var CY = H*.66, RX = H*.32, RY = H*.26;
  [[0.0,.18,1.10,1.30],[1.5,.02,1.05,1.05],[3.2,.42,1.00,.92],[4.8,-.12,.95,.86],[2.45,.86,.70,.66],[5.60,.62,.68,.60]].forEach(function(m){
    var s = new THREE.Mesh(new THREE.IcosahedronGeometry(m[3], 1), massM);
    s.position.set(Math.cos(m[0])*m[2], CY + m[1], Math.sin(m[0])*m[2]*.95);
    s.scale.set(1.35, .82, 1.10);
    s.castShadow = true; g.add(s);
  });
  var leafN = 760, li = new THREE.InstancedMesh(ginkgoLeafGeo(), leafG, leafN);
  var lj = new THREE.InstancedMesh(ginkgoLeafGeo(), leafY, 380);
  var d = new THREE.Object3D(), rnd = 20261205;
  function rndf(){ rnd = (rnd*16807)%2147483647; return (rnd%1000)/1000; }
  function put(inst, n){
    for(var i=0;i<n;i++){
      var th = rndf()*6.283, ph = rndf()*Math.PI;
      var rr = .55 + Math.pow(rndf(), .45)*.62;
      var px = Math.cos(th)*Math.sin(ph)*RX*rr;
      var pz = Math.sin(th)*Math.sin(ph)*RX*rr*.92;
      var py = CY + Math.cos(ph)*RY*rr*1.15;
      if(py > CY + RY*.55) py -= (py-(CY+RY*.55))*.55;
      d.position.set(px, py, pz);
      var sc = .105 + rndf()*.085;
      d.scale.set(sc*.94, sc, sc*.94);
      // 叶片朝外、略向上翻
      d.rotation.set(ph + (rndf()-.5)*.9, th + (rndf()-.5)*.8, (rndf()-.5)*.7);
      d.updateMatrix(); inst.setMatrixAt(i, d.matrix);
    }
  }
  put(li, leafN); put(lj, 380);
  li.instanceMatrix.needsUpdate = true; lj.instanceMatrix.needsUpdate = true;
  li.castShadow = true; lj.castShadow = true;
  g.add(li); g.add(lj);
  // 树池：土盘 + 一圈矮石（老树的根把铺装顶起来了）
  var soil = new THREE.Mesh(new THREE.CylinderGeometry(2.02, 2.06, .10, 20),
    new THREE.MeshStandardMaterial({color:0x3C3225, roughness:.99}));
  soil.position.y = .19; soil.receiveShadow = true; g.add(soil);
  var stoneM = new THREE.MeshStandardMaterial({color:0x6E685D, roughness:.96});
  for(var s1=0;s1<14;s1++){
    var as = s1/14*6.283 + .11;
    var sb = new THREE.Mesh(new THREE.BoxGeometry(.40, .17, .26), stoneM);
    sb.position.set(Math.cos(as)*2.10, .145, Math.sin(as)*2.10);
    sb.rotation.y = -as + (s1%2)*.16;
    sb.castShadow = true; sb.receiveShadow = true; g.add(sb);
  }
  // 落叶：只撒在石沿外，别盖住树池
  var groundN = 420, gi = new THREE.InstancedMesh(ginkgoLeafGeo(), leafG, groundN);
  for(var k=0;k<groundN;k++){
    var a2 = rndf()*6.283, r2 = 2.20 + Math.sqrt(rndf())*2.10;
    d.position.set(Math.cos(a2)*r2, .255 + rndf()*.02, Math.sin(a2)*r2);
    d.rotation.set(-Math.PI/2 + (rndf()-.5)*.14, 0, rndf()*6.283);
    var s2 = .075 + rndf()*.045; d.scale.set(s2,s2,s2);
    d.updateMatrix(); gi.setMatrixAt(k, d.matrix);
  }
  gi.instanceMatrix.needsUpdate = true; gi.receiveShadow = true;
  g.add(gi);

  // 树上那只鸟（化鸟母题的落点）：身短、尾长、胸口一点赭黄
  var bird = new THREE.Group();
  var bd = new THREE.Mesh(new THREE.SphereGeometry(.12, 10, 8),
    new THREE.MeshStandardMaterial({color:0x2B3038, roughness:.86}));
  bd.scale.set(1.5,.95,.95); bird.add(bd);
  var tail = new THREE.Mesh(new THREE.BoxGeometry(.26,.03,.09),
    new THREE.MeshStandardMaterial({color:0x232A31, roughness:.9}));
  tail.position.set(.19,.01,0); tail.rotation.z = .16; bird.add(tail);
  var head = new THREE.Mesh(new THREE.SphereGeometry(.072, 9, 7),
    new THREE.MeshStandardMaterial({color:0x2B3038, roughness:.86}));
  head.position.set(-.15,.07,0); bird.add(head);
  var bib = new THREE.Mesh(new THREE.SphereGeometry(.055, 8, 6),
    new THREE.MeshStandardMaterial({color:0xD2A24A, roughness:.9}));
  bib.position.set(-.11,-.02,.055); bib.scale.set(.9,1.1,.6); bird.add(bib);
  var beak = new THREE.Mesh(new THREE.ConeGeometry(.018,.06,6),
    new THREE.MeshStandardMaterial({color:0xB68A3C, roughness:.8}));
  beak.position.set(-.22,.06,0); beak.rotation.z = Math.PI/2; bird.add(beak);
  bird.position.set(.75, H*.63, .42); bird.rotation.y = -.5;
  bird.castShadow = true;
  g.add(bird);
  g.userData.bird = bird;
  return g;
}

/* 井台：染缸配比要用井水（《白果花》第一章机关一） */
function buildWell(x, z, y){
  var g = new THREE.Group();
  var stone = new THREE.MeshStandardMaterial({color:0x8C877C, roughness:.95});
  var stone2 = new THREE.MeshStandardMaterial({color:0x77726A, roughness:.96});
  var wood = new THREE.MeshStandardMaterial({color:0x6B5233, roughness:.92});
  var iron = new THREE.MeshStandardMaterial({color:0x2C2E30, roughness:.7, metalness:.35});
  // 井台石
  var base = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.22, .14, 16), stone2);
  base.position.y = .07; base.receiveShadow = true; g.add(base);
  // 井圈（十二块石，留出砌缝）
  for(var i=0;i<12;i++){
    var a = i/12*6.283 + .26;
    var blk = new THREE.Mesh(new THREE.BoxGeometry(.44,.68,.26), stone);
    blk.position.set(Math.cos(a)*.78, .43, Math.sin(a)*.78);
    blk.rotation.y = -a;
    blk.castShadow = true; blk.receiveShadow = true; g.add(blk);
  }
  // 内壁：石头背面不能透出天光
  var inner = new THREE.Mesh(new THREE.CylinderGeometry(.60,.60,.66,14,1,true),
    new THREE.MeshStandardMaterial({color:0x1C1B18, roughness:.98, side:THREE.DoubleSide}));
  inner.position.y = .36; g.add(inner);
  // 井沿
  var lip = new THREE.Mesh(new THREE.TorusGeometry(.78,.055,6,20), stone2);
  lip.rotation.x = Math.PI/2; lip.position.y = .77; g.add(lip);
  // 井口与水面：深，不是黑洞
  var mouth = new THREE.Mesh(new THREE.CylinderGeometry(.60,.60,.02,16),
    new THREE.MeshStandardMaterial({color:0x0E1416, roughness:.5}));
  mouth.position.y = .62; g.add(mouth);
  var water = new THREE.Mesh(new THREE.CircleGeometry(.54, 16),
    new THREE.MeshStandardMaterial({color:0x1B2A2C, roughness:.22, metalness:.10}));
  water.rotation.x = -Math.PI/2; water.position.y = .30; g.add(water);
  // 木架 + 辘轳 + 桶
  [-.92, .92].forEach(function(sx){
    var post = new THREE.Mesh(new THREE.BoxGeometry(.10,1.86,.10), wood);
    post.position.set(sx, .93, 0); post.castShadow = true; g.add(post);
  });
  var beam = new THREE.Mesh(new THREE.BoxGeometry(2.0,.10,.10), wood);
  beam.position.y = 1.86; beam.castShadow = true; g.add(beam);
  var roll = new THREE.Mesh(new THREE.CylinderGeometry(.10,.10,1.62,10), wood);
  roll.rotation.z = Math.PI/2; roll.position.y = 1.60; g.add(roll);
  var crankA = new THREE.Mesh(new THREE.BoxGeometry(.06,.30,.06), wood);
  crankA.position.set(.86,1.60,.16); g.add(crankA);
  var crankH = new THREE.Mesh(new THREE.BoxGeometry(.06,.06,.30), wood);
  crankH.position.set(.86,1.45,.30); g.add(crankH);
  var rope = new THREE.Mesh(new THREE.CylinderGeometry(.012,.012,1.05,5), iron);
  rope.position.set(0,1.10,.02); g.add(rope);
  var bucket = new THREE.Mesh(new THREE.CylinderGeometry(.17,.14,.24,10), wood);
  bucket.position.set(0,.64,.02); bucket.castShadow = true; g.add(bucket);
  // 井边的水痕与石槽
  var wet = new THREE.Mesh(new THREE.CircleGeometry(.9, 14),
    new THREE.MeshStandardMaterial({color:0x2A3033, roughness:.35, transparent:true, opacity:.5}));
  wet.rotation.x = -Math.PI/2; wet.position.set(.45,.02,.65); g.add(wet);
  g.position.set(x, y, z);
  return g;
}

/* 火塘：进谗母题发生的地方（族内说法在火塘边，族外说法在档案里） */
function buildHearth(x, z, y){
  var g = new THREE.Group();
  var stone = new THREE.MeshStandardMaterial({color:0x6B665C, roughness:.96});
  var ash = new THREE.MeshStandardMaterial({color:0x2A2724, roughness:.98});
  var ember = new THREE.MeshStandardMaterial({color:0x8C2E18, roughness:.7,
    emissive:0xE2521E, emissiveIntensity:2.2});
  var iron = new THREE.MeshStandardMaterial({color:0x232527, roughness:.62, metalness:.4});
  // 石圈
  for(var i=0;i<11;i++){
    var a = i/11*6.283 + .2;
    var s = new THREE.Mesh(new THREE.BoxGeometry(.46,.26,.34), stone);
    s.position.set(Math.cos(a)*1.04, .13, Math.sin(a)*1.04);
    s.rotation.y = -a + (i%2)*.14;
    s.castShadow = true; s.receiveShadow = true; g.add(s);
  }
  // 灰与炭
  var bed = new THREE.Mesh(new THREE.CylinderGeometry(.90,.96,.08,16), ash);
  bed.position.y = .04; bed.receiveShadow = true; g.add(bed);
  for(var e=0;e<9;e++){
    var a2 = e/9*6.283 + .7;
    var c = new THREE.Mesh(new THREE.BoxGeometry(.20,.05,.10), ember);
    c.position.set(Math.cos(a2)*.34, .10, Math.sin(a2)*.34);
    c.rotation.y = -a2; g.add(c);
  }
  // 三脚架 + 吊锅
  for(var l=0;l<3;l++){
    var a3 = l/3*6.283 + .5;
    var leg = new THREE.Mesh(new THREE.CylinderGeometry(.032,.038,1.16,6), iron);
    leg.position.set(Math.cos(a3)*.56, .58, Math.sin(a3)*.56);
    leg.rotation.z = -Math.cos(a3)*.34; leg.rotation.x = Math.sin(a3)*.34;
    leg.castShadow = true; g.add(leg);
  }
  var ring = new THREE.Mesh(new THREE.TorusGeometry(.34,.028,6,14), iron);
  ring.rotation.x = Math.PI/2; ring.position.y = 1.06; g.add(ring);
  var pot = new THREE.Mesh(new THREE.CylinderGeometry(.28,.24,.26,14), iron);
  pot.position.y = .88; pot.castShadow = true; g.add(pot);
  // 靠着的柴
  [[-.78,.28,.56,.55],[.52,.24,.66,-.4],[-.26,.20,.76,.9]].forEach(function(c2){
    var w = new THREE.Mesh(new THREE.BoxGeometry(.11,.11,.96), new THREE.MeshStandardMaterial({color:0x5E4630, roughness:.95}));
    w.position.set(c2[0], c2[1], c2[2]); w.rotation.z = .18; w.rotation.x = c2[3];
    w.castShadow = true; g.add(w);
  });
  // 烟：很淡，不抢戏
  var smokeM = new THREE.MeshBasicMaterial({color:0xC9C6BC, transparent:true, opacity:.07, depthWrite:false});
  var smokes = [];
  for(var k=0;k<4;k++){
    var sm = new THREE.Mesh(new THREE.SphereGeometry(.34+k*.12, 8, 6), smokeM);
    sm.position.set((k%2?1:-1)*.12, 1.32 + k*.40, .04);
    g.add(sm); smokes.push(sm);
  }
  g.userData.smoke = smokes;
  g.position.set(x, y, z);
  return g;
}

/* 檐下第二台织机：村寨是日常，纹样留在展厅与织境 */
function buildShedLoom(x, z, y){
  var g = new THREE.Group();
  var wood  = new THREE.MeshStandardMaterial({color:0x8A6A44, roughness:.92});
  var wood2 = new THREE.MeshStandardMaterial({color:0x6B5333, roughness:.93});
  var warp  = new THREE.MeshStandardMaterial({color:0xD6CFBC, roughness:.96});
  var cloth = new THREE.MeshStandardMaterial({color:0xB6AE9D, roughness:.95});
  // 侧架：后柱高、前柱低，斜梁把两端连起来（腰机的斜织面）
  [-.64,.64].forEach(function(sx){
    var rear = new THREE.Mesh(new THREE.BoxGeometry(.085,1.46,.085), wood2);
    rear.position.set(sx, .73, .94); rear.castShadow = true; g.add(rear);
    var front = new THREE.Mesh(new THREE.BoxGeometry(.085,.96,.085), wood2);
    front.position.set(sx, .48, .28); front.castShadow = true; g.add(front);
    var beam = new THREE.Mesh(new THREE.BoxGeometry(.075,.09,1.36), wood);
    beam.position.set(sx, 1.10, .61);
    beam.rotation.x = Math.atan2(-.40, -.66);   // 后高前低
    beam.castShadow = true; g.add(beam);
    // 前后横撑
    var br1 = new THREE.Mesh(new THREE.BoxGeometry(.07,.07,.70), wood2);
    br1.position.set(sx, .22, .61); g.add(br1);
  });
  var frontBar = new THREE.Mesh(new THREE.BoxGeometry(1.32,.09,.09), wood);
  frontBar.position.set(0, .42, .30); frontBar.castShadow = true; g.add(frontBar);
  var headBar = new THREE.Mesh(new THREE.BoxGeometry(1.32,.09,.09), wood);
  headBar.position.set(0, 1.42, .92); headBar.castShadow = true; g.add(headBar);
  // 卷经轴（后上）与卷布轴（前下）
  var wa = new THREE.Mesh(new THREE.CylinderGeometry(.055,.055,1.24,10), wood2);
  wa.rotation.z = Math.PI/2; wa.position.set(0,1.40,.92); g.add(wa);
  var wb = new THREE.Mesh(new THREE.CylinderGeometry(.042,.042,1.24,10), wood2);
  wb.rotation.z = Math.PI/2; wb.position.set(0,.50,.34); g.add(wb);
  // 经线：十四根细杆，比线条更能看出"经面"
  var nW = 14, iW = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(.006,.006,1.06,4), warp, nW);
  var dW = new THREE.Object3D();
  for(var i2=0;i2<nW;i2++){
    var lx = -.58 + i2*(1.16/(nW-1));
    dW.position.set(lx, .95, .63);
    dW.rotation.set(Math.atan2(-.54, -.90), 0, 0);
    dW.scale.set(1, 1, 1);
    dW.updateMatrix(); iW.setMatrixAt(i2, dW.matrix);
  }
  iW.instanceMatrix.needsUpdate = true;
  g.add(iW);
  // 已织出的素布（卷在前轴上，没有花）
  var roll = new THREE.Mesh(new THREE.CylinderGeometry(.075,.075,1.10,12), cloth);
  roll.rotation.z = Math.PI/2; roll.position.set(0,.54,.30); roll.castShadow = true; g.add(roll);
  var lap = new THREE.Mesh(new THREE.PlaneGeometry(1.10,.26), cloth);
  lap.position.set(0,.66,.42); lap.rotation.x = -Math.PI/2 + .42; g.add(lap);
  // 筘与梭子
  var reed = new THREE.Mesh(new THREE.BoxGeometry(1.24,.07,.10), wood2);
  reed.position.set(0,.82,.56); reed.rotation.x = .32; g.add(reed);
  var sh = new THREE.Mesh(new THREE.BoxGeometry(.32,.05,.08), wood);
  sh.position.set(.34,.72,.50); sh.rotation.y = .18; g.add(sh);
  // 踏板两条
  [-.28,.28].forEach(function(px){
    var pd = new THREE.Mesh(new THREE.BoxGeometry(.24,.045,.48), wood2);
    pd.position.set(px,.16,.02); pd.rotation.x = -.10; g.add(pd);
  });
  // 凳子与线筐（颜色是素线，不是纹样）
  var st = new THREE.Mesh(new THREE.BoxGeometry(.46,.06,.32), wood);
  st.position.set(0,.42,-.60); st.castShadow = true; g.add(st);
  [-.17,.17].forEach(function(sx2){
    var sl = new THREE.Mesh(new THREE.BoxGeometry(.05,.42,.05), wood2);
    sl.position.set(sx2,.21,-.60); g.add(sl);
  });
  var bk = new THREE.Mesh(new THREE.CylinderGeometry(.24,.20,.30,9), wood2);
  bk.position.set(-.94,.15,-.34); bk.castShadow = true; g.add(bk);
  [[0xC8A34A],[0xB14A32],[0x37506B]].forEach(function(c3,ci){
    var bl = new THREE.Mesh(new THREE.SphereGeometry(.075, 8, 6),
      new THREE.MeshStandardMaterial({color:c3[0], roughness:.9}));
    bl.position.set(-.94 + (ci-1)*.07, .32 + (ci%2)*.05, -.34 + (ci-1)*.05); g.add(bl);
  });
  g.position.set(x, y, z);
  g.rotation.y = Math.PI/2;       // 后高靠墙、前低朝院子，凳子在人坐的那头
  return g;
}

function buildVillage(){
  scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0xB8BEBB, 0.0112);

  cam = new THREE.PerspectiveCamera(41, 1, .12, 400);
  cam.position.set(0, 9, 32);

  sun = new THREE.DirectionalLight(0xE2EAF0, 1.62);
  sun.position.set(-30, 34, 30);
  sun.castShadow = true;
  /* v6.1：桌面 GPU 用 4096 阴影图，檐口/栏杆/柱子自阴影更干净；移动端仍 2048。
     掉帧时 degrade() 会逐级降回 2048/1024，不会把低端机拖死。 */
  var hiShadow = !/Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);
  sun.shadow.mapSize.set(hiShadow?4096:2048, hiShadow?4096:2048);
  sun.shadow.camera.left = -30; sun.shadow.camera.right = 30;
  sun.shadow.camera.top = 30; sun.shadow.camera.bottom = -30;
  sun.shadow.camera.near = 1; sun.shadow.camera.far = 150;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = .02;
  scene.add(sun);
  scene.add(new THREE.AmbientLight(0xADB9C0, .80));
  scene.add(new THREE.HemisphereLight(0xC0CAD0, 0x3A3E36, .70));
  WX.skyMesh = skyDome();
  scene.add(WX.skyMesh);

  var g = RW.terrain(130, 170, groundH);
  scene.add(g);
  village = scene;

  var mb = new RW.MB();

  /* 主台：庭院周边 —— 第一栋为可进入主房（非遗馆立面：常开大门 + 匾额 + 竖幅 + 灯笼串） */
  RW.house(mb, {x:-0.5, z:-6.0, y:-0.1, w:10.4, d:6.6, floors:2, baseH:.8, rotY:-0.03, hero:true});
  /* 黑金匾额：挂在主房门楣上方（非遗馆门头）。独立 Mesh，避免并入 mb 后被 UV 拉伸。 */
  (function(){
    if(!RW.signTexture) return;
    var tex = RW.signTexture('西兰卡普');
    var mat = new THREE.MeshStandardMaterial({map:tex, roughness:.7, metalness:.05});
    var sign = new THREE.Mesh(new THREE.PlaneGeometry(2.9, .72), mat);
    sign.position.set(-0.5, 4.02, -6.0 + 6.6/2 + .20);   // 门楣上方、略在墙外
    sign.rotation.y = -0.03;
    scene.add(sign);
  })();
  /* v3.7：废止 v3.6 的"室内嵌进村屋、直接走入"方案——第三人称相机在狭窄房内
     必然穿墙/穿家具/穿寨老。恢复 v3.4 的独立室内场景：主房仅作外观，
     点门锚点经黑屏转场进入 HOME.build 生成的独立场景（见 init 内的 HOME.build）。 */
  var homeIndoor = null;
  RW.house(mb, {x:13.8, z:-5.6, y:-0.1, w:9.0, d:6.0, floors:2, baseH:.7, rotY:0.12});
  RW.house(mb, {x:13.4, z:8.2, y:-0.1, w:9.2, d:6.0, floors:2, stilt:true, baseH:1.1, rotY:-0.07});
  /* 后坡台：三栋 */
  RW.house(mb, {x:-12.0, z:-18.0, y:SHELF_Y-0.1, w:9.2, d:6.2, floors:2, baseH:.7, rotY:0.06});
  RW.house(mb, {x:2.0, z:-19.0, y:SHELF_Y-0.1, w:10.0, d:6.4, floors:2, baseH:.8, rotY:-0.02});
  RW.house(mb, {x:15.5, z:-17.5, y:SHELF_Y-0.1, w:8.6, d:6.0, floors:2, baseH:.7, rotY:0.10});

  /* 展厅基座自身高度必须用纯地形，不能用 groundY(walkHeight)：
     walkHeight 已含展厅基座顶面，若在这里自引用会形成"基座越算越高"的循环。 */
  var hallTerrain = (window.RW && RW.terrainHeight) ? RW.terrainHeight(HALL_X,HALL_Z) : groundH(HALL_X,HALL_Z);
  var hallY = hallTerrain - 0.06;
  var hall = exhibitionHall(mb, hallY);
  addBoxCollider(HALL_X, HALL_Z, hall.w, hall.d, 0, hallY, hallY + hall.h);
  // 馆内冷光：玻璃后面才有"里面"，不然幕墙只是一片白
  (function(){
    var inl = new THREE.PointLight(0xDCE8F0, 3.4, 14, 1.6);
    inl.position.set(HALL_X, hallY + 3.1, HALL_Z + 2.2);
    scene.add(inl);
    var inl2 = new THREE.PointLight(0xC9D8E4, 1.5, 9, 2.0);
    inl2.position.set(HALL_X, hallY + 1.5, HALL_Z - 1.0);
    scene.add(inl2);
  })();
  // 馆内透出的冷光
  var hallGlow = new THREE.PointLight(0xE8F2F7, 9, 17, 2);
  hallGlow.position.set(HALL_X, 2.7, HALL_Z - 1.0);
  scene.add(hallGlow);

  /* 庭院石板地（一次性大面，避免脚下是草坪） */
  mb.box(27, .22, 32, 2.0, .06, 4.0, 'pave', {uvScale:3.4});
  /* 庭院四周石压边，收住草地与石板的硬边界 */
  [[2.0, -12.2, 27.4, .34], [2.0, 20.2, 27.4, .34]].forEach(function(e){
    mb.box(e[2], .30, e[3], e[0], .10, e[1], 'stone', {uvScale:2.0});
  });
  [[-11.6, 4.0, .34, 32.4], [15.6, 4.0, .34, 32.4]].forEach(function(e){
    mb.box(e[2], .30, e[3], e[0], .10, e[1], 'stone', {uvScale:2.0});
  });

  /* ============ v3.9 酉溪 + 酉州古城石板街 + 以 NPC 为中心的沿街区域 ============
     布局：展馆(西) ← 青石板主街 → 石桥 → 酉溪(东，原绿地改河流)；
     主房(寨老宅)临街，街道两侧按「店铺林立」排列木匠工棚/织锦铺/茶肆/非遗工坊。
     GitHub 方法见 rw.js 顶部注释与 03_docs。 */
  (function(){
    // ① 河流：带状 shader 水面（时间由 loop 的 RW.tickRiver 驱动）+ 石驳岸/河埠头/石桥
    if(RW.river) scene.add(RW.river());
    if(RW.riverBanks) RW.riverBanks(mb);
    if(RW.stoneBridge) RW.stoneBridge(mb);

    // ② 青石板主街（沿 x，中心 z=0），排水明沟随 street 一起生成
    if(RW.street) RW.street(mb, {x0:-10, x1:17.5, z:0, w:4.6, top:.205});

    // ③ 以 NPC 为中心的沿街铺面 / 工坊
    if(RW.workShed) RW.workShed(mb, {x:-9.0, z:-6.6, w:4.6, d:3.4, rotY:.02});         // 木匠工坊
    if(RW.shopFront){
      RW.shopFront(mb, {x:8.6,  z:3.7, w:5.2, d:2.6, h:3.0, face:-1, banner:0x4E9ABE, kind:'brocade'}); // 织锦铺（织娘/阿婆）
      RW.shopFront(mb, {x:-1.0, z:6.0, w:4.6, d:2.6, h:3.0, face:-1, banner:0xE8C24A, kind:'tea'});      // 茶肆
      RW.shopFront(mb, {x:3.0,  z:8.6, w:4.4, d:2.6, h:3.0, face:-1, banner:0xB984CE, kind:'brocade'});   // 非遗工坊（织女）
    }

    // ④ v4.0 街口城楼牌坊：翘角飞檐、旌旗飞扬、青砖碧瓦、匾额；沿街灯笼长廊
    (function(){
      var PX=-9.6, PH=4.2;
      [-1,1].forEach(function(s){
        var pz=s*2.75;
        mb.box(.42, PH, .42, PX, PH/2, pz, 'wood', {uvScale:1.1});
        mb.box(.62,.18,.62, PX, .09, pz, 'stoneBlue', {uvScale:1});       // 柱础
        mb.box(.52,.20,.52, PX, PH-.10, pz, 'stone', {uvScale:1});
        // 雀替 + 斜撑
        mb.beam(PX,PH-.62,pz, PX, PH-.12,pz-s*.55, .12,.12,'carve');
        mb.beam(PX,PH-.62,pz, PX+.42,PH-.20,pz, .10,.10,'beam');
      });
      mb.box(.44,.36,6.4,PX,PH-.30,0,'beam',{uvScale:1.1});               // 额枋
      mb.box(.30,.26,6.9,PX,PH+.02,0,'beam',{uvScale:1.1});
      // 城楼屋面：小青瓦双坡 + 戗脊翼角 + 宝顶
      (function(){
        var rw=7.6, rd=2.1, ry=PH+.30, rh=.72;
        mb.box(rw,.10,rd,PX,ry,0,'timber',{uvScale:1.2});
        for(var s2=-1;s2<=1;s2+=2){
          mb.box(rw,.08,rd/2+.45,PX,ry+rh*.48,s2*(rd/4+.10),'tileDeep',
                 {rotX:-s2*.52,uvScale:1.2});
          for(var q=0;q<10;q++){
            var qx=-rw/2+(q+.5)*(rw/10);
            mb.box(rw/10-.03,.045,rd/2+.42,qx,ry+rh*.50,s2*(rd/4+.10),'tileDeep',
                   {rotX:-s2*.52,uvScale:1});
          }
        }
        mb.box(rw+.2,.20,.32,PX,ry+rh+.08,0,'tileDeep',{uvScale:1});
        mb.box(rw+.1,.08,.42,PX,ry+rh+.22,0,'beam');
        mb.cyl(.11,.28,PX,ry+rh+.42,0,'gold',8);
        for(var sx=-1;sx<=1;sx+=2) for(var sz=-1;sz<=1;sz+=2){
          var ex=PX+sx*(rw/2), ez=sz*(rd/2+.22);
          mb.beam(ex,ry+rh,0, ex,ry,ez,.15,.14,'tileDeep');
          mb.beam(ex,ry,ez, ex+sx*.48,ry+.34,ez+sz*.22,.11,.11,'beam');
          mb.cyl(.065,.10,ex+sx*.52,ry+.46,ez+sz*.24,'tileDeep',8);
        }
      })();
      // 黑金匾额
      mb.box(2.30,.70,.12,PX,PH-.98,.22,0x1A120C,{uvScale:1});
      mb.box(2.44,.065,.15,PX,PH-.60,.23,'gold');
      mb.box(2.44,.065,.15,PX,PH-1.36,.23,'gold');
      for(var t=0;t<3;t++) mb.box(.16,.30,.025,PX+(t-1)*.58,PH-.98,.30,'gold');
      // 旌旗：两侧斜挑旗杆 + 三角旗
      [-1,1].forEach(function(s){
        var fz=s*2.15;
        mb.beam(PX,PH+.05,fz, PX+.30,PH+1.15,fz+s*.30,.055,.055,'timber');
        mb.box(.05,1.05,.62,PX+.30,PH+.62,fz+s*.30+s*.28,
               s>0?0xB23A2E:0x2F5A78,{uvScale:1});
        mb.box(.05,.10,.66,PX+.30,PH+1.16,fz+s*.30+s*.28,'gold');
      });
      /* 灯笼长廊：每盏灯笼由檐下短挑杆承托。
         不放贯通全街的长枋——它会从第三人称相机旁边掠过，在地面视角变成
         一根横穿整个画面的粗木条。 */
      for(var i=0;i<9;i++){
        var lx=-7.6+i*2.9;
        [-1,1].forEach(function(s){
          var lz=s*2.35;
          mb.box(.06,.06,.70,lx,3.34,lz-s*.35,'beam');       // 短挑杆
          mb.box(.04,.26,.04,lx,3.14,lz,'beam');
          mb.cyl(.16,.32,lx,2.92,lz,'lantern',10);
          mb.cyl(.075,.07,lx,3.11,lz,'gold',8);
          mb.box(.045,.12,.045,lx,2.70,lz,'gold');
        });
      }
      // 沿街青石灯座 / 拴马桩，补街景尺度感
      [[-5.5,2.6],[2.0,2.6],[11.5,-2.6],[14.5,2.6]].forEach(function(p){
        mb.box(.34,.72,.34,p[0],.36,p[1],'stoneBlue',{uvScale:1});
        mb.box(.44,.12,.44,p[0],.78,p[1],'stone',{uvScale:1});
        mb.cyl(.10,.18,p[0],.92,p[1],'gold',8);
      });
      /* v6.1 铺面外摆：挑棚、布卷、竹篓、木桶。全部压在铺面墙根
         （|z|>2.6），不进主街 4.6m 通行带，也不新增碰撞。 */
      (function(){
        var sx=8.6, sf=2.35;                                  // 织锦铺
        mb.box(5.4,.07,1.05,sx,2.62,sf-.42,'indigo',{rotX:-.16,uvScale:1.1});
        mb.box(5.5,.06,.10,sx,2.56,sf-.92,'beam',{uvScale:1.0});
        [-2.35,2.35].forEach(function(dx){
          mb.box(.09,2.55,.09,sx+dx,1.27,sf-.86,'beam');
        });
        [[-1.65,0x4E9ABE],[1.5,0xB23A2E]].forEach(function(b){
          mb.cyl(.20,.62,sx+b[0],.31,sf-1.12,b[1],12);
          mb.cyl(.215,.05,sx+b[0],.63,sf-1.12,'gold',12);
        });
        mb.cyl(.30,.42,sx+2.0,.21,sf-1.15,'wood',10);
        mb.box(2.4,.08,.62,-1.0,.82,4.35,'wood',{uvScale:1.1});     // 茶肆小摊板
        mb.box(.10,.80,.10,-2.05,.41,4.35,'beam');
        mb.box(.10,.80,.10,.05,.41,4.35,'beam');
        mb.cyl(.28,.52,-1.0,1.10,4.35,'wood',12);
        [[2.2,6.9],[3.7,6.9]].forEach(function(p){                // 非遗工坊布卷
          mb.cyl(.22,.48,p[0],.24,p[1],'indigo',12);
        });
        mb.cyl(.34,.40,3.0,.20,6.85,'wood',10);
      })();
    })();

    // ⑤ 河流碰撞：沿弯曲中心线分段 AABB，桥区留空，玩家不能走进河里
    if(RW.riverCenter){
      for(var z=-12; z<28; z+=2){
        var zc=z+1;
        if(zc>-2.9 && zc<2.9) continue;                    // 石桥通道
        addBoxCollider(RW.riverCenter(zc), zc, 6.5, 2.05, 0, 0, 10);
      }
    }
    // ⑥ 新建筑碰撞（门脸前的 NPC 站位仍留空）
    addBoxCollider(-9.0, -6.6, 5.0, 3.7, .02, 0, 10);      // 木匠工坊
    addBoxCollider( 8.6,  3.7, 5.5, 2.9, 0, 0, 10);        // 织锦铺
    addBoxCollider(-1.0,  6.0, 4.9, 2.9, 0, 0, 10);        // 茶肆
    addBoxCollider( 3.0,  8.6, 4.7, 2.9, 0, 0, 10);        // 非遗工坊
  })();

  /* 后坡挡墙 + 石阶 */
  (function(){
    var hh = SHELF_Y + .45;
    [[STAIRW+0.2, 46], [-46, -(STAIRW+0.2)]].forEach(function(sg){
      var len = sg[1] - sg[0], cx = (sg[0]+sg[1])/2;
      mb.box(len, hh, .66, cx, hh/2 - .12, SHELF_Z, 'stone', {uvScale:2.8});
      mb.box(len+.2, .15, .86, cx, hh - .05, SHELF_Z, 'stone', {uvScale:2.8});
    });
    RW.stairFlight(mb, STAIRW*2, 7, .272, .40, 0, 0, SHELF_Z + 1.7, 0);
    // 台缘矮墙
    [[27, 30.4], [-27, 30.4]].forEach(function(p){
      mb.box(34, .46, .32, p[0], .18, p[1], 'stone', {uvScale:3.0});
    });
  })();

  /* 晒布架（靛蓝布，不带纹样——纹样只在织境里出现） */
  (function(){
    for(var i2=0;i2<6;i2++) mb.box(.09, 2.9, .09, 10.6, .05 + 1.45, -9.4 + i2*1.9, 'wood');
    mb.box(.07, .07, 10.0, 10.6, .05 + 2.86, -4.7, 'wood');
    for(var k2=0;k2<5;k2++)
      mb.box(.035, 1.85, 1.70, 10.62, .05 + 1.9, -8.4 + k2*1.96, 'indigo');
  })();

  /* v6.3 独立染房：一栋单层作坊建筑取代 v6.2 的露天摆件。
     木板墙 + 花格窗 + 小青瓦双坡 + 黑金染坊匾，三口真陶大缸（Lathe 旋转体）
     置于全敞开前檐内；灶台煮靛、染案料罐、檐下湿布齐备。 */
  var dyeHouse = RW.dyeHouse(mb, {x:7.0, z:-6.2, w:4.2, d:5.2, y:.17});
  (function(){
    var hh = dyeHouse;
    // 黑金「染坊」门匾（独立 Mesh，贴程序化金字）
    var sign = new THREE.Mesh(
      new THREE.PlaneGeometry(1.55, .42),
      new THREE.MeshBasicMaterial({map: RW.signTexture('染 坊'), transparent:false})
    );
    sign.position.set(hh.x, hh.y+.08+3.02-.46, hh.z + hh.d/2 + .04);
    scene.add(sign);
  })();

  /* v6.6 新区域② 后坡夜花台：白果花「寅时开、卯时谢」的叙事闭环。
     后坡台地顶面 groundY≈1.9，三层青石台 + 六角亭 + 自发光白果花丛 + 长明灯。 */
  var nightTerrace = RW.nightFlowerTerrace(mb, {x:-5.5, z:-25.5, y:groundY(-5.5,-25.5)});
  (function(){
    // 夜花台长明灯：两盏暖光 PointLight，照亮花瓣与栏板
    [-1,1].forEach(function(sg){
      var pl = new THREE.PointLight(0xFFB15E, 2.6, 7.5, 2.0);
      pl.position.set(-5.5 + sg*3.5, nightTerrace.y + 1.36, -25.5 + 3.0);
      scene.add(pl);
    });
    // 亭顶冷月色补光，让白花在夜里泛蓝白
    var moon = new THREE.PointLight(0xBFD6E8, 1.6, 8, 2.2);
    moon.position.set(-5.5, nightTerrace.y + 3.2, -26.5);
    scene.add(moon);
    // 小石碑题字
    if(RW.signTexture){
      var st = new THREE.Mesh(new THREE.PlaneGeometry(.66,.9),
        new THREE.MeshBasicMaterial({map:RW.signTexture('夜花台'), transparent:false}));
      st.position.set(-5.5 - 2.9 + .09, nightTerrace.y + .78, -25.5 - 2.4);
      st.rotation.y = Math.PI/2;
      scene.add(st);
    }
  })();

  /* v6.6 新区域③ 对岸码头：白果花锦顺酉溪运出寨子的渡口。
     木栈桥甲板与 RW.dockWeight/walkHeight 同源，玩家能走上去不落水。 */
  var ferryDock = RW.ferryDock(mb, {x:27.0, z:.7});
  (function(){
    // 水上灯影：栈桥两端暖灯
    [.7-3.2+.9, .7+3.2-.9].forEach(function(lz){
      var pl = new THREE.PointLight(0xFFA23C, 2.4, 7, 2.0);
      pl.position.set(27.0 + (24.8-27.0) - .4, RW.dockTop() + 2.22, lz);
      scene.add(pl);
    });
    if(RW.signTexture){
      var ds = new THREE.Mesh(new THREE.PlaneGeometry(1.5,.42),
        new THREE.MeshBasicMaterial({map:RW.signTexture('酉溪渡'), transparent:false}));
      ds.position.set(27.0+3.6, 2.1, .7+2.35);
      scene.add(ds);
    }
  })();

  /* 石磨 · 柴堆 · 村口石 · 水缸 · 长凳 · 竹筐 */
  (function(){
    mb.cyl(.62, .18, -4.2, .12, 6.8, 'stone', 14);
    mb.cyl(.16, .5, -4.2, .42, 6.8, 'stone', 8);
    for(var y3=0;y3<3;y3++) for(var i3=0;i3<6;i3++){
      mb.box(.22,.22,2.1, 8.4 + (i3%2)*.24, .13 + y3*.23, 12.0 + i3*.24, 'wood', {rotX:Math.PI/2});
    }
    mb.box(1.0, 1.35, .82, -4.8, .62, 24.5, 'stone', {uvScale:1.5});
    mb.box(1.2, .12, .96, -4.8, 1.32, 24.5, 'stone', {uvScale:1.5});
    // 水缸
    mb.cyl(.44, .82, -6.2, .41, 3.2, 'stone', 12);
    mb.cyl(.36, .06, -6.2, .82, 3.2, 'dark', 12);
    // 长凳两条
    [[-2.0, 10.6, 0], [-2.0, 12.2, 0]].forEach(function(p){
      mb.box(2.2, .09, .42, p[0], .56, p[1], 'wood', {uvScale:1.2});
      mb.box(.12, .52, .36, p[0]-.85, .28, p[1], 'wood');
      mb.box(.12, .52, .36, p[0]+.85, .28, p[1], 'wood');
    });
    // 竹筐两只
    mb.cyl(.30, .48, 6.4, .28, 16.4, 'wood', 9);
    mb.cyl(.26, .44, 7.2, .26, 17.0, 'wood', 9);
  })();

  /* v3.4 生活细节：晒谷竹匾 / 辣椒串 / 玉米串 / 陶罐 / 石臼 / 竹篱笆。
     纯装饰无碰撞，靠房屋墙根与檐下布置，避开庭院主通道。 */
  (function(){
    // 晒谷竹匾（主房门前偏左，浅圆匾 + 谷粒色）
    mb.cyl(.78, .84, .10, 0xA9885A, -3.0, .22, -2.3, 16);
    mb.cyl(.70, .70, .02, 0xC2A25E, -3.0, .28, -2.3, 16);
    // 辣椒串：挂在晒布架柱上（红），玉米串（黄）
    for(var c=0;c<8;c++){
      mb.box(.10,.16,.10, 0xA83226, 10.55, 2.5-c*.16, -9.4+0.0);
      mb.box(.12,.20,.12, 0xC9A23E, 10.55, 2.4-c*.18, -7.5+0.0);
    }
    // 檐下陶罐三只（靠右房山墙）
    mb.cyl(.26,.34,.62, 0x7A5338, 14.9, .31, -7.9, 12);
    mb.cyl(.22,.30,.50, 0x6E4A32, 15.6, .25, -7.6, 12);
    mb.cyl(.28,.30,.44, 0x83603F, 15.2, .22, -6.9, 12);
    // 石臼（井台旁）
    mb.cyl(.40,.44,.46, 'stone', -5.6, .23, 12.2, 12);
    mb.cyl(.16,.20,.52, 'stone', -5.6, .62, 12.2, 10);
    // 竹篱笆：庭院左后角一段，围出菜园意象
    for(var f=0;f<10;f++){
      mb.cyl(.045,.045,1.1, 0x9A7B4E, -10.9, .55, -9.0+f*.55, 6);
    }
    mb.box(.05,.05,4.9, 0x8A6C42, -10.9, .78, -9.0+9*.55/2);
  })();

  scene.add(mb.build());

  /* ---- 四个可停下来的地方：白果树 / 井台 / 火塘 / 檐下织机 ---- */
  var gX = 1.2, gZ = 21.0, gY = groundY(gX, gZ) - .06;
  var ginkgo = ginkgoTree(6.3);
  ginkgo.position.set(gX, gY, gZ);
  ginkgo.rotation.y = .55;
  scene.add(ginkgo);
  villageFx.ginkgo = ginkgo;
  window.__ginkgoTree = ginkgo;   /* 调试引用：新银杏树实例 */

  var wX = -4.2, wZ = 13.0;
  scene.add(buildWell(wX, wZ, groundY(wX, wZ) + .02));

  var hX = 2.6, hZ = 0.2;
  var hearth = buildHearth(hX, hZ, groundY(hX, hZ) + .02);
  scene.add(hearth);
  villageFx.hearth = hearth;

  var sX = 7.4, sZ = 9.2;
  scene.add(buildShedLoom(sX, sZ, groundY(sX, sZ) + .02));

  // 草簇（P0：实例色差 + shader 风摆；位置仍按真实 groundY 贴地）
  var bladeG = RW.tuftGeo(.52, .34);
  var bladeM = RW.MATS.grassTuft;
  var gp = [];
  for(var gi=0; gi<13000; gi++){
    var x=(Math.random()-.5)*96, z=-30+Math.random()*64;
    if(x > -13 && x < 17 && z > -13.5 && z < 21.5) continue;      // 庭院石板
    if(x > HALL_X-9 && x < HALL_X+9 && z > HALL_Z-7 && z < HALL_Z+7) continue;
    if(RW.riverWeight && RW.riverWeight(x,z) > .30) continue;     // 河槽里不长草
    /* v6.6 新区域：木栈桥甲板 / 夜花台台面不长草（否则草从甲板里穿出） */
    if(RW.dockWeight && RW.dockWeight(x,z) > .10) continue;
    if(x > -10.5 && x < -.5 && z > -30 && z < -21) continue;      // 夜花台台基（v6.6 后移至 z=-25.5）
    gp.push([x,z]);
  }
  var inst = new THREE.InstancedMesh(bladeG, bladeM, gp.length);
  var dummy = new THREE.Object3D();
  var tint = new THREE.Color();
  for(var i=0;i<gp.length;i++){
    dummy.position.set(gp[i][0], groundY(gp[i][0],gp[i][1])-.02, gp[i][1]);
    dummy.scale.set(.7+Math.random()*.7,.55+Math.random()*.85,.7+Math.random()*.7);
    dummy.rotation.y=Math.random()*3.14;
    dummy.updateMatrix(); inst.setMatrixAt(i,dummy.matrix);
    var v=Math.random();
    tint.setHSL(.24+v*.035, .20+v*.16, .38+v*.16);
    inst.setColorAt(i,tint);
  }
  inst.instanceMatrix.needsUpdate = true;
  if(inst.instanceColor) inst.instanceColor.needsUpdate = true;
  scene.add(inst);

  // 树
  /* v6.6：原 [-6,-23] 那棵与夜花台台基重叠，移到 [-14,-25] 让出台面 */
  [[-24,10],[-20,-2],[19,-14],[28,11],[-29,16],[26,18],[-19,24],[21,24],[-24,-22],[8,-24],[-14,-25],[33,-13]].forEach(function(p,i){
    var t = RW.tree(1.2+(i%2)*0.3, i%2?0x445A2E:0x3C5229);
    t.position.set(p[0], groundY(p[0],p[1])-.2, p[1]);
    scene.add(t);
  });

  var w = RW.water(240, 60); w.position.set(0,-3.1,66); scene.add(w);
  /* v6.1 远山：三层低模山脊剪影取代孤立圆锥。底部压暗、顶部偏亮，
     越远越淡，和雾自然衔接；不接阴影，代价接近零。 */
  function ridge(wd, baseY, z, color, seed, height, opacity){
    var N=56, pos=[], col=[], idx=[];
    var c=new THREE.Color(color), op=opacity==null?1:opacity;
    for(var i=0;i<=N;i++){
      var t=i/N, x=-wd/2+wd*t;
      var h=height*(.55 + .25*Math.sin(t*Math.PI*2.1+seed)
                         + .14*Math.sin(t*Math.PI*5.3+seed*1.7)
                         + .06*Math.sin(t*Math.PI*11.0+seed*2.3));
      pos.push(x,baseY,z, x,baseY+h,z);
      col.push(c.r*.62,c.g*.64,c.b*.64, c.r,c.g,c.b);
      if(i<N){ var a=i*2; idx.push(a,a+1,a+2, a+1,a+3,a+2); }
    }
    var gg=new THREE.BufferGeometry();
    gg.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
    gg.setAttribute('color',new THREE.Float32BufferAttribute(col,3));
    gg.setIndex(idx);
    var mm=new THREE.MeshBasicMaterial({
      vertexColors:true, side:THREE.DoubleSide, fog:true,
      transparent:op<1, opacity:op, depthWrite:op>=1
    });
    var mesh=new THREE.Mesh(gg,mm); mesh.renderOrder=-2; return mesh;
  }
  scene.add(ridge(190,-2,-64,0x74857E,1.2,24,1));
  scene.add(ridge(230,-4,-88,0x87958E,2.7,32,.92));
  scene.add(ridge(280,-6,-112,0x9AA69F,4.1,40,.78));

  initWeather(scene);

  // 讲解员小周（站在展厅门外，撑伞）——整组做成可移动的节点，带路时连伞一起走
  var gx = HALL_X + 4.6, gz2 = HALL_Z + HALL_D/2 + 0.9;
  var gy = groundY(gx, gz2);
  GUIDE_HOME = {x:gx, z:gz2, yaw:-.6};   // 记住原位，供进馆后回位运动使用
  guideGrp = new THREE.Group();
  guideGrp.position.set(gx, gy, gz2);
  var gBody = figure({coat:0x2F3942, coat2:0x242F36, hat:false});
  gBody.rotation.y = -.6;
  gBody.userData.a1.rotation.x = -.9; gBody.userData.a2.rotation.x = -.9;
  guideGrp.add(gBody);
  // 伞：伞杆从右手（x≈.235,y≈.82）一直升到头顶上方，伞面微微前倾
  var um = new THREE.Mesh(new THREE.ConeGeometry(.78,.30,14,1),
    new THREE.MeshStandardMaterial({color:0x2A3136, roughness:.86, side:THREE.DoubleSide}));
  um.position.set(.235,1.98,0); um.rotation.z = -.13; um.rotation.x = -.05;
  um.castShadow = true; guideGrp.add(um);
  var us = new THREE.Mesh(new THREE.CylinderGeometry(.018,.018,1.16,6),
    new THREE.MeshStandardMaterial({color:0x1B2125, roughness:.85}));
  us.position.set(.235,1.40,0); us.rotation.z = -.13; guideGrp.add(us);
  var uh = new THREE.Mesh(new THREE.BoxGeometry(.055,.045,.055),
    new THREE.MeshStandardMaterial({color:0x1B2125, roughness:.8}));
  uh.position.set(.235,2.13,0); guideGrp.add(uh);
  guideGrp.userData.body = gBody;
  guideGrp.userData.umbrella = [um, us, uh];
  npcGrps.guide = {grp:guideGrp, low:gBody, hd:null, x:gx, z:gz2};
  scene.add(guideGrp);

  /* 外景四位：先用低模占位，HD 网格下载完成后原位换身，剧情锚点立刻可用 */
  NPC_DEFS.forEach(function(d){
    var y = groundY(d.x, d.z);
    var nopt = {x:d.x, y:y, z:d.z, face:d.face, cloth:0x37434C, hair:0x2A211A};
    /* v6.3 染匠专属形象：靛蓝围裙 + 蓝布头帕 + 深蓝交领；不再复用木匠高模。
       这是程序化重做的独立角色，永远保持这套低模外观。 */
    if(d.id === 'ranjiang'){
      nopt.cloth=0x2C4B63; nopt.cloth2=0x1E3448; nopt.hair=0x241B14;
      nopt.hat=true; nopt.belt=0x16283A; nopt.trim=0x7FA0B4; nopt.apron=0x1B4B72;
    }
    var grp = makeNPC(nopt);
    scene.add(grp);
    var low = grp.children[0];
    npcGrps[d.id] = {grp:grp, low:low, hd:null, x:d.x, z:d.z};
    addBoxCollider(d.x, d.z, .90, .90, 0, 0, 10);
  });

  // 交互锚点
  anchors = [
    {id:'hallDoor', x:HALL_X, y:2.6, z:HALL_Z+HALL_D/2+0.7, label:'进入展厅', kind:'door', icon:'▤', always:true},
    {id:'homeDoor', x:-0.5, y:groundY(-0.5,-2.1)+1.55, z:-2.1, label:'土家民居 · 推门进去', kind:'door', icon:'⌂', always:true},
    {id:'guide',   x:gx, y:gy+2.35, z:gz2, label:'讲解员 小周', kind:'npc', icon:'❝'},
    {id:'zhailao', x:NPC_DEFS[0].x, y:groundY(NPC_DEFS[0].x,NPC_DEFS[0].z)+2.45, z:NPC_DEFS[0].z, label:'寨老', kind:'npc', icon:'❝'},
    {id:'apo',     x:NPC_DEFS[1].x, y:groundY(NPC_DEFS[1].x,NPC_DEFS[1].z)+2.45, z:NPC_DEFS[1].z, label:'卖锦阿婆', kind:'npc', icon:'❝'},
    {id:'zhinv',   x:NPC_DEFS[2].x, y:groundY(NPC_DEFS[2].x,NPC_DEFS[2].z)+2.45, z:NPC_DEFS[2].z, label:'织锦女工', kind:'npc', icon:'❝'},
    {id:'mujiang', x:NPC_DEFS[3].x, y:groundY(NPC_DEFS[3].x,NPC_DEFS[3].z)+2.45, z:NPC_DEFS[3].z, label:'木匠', kind:'npc', icon:'❝'},
    {id:'ranjiang',x:NPC_DEFS[4].x, y:groundY(NPC_DEFS[4].x,NPC_DEFS[4].z)+2.45, z:NPC_DEFS[4].z, label:'染匠', kind:'npc', icon:'❝'},
    /* 打卡点：先看见、再走近、点开才知道这里发生过什么 */
    {id:'path',   x:-4.8, y:groundY(-4.8,24.5)+1.9, z:24.5, label:'村口石', kind:'look', icon:'◈', spot:true},
    {id:'ginkgo', x:1.2, y:groundY(1.2,21.6)+1.95, z:21.6, label:'白果树', kind:'spot', icon:'✿', always:true, spot:true},
    {id:'well',   x:-2.70, y:groundY(-2.70,14.20)+1.85, z:14.20, label:'井台', kind:'spot', icon:'◍', spot:true},
    {id:'hearth', x:3.75, y:groundY(3.75,1.55)+1.70, z:1.55, label:'火塘', kind:'spot', icon:'◬', spot:true},
    {id:'weaveShed', x:6.42, y:groundY(6.42,9.2)+1.55, z:9.2, label:'檐下织机', kind:'spot', icon:'✣', spot:true},
    {id:'dryRack', x:10.6, y:groundY(10.6,-6.4)+2.30, z:-6.4, label:'晒布架', kind:'spot', icon:'▥', spot:true},
    {id:'stairs', x:0, y:groundY(0,-13.9)+1.85, z:-13.9, label:'后坡石阶', kind:'spot', icon:'⋀', spot:true},
    {id:'dyeVat', x:7.0, y:groundY(7.0,-6.2)+1.6, z:-6.2, label:'染房 · 靛缸', kind:'spot', icon:'◉', spot:true},
    {id:'nightBloom', x:-5.5, y:groundY(-5.5,-22.5)+1.7, z:-22.5, label:'后坡 · 夜花台', kind:'spot', icon:'✿', spot:true},
    {id:'ferry', x:26.6, y:RW.dockTop()+1.7, z:1.0, label:'酉溪 · 对岸码头', kind:'spot', icon:'⚓', spot:true}
  ];
  /* v10.9：按用户要求全场只保留一位寨老——火塘屋里的高模本体。
     室外主房门口的占位与对话锚点一并移除；室内那位由 homeView.attachElder 注入，
     不会因此丢失。 */
  if(npcGrps.zhailao && npcGrps.zhailao.grp) npcGrps.zhailao.grp.visible = false;
  anchors = anchors.filter(function(a){ return a.id !== 'zhailao'; });
  /* v3.7：室内锚点不再并入村寨——进屋走转场，室内锚点由 homeView.anchors 在进入时切换 */

  /* 新地标挡住路的地方要给碰撞，否则人从井架和织机里穿过去 */
  addBoxCollider(gX, gZ, 1.35, 1.35, 0, 0, 10);
  addBoxCollider(wX, wZ, 2.05, 2.05, 0, 0, 10);
  addBoxCollider(hX, hZ, 2.10, 2.10, 0, 0, 10);
  addBoxCollider(7.56, sZ, 1.74, 1.42, 0, 0, 10);
  /* v6.3 独立染房：整栋三面墙挡住，前檐明间留入口可走近看缸，但大缸本身实体 */
  addBoxCollider(7.0, -8.05, 4.2, 1.35, 0, 0, 6);   // 后墙 + 灶台
  addBoxCollider(5.15, -6.2, .55, 4.4, 0, 0, 6);    // 左侧板墙
  addBoxCollider(8.85, -6.2, .55, 4.4, 0, 0, 6);    // 右侧板墙
  [[-1.18,.55],[.15,-.28],[1.25,.62]].forEach(function(v){ // 三口真大缸各自的实体
    addBoxCollider(7.0+v[0], -6.2+v[1], 1.02, 1.02, 0, 0, 4);
  });

  /* v3.7：主房恢复为实心建筑（不可直接走入）。进屋走黑屏转场进独立场景，
     故整栋实心碰撞，杜绝相机/人物钻进房内造成的穿模。 */
  addBoxCollider(-0.5, -6.0, 10.4, 6.6, -0.03, 0, 10);
  addBoxCollider(13.8,-5.6,9.0,6.0,0.12, 0, 9);
  addBoxCollider(13.4,8.2,9.2,6.0,-0.07, 0, 9);
  addBoxCollider(-12.0,-18.0,9.2,6.2,0.06, 0, 9);
  addBoxCollider(2.0,-19.0,10.0,6.4,-0.02, 0, 9);
  addBoxCollider(15.5,-17.5,8.6,6.0,0.10, 0, 9);
  // 后坡挡墙（石阶以外阻挡）
  addBoxCollider( 24.1, SHELF_Z, 24.2, .66, 0, 0, 2.4);
  addBoxCollider(-24.1, SHELF_Z, 24.2, .66, 0, 0, 2.4);
  // 台地外缘
  addBoxCollider( 27,30.4, 34, .4, 0, 0, 1);
  addBoxCollider(-27,30.4, 34, .4, 0, 0, 1);
  /* v6.6 新区域碰撞 */
  addBoxCollider(-5.5, -25.5, 1.0, 1.0, 0, 1.9, 5.8);   // 夜花台中心亭柱（台面可走，只挡亭心）
  addBoxCollider(30.6, .7, 1.0, 6.4, 0, 0, 4.5);        // 对岸货栈
  // 注：夜花台台面靠地形贴地(1.9)，木栈桥甲板靠 dockWeight 抬升，均不做整块碰撞以免挡路

  player.x = SPAWN.x; player.z = SPAWN.z; player.y = groundY(SPAWN.x,SPAWN.z);
  if(playerPivot) playerPivot.position.set(player.x, player.y, player.z);
  /* v4.0：站在村口石桥上，朝西沿青石板街望进古城 —— 开场就看见吊脚楼群、
     街口城楼与酉溪。yaw=π/2 时相机在玩家东侧(+x)，视线指向 -x。 */
  yaw = SPAWN.yaw; pitch = SPAWN.pitch; dist = SPAWN.dist;

  villageData.colliders = colliders.slice();
  villageData.anchors = anchors.slice();
  villageData.spawn = {x:SPAWN.x, z:SPAWN.z};
}

/* ---------- 展板贴图 ---------- */
function wrapCN(t, per){
  /* 展板断行：优先断在标点后，其次才按字数硬切；标点不许落行首，开引号不许留行尾。
     原来按 per 字硬切，会把「整理成文本」切成「整理成文 / 本」。 */
  var out = [], i = 0;
  var noHead = '，。、；：？！）」』”’…—';
  var openQ  = '「（“‘';
  // 短句（两行以内）：直接在句子中间断，别让「个人化」这种词被拆开
  if(t.length <= per * 2 && t.length > per){
    var mid = t.length / 2, best = -1, bd = 1e9, c;
    for(c = 1; c < t.length - 1; c++){
      if(noHead.indexOf(t.charAt(c)) >= 0){
        var d = Math.abs(c - mid);
        if(d < bd){ bd = d; best = c; }
      }
    }
    if(best > 0){
      var a = t.slice(0, best + 1), b = t.slice(best + 1);
      if(a.length >= t.length * .3 && b.length >= t.length * .3) return [a, b];
    }
  }
  while(t.length - i > per){
    var cut = 0, k;
    // 1) 往回找最近的一个标点，断在它后面（只在倒数 7 个字以内找，避免行太短）
    for(k = i + per - 1; k >= i + per - 7 && k > i; k--){
      if(noHead.indexOf(t.charAt(k)) >= 0){ cut = k + 1; break; }
    }
    // 2) 没有标点，就按字数切
    if(!cut) cut = i + per;
    // 3) 行首若还是标点，继续往后吞（最多多吞 3 个）
    while(cut < t.length && noHead.indexOf(t.charAt(cut)) >= 0 && cut - i < per + 3) cut++;
    // 4) 开引号别留在行尾
    while(cut - i > per - 3 && openQ.indexOf(t.charAt(cut - 1)) >= 0) cut--;
    if(cut <= i) cut = i + per;
    out.push(t.slice(i, cut));
    i = cut;
  }
  var last = t.slice(i);
  if(out.length && last.length <= 4) out[out.length - 1] += last;   // 末行只剩三四个字，并回上一行
  else if(last.length) out.push(last);
  return out;
}
function boardTex(title, lines, tag){
  // 以 640×384 为设计基准，整体放大到 1024×614（贴到 3m 展板上更清晰）
  var s = 2.4;
  var c = document.createElement('canvas'); c.width = 1536; c.height = 922;
  var x = c.getContext('2d');
  x.scale(s, s);
  x.fillStyle = '#D7D3C8'; x.fillRect(0,0,640,384);
  var grd = x.createLinearGradient(0,0,0,384);
  grd.addColorStop(0,'rgba(255,255,255,.28)');
  grd.addColorStop(1,'rgba(120,116,104,.16)');
  x.fillStyle = grd; x.fillRect(0,0,640,384);
  x.strokeStyle = 'rgba(28,30,28,.22)'; x.lineWidth = 3; x.strokeRect(20,20,600,344);
  x.fillStyle = '#1D201E';
  x.font = '600 40px "Songti SC","SimSun","Noto Serif SC",serif';
  x.fillText(title, 46, 92);
  x.fillStyle = 'rgba(28,30,28,.5)';
  x.fillRect(46, 112, 96, 2);
  /* 正文墨色压深一档：开了展陈灯以后纸面会整体提亮，原来的 #42463F 会被洗成浅灰 */
  x.fillStyle = '#23261F';
  x.font = '500 22px "PingFang SC","Microsoft YaHei",sans-serif';
  var y = 156;
  lines.forEach(function(l){ x.fillText(l, 46, y); y += 38; });
  if(tag){
    // 斜体小注（页脚）
    x.fillStyle = '#5E574A';
    x.font = 'italic 19px "Songti SC","SimSun",serif';
    x.fillText(tag, 46, 352);
  }
  var t = new THREE.CanvasTexture(c);
  t.anisotropy = 16;
  t.encoding = THREE.sRGBEncoding;
  return t;
}

/* ---------- 展厅内部 ---------- */
function buildHallInterior(){
  var s = new THREE.Scene();
  s.background = new THREE.Color(0x15181A);
  s.fog = null;
  hallScene = s;

  var W = 15, D = 11, H = 4.6;
  var mb = new RW.MB();

  // 地面（深灰水泥）
  mb.box(W, .2, D, 0, -.1, 0, 'hallConcrete', {uvScale:2.4});
  // 墙
  mb.box(W, H, .3, 0, H/2, -D/2, 'plaster', {uvScale:2.4});
  mb.box(.3, H, D, -W/2, H/2, 0, 'plaster', {uvScale:2.4});
  mb.box(.3, H, D,  W/2, H/2, 0, 'plaster', {uvScale:2.4});
  // 顶
  mb.box(W, .25, D, 0, H+.12, 0, 'dark', {uvScale:3.0});
  // 顶面灯槽
  for(var i=-2;i<=2;i++) mb.box(.18, .12, D-2, i*2.6, H-.02, 0, 'lampLine');

  // 中央展柜：底座 + 玻璃罩
  var cx = 0, cz = 1.0, cw = 3.4, cd = 1.6, ch = 1.05;
  mb.box(cw, .55, cd, cx, .275, cz, 'plinth', {uvScale:1.2});
  mb.box(cw+.16, .1, cd+.16, cx, .60, cz, 'metal', {uvScale:1.0});
  // 玻璃罩框
  [[-cw/2, -cd/2],[cw/2,-cd/2],[-cw/2,cd/2],[cw/2,cd/2]].forEach(function(p){
    mb.box(.052, ch, .052, cx+p[0], .62+ch/2, cz+p[1], 'metal');
  });
  mb.box(cw, .052, .052, cx, .62+ch, cz-cd/2, 'metal');
  mb.box(cw, .052, .052, cx, .62+ch, cz+cd/2, 'metal');
  mb.box(.052, .052, cd, cx-cw/2, .62+ch, cz, 'metal');
  mb.box(.052, .052, cd, cx+cw/2, .62+ch, cz, 'metal');
  // 玻璃面
  mb.box(cw-.1, ch-.1, .04, cx, .62+ch/2, cz+cd/2, 'glassCase');
  mb.box(cw-.1, ch-.1, .04, cx, .62+ch/2, cz-cd/2, 'glassCase');
  mb.box(.04, ch-.1, cd-.1, cx-cw/2, .62+ch/2, cz, 'glassCase');
  mb.box(.04, ch-.1, cd-.1, cx+cw/2, .62+ch/2, cz, 'glassCase');
  // 柜内织锦：白果花（银杏）纹——菱形四方连续、放射叶脉、档头栏干，几何化西兰卡普
  (function(){
    var bt = RW.TEX().baiguo_brocade || RW.TEX().brocade_back_flat;
    var g = new THREE.PlaneGeometry(2.86, 1.12, 28, 10);
    var pa = g.attributes.position;
    for(var i=0;i<pa.count;i++){
      var px = pa.getX(i), py = pa.getY(i);
      // 平铺不等于绷平：沿布边有一点起伏，射灯下才不是一张纸
      pa.setZ(i, Math.sin(px*6.6)*.0045 + Math.sin(py*4.4 + px*2.3)*.0052);
    }
    g.computeVertexNormals();
    // uv 只取主纹区（去掉两端档头照片边），让银杏纹在展柜可视面里占满
    if(bt){
      var uv = g.attributes.uv;
      for(var j=0;j<uv.count;j++){
        var u = uv.getX(j), v = uv.getY(j);
        uv.setXY(j, .14 + u*.72, .13 + v*.74);
      }
      uv.needsUpdate = true;
    }
    var mm = new THREE.MeshStandardMaterial({
      color:0xFFFFFF, map: bt||null, roughness:.86, metalness:0,
      bumpMap: bt||null, bumpScale:.014, side:THREE.DoubleSide
    });
    var cloth = new THREE.Mesh(g, mm);
    cloth.rotation.x = -Math.PI/2;
    cloth.position.set(cx, .716, cz);
    cloth.receiveShadow = true;
    s.add(cloth);
    // 布边压条：让布看起来是摊在台面上的，不是贴在台面上
    var edge = new THREE.MeshStandardMaterial({color:0x6E6355, roughness:.95});
    [[]] .length;
    var e1 = new THREE.Mesh(new THREE.BoxGeometry(2.88,.008,.012), edge);
    e1.position.set(cx, .713, cz-.565); s.add(e1);
    var e2 = e1.clone(); e2.position.z = cz+.565; s.add(e2);
  })();

  // 展签（立牌）
  mb.box(.9, .04, .5, 1.6, .78, 2.4, 'metal');
  mb.box(.86, .5, .03, 1.6, 1.05, 2.4, 'label');
  mb.box(.05, .28, .05, 1.6, .64, 2.4, 'metal');

  // 墙面展板（3 块：背板 + 图文面）
  var boards = [
    {x:-4.6, t:'一 · 命名', l:wrapCN('1950 年代，民族识别工作队进入武陵山。「土家」被写进档案，织锦被命名为「西兰卡普」；传说被整理成一份文本。', 17), g:'西兰卡普的本义，是「花铺盖」——不是一个姑娘的名字。'},
    {x:0,    t:'二 · 工序', l:wrapCN('通经断纬，反面挑花。十二道工序，一天只织八到十厘米。断纬处留一线，接不回去。', 17), g:'传说把技术写成天赋，把劳动写成殉道。'},
    {x:4.6,  t:'三 · 传承人', l:wrapCN('技艺被制度保护时，集体技艺容易被个人化为少数署名者。', 17), g:'展签上有名字的人很少。织的人很多。'}
  ];
  boards.forEach(function(b){
    mb.box(3.2, 1.9, .08, b.x, 2.3, -D/2+.2, 'planeBoard');
    var m = new THREE.Mesh(new THREE.PlaneGeometry(3.0, 1.78),
      new THREE.MeshStandardMaterial({map:boardTex(b.t, b.l, b.g), color:0xE8E4DA, roughness:.94}));
    m.position.set(b.x, 2.3, -D/2+.30);
    s.add(m);
  });

  s.add(mb.build());
  // 展馆模型细节增强：只叠加几何（线脚/灯筒/画框/底座），不改布局碰撞交互
  if(window.HALL_DETAIL) HALL_DETAIL.enhance(s, {W:W, D:D, H:H, cx:cx, cz:cz, cw:cw, cd:cd, ch:ch});
  hallLight.stripMat = RW.MATS.lampLine;
  applyHallLight();

  // 展陈灯开关：门边左墙一块小面板，按钮亮着就说明灯是开的
  hallLight.switchMat = new THREE.MeshStandardMaterial({color:0x3A3B33, roughness:.85});
  hallLight.buttonMat = new THREE.MeshStandardMaterial({
    color:0x2A2B26, roughness:.55, emissive:0xFFC97A, emissiveIntensity:.25
  });
  (function(){
    var g = new THREE.Group();
    var plate = new THREE.Mesh(new THREE.BoxGeometry(.26,.34,.035), hallLight.switchMat);
    g.add(plate);
    var btn = new THREE.Mesh(new THREE.BoxGeometry(.13,.13,.02), hallLight.buttonMat);
    btn.position.set(0,.02,.028);
    g.add(btn);
    g.position.set(1.62, 1.28, D/2-.17);
    g.rotation.y = Math.PI;          // 面朝馆内
    s.add(g);
  })();

  // 老织机：腰式斜织机（按实物重建）。v3.3：按要求移除坐机织娘，只留织机展品。
  var rig = new THREE.Group();
  rig.add(buildLoom());
  rig.position.set(LOOM.x, 0, LOOM.z);
  rig.rotation.y = LOOM.rotY;
  s.add(rig);
  hallRig = rig; LOOM.rig = rig;

  // 灯光：闭馆时只留一圈轮廓，按下门边的展陈灯开关，展板和柜子才被真正照亮
  // 博物馆照明：环境光压得很低，靠重点射灯把展品从暗部里"拎"出来
  var amb = new THREE.AmbientLight(0xAFB4B0, .16); s.add(amb);
  var hemi = new THREE.HemisphereLight(0xBCC9D4, 0x22241F, .10); s.add(hemi);
  hallLight.items.push({l:amb,  o:.16, n:.22});
  hallLight.items.push({l:hemi, o:.10, n:.16});

  function lit(light, offV, onV){
    light.intensity = offV;
    s.add(light);
    hallLight.items.push({l:light, o:offV, n:onV});
    return light;
  }
  function litSpot(x,y,z, tx,ty,tz, color, offV, onV, ang, pen){
    var sp = new THREE.SpotLight(color, offV, 11, ang, pen, 1.7);
    sp.position.set(x,y,z);
    sp.target.position.set(tx,ty,tz);
    s.add(sp.target);
    return lit(sp, offV, onV);
  }
  // 顶棚射灯：博物馆用窄角重点光打展品，地面只留很弱的一层漫反射
  [[-4.2,3.9,3.0],[0,3.9,3.2],[4.2,3.9,3.0]].forEach(function(p){
    litSpot(p[0],p[1],p[2], p[0]*.72,.2,.9, 0xFFF3DF, 0, 1.35, .48, .55);
  });
  // 织物柜专用窄角射灯：两盏从斜上方压向织锦，显出经纬起伏和银杏纹样
  litSpot(-.95, 2.55, 2.75, -.55, .73, 1.0, 0xFFF6E6, 0, 2.9, .42, .52);
  litSpot( .95, 2.55, 2.75,  .55, .73, 1.0, 0xFFF1DC, 0, 2.4, .42, .52);
  // 展板洗墙光：从天花板斜打，纸面均匀亮但不洗白
  [-4.6, 0, 4.6].forEach(function(bx){
    litSpot(bx, 3.60, -2.40, bx, 2.25, -5.24, 0xFFEFD9, 0, 2.35, .95, 1.0);
  });
  // 展签立牌一道窄光
  litSpot(2.55, 3.25, 3.55, 1.62, 1.10, 2.40, 0xFFF0DC, 0, 1.9, .40, .88);
  // 柜内补光：冷白弱光把织物从暗柜里托起，不抢重点射灯的暖调
  var pl = new THREE.PointLight(0xE8F0F6, .03, 2.6, 2);
  pl.position.set(0, 1.42, 1.0);
  lit(pl, .03, .62);
  // 织机重点光：左墙角落原本只有环境光，整台机子沉在黑里
  litSpot(-5.35, 4.05, 2.30, -6.30, .60, 2.30, 0xF4EFE2, .35, 5.4, .50, .62);
  var fill = new THREE.PointLight(0xEDE8DA, .10, 4.2, 2);
  fill.position.set(-5.2, 1.9, 3.0);
  lit(fill, .10, 1.5);

  // 展签立牌：正面印展签原文（这块板是整局的靶心，不能留白）
  (function(){
    var cv = document.createElement('canvas'); cv.width = 512; cv.height = 300;
    var g = cv.getContext('2d');
    g.fillStyle = '#E7E2D6'; g.fillRect(0,0,512,300);
    var gr = g.createLinearGradient(0,0,0,300);
    gr.addColorStop(0,'rgba(255,255,255,.30)'); gr.addColorStop(1,'rgba(120,114,100,.14)');
    g.fillStyle = gr; g.fillRect(0,0,512,300);
    g.strokeStyle = 'rgba(34,36,32,.18)'; g.lineWidth = 2; g.strokeRect(16,16,480,268);
    g.fillStyle = 'rgba(34,36,32,.52)';
    g.font = '600 17px "Songti SC","SimSun",serif';
    g.fillText('展 签', 44, 62);
    g.fillRect(44, 74, 52, 2);
    g.fillStyle = '#23251F';
    g.font = '600 34px "Songti SC","SimSun",serif';
    g.fillText('西兰', 44, 126);
    g.font = '23px "Songti SC","SimSun",serif';
    g.fillStyle = '#33362F';
    g.fillText('土家织锦的化身', 44, 172);
    g.fillText('为美献身的姑娘', 44, 208);
    g.fillStyle = 'rgba(60,58,50,.55)';
    g.font = '16px "PingFang SC","Microsoft YaHei",sans-serif';
    g.fillText('生卒年不详　作品不详', 44, 254);
    var tx = new THREE.CanvasTexture(cv);
    tx.anisotropy = 8; tx.encoding = THREE.sRGBEncoding;
    var mt = new THREE.MeshStandardMaterial({map:tx, roughness:.94, metalness:0});
    [[2.425,0],[2.375,Math.PI]].forEach(function(e){
      var pl2 = new THREE.Mesh(new THREE.PlaneGeometry(.82,.48), mt);
      pl2.position.set(1.6, 1.05, e[0]);
      pl2.rotation.y = e[1];
      s.add(pl2);
    });
  })();

  // 展厅里另一位老人（站在展柜另一侧，低头看柜里的布）
  s.add(makeNPC({x:2.6, y:0, z:-1.4, cloth:0x2A3138, hair:0x9AA0A2, face:Math.PI*1.15, arm:-.25}));

  hallCam = new THREE.PerspectiveCamera(58, 1, .05, 80);

  // 展厅内行走
  state.where = 'hall';
  player.x = 0; player.z = 4.2; player.y = 0;
  colliders = [
    {x0:-cw/2-.2, z0:cz-cd/2-.2, x1:cw/2+.2, z1:cz+cd/2+.2, y0:0, y1:2},
    {x0:-W/2, z0:-D/2, x1:W/2, z1:-D/2+.3, y0:0, y1:H},
    {x0:-W/2, z0:-D/2, x1:-W/2+.3, z1:D/2, y0:0, y1:H},
    {x0:W/2-.3, z0:-D/2, x1:W/2, z1:D/2, y0:0, y1:H},
    {x0:-W/2, z0:D/2-.3, x1:-1.15, z1:D/2, y0:0, y1:H},
    {x0:1.15, z0:D/2-.3, x1:W/2, z1:D/2, y0:0, y1:H},
    {x0:-7.25, z0:1.45, x1:-5.25, z1:3.20, y0:0, y1:1.35}
  ];
  anchors = [
    {id:'case', x:0, y:1.5, z:1.9, label:'展柜 · 白果花锦', kind:'touch', icon:'◈'},
    {id:'label', x:1.6, y:1.3, z:2.4, label:'展签', kind:'read', icon:'▤'},
    {id:'board1', x:-4.6, y:3.36, z:-4.15, label:'展板一 · 命名', kind:'read', icon:'▤'},
    {id:'board2', x:0, y:3.36, z:-4.15, label:'展板二 · 工序', kind:'read', icon:'▤'},
    {id:'board3', x:4.6, y:3.36, z:-4.15, label:'展板三 · 传承人', kind:'read', icon:'▤'},
    {id:'loom', x:-5.52, y:0.40, z:2.96, label:'老织机', kind:'loom', icon:'✣'},
    {id:'exit', x:0, y:1.8, z:5.1, label:'出馆', kind:'door', icon:'▷'},
    {id:'light', x:1.62, y:1.26, z:5.16, label:'展陈灯', kind:'switch', icon:'✦'}
  ];
  hallData.colliders = colliders.slice();
  hallData.anchors = anchors.slice();
  hallData.spawn = {x:0, z:4.65};
}

/* ---------- 材质补充 ---------- */
function extraMats(){
  RW.MATS.glassHall = new THREE.MeshStandardMaterial({
    color:0xB7C8CF, transparent:true, opacity:.085, roughness:.05,
    metalness:.10, side:THREE.DoubleSide, depthWrite:false
  });
  RW.MATS.glassCase = new THREE.MeshStandardMaterial({
    color:0xDCE7EC, transparent:true, opacity:.10, roughness:.30,
    metalness:.06, side:THREE.DoubleSide, depthWrite:false
  });
  RW.MATS.metal = new THREE.MeshStandardMaterial({color:0x596066, roughness:.38, metalness:.20});
  RW.MATS.lampLine = new THREE.MeshStandardMaterial({color:0xF2F6F8, emissive:0xE8F0F4, emissiveIntensity:1.1, roughness:.6});
  RW.MATS.dark = new THREE.MeshStandardMaterial({color:0x1E2124, roughness:.9});
  /* 展柜基座：原来用 dark，柜面挡住射灯后整块塌成黑洞。换成和墙面同族的浅石色，才像台座而不是缺口 */
  RW.MATS.plinth = new THREE.MeshStandardMaterial({
    color:0x8B867C, roughness:.93, metalness:0,
    map: RW.TEX() ? RW.TEX().plaster : null,
    bumpMap: RW.TEX() ? RW.TEX().plaster : null, bumpScale:.005
  });
  RW.MATS.label = new THREE.MeshStandardMaterial({color:0xE9E5DA, roughness:.95});
  RW.MATS.planeBoard = new THREE.MeshStandardMaterial({color:0xDCD8CE, roughness:.95});
  RW.MATS.indigo = new THREE.MeshStandardMaterial({color:0x25384A, roughness:.94, side:THREE.DoubleSide});
  RW.MATS.wetStone = new THREE.MeshStandardMaterial({color:0x6E7476, roughness:.55, metalness:.05});
  if(RW.MATS.pave){ RW.MATS.pave.roughness = .80; RW.MATS.pave.metalness = .04; }
  RW.MATS.hallConcrete = new THREE.MeshStandardMaterial({
    color:0x9C9E97, roughness:.96, metalness:0,
    map: RW.TEX() ? RW.TEX().plaster : null,
    bumpMap: RW.TEX() ? RW.TEX().plaster : null, bumpScale:.008
  });
  RW.MATS.steel = new THREE.MeshStandardMaterial({color:0x33383B, roughness:.42, metalness:.72});
}

/* ---------- 天气：雾漂移 / 细雨 / 云影 ---------- */
var WX = {
  mode:'drizzle', rain:null, rainPos:null, rainSp:null, sunBase:1.48,
  fogBase:0.0125, t:0, cloud:0
};
function initWeather(sc){
  /* v10.5：更细密的酉阳细雨——数量增加、雨丝更细、层次更自然 */
  var N = 3400;
  var pos = new Float32Array(N*3), sp = new Float32Array(N);
  for(var i=0;i<N;i++){
    pos[i*3]   = (Math.random()-.5)*44;
    pos[i*3+1] = Math.random()*20;
    pos[i*3+2] = (Math.random()-.5)*44;
    sp[i] = 9 + Math.random()*8;
  }
  var g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos,3));
  var m = new THREE.PointsMaterial({
    color:0xE2ECF2, size:.030, transparent:true, opacity:.42,
    depthWrite:false, sizeAttenuation:true
  });
  var p = new THREE.Points(g,m);
  p.frustumCulled = false;
  sc.add(p);
  WX.rain = p; WX.rainPos = pos; WX.rainSp = sp;
  WX.sunBase = sun ? sun.intensity : 1.48;
  WX.fogBase = sc.fog ? sc.fog.density : .0125;
}
function setWeather(mode){
  WX.mode = mode;
  if(WX.rain) WX.rain.visible = (mode==='drizzle');
  if(mode==='drizzle'){ WX.fogBase = .0125; }
  else if(mode==='fog'){ WX.fogBase = .026; }
  else if(mode==='clear'){
    /* v10.5：雨过天晴——雾散、天蓝、暖阳回归 */
    WX.fogBase = .006;
    if(scene && scene.fog && scene.fog.color) scene.fog.color.setHex(0xCFD8D8);
    if(sun){ sun.color.setHex(0xFFEBC8); WX.sunBase = 1.95; }
    if(WX.skyMesh && WX.skyMesh.material && WX.skyMesh.material.uniforms){
      var u = WX.skyMesh.material.uniforms;
      if(u.top) u.top.value.setHex(0x4E7BA8);
      if(u.mid) u.mid.value.setHex(0x9CC0D2);
      if(u.bot) u.bot.value.setHex(0xDCE6DC);
      if(u.sunColor) u.sunColor.value.setHex(0xFFE9BC);
    }
  }
  else { WX.fogBase = .010; }   // overcast
}
function tickWeather(dt){
  WX.t += dt;
  if(!scene || !sun) return;
  // 云影：缓慢起伏的光照
  var n = Math.sin(WX.t*0.11) * .5 + Math.sin(WX.t*0.037+1.7) * .5;
  WX.cloud = WX.cloud + (n - WX.cloud) * Math.min(1, dt*0.35);
  sun.intensity = WX.sunBase * (0.80 + 0.20*(1 - WX.cloud*0.5));
  if(scene.fog) scene.fog.density = WX.fogBase * (1 + .16*Math.sin(WX.t*0.06));
  if(WX.rain && WX.rain.visible){
    var pos = WX.rainPos, sp = WX.rainSp, N = sp.length;
    for(var i=0;i<N;i++){
      pos[i*3+1] -= sp[i]*dt;
      pos[i*3]   += dt*1.15;          // 风偏
      if(pos[i*3+1] < 0){ pos[i*3+1] += 20; }
      if(pos[i*3] > 22) pos[i*3] -= 44;
    }
    WX.rain.geometry.attributes.position.needsUpdate = true;
    WX.rain.position.set(player.x, player.y, player.z);
  }
}

/* ---------- 人形（玩家与 NPC 共用） ---------- */
/* 在原有方块骨架上补五官、交领、腰带、袖口、绑腿：
   不换骨架、不动关节枢轴，动画逻辑保持兼容。
   opt: {coat,coat2,skin,hair,belt,trim,hat,bun,skirt,apron} */
function figure(opt){
  opt = opt || {};
  var body = new THREE.Group();
  var coat  = new THREE.MeshStandardMaterial({color:opt.coat||0x2B333B, roughness:.88});
  var coat2 = new THREE.MeshStandardMaterial({color:opt.coat2||0x212930, roughness:.90});
  var skin  = new THREE.MeshStandardMaterial({color:opt.skin||0xBE9270, roughness:.82});
  var hair  = new THREE.MeshStandardMaterial({color:opt.hair||0x211A15, roughness:.95});
  var boot  = new THREE.MeshStandardMaterial({color:0x1A1D20, roughness:.90});
  var eye   = new THREE.MeshStandardMaterial({color:0x111214, roughness:.72});
  var brow  = hair;
  var lip   = new THREE.MeshStandardMaterial({color:0x8C5A50, roughness:.88});
  var beltM = new THREE.MeshStandardMaterial({color:opt.belt||0x161A1E, roughness:.84});
  var trimM = new THREE.MeshStandardMaterial({color:opt.trim||0xB08A4E, roughness:.78, metalness:.06});
  function bx(p,w,h,d,mat,x,y,z,rz,ry){
    var m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat);
    m.position.set(x,y,z); if(rz) m.rotation.z=rz; if(ry) m.rotation.y=ry;
    m.castShadow=true; m.receiveShadow=true; p.add(m); return m;
  }
  // 躯干
  bx(body,.34,.42,.21, coat,  0,1.19,0);
  bx(body,.37,.09,.23, coat2, 0,1.42,0);
  bx(body,.35,.16,.23, coat2, 0,.95,0);
  /* 土家交领：右衽斜襟 + 领缘。斜襟在胸前交叉，读得出"大襟衣"而不是制服 */
  bx(body,.026,.30,.014, trimM, -.045,1.295,.111,-.52);
  bx(body,.026,.30,.014, trimM,  .045,1.295,.111, .52);
  bx(body,.028,.028,.016, coat2, 0,1.405,.116);
  /* 腰带 + 扣 */
  bx(body,.355,.058,.226, beltM, 0,.985,0);
  bx(body,.045,.042,.014, trimM, .02,.985,.118);
  /* 围腰（梨形下摆，正面一片） */
  if(opt.apron){
    bx(body,.215,.30,.016, opt.apron===true?trimM:new THREE.MeshStandardMaterial({color:opt.apron,roughness:.9}), 0,.80,.122);
    bx(body,.25,.026,.020, trimM, 0,.652,.124);
  }
  /* 八幅罗裙（下摆外张） */
  if(opt.skirt){
    bx(body,.40,.34,.26, new THREE.MeshStandardMaterial({color:opt.skirt,roughness:.92}), 0,.74,0);
    bx(body,.42,.022,.28, trimM, 0,.575,0);
  }
  // 头颈
  bx(body,.10,.07,.10, skin, 0,1.48,0);
  bx(body,.195,.215,.205, skin, 0,1.585,0);
  bx(body,.21,.055,.22, hair, 0,1.688,0);
  bx(body,.10,.03,.11, hair, 0,1.50,-.06);
  /* 五官：面朝 +z。眼/眉/鼻/口都贴在前表面 */
  bx(body,.022,.014,.008, eye,  -.050,1.604,.106);
  bx(body,.022,.014,.008, eye,   .050,1.604,.106);
  bx(body,.026,.006,.006, brow, -.050,1.628,.106, .06);
  bx(body,.026,.006,.006, brow,  .050,1.628,.106,-.06);
  bx(body,.012,.024,.018, skin, 0,1.572,.112);
  bx(body,.030,.006,.006, lip,  0,1.532,.106);
  /* 鬓发 / 发髻：未婚女子长辫用 opt.bun=false + 头帕，男子青布帕用 hat */
  bx(body,.026,.15,.055, hair, -.098,1.565,.052);
  bx(body,.026,.15,.055, hair,  .098,1.565,.052);
  bx(body,.175,.09,.085, hair, 0,1.585,-.105);
  if(opt.bun){ bx(body,.10,.085,.095, hair, 0,1.755,-.055); }
  if(opt.hat){
    bx(body,.31,.018,.31, coat2, 0,1.712,0);
    bx(body,.185,.055,.185, coat2, 0,1.745,0);
    bx(body,.31,.020,.31, beltM, 0,1.724,0);   // 帕带压边
  }
  // 腿（髋部枢轴）
  function leg(sx){
    var g = new THREE.Group(); g.position.set(sx,.90,0); body.add(g);
    bx(g,.128,.40,.135, coat2, 0,-.20,0);
    bx(g,.116,.37,.125, coat2, 0,-.565,0);
    bx(g,.122,.075,.132, beltM, 0,-.655,0);     // 绑腿
    bx(g,.132,.068,.215, boot, 0,-.765,.03);
    return g;
  }
  var l1 = leg(-.085), l2 = leg(.085);
  // 臂（肩部枢轴）
  function arm(sx){
    var g = new THREE.Group(); g.position.set(sx,1.40,0); body.add(g);
    bx(g,.095,.30,.105, coat, 0,-.15,0);
    bx(g,.086,.27,.096, coat2, 0,-.42,0);
    bx(g,.092,.038,.102, trimM, 0,-.535,0);     // 袖口花边
    bx(g,.075,.09,.085, skin, 0,-.575,0);
    return g;
  }
  var a1 = arm(-.235), a2 = arm(.235);
  body.userData = {l1:l1, l2:l2, a1:a1, a2:a2};
  return body;
}

/* ---------- 玩家 ---------- */
function makePlayer(){
  playerPivot = new THREE.Group();
  var body;
  if(window.HD && HD.has('youke')){
    body = HD.instance('youke', {gait:true});       // 50 万面真人网格，脚底贴地，正面 +Z
    if(body) playerPivot.userData.hd = true;
    else body = figure({coat:0x2C3540, coat2:0x232B33, hat:true});
  } else {
    body = figure({coat:0x2C3540, coat2:0x232B33, hat:true});
  }
  playerPivot.add(body);
  playerPivot.userData.body = body;
  return playerPivot;
}

/* v10.2：主角高模 16MB，手机/微信里可能晚到甚至卡住。
   低模先站住，GLB 到了再原地换身；不阻塞开场，也不影响行走/镜头。 */
function upgradePlayer(){
  var pivot = playerPivot;
  if(!pivot || pivot.userData.hd) return false;
  if(!window.HD || !HD.has('youke')) return false;
  var hd = HD.instance('youke', {gait:true});
  if(!hd) return false;
  var low = pivot.userData.body;
  if(low) { hd.rotation.y = low.rotation.y || 0; pivot.remove(low); }
  pivot.add(hd);
  pivot.userData.body = hd;
  pivot.userData.hd = true;
  return true;
}

/* ---------- NPC ---------- */
function makeNPC(opt){
  opt = opt || {};
  var g = new THREE.Group();
  var body = figure({
    coat: opt.cloth||0x394A54,
    coat2: opt.cloth2||0x2C3A43,
    hair: opt.hair||0x2A211A,
    belt: opt.belt,
    trim: opt.trim,
    apron: opt.apron,
    hat: !!opt.hat
  });
  if(opt.arm) { body.userData.a1.rotation.x = opt.arm; body.userData.a2.rotation.x = opt.arm; }
  g.add(body);
  g.rotation.y = opt.face||0;
  g.position.set(opt.x||0, opt.y||0, opt.z||0);
  return g;
}

/* 低模代理 -> 真人网格：模型放大后伞、标签高度一起按缩放比校正 */
function upgradeNPC(id){
  var n = npcGrps[id];
  /* v6.4：染匠已有专属高模 ranjiang.glb（图生3D），走正常换身流程。 */
  /* 小周角色名≠资产名 */
  var hdId = (id === 'guide') ? 'xiaozhou' : id;
  if(!n || n.hd || !window.HD || !HD.has(hdId)) return false;
  var hd = HD.instance(hdId, {gait:true});
  if(!hd) return false;
  hd.rotation.y = (id==='guide') ? -.6 : (hd.rotation.y||0);
  if(n.low) n.low.visible = false;
  n.grp.add(hd);
  n.hd = hd;
  if(id==='guide'){
    n.grp.userData.body = hd;
    var k = (HD.height() || 2.2) / 1.78;
    (n.grp.userData.umbrella || []).forEach(function(o){
      o.position.x *= k; o.position.y *= k;
      if(o.geometry && o.geometry.type === 'CylinderGeometry') o.scale.y = k;
      else o.scale.setScalar(k);
    });
  }
  return true;
}

/* ===========================================================
   腰式斜织机 + 坐机织娘
   参照实物：恩施土司城「土家西兰卡普织布机」(CC BY-SA 4.0)
             湖北恩施织娘织造实拍 (CC BY-SA 4.0)
   结构：后高前低的两侧斜梁 / 卷经轴 + 卷布轴 / 筘（梳齿）/
        两根综杆用布带吊在顶梁上 / 分经竹 / 打纬刀 / 踏板 / 腰带
   =========================================================== */

function loomMats(){
  var M = RW.MATS, T = RW.TEX();
  if(M.loomWood) return;
  // 老木：偏黄褐，木纹用场景已有的 wood 贴图，减弱凹凸（小构件上会噪）
  // 注意：场景的 wood.jpg 本身就是深褐（均色 54,40,32），
  // 拿它当颜色贴图会把整个织机压成黑块；这里只借它的木纹做凹凸。
  M.loomWood  = new THREE.MeshStandardMaterial({
    color:0xB08A5C, roughness:.82, metalness:0,
    bumpMap:T.wood||null, bumpScale:.0022
  });
  M.loomWood2 = new THREE.MeshStandardMaterial({color:0xA8814F, roughness:.86});
  M.bamboo    = new THREE.MeshStandardMaterial({color:0xD3C395, roughness:.68});
  M.ropeYarn  = new THREE.MeshStandardMaterial({color:0xB6A98B, roughness:.97});
  M.warpYarn  = new THREE.MeshStandardMaterial({color:0xC4B99E, roughness:.95});
  M.silkRed   = new THREE.MeshStandardMaterial({color:0x85302A, roughness:.93});
  M.clothWorn = new THREE.MeshStandardMaterial({color:0xCCC0A4, roughness:.96});
}

/* 经线：一张竖直细线的镂空贴图。比上百根圆柱便宜，近看仍是一根根线 */
function warpLineMat(){
  if(RW.MATS.warpLine) return RW.MATS.warpLine;
  var c = document.createElement('canvas'); c.width = 128; c.height = 128;
  var g = c.getContext('2d');
  g.clearRect(0,0,128,128);
  var rnd = 4711;
  function r(){ rnd = (rnd*1103515245+12345)&0x7fffffff; return rnd/0x7fffffff; }
  for(var i=0;i<128;i+=6){
    g.fillStyle = 'rgba(234,222,194,'+(0.34+r()*0.22).toFixed(2)+')';
    g.fillRect(i,0,0.8,128);
  }
  var t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3.2, 26);
  t.anisotropy = 4;
  t.encoding = THREE.sRGBEncoding;
  var m = new THREE.MeshStandardMaterial({
    map:t, alphaTest:.38, side:THREE.DoubleSide, roughness:.95, metalness:0
  });
  RW.MATS.warpLine = m;
  return m;
}

/* 土家对襟上衣：深蓝底白碎花（对照实拍里的蓝底白花袄） */
function hanfuMat(){
  if(RW.MATS.hanfu) return RW.MATS.hanfu;
  var c = document.createElement('canvas'); c.width = 128; c.height = 128;
  var g = c.getContext('2d');
  g.fillStyle = '#1C2740'; g.fillRect(0,0,128,128);
  for(var y=0;y<128;y+=2){ g.fillStyle='rgba(255,255,255,.030)'; g.fillRect(0,y,128,1); }
  var rnd = 20261;
  function r(){ rnd=(rnd*1103515245+12345)&0x7fffffff; return rnd/0x7fffffff; }
  for(var i=0;i<28;i++){
    var x = r()*128, yy = r()*128, s = 2.6 + r()*1.8;
    g.fillStyle = 'rgba(240,238,230,.92)';
    for(var p=0;p<5;p++){
      var a = p/5*6.283;
      g.beginPath(); g.arc(x+Math.cos(a)*s, yy+Math.sin(a)*s, s*.60, 0, 6.283); g.fill();
    }
    g.fillStyle = 'rgba(238,208,120,.80)';
    g.beginPath(); g.arc(x,yy,s*.32,0,6.283); g.fill();
  }
  var t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(2,2);
  t.anisotropy = 4; t.encoding = THREE.sRGBEncoding;
  RW.MATS.hanfu = new THREE.MeshStandardMaterial({map:t, roughness:.90, metalness:0});
  return RW.MATS.hanfu;
}

/* 织机：局部 +z = 织者面朝的方向 */
function buildLoom(){
  loomMats();
  var M = RW.MATS;
  var G = new THREE.Group();
  function bx(w,h,d,x,y,z,mat,rx,ry,rz){
    var m = new THREE.Mesh(new THREE.BoxGeometry(w,h,d), mat);
    m.position.set(x,y,z); m.rotation.set(rx||0,ry||0,rz||0);
    m.castShadow = true; m.receiveShadow = true; G.add(m); return m;
  }
  function cy(r,h,x,y,z,mat,opt){
    opt = opt || {};
    var m = new THREE.Mesh(new THREE.CylinderGeometry(r,r,h,opt.seg||10), mat);
    m.position.set(x,y,z); m.rotation.set(opt.rx||0,opt.ry||0,opt.rz||0);
    m.castShadow = true; m.receiveShadow = true; G.add(m); return m;
  }

  /* 尺寸（米）：腰式斜织机。
     幅宽只 0.52（西兰卡普传统幅宽 40–50 cm），偏左；
     织者坐右侧——照片里就是这样，否则身体会穿过经线面。 */
  var  W = 1.02, ZB = -0.85, ZF = 0.65;
  var  CW = 0.52, CX = -0.17;                 // 经线面宽 / 中线偏左
  var  YA = 0.98, YF = 0.60;                  // 卷经轴 / 卷布轴 轴心高
  var  ZA = -0.78, ZFb = 0.58;                // 两根轴的 z
  var  Y0 = YA + .05, Y1 = YF + .045;         // 经线在两轴上的绕出高度
  var  tilt = Math.atan2(Y0-Y1, ZFb-ZA);      // 经线面倾角
  var  HX = W/2 - .04;

  // 两侧斜梁 + 四根立柱 + 顶梁
  [-1,1].forEach(function(sg){
    bx(.078,.112, Math.hypot(ZF-ZB, YA-YF), sg*HX, (YA+YF)/2, (ZB+ZF)/2, M.loomWood, Math.atan2(YA-YF, ZF-ZB));
    bx(.088,1.20,.090, sg*HX, .60, ZB, M.loomWood);
    bx(.088,.62,.090, sg*HX, .31, ZF, M.loomWood);
  });
  bx(W-.02,.075,.075, 0, 1.20, ZB, M.loomWood);
  bx(W-.10,.070,.070, 0, .22, ZB+.02, M.loomWood);
  bx(W-.10,.070,.070, 0, .20, ZF-.02, M.loomWood);

  // 坐板
  bx(1.02,.052,.235, 0, .445, -.70, M.loomWood);
  [-1,1].forEach(function(sg){ bx(.060,.10,.19, sg*.44, .365, -.70, M.loomWood2); });
  bx(.30,.045,.20, .28, .415, -.70, M.loomWood2);     // 右侧加一块，织者坐这

  // 卷经轴 + 轴上的经线卷
  cy(.052, 1.02, 0, YA, ZA, M.loomWood2, {rz:Math.PI/2});
  cy(.086, CW+.02, CX, YA, ZA, M.warpYarn, {rz:Math.PI/2, seg:18});
  [-1,1].forEach(function(sg){ cy(.036,.10, sg*(HX+.06), YA, ZA, M.loomWood, {rz:Math.PI/2, seg:8}); });

  // 卷布轴 + 已卷起的布
  cy(.046, 1.06, 0, YF, ZFb, M.loomWood2, {rz:Math.PI/2});
  cy(.068, CW+.02, CX, YF, ZFb, M.clothWorn, {rz:Math.PI/2, seg:18});
  [-1,1].forEach(function(sg){ cy(.032,.09, sg*(HX+.06), YF, ZFb, M.loomWood, {rz:Math.PI/2, seg:8}); });

  // 分经竹
  cy(.015, CW+.08, CX, Y0-.385*((-0.52-ZA)/(ZFb-ZA))+.010, -.52, M.bamboo, {rz:Math.PI/2, seg:8});

  // 两根综杆：吊在顶梁下
  [[-.22], [.02]].forEach(function(sd){
    var z = sd[0];
    var yw = Y0 - (Y0-Y1)*((z-ZA)/(ZFb-ZA));
    cy(.019, CW+.10, CX, yw+.062, z, M.bamboo, {rz:Math.PI/2, seg:8});
    var y0 = 1.19, z0 = ZB, dy = (yw+.078)-y0, dz = z-z0, len = Math.hypot(dy,dz);
    [-1,1].forEach(function(sg){
      bx(.030, len, .008, CX+sg*.24, (y0+yw+.078)/2, (z0+z)/2, M.ropeYarn, Math.atan2(dz, dy));
    });
  });

  // 筘（梳齿）
  var yReed = Y0 - (Y0-Y1)*((0.20-ZA)/(ZFb-ZA));
  var reed = new THREE.Group();
  reed.position.set(CX, yReed+.058, .20); reed.rotation.x = -0.06;
  G.add(reed);
  [.082,-.082].forEach(function(e){
    var m = new THREE.Mesh(new THREE.BoxGeometry(CW+.12,.032,.05), M.loomWood2);
    m.position.set(0, e, 0); m.castShadow = true; reed.add(m);
  });
  [-1,1].forEach(function(sg){
    var m = new THREE.Mesh(new THREE.BoxGeometry(.05,.185,.05), M.loomWood2);
    m.position.set(sg*(CW/2+.06), 0, 0); m.castShadow = true; reed.add(m);
  });
  for(var i=0;i<24;i++){
    var t = new THREE.Mesh(new THREE.BoxGeometry(.005,.148,.018), M.bamboo);
    t.position.set(-(CW/2+.03) + i*((CW+.06)/23), 0, 0);
    reed.add(t);
  }

  // 打纬刀
  var yB = Y0 - (Y0-Y1)*((0.36-ZA)/(ZFb-ZA));
  bx(CW+.12,.030,.065, CX, yB+.020, .36, M.loomWood2, -0.05);
  bx(.26,.018,.042, CX+.33, yB+.030, .445, M.bamboo, -0.05);

  // 踏板
  [-1,1].forEach(function(sg){
    var y0=.50, z0=-.30, y1=.07, z1=.03;
    bx(.024, Math.hypot(y1-y0,z1-z0), .024, CX+sg*.20, (y0+y1)/2, (z0+z1)/2, M.bamboo,
       Math.atan2(z1-z0, y1-y0));
  });

  // 经线面
  var warp = new THREE.Mesh(new THREE.PlaneGeometry(CW+.04, ZFb-ZA+0.06), warpLineMat());
  warp.position.set(CX, (Y0+Y1)/2, (ZA+ZFb)/2);
  warp.rotation.x = -Math.PI/2 + tilt;
  G.add(warp);

  // 已织出的一段（筘后到卷布轴）
  var ct = RW.TEX().brocade_flat || null;
  if(ct){
    var tc = ct.clone(); tc.needsUpdate = true;
    tc.wrapS = tc.wrapT = THREE.ClampToEdgeWrapping;
    tc.repeat.set(.40,.26); tc.offset.set(.02,.04);
    var yc = Y0 - (Y0-Y1)*((0.43-ZA)/(ZFb-ZA));
    var woven = new THREE.Mesh(new THREE.PlaneGeometry(CW,.28),
      new THREE.MeshStandardMaterial({map:tc.clone(), roughness:.94, metalness:0}));
    woven.material.map.needsUpdate = true;
    woven.position.set(CX, yc+.006, .43);
    woven.rotation.x = -Math.PI/2 + tilt;
    woven.receiveShadow = true; G.add(woven);
    // 布头垂在卷布轴前
    var hang = new THREE.Mesh(new THREE.PlaneGeometry(CW,.17),
      new THREE.MeshStandardMaterial({map:tc, roughness:.94, metalness:0, side:THREE.DoubleSide}));
    hang.position.set(CX, YF-.055, ZFb+.075); hang.rotation.x = -0.34;
    G.add(hang);
  }

  // 梭子 + 挑刀
  var sh = new THREE.Group(); sh.position.set(CX+.20, yB+.045, .30); G.add(sh);
  var b1 = new THREE.Mesh(new THREE.BoxGeometry(.17,.034,.046), M.loomWood2);
  b1.castShadow = true; sh.add(b1);
  [-1,1].forEach(function(sg){
    var tip = new THREE.Mesh(new THREE.BoxGeometry(.05,.028,.042), M.loomWood2);
    tip.position.set(sg*.105, 0, 0); tip.rotation.y = sg*0.5; tip.castShadow = true; sh.add(tip);
  });
  var bob = new THREE.Mesh(new THREE.CylinderGeometry(.022,.022,.12,10), M.warpYarn);
  bob.rotation.z = Math.PI/2; bob.position.set(0,.028,0); sh.add(bob);
  bx(.028,.010,.24, .30, .478, .06, M.bamboo, 0, .18, 0);

  return G;
}



/* ---------- 输入 ---------- */
var drag=false, lx=0, ly=0;
function bindInput(el){
  window.addEventListener('keydown', function(e){
    keys[e.key.toLowerCase()]=true;
    if(['arrowup','arrowdown','arrowleft','arrowright',' '].indexOf(e.key.toLowerCase())>=0) e.preventDefault();
  });
  window.addEventListener('keyup', function(e){ keys[e.key.toLowerCase()]=false; });

  el.addEventListener('mousedown',function(e){ if(e.button===0){ drag=true; lx=e.clientX; ly=e.clientY; } });
  window.addEventListener('mousemove',function(e){
    if(!drag) return;
    yaw -= (e.clientX-lx)*.006;
    pitch = Math.max(.10, Math.min(.85, pitch + (e.clientY-ly)*.004));
    lx=e.clientX; ly=e.clientY;
  });
  window.addEventListener('mouseup',function(){ drag=false; });
  el.addEventListener('wheel',function(e){ dist=Math.max(3.2,Math.min(10,dist+e.deltaY*.006)); e.preventDefault(); },{passive:false});

  var tStart=null;
  el.addEventListener('touchstart',function(e){
    if(e.touches.length===1){
      var t=e.touches[0];
      /* 左半屏是摇杆的地盘，别一边推摇杆一边把镜头拧过去 */
      if(t.clientX < window.innerWidth*0.46) return;
      drag=true; lx=t.clientX; ly=t.clientY;
    }
  },{passive:true});
  el.addEventListener('touchmove',function(e){
    if(!drag||e.touches.length!==1) return;
    var t=e.touches[0];
    yaw -= (t.clientX-lx)*.006;
    pitch = Math.max(.10, Math.min(.85, pitch + (t.clientY-ly)*.004));
    lx=t.clientX; ly=t.clientY;
  },{passive:true});
  el.addEventListener('touchend',function(){ drag=false; });
}

function camBlocked(x,z,y){
  if(!indoor()){
    if(y < groundH(x,z) + .32) return true;
    /* v3.92：村寨高空俯瞰相机不再被建筑占地盒无限夹近。
       建筑碰撞盒 y1=10 是给"人不能走进去"用的，不是视线遮挡高度；
       第三人称相机退到 4~6m 时仍被判"穿墙"，会被夹到贴脸或钻进屋檐，
       青石板街两侧铺面一密就完全看不到街与酉溪。相机越过 5m 视为已在檐口之上。 */
    if(state.where === 'village' && y > 5.0) return false;
  } else if(y < .28) return true;
  for(var i=0;i<colliders.length;i++){
    var c=colliders[i];
    if(x>c.x0-.14 && x<c.x1+.14 && z>c.z0-.14 && z<c.z1+.14 && y>c.y0-.10 && y<c.y1+.10) return true;
  }
  return false;
}

/* ---------- 讲解员领路 / 玩家跟随 ---------- */
function guidePos(){
  return guideGrp ? {x:guideGrp.position.x, z:guideGrp.position.z} : null;
}
/* v10.0：讲解员不再带路，玩家也不再被拖着自动走。
   两个旧入口保留兼容（外部脚本可能仍调用），但一律不启动路径；
   tickGuide 里的领路/回位分支因此永不触发，小周只保留站立时的呼吸与手臂轻摆。 */
function leadGuide(pts){ stopLead(); }
function followPath(pts){ stopLead(); }
function stopLead(){ lead = null; auto = null; guideReturn = null; }
function guideGoHome(){
  /* 出馆时 exitHall() 会兜底对齐站位，这里不再播放「走回原位」的路线 */
  lead=null; auto=null; guideReturn=null;
}

function tickGuide(dt){
  if(!guideGrp) return;
  var gxp=guideGrp.position.x, gzp=guideGrp.position.z, nx=gxp, nz=gzp;
  var dx=0, dz=1, skipTurn=false;
  if(lead){
    var p=lead.pts[lead.i];
    if(Math.hypot(p[0]-gxp,p[1]-gzp)<.30){
      lead.i++;
      if(lead.i>=lead.pts.length) lead=null;
    }
    if(lead){
      p=lead.pts[lead.i]; dx=p[0]-gxp; dz=p[1]-gzp;
      var dd=Math.hypot(dx,dz)||1, sp=Math.min(dd,1.15*dt);
      nx=gxp+dx/dd*sp; nz=gzp+dz/dd*sp;
      /* 领路也要过碰撞：讲解员不能横穿展柜、墙和其他角色 */
      if(!walkable(nx,nz,.30)){
        if(walkable(nx,gzp,.30)) nz=gzp;
        else if(walkable(gxp,nz,.30)) nx=gxp;
        else { nx=gxp; nz=gzp; }
      }
      guideGrp.position.set(nx,groundY(nx,nz),nz);
    }
  } else if(guideReturn && guideReturn.active && GUIDE_HOME){
    /* 回位运动：小周沿直线走回原位（展厅门外基座上），同样过碰撞、贴地、带步态。
       走位不经过展厅内部实体（原位与门口都在基座外沿），碰撞兜底防卡死。 */
    var hx=GUIDE_HOME.x-gxp, hz=GUIDE_HOME.z-gzp, hd=Math.hypot(hx,hz);
    if(hd<0.02){
      // 到位：精确对齐原位与初始朝向，结束回位（阈值≈一步长，避免末帧可见瞬移）
      guideGrp.position.set(GUIDE_HOME.x, groundY(GUIDE_HOME.x,GUIDE_HOME.z), GUIDE_HOME.z);
      nx=GUIDE_HOME.x; nz=GUIDE_HOME.z;
      var homeBody=guideGrp.userData.body;
      if(homeBody) homeBody.rotation.y=GUIDE_HOME.yaw;
      guideReturn=null; skipTurn=true;             // 不再按移动方向转身
    } else {
      dx=hx; dz=hz;
      var hsp=Math.min(hd,1.15*dt);
      nx=gxp+hx/hd*hsp; nz=gzp+hz/hd*hsp;
      if(!walkable(nx,nz,.30)){
        if(walkable(nx,gzp,.30)) nz=gzp;
        else if(walkable(gxp,nz,.30)) nx=gxp;
        else { nx=gxp; nz=gzp; }
      }
      guideGrp.position.set(nx,groundY(nx,nz),nz);
    }
  }
  var b=guideGrp.userData.body, ud=b.userData;
  var moved=Math.hypot(nx-gxp,nz-gzp);
  if(moved>1e-5 && !skipTurn){
    var want=Math.atan2(dx,dz), cur=b.rotation.y;
    b.rotation.y += ((((want-cur+Math.PI*3)%(Math.PI*2))-Math.PI))*Math.min(1,dt*7);
  }
  var raw=moved/Math.max(dt,.001);
  guideGait.speed += (raw-guideGait.speed)*(1-Math.exp(-7*dt));
  guideGait.amp += (Math.min(1,raw/.12)-guideGait.amp)*(1-Math.exp(-16*dt));
  var gp=window.HD&&HD.locomotion ? HD.locomotion(guideGait.speed,b.scale.y||2.2) : {rate:5.2,step:.60};
  /* v4.0 与主控同一套位移驱动相位，小周领路时步频/步幅/位移严格一致 */
  var gd = 0;
  if(gp.step>1e-4 && guideGait.amp>0.001) gd = Math.PI*moved/gp.step;
  guideGait.phase += Math.min(gd, dt*gp.rate*1.30);
  var sw=Math.sin(guideGait.phase)*guideGait.amp;
  if(ud.gait&&window.HD){
    HD.setGait(b,guideGait.phase,guideGait.amp,guideGait.speed);
  }else if(ud.l1){
    ud.l1.rotation.x=sw*.32; ud.l2.rotation.x=-sw*.32;
    ud.a2.rotation.x=-sw*.18;
    ud.a1.rotation.x=-.95+Math.sin(elapsed*1.6)*.05;
  }
  for(var i=0;i<anchors.length;i++) if(anchors[i].id==='guide'){
    anchors[i].x=nx; anchors[i].z=nz; anchors[i].y=groundY(nx,nz)+2.30;
  }
}

function tickAuto(dt){
  if(!auto) return;
  var p = auto.pts[auto.i];
  if(Math.hypot(p[0]-player.x, p[1]-player.z) < .50){
    auto.i++;
    if(auto.i >= auto.pts.length){ auto = null; return; }
    p = auto.pts[auto.i];
  }
  var dx=p[0]-player.x, dz=p[1]-player.z, dd=Math.hypot(dx,dz)||1;
  var sp = Math.min(dd, player.speed*.90*dt);
  var nx = player.x + dx/dd*sp, nz = player.z + dz/dd*sp;
  if(walkable(nx,player.z)) player.x = nx;
  if(walkable(player.x,nz)) player.z = nz;
  player.face = Math.atan2(dx,dz);
  player.moving = 1;
}

/* ---------- 视域：被墙挡住就不显示（对照 caveVAF 的"看得见才算数"） ---------- */
function segAABB(x0,z0,x1,z1,k){
  var t0=0, t1=1, dx=x1-x0, dz=z1-z0, a, b, tmp;
  if(Math.abs(dx)<1e-6){ if(x0<k.x0||x0>k.x1) return false; }
  else {
    a=(k.x0-x0)/dx; b=(k.x1-x0)/dx; if(a>b){ tmp=a; a=b; b=tmp; }
    t0=Math.max(t0,a); t1=Math.min(t1,b); if(t0>t1) return false;
  }
  if(Math.abs(dz)<1e-6){ if(z0<k.z0||z0>k.z1) return false; }
  else {
    a=(k.z0-z0)/dz; b=(k.z1-z0)/dz; if(a>b){ tmp=a; a=b; b=tmp; }
    t0=Math.max(t0,a); t1=Math.min(t1,b); if(t0>t1) return false;
  }
  return t1 > .06 && t0 < .94;
}
function losBlocked(ax,ay,az){
  var c = activeCam();
  if(!c) return false;
  if(Math.hypot(c.position.x-ax, c.position.z-az) < 2.0) return false;
  for(var i=0;i<colliders.length;i++){
    var k=colliders[i];
    if(k.y1 - .05 < ay) continue;                                   // 目标高过体块顶
    if(ax>k.x0-.6 && ax<k.x1+.6 && az>k.z0-.6 && az<k.z1+.6) continue; // 目标就贴在体块上
    if(segAABB(c.position.x, c.position.z, ax, az, k)) return true;
  }
  return false;
}

/* ---------- 移动 ----------
   r 是身体半径：HD 网格归一化半宽约 0.17×2.2≈0.37，
   旧版固定 0.32 会让肩/背包嵌进墙面 5cm；这里按体型给，且允许按角色覆盖。 */
function walkable(x,z,r){
  r = (r === undefined) ? .34 : r;
  for(var i=0;i<colliders.length;i++){
    var c=colliders[i];
    if(x>c.x0-r && x<c.x1+r && z>c.z0-r && z<c.z1+r) return false;
  }
  return true;
}

/* 站桩 NPC 每帧贴地：它们的 y 只在创建时算一次，若那时铺装/地形逻辑未就绪
   （或实体石阶/石板高度后来才生效），就会永远停在错误高度、脚陷进地面。
   讲解员是动态的，由 tickGuide 负责贴地，这里跳过。 */
function syncNPCGround(){
  if(indoor()) return;
  Object.keys(npcGrps).forEach(function(k){
    if(k==='guide') return;                       // 讲解员由 tickGuide 每帧贴地
    var n=npcGrps[k], g=n&&n.grp;
    if(!g || !g.visible) return;
    var gy=groundY(g.position.x, g.position.z);
    if(Math.abs(gy-g.position.y)>1e-4) g.position.y=gy;
  });
}

/* ============ v5.0 NPC 对话朝向系统（方案B） ============
   规则（用户指定）：
     1. NPC 开始说话时平滑转向主控；用 atan2 求目标角，每帧 lerp 系数 0.05，不瞬转。
     2. 只旋转 Y 轴（水平转向），不动 X/Z（不歪头）。
     3. 对话结束后保持当前朝向，不自动转回。
     4. 走路动画与转向同时生效：转向写外层 grp.rotation.y，走路/步态写内层 body，
        两层独立叠加（讲解员 tickGuide 改 body，朝向层改 grp，互不覆盖）。
     5. 多个 NPC 同时满足条件时各自独立转向主控。
   判定"正在说话"（方案B）：距主控 ≤3 米 且 该 NPC 有对话内容。
   实现：转向层目标 = worldWant - bodyYaw（补偿内层朝向），使模型正面（+Z）最终对准玩家。 */
var NPC_FACE_RANGE = 3.0;
var NPC_FACE_LERP  = 0.05;
function npcHasDialogue(id){
  if(id === 'guide') return true;
  for(var i=0;i<anchors.length;i++)
    if(anchors[i].id === id && anchors[i].kind === 'npc') return true;
  /* 室内/展馆切换时 anchors 会换场景，室外 NPC 仍保有对话，按已知名单兜底 */
  return NPC_DEFS.some(function(d){ return d.id === id; });
}
function angDiff(target, cur){
  return ((target - cur + Math.PI*3) % (Math.PI*2)) - Math.PI;
}
function tickNpcFacing(dt){
  var px = player.x, pz = player.z;
  Object.keys(npcGrps).forEach(function(k){
    var n = npcGrps[k], g = n && n.grp;
    if(!g || !g.visible) return;
    if(!npcHasDialogue(k)) return;
    var dx = px - g.position.x, dz = pz - g.position.z;
    var dist = Math.hypot(dx, dz);
    /* 方案B：3 米内有对话内容 = 正在说话 → 转向主控；走远则保持当前朝向 */
    if(dist > NPC_FACE_RANGE || dist < 1e-4) return;
    var wantWorld = Math.atan2(dx, dz);              // 从 NPC 指向主控的世界水平角
    var body = g.userData.body || n.hd || n.low;
    var bodyYaw = body ? body.rotation.y : 0;        // 内层朝向（讲解员走路时会变）
    var wantGrp = wantWorld - bodyYaw;               // 外层需要补的角度
    g.rotation.y += angDiff(wantGrp, g.rotation.y) * NPC_FACE_LERP;
    g.rotation.x = 0; g.rotation.z = 0;             // 只转 Y，绝不歪头
  });
}

/* 角色互斥：玩家 / 讲解员 / 各 NPC 之间不许互相穿模。
   依据 three.js games_fps 的 capsule 推出——重叠时沿法线推开，
   可动体承担位移，静态 NPC 只提供排斥；推出后仍要能站，否则只走可站的轴。 */
function separateActors(){
  if(!window.HD || !HD.separate) return;
  var list = [{
    x:player.x, z:player.z, r:HD.bodyRadius(), fixed:false,
    apply:function(b){
      if(walkable(b.x,b.z)){ player.x=b.x; player.z=b.z; }
      else if(walkable(b.x,player.z)) player.x=b.x;
      else if(walkable(player.x,b.z)) player.z=b.z;
      /* 已经重叠且四周都判定不可站（例如被瞬移到带碰撞盒的 NPC 中心）时，
         优先消除穿模本身，否则会永远卡在对方身体里。 */
      else { player.x=b.x; player.z=b.z; }
    }
  }];
  Object.keys(npcGrps).forEach(function(k){
    var g = npcGrps[k] && npcGrps[k].grp;
    if(!g || !g.visible) return;
    list.push({
      x:g.position.x, z:g.position.z,
      r:(k==='guide' ? .34 : HD.bodyRadius()),
      fixed:true,                       // 领路/站桩 NPC 由各自的路径逻辑摆位，不被玩家顶走
      apply:function(b){ g.position.x=b.x; g.position.z=b.z; }
    });
  });
  HD.separate(list, 2);
  for(var i=0;i<list.length;i++) list[i].apply(list[i]);
}
function camTargets(){
  var fp = (state.where==='hall' && fpMode);
  /* 真人网格放大到 2.2，第三人称视线抬到肩胸之间，镜头里人物才完整 */
  var target = new THREE.Vector3(player.x, player.y + (fp?1.53:1.48), player.z);
  /* 右肩偏移：第三人称别让游客身体正对镜头挡住要交谈的 NPC */
  if(!fp){
    target.x += Math.cos(yaw) * .85;
    target.z -= Math.sin(yaw) * .85;
  }
  var dd = fp ? .26 : dist;
  /* v3.6：主房室内空间小，镜头自动拉近，避免被墙挡住 / 拉到屋外看不到室内 */
  if(!fp && insideMainHouse(player.x, player.z)) dd = Math.min(dd, 2.9);
  var off = new THREE.Vector3(
    Math.sin(yaw)*dd*Math.cos(pitch),
    dd*Math.sin(pitch) + (fp?0:.42),
    Math.cos(yaw)*dd*Math.cos(pitch)
  );
  return {target:target, want:target.clone().add(off), fp:fp};
}
function placeCam(k){
  var o = camTargets();
  var c = activeCam();
  if(!c) return;
  // 步态起伏：眼位上下 3cm + 左右 1.6cm，第三人称只取三成（避免跟拍镜头抖）
  if(!frozen){
    var wb = o.fp ? 1.0 : 0.32;
    o.target.y += gait.bob * wb;
    o.want.y   += gait.bob * wb;
    o.want.x   += Math.sin(yaw) * gait.sway * wb;
    o.want.z   += Math.cos(yaw) * gait.sway * wb;
  }
  var want = o.want;
  if(!o.fp){
    var lastGood = o.target.clone();
    for(var si=1;si<=9;si++){
      var tp = o.target.clone().lerp(want, si/9);
      if(camBlocked(tp.x, tp.z, tp.y)) break;
      lastGood = tp;
    }
    want = lastGood;
  }
  if(k >= 1) c.position.copy(want);
  else c.position.lerp(want, k);
  c.lookAt(o.target);
}

function step(dt){
  elapsed += dt;
  /* v3.9 酉溪水面波纹（顺流流动，flow-map 思路） */
  if(window.RW && RW.tickRiver) RW.tickRiver(elapsed);
  if(window.RW && RW.tickGrass) RW.tickGrass(elapsed);   // P0：草簇风摆
  // 村寨微动：树上那只鸟换个朝向，火塘的烟慢慢散（只在村寨算）
  if(state.where === 'village'){
    villageFx.t += dt;
    if(villageFx.ginkgo && villageFx.ginkgo.userData.bird){
      villageFx.ginkgo.userData.bird.rotation.y = -.5 + Math.sin(villageFx.t*.7)*.34;
    }
    if(villageFx.ginkgo && villageFx.ginkgo.userData.updateWind){
      villageFx.ginkgo.userData.updateWind(villageFx.t);
    }
    if(villageFx.hearth){
      var sm2 = villageFx.hearth.userData.smoke;
      for(var si=0;si<sm2.length;si++){
        sm2[si].position.y = 1.32 + si*.40 + Math.sin(villageFx.t*.55 + si)*.055;
        sm2[si].position.x = (si%2?1:-1)*.10 + Math.sin(villageFx.t*.40 + si*1.7)*.12;
      }
    }
  }
  // 展陈灯：按下开关后约一秒亮到位（关灯同速），不做瞬间跳变
  var lt = hallLight.on ? 1 : 0;
  if(state.where === 'hall' && Math.abs(hallLight.t - lt) > .0015){
    hallLight.t += (lt - hallLight.t) * Math.min(1, dt * 4.2);
    if(Math.abs(lt - hallLight.t) < .008) hallLight.t = lt;
    applyHallLight();
  }
  var mx=0,mz=0;
  if(keys['w']||keys['arrowup']) mz-=1;
  if(keys['s']||keys['arrowdown']) mz+=1;
  if(keys['a']||keys['arrowleft']) mx-=1;
  if(keys['d']||keys['arrowright']) mx+=1;
  if(stick.active){ mx=stick.x; mz=stick.y; }
  /* 对话框/演出打开时把玩家输入吃掉：读字或看神话演绎时角色不会自己走动（领路的自动路径不受影响） */
  var bagOpen = document.getElementById('bag') && document.getElementById('bag').classList.contains('on');
  var mythPlaying = !!(window.MYTH && window.MYTH.isPlaying && window.MYTH.isPlaying());
  if(document.getElementById('dlg') || document.getElementById('spotcard') || bagOpen || mythPlaying){ mx=0; mz=0; }

  var px = player.x, pz = player.z;
  var userIn = (Math.hypot(mx,mz) > .05);
  if(userIn && auto) auto = null;                 // 玩家一动手就接管，领路不抢操作

  if(userIn && !frozen){
    /* v5.0：runMode 决定走/跑基准速度；Shift 在两者之上临时加速。
       跑步速度更高 → HD.locomotion 步频加快、顶点变形 vRun 幅度增大。 */
    player.speed = player.runMode
      ? (keys['shift'] ? RUN_SPEED*1.15 : RUN_SPEED)
      : (keys['shift'] ? 2.05 : player.baseSpeed);
    mx/=Math.max(.0001,Math.hypot(mx,mz)); mz/=Math.max(.0001,Math.hypot(mx,mz));
    var cs=Math.cos(yaw), sn=Math.sin(yaw);
    /* 视线的水平方向是 (-sin, -cos)（相机在玩家后方 (sin,cos) 一侧看回来）。
       原来写成 (sin,-cos)，视角一偏，W 就朝屏幕外斜着走；正过来。 */
    var wx=mx*cs + mz*sn, wz=-mx*sn + mz*cs;
    var sp=player.speed*dt;
    var nx=player.x+wx*sp, nz=player.z+wz*sp;
    if(walkable(nx,player.z)) player.x=nx;
    if(walkable(player.x,nz)) player.z=nz;
    player.face = Math.atan2(wx,wz);
    player.moving = 1;
  } else if(auto && !frozen){
    tickAuto(dt);
  } else player.moving = 0;

  // 自然步行：速度驱动步频与步幅；被墙挡住时实际位移为 0，不会原地踏步
  var mv = Math.hypot(player.x-px, player.z-pz);
  var rawSpeed = Math.min(player.speed, mv/Math.max(dt,0.001));
  gait.speed += (rawSpeed-gait.speed)*(1-Math.exp(-7*dt));
  var gaitTarget = Math.min(1, rawSpeed/.18);
  /* v4.0 起步快、停步稍缓：姿态幅度尽快跟上位移，缩短脚在地上打滑的窗口 */
  gait.amp += (gaitTarget-gait.amp)*(1-Math.exp(-(gaitTarget>gait.amp?18:11)*dt));
  var walkHeight = playerPivot.userData.body ? (playerPivot.userData.body.scale.y||2.2) : 2.2;
  var gp = window.HD && HD.locomotion ? HD.locomotion(gait.speed,walkHeight) : {rate:5.4,step:.60};
  /* v4.0 相位由「实际位移」驱动而非时间：一个完整周期 = 两步 = 2*gp.step，
     故 dphase = 2π*mv/(2*gp.step) = π*mv/gp.step。稳态时恰好等于 gp.rate*dt，
     但加减速、被墙挡住、斜向移动时都不会出现原地踏步或脚底搓动。 */
  var dPhase = 0;
  if(gp.step > 1e-4 && gait.amp > 0.001) dPhase = Math.PI*mv/gp.step;
  gait.phase += Math.min(dPhase, dt*gp.rate*1.30);
  /* 镜头只保留极轻的节奏感；身体垂直起伏由 IK 骨盆解算，不再整体抬模型 */
  gait.bob  = Math.sin(gait.phase*2) * .008 * gait.amp;
  gait.sway = Math.sin(gait.phase)   * .007 * gait.amp;

  var fy = indoor() ? 0 : groundY(player.x,player.z);
  /* 贴地跟随：
     - 石阶区直接吸附到实体台阶顶面（台阶棱是硬边，平滑跟随会让半只脚陷进石体，
       实测滞后可达 20cm）。只在同级台阶内保留极轻微平滑以吸收浮点抖动。
     - 非石阶的起伏地形用自适应系数：上坡快跟防陷、下坡稍慢保持平滑。 */
  var dy = fy - player.y;
  if(onStairs(player.x,player.z)){
    player.y += dy*Math.min(1, dt*40);   // 台阶：快速贴到台阶顶面
  }else{
    var follow = (dy > 0.004) ? 26 : 12;
    player.y += dy*Math.min(1,dt*follow);
  }

  playerPivot.position.set(player.x, player.y, player.z);
  var bd = playerPivot.userData.body;
  var diff = ((player.face - bd.rotation.y + Math.PI*3)%(Math.PI*2)) - Math.PI;
  bd.rotation.y += diff*Math.min(1,dt*10);

  var ud = bd.userData;
  var sw = Math.sin(gait.phase) * .58 * gait.amp;
  if(ud.gait && window.HD){
    HD.setGait(bd, gait.phase, gait.amp, gait.speed); // v5.1：速度、相位、幅度统一驱动主角/所有 HD 角色
  } else if(ud.l1 && ud.l2 && ud.a1 && ud.a2){
    ud.l1.rotation.x = sw;   ud.l2.rotation.x = -sw;
    ud.a1.rotation.x = -sw*.62; ud.a2.rotation.x = sw*.62;
  }

  tickGuide(dt);
  tickNpcFacing(dt);        // v5.0：说话的 NPC 平滑转向主控（外层朝向，与走路叠加）
  syncNPCGround();
  separateActors();
  /* 分离可能改了 player.x/z，同步一次身体与后续相机，避免一帧错位 */
  playerPivot.position.set(player.x, player.y, player.z);

  if(!frozen){
    placeCam(Math.min(1, dt * (indoor() ? 26 : 6.0)));
  }
}

/* ---------- 标签 ---------- */
var v3 = new THREE.Vector3();
function updateLabels(){
  if(!domLabels) return;
  var c = activeCam();
  var el = renderer.domElement;
  var w = el.clientWidth, h = el.clientHeight;
  losFrame++;
  var recompute = (losFrame % 5 === 1);          // 视域每 5 帧测一次，省开销
  Array.prototype.forEach.call(domLabels.children, function(d){
    var id = d.getAttribute('data-id');
    var a = null;
    for(var i=0;i<anchors.length;i++) if(anchors[i].id===id) a=anchors[i];
    if(!a){ d.style.display='none'; return; }
    if(recompute) labelLos[id] = losBlocked(a.x, a.y, a.z);
    var dist2 = Math.hypot(player.x-a.x, player.z-a.z);
    v3.set(a.x,a.y,a.z); v3.project(c);
    var far = dist2 >= 9;
    var vis = v3.z<1 && v3.x>-1.05 && v3.x<1.05 && v3.y>-1.05 && v3.y<1.05
              && (a.always ? dist2 < 44 : dist2 < 9) && !labelLos[id];
    if(!vis){ d.style.display='none'; return; }
    d.style.display='flex';
    // 远处也能看到的锚点（展厅门）：补一个距离，别让玩家瞎走
    if(a.always){
      var lt = d.querySelector('.lt');
      if(lt){
        var txt = a.label + (far ? ' · ' + Math.round(dist2) + 'm' : '');
        if(lt.textContent !== txt) lt.textContent = txt;
      }
      d.classList.toggle('far', far);
    }
    /* 贴着屏幕边的标签会被裁掉半边（竖屏尤其明显）：把横坐标夹进安全区，宁可偏移也不切断文字 */
    var lx = (v3.x*.5+.5)*w;
    var half = (d.offsetWidth || 96) * .5;
    lx = Math.min(w - 6 - half, Math.max(6 + half, lx));
    var ty = (-v3.y*.5+.5)*h;
    ty = Math.min(h - 4, Math.max(30, ty));
    d.style.left = lx + 'px';
    d.style.top = ty + 'px';
    var near = dist2 < 3.4;
    d.classList.toggle('near', near);
    d.classList.toggle('got', !!(a.spot && spots[id]));
    d.style.opacity = near ? 1 : (a.always ? Math.max(.55, 1-(dist2-3.4)/14) : Math.max(.35, 1-(dist2-3.4)/6));
  });
}

/* ===========================================================
   小地图（缩略图）
   —— 不画装饰插画，直接把碰撞盒与锚点画出来。
      图上的每一条边就是真的走不过去的边，避免"图上像有路、脚下撞墙"。
   =========================================================== */
var MAP = {cv:null, ctx:null, w:0, h:0, dpr:1, name:null, acc:0, goal:null};
var MAP_VIEW = {
  village:{x0:-28, x1:28, z0:-23, z1:31},   // 含台地、庭院、外缘矮墙
  hall:{x0:-7.8, x1:7.8, z0:-5.8, z1:5.8}   // 展厅室内（局部坐标）
};
var MAP_FONT = '"PingFang SC","Microsoft YaHei",sans-serif';

function initMap(){
  MAP.cv = document.getElementById('mapcv');
  if(!MAP.cv) return;
  MAP.ctx = MAP.cv.getContext('2d');
  MAP.name = document.getElementById('mapName');
  mapResize();
  window.addEventListener('resize', mapResize);
}
function mapResize(){
  if(!MAP.cv) return;
  var r = MAP.cv.getBoundingClientRect();
  if(r.width < 8) return;
  MAP.dpr = Math.min(2, window.devicePixelRatio || 1);
  MAP.w = r.width; MAP.h = r.height;
  MAP.cv.width  = Math.round(r.width  * MAP.dpr);
  MAP.cv.height = Math.round(r.height * MAP.dpr);
  mapDraw();
}
function mapGoal(id){ MAP.goal = id || null; mapDraw(); }

function mapDraw(){
  var ctx = MAP.ctx;
  if(!ctx || !MAP.w || !MAP.h) return;
  var hall = (state.where === 'hall');
  var vb = hall ? MAP_VIEW.hall : MAP_VIEW.village;
  var W = MAP.w, H = MAP.h, pd = 9;

  ctx.setTransform(MAP.dpr, 0, 0, MAP.dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);

  // 等比缩放，留边，不拉伸
  var sc = Math.min((W - pd*2)/(vb.x1 - vb.x0), (H - pd*2)/(vb.z1 - vb.z0));
  var ox = pd + ((W - pd*2) - (vb.x1 - vb.x0)*sc)/2;
  var oz = pd + ((H - pd*2) - (vb.z1 - vb.z0)*sc)/2;
  /* 横屏小地图只有 100 来像素：省掉比例尺、地名和过大的准星，只留轮廓与点 */
  var tiny = sc < 2.25;
  function X(x){ return ox + (x - vb.x0)*sc; }
  function Z(z){ return oz + (z - vb.z0)*sc; }

  if(MAP.name){
    var t = hall ? '展厅 · 平面' : ('村寨 · 平面　' + spotCount() + '/' + SPOT_IDS.length);
    if(MAP.name.textContent !== t) MAP.name.textContent = t;
  }

  ctx.save();
  ctx.beginPath(); ctx.rect(1, 1, W-2, H-2); ctx.clip();

  /* ---- 底：台地 / 庭院 ---- */
  if(!hall){
    // 后坡台（高一层，只有中轴石阶能上）
    ctx.fillStyle = 'rgba(237,234,226,.055)';
    ctx.fillRect(X(vb.x0), Z(vb.z0), (vb.x1-vb.x0)*sc, (SHELF_Z-vb.z0)*sc);
    ctx.strokeStyle = 'rgba(237,234,226,.05)'; ctx.lineWidth = 1;
    for(var zz = vb.z0+2; zz < SHELF_Z; zz += 3.4){
      ctx.beginPath(); ctx.moveTo(X(vb.x0), Z(zz)); ctx.lineTo(X(vb.x1), Z(zz)); ctx.stroke();
    }
    // 石阶：七级
    ctx.fillStyle = 'rgba(194,151,62,.09)';
    ctx.fillRect(X(-STAIRW), Z(-17.4), STAIRW*2*sc, 5.1*sc);
    ctx.strokeStyle = 'rgba(194,151,62,.34)'; ctx.lineWidth = 1;
    for(var st=0; st<6; st++){
      var zc = -17.1 + st*.74;
      ctx.beginPath(); ctx.moveTo(X(-STAIRW), Z(zc)); ctx.lineTo(X(STAIRW), Z(zc)); ctx.stroke();
    }
    // 石板庭院
    ctx.fillStyle = 'rgba(237,234,226,.055)';
    ctx.fillRect(X(-11.5), Z(-12), 27*sc, 32*sc);
    ctx.setLineDash([4,4]); ctx.strokeStyle = 'rgba(237,234,226,.075)';
    ctx.strokeRect(X(-11.5)+.5, Z(-12)+.5, 27*sc-1, 32*sc-1);
    ctx.setLineDash([]);
  } else {
    ctx.fillStyle = 'rgba(237,234,226,.05)';
    ctx.fillRect(X(vb.x0), Z(vb.z0), (vb.x1-vb.x0)*sc, (vb.z1-vb.z0)*sc);
  }

  /* ---- 碰撞盒即平面图 ---- */
  for(var i=0;i<colliders.length;i++){
    var c = colliders[i];
    var cw = c.x1-c.x0, cd = c.z1-c.z0;
    if(cw > 46 || cd > 46) continue;                        // 台地外缘之类的超长挡墙
    var ccx = (c.x0+c.x1)/2, ccz = (c.z0+c.z1)/2;
    if(!hall && Math.abs(ccx-HALL_X) < .02 && Math.abs(ccz-HALL_Z) < .02) continue;  // 馆体单独画

    var x = X(c.x0), y = Z(c.z0), ww = Math.max(1.2, cw*sc), hh = Math.max(1.2, cd*sc);
    if(ww < 3.4 || hh < 3.4){                               // 墙 / 压边 / 挡墙 → 一道实线
      ctx.fillStyle = 'rgba(237,234,226,.24)';
      ctx.fillRect(x, y, ww, hh);
      continue;
    }
    ctx.fillStyle = hall ? 'rgba(237,234,226,.10)' : 'rgba(237,234,226,.165)';
    ctx.fillRect(x, y, ww, hh);
    ctx.strokeStyle = hall ? 'rgba(237,234,226,.30)' : 'rgba(237,234,226,.34)'; ctx.lineWidth = 1;
    ctx.strokeRect(x+.5, y+.5, ww-1, hh-1);
    if(!hall){                                               // 屋脊：只给房子画
      ctx.strokeStyle = 'rgba(237,234,226,.16)';
      ctx.beginPath();
      if(ww > hh){ ctx.moveTo(x+2, y+hh/2); ctx.lineTo(x+ww-2, y+hh/2); }
      else       { ctx.moveTo(x+ww/2, y+2); ctx.lineTo(x+ww/2, y+hh-2); }
      ctx.stroke();
    }
  }

  /* ---- 馆体（村寨视角） ---- */
  if(!hall){
    var hx = X(HALL_X-HALL_W/2), hy = Z(HALL_Z-HALL_D/2), hw = HALL_W*sc, hd = HALL_D*sc;
    ctx.fillStyle = 'rgba(194,151,62,.10)'; ctx.fillRect(hx, hy, hw, hd);
    ctx.strokeStyle = 'rgba(194,151,62,.55)'; ctx.lineWidth = 1.2;
    ctx.strokeRect(hx+.5, hy+.5, hw-1, hd-1);
    // 玻璃幕墙（南面）更亮一档
    ctx.strokeStyle = 'rgba(228,199,124,.85)'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(hx+2.5, hy+hd); ctx.lineTo(hx+hw-2.5, hy+hd); ctx.stroke();
    // 门洞缺口
    ctx.strokeStyle = 'rgba(11,10,8,.95)'; ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.moveTo(X(HALL_X-1.4), hy+hd); ctx.lineTo(X(HALL_X+1.4), hy+hd); ctx.stroke();
    if(hw > 34){
      ctx.fillStyle = 'rgba(228,199,124,.9)';
      ctx.font = '8.5px ' + MAP_FONT;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('展厅', hx+hw/2, hy+hd/2 - 1);
    }
  }

  /* ---- 人：讲解员 / 织娘 ---- */
  function npcDot(nx, nz, nm){
    ctx.strokeStyle = 'rgba(237,234,226,.62)'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(X(nx), Z(nz), 3, 0, 6.283); ctx.stroke();
    ctx.fillStyle = 'rgba(237,234,226,.42)';
    ctx.beginPath(); ctx.arc(X(nx), Z(nz), 1.1, 0, 6.283); ctx.fill();
    if(nm && sc > 2.2){
      ctx.fillStyle = 'rgba(237,234,226,.50)';
      ctx.font = '7.5px ' + MAP_FONT;
      ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
      ctx.fillText(nm, X(nx), Z(nz) - 4.5);
    }
  }
  for(var j=0;j<anchors.length;j++){
    var a0 = anchors[j];
    if(a0.kind !== 'npc') continue;
    if(!hall && a0.id === 'guide') continue;               // 由 guideGrp 的实时位置代替
    npcDot(a0.x, a0.z, '');
  }
  if(!hall && guideGrp) npcDot(guideGrp.position.x, guideGrp.position.z, '');

  /* ---- 展厅陈设：展板 / 展柜 ---- */
  if(hall){
    for(var b2=0;b2<anchors.length;b2++){
      var aa = anchors[b2];
      if(aa.id !== 'board1' && aa.id !== 'board2' && aa.id !== 'board3') continue;
      ctx.fillStyle = 'rgba(237,234,226,.52)';
      ctx.fillRect(X(aa.x)-1.7*sc, Z(-5.5)+1.6, 3.4*sc, 2.0);
    }
    ctx.fillStyle = 'rgba(228,199,124,.85)';
    ctx.font = '7.5px ' + MAP_FONT;
    ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
    ctx.fillText('展柜', X(-1.9) - 4, Z(1.0));
  } else {
    /* 村口：只留名字，点由下面的打卡点统一画 */
    for(var b3=0;b3<anchors.length;b3++){
      if(anchors[b3].id !== 'path') continue;
      if(tiny) continue;
      ctx.fillStyle = 'rgba(237,234,226,.40)';
      ctx.font = '7.5px ' + MAP_FONT;
      ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      ctx.fillText('村口', X(anchors[b3].x), Z(anchors[b3].z) + 3.5);
    }
    /* 打卡点：到过的实心金点，没到过的空心圈 */
    for(var s1=0;s1<anchors.length;s1++){
      var sa = anchors[s1];
      if(!sa.spot) continue;
      var sx2 = X(sa.x), sz2 = Z(sa.z);
      var got = !!spots[sa.id];
      if(got){
        // 到过的收成一个小灰点，让还没去的地方留在视线里
        ctx.beginPath(); ctx.arc(sx2, sz2, tiny ? 1.2 : 1.5, 0, 6.283);
        ctx.fillStyle = 'rgba(237,234,226,.30)'; ctx.fill();
      } else {
        ctx.beginPath(); ctx.arc(sx2, sz2, tiny ? 2.0 : 2.7, 0, 6.283);
        ctx.fillStyle = 'rgba(12,12,11,.55)'; ctx.fill();
        ctx.strokeStyle = 'rgba(228,199,124,.88)'; ctx.lineWidth = 1.2; ctx.stroke();
      }
    }
  }

  /* ---- 去处：目标脉动 ---- */
  if(MAP.goal){
    for(var k=0;k<anchors.length;k++){
      if(anchors[k].id !== MAP.goal) continue;
      var gx2 = X(anchors[k].x), gz2 = Z(anchors[k].z);
      var pu = 0.38 + 0.30*Math.sin(elapsed*2.4);
      ctx.strokeStyle = 'rgba(228,199,124,' + pu.toFixed(3) + ')';
      ctx.lineWidth = 1.2;
      if(anchors[k].kind === 'npc'){
        // 活人：环住她的那一点金，不再套准星（馆门口已经够挤）
        ctx.beginPath(); ctx.arc(gx2, gz2, tiny ? 4.0 : 5.2, 0, 6.283); ctx.stroke();
      } else {
        // 地点：四角准星，只呼吸明暗、不放大，避免盖住人名和房屋轮廓
        var r0 = tiny ? 4.4 : 6.0, r1 = tiny ? 7.4 : 10.0;
        [[-1,-1],[1,-1],[-1,1],[1,1]].forEach(function(sg){
          ctx.beginPath();
          ctx.moveTo(gx2+sg[0]*r0, gz2+sg[1]*r0);
          ctx.lineTo(gx2+sg[0]*r0, gz2+sg[1]*r1);
          ctx.moveTo(gx2+sg[0]*r0, gz2+sg[1]*r0);
          ctx.lineTo(gx2+sg[0]*r1, gz2+sg[1]*r0);
          ctx.stroke();
        });
      }
      ctx.fillStyle = 'rgba(228,199,124,.92)';
      ctx.beginPath(); ctx.arc(gx2, gz2, 1.9, 0, 6.283); ctx.fill();
      break;
    }
  }

  /* ---- 玩家：视锥 + 箭头（北朝上，与画面一致） ---- */
  var fx = -Math.sin(yaw), fz = -Math.cos(yaw);
  var ang = Math.atan2(fz, fx);
  var pxm = X(player.x), pzm = Z(player.z);
  ctx.save();
  ctx.translate(pxm, pzm); ctx.rotate(ang);
  var fanR = tiny ? 12 : 17;
  var fan = ctx.createRadialGradient(0,0,1, 0,0,fanR);
  fan.addColorStop(0,'rgba(228,199,124,.22)');
  fan.addColorStop(1,'rgba(228,199,124,0)');
  ctx.fillStyle = fan;
  ctx.beginPath(); ctx.moveTo(0,0); ctx.arc(0,0,fanR,-0.62,0.62); ctx.closePath(); ctx.fill();
  ctx.beginPath();
  var av = tiny ? .78 : 1;
  ctx.moveTo(6.6*av,0); ctx.lineTo(-3.8*av,3.5*av); ctx.lineTo(-2.0*av,0); ctx.lineTo(-3.8*av,-3.5*av);
  ctx.closePath();
  ctx.fillStyle = '#EFE7D4'; ctx.fill();
  ctx.strokeStyle = 'rgba(11,10,8,.75)'; ctx.lineWidth = .8; ctx.stroke();
  ctx.restore();

  ctx.restore();  // 解除裁剪

  /* ---- 比例尺 ---- */
  var meters = hall ? 5 : 10;
  var sl = meters*sc;
  if(sl < W*0.52 && !tiny){
    var bx = 5, by = H-6;
    ctx.strokeStyle = 'rgba(237,234,226,.30)'; ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(bx, by);       ctx.lineTo(bx+sl, by);
    ctx.moveTo(bx, by-2.4);   ctx.lineTo(bx, by+2.4);
    ctx.moveTo(bx+sl, by-2.4);ctx.lineTo(bx+sl, by+2.4);
    ctx.stroke();
    ctx.fillStyle = 'rgba(237,234,226,.30)';
    ctx.font = '7.5px ' + MAP_FONT;
    ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
    ctx.fillText(meters + ' m', bx+sl+4, by+2.4);
  }
}

/* ---------- 循环 ---------- */
var shAnchor = {x:0, z:0, yaw:0};
function setShadowSize(n){
  if(!sun || !sun.shadow) return;
  sun.shadow.mapSize.set(n,n);
  if(sun.shadow.map){ sun.shadow.map.dispose(); sun.shadow.map=null; }
  renderer.shadowMap.needsUpdate = true;
}
function degrade(){
  fpsWatch.tier++;
  var r = renderer;
  /* v10.7：只降不升。触屏 init 已从 DPR1/无阴影起步，旧逻辑第 1 级把 DPR 拉回 1.25
     反而更卡；这里按当前档位继续往下走，绝不低于初始配置。 */
  var TOUCH = ('ontouchstart' in window) || (navigator.maxTouchPoints||0) > 0;
  if(fpsWatch.tier === 1){
    if(!TOUCH) r.setPixelRatio(1.25);
    setShadowSize(2048); resize();
  }
  else if(fpsWatch.tier === 2){ r.setPixelRatio(1); setShadowSize(1024); resize(); }
  else if(fpsWatch.tier === 3 && r.shadowMap.enabled){ r.shadowMap.enabled = false; }
}

function loop(){
  requestAnimationFrame(loop);
  if(!ready) return;
  var dt = Math.min(.05, clock.getDelta());
  step(dt);
  /* 全局骨架心跳：所有 HD 角色（含静止 NPC）共用一次更新，
     保证 idle 呼吸、起步/停步缓动、转身内倾都与帧率无关 */
  if(window.HD && HD.tickAll) HD.tickAll(dt);
  tickWeather(dt);
  updateLabels();

  // 阴影只在"真的动了"时重烘：每帧重烘是最大的帧率杀手（静态场景几乎不花这钱）
  if(Math.hypot(player.x-shAnchor.x, player.z-shAnchor.z) > .30
     || Math.abs(yaw-shAnchor.yaw) > .03){
    shAnchor.x = player.x; shAnchor.z = player.z; shAnchor.yaw = yaw;
    renderer.shadowMap.needsUpdate = true;
  }

  // 自适应画质：2.5 秒均值低于 26 帧就逐级降
  fpsWatch.acc += dt; fpsWatch.n++;
  if(fpsWatch.acc > 2.5){
    if(fpsWatch.n/fpsWatch.acc < 26 && fpsWatch.tier < 3) degrade();
    fpsWatch.acc = 0; fpsWatch.n = 0;
  }

  MAP.acc += dt;
  if(MAP.acc > .10){ MAP.acc = 0; mapDraw(); }

  if(state.where==='home' && homeView && homeView.tick) homeView.tick(dt);
  var sc = activeScene(), c = activeCam();
  if(window.FX && FX.enabled()) FX.render(renderer, sc, c);
  else renderer.render(sc, c);
}

/* ---------- 对外 ---------- */
function init(opts){
  var host = opts.host;
  /* v10.7：触屏（微信/手机）一开始就按低负载起步，别等 2.5 秒均值掉帧才逐级降——
     7 个高模若在 DPR2 + 阴影下同时进场，头几秒会卡到 5 帧，摇杆几乎失灵。
     桌面保持原画质不变。 */
  var TOUCH = ('ontouchstart' in window) || (navigator.maxTouchPoints||0) > 0;
  renderer = new THREE.WebGLRenderer({antialias:!TOUCH});
  renderer.setPixelRatio(TOUCH ? 1 : Math.min(2, window.devicePixelRatio||1));
  renderer.setSize(1,1,false);
  renderer.domElement.style.width='100%';
  renderer.domElement.style.height='100%';
  renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.shadowMap.enabled = !TOUCH;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;      // 场景静止 → 不重烘，由 loop 按位移触发
  renderer.shadowMap.needsUpdate = true;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.04;
  host.appendChild(renderer.domElement);

  domLabels = document.getElementById('labels');
  clock = new THREE.Clock();
  bindInput(renderer.domElement);
  initMap();

  /* v10.3：微信里 JPG 请求可能挂起（既不 onload 也不 onerror），
     不能让纹理回调无限阻塞建场：5 秒后强制用无纹理材质进村。 */
  var _texDone = false, _texTimer = null;
  function _onTextures(){
    if(_texDone) return; _texDone = true;
    if(_texTimer) clearTimeout(_texTimer);
    var startWorld = function(){
    extraMats();
    if(window.FX && FX.active()) FX.applyMats();   // 高清程序化材质 + 法线贴图
    makePlayer();
    buildVillage();
    buildHallInterior();
    /* v3.4 土家民居室内：门可开、寨老迁入。独立场景，复用室内相机通道 */
    if(window.HOME && window.HOME.build){
      try{
        /* v10.5：把寨老搬进民居——构建室内时若高模已到位，直接用寨老真人网格替换低模 */
        var elderObj = (window.HD && HD.has('zhailao')) ? HD.instance('zhailao', {gait:false}) : null;
        homeView = window.HOME.build(THREE, RW, figure, elderObj ? {elderObject:elderObj} : null);
        homeScene = homeView.scene;
      }catch(e){ homeView = null; homeScene = null; if(window.console) console.warn('HOME build failed', e); }
    }
    if(window.FX && FX.active()){
      FX.applyScene(village);
      FX.applyScene(hallScene);
      FX.lighting(village, sun, false);
      FX.lighting(hallScene, null, true);
      WX.sunBase = sun.intensity;                  // 天气系统会按这个基准起伏
      if(village.fog) WX.fogBase = village.fog.density;
    }
    // 回到村庄状态
    state.where = 'village';
    colliders = villageData.colliders.slice();
    anchors = villageData.anchors.slice();
    player.x = villageData.spawn.x; player.z = villageData.spawn.z;
    player.y = groundY(player.x, player.z);
    village.add(playerPivot);
    playerPivot.visible = true;
    playerPivot.position.set(player.x, player.y, player.z);
    ready = true;
    resize();
    placeCam(1);
    if(window.FX && FX.active()) FX.initPost(renderer);
    if(window.FX && FX.enabled()) FX.render(renderer, village, cam);
    else renderer.render(village, cam);
    if(opts.onReady) opts.onReady();
    };
    /* 高精度资产：一律低模先进村，16MB 高模后台补载，失败静默回退。
       v10.2：youke.glb 在手机/微信里可能极慢甚至长时间挂起，绝不能挡住开场。 */
    /* v10.4：所有设备统一「低模秒进村 + 高模后台补上」。
       纹理看门狗已保证 startWorld 不被 JPG 挂起阻塞；高模请求放后台，不挡开场。
       微信里 XHR 可能挂起、完成回调不来，故加轮询兜底：只要模型已到（HD.has 为真）
       就换身，不依赖回调。upgrade* 幂等，可安全重复调用。 */
    if(window.HD){
      /* v10.7：手机/微信默认用减面高模（~11万三角，3-4MB），桌面用原高模（50万三角，15MB）。
         原高模 7×50万=350万三角 + 阴影 + DPR2 在微信里掉到 5 帧、摇杆几乎不动。
         ?hi=1 可在手机强制原高模；?lo=1 可在桌面强制减面，便于对比。减面模型保留
         原贴图/UV 与体型轮廓，观感几乎一致，只是顶点少、加载与渲染都轻。 */
      var TOUCHDEV = ('ontouchstart' in window) || (navigator.maxTouchPoints||0) > 0;
      var wantHi = /(?:^|[?&])hi=1(?:&|$)/.test(location.search);
      var wantLo = /(?:^|[?&])lo=1(?:&|$)/.test(location.search);
      if((TOUCHDEV && !wantHi) || wantLo){
        if(HD.base) HD.base('assets/models_lo/');
      }
      /* v5.1：全局启用顶点枢轴变形步态（无骨骼）。主角与所有 HD NPC 走 GPU 顶点
         变形；model_preview 预览页不调此开关，仍用 18 骨骨架，互不干扰。 */
      if(HD.useVertexDeform) HD.useVertexDeform(true);
      startWorld();
      var NPC_IDS = ['xiaozhou','zhailao','apo','zhinv','mujiang','ranjiang'];
      /* 轮询兜底：每 1.5 秒扫描一次，模型到达即换身。
         v10.6：窗口从 90 秒延长到 6 分钟——7 个高模共 ~100MB，微信里慢，
         给足时间；谁到位换谁，全部到位才提前收工。 */
      var hdTicks = 0, homeElderDone = false;
      var hdPoll = setInterval(function(){
        hdTicks++;
        if(hdTicks > 240){ clearInterval(hdPoll); return; }   // 1.5s × 240 = 6 分钟
        try{
          upgradePlayer();
          var allHere = HD.has('youke');
          NPC_IDS.forEach(function(hid){
            var nid = (hid==='xiaozhou') ? 'guide' : hid;
            if(HD.has(hid)) upgradeNPC(nid); else allHere = false;
          });
          /* v10.5：寨老高模到位后，把室外那位「搬进」民居火塘屋，替换室内低模 */
          if(!homeElderDone && homeView && homeView.attachElder && HD.has('zhailao')){
            try{ homeElderDone = !!homeView.attachElder(HD.instance('zhailao', {gait:false})); }catch(e){}
          }
          if(window.REAL && REAL.hdReady && allHere){
            document.dispatchEvent(new CustomEvent('hdload',{detail:{phase:'poll',ok:true}}));
            clearInterval(hdPoll);
          }
        }catch(e){}
      }, 1500);
      /* v10.6：主角优先单独预取（16MB，最要紧，先进村就换脸）；
         NPC 六个并行预取（hdchars.js prefetch 已改为并发），谁到谁换，互不拖累。
         正常网络下 prefetch 回调即时换身；慢网络/挂起由上面的轮询兜底。 */
      HD.prefetch(['youke'], function(done,total,id,ok){
        upgradePlayer();
        document.dispatchEvent(new CustomEvent('hdload',{detail:{done:done,total:total,id:id,phase:'player',ok:ok}}));
      }, function(ok,total){
        upgradePlayer();
      });
      HD.prefetch(NPC_IDS, function(done,t2,id2,ok2){
        upgradeNPC(id2 === 'xiaozhou' ? 'guide' : id2);
        document.dispatchEvent(new CustomEvent('hdload',{detail:{done:done,total:t2,id:id2,phase:'npc',ok:ok2}}));
      });
    } else startWorld();
  }
  RW.loadTextures('tex/', _onTextures);
  _texTimer = setTimeout(_onTextures, 5000);

  window.addEventListener('resize', onViewportChange);
  /* 转屏：有些内置浏览器不发 resize，或发的时机早于布局更新，补几拍 */
  window.addEventListener('orientationchange', function(){
    onViewportChange();
    setTimeout(onViewportChange, 120);
    setTimeout(onViewportChange, 400);
    setTimeout(onViewportChange, 900);
  });
  if(window.visualViewport && window.visualViewport.addEventListener){
    window.visualViewport.addEventListener('resize', onViewportChange);
  }
  /* 看门狗：尺寸变了就同步渲染器与相机（转屏、地址栏收放、分屏都兜住） */
  setInterval(onViewportChange, 400);
  requestAnimationFrame(loop);
}

var _vw = 0, _vh = 0;
function onViewportChange(){
  /* renderer 先于 cam 创建；GLB 加载期间若窗口尺寸变化，此时 cam 仍为 undefined，
     直接 resize 会抛 "Cannot set properties of undefined (setting 'aspect')"。 */
  if(!renderer || !cam) return;
  var host = renderer.domElement.parentNode;
  var w = (host && host.clientWidth) || window.innerWidth;
  var h = (host && host.clientHeight) || window.innerHeight;
  if(w === _vw && h === _vh) return;
  _vw = w; _vh = h;
  resize();
  if(typeof mapResize === 'function') mapResize();
  if(window.__onViewport) window.__onViewport(w, h);
}

function resize(){
  if(!renderer || !cam) return;
  var host = renderer.domElement.parentNode;
  var w = host.clientWidth || window.innerWidth;
  var h = host.clientHeight || window.innerHeight;
  renderer.setSize(w,h,false);
  cam.aspect = w/h; cam.updateProjectionMatrix();
  if(hallCam){ hallCam.aspect = w/h; hallCam.updateProjectionMatrix(); }
  if(window.FX && FX.enabled()) FX.resize(w,h);
}

function enterHall(){
  state.where = 'hall';
  /* 玩家进馆后，小周沿路走回原位（tickGuide 在馆内仍后台驱动）。
     逛馆耗时足够她走完；出馆再兜底对齐，确保玩家出来时她在原位。 */
  guideGoHome();
  colliders = hallData.colliders.slice();
  anchors = hallData.anchors.slice();
  player.x = hallData.spawn.x; player.z = hallData.spawn.z;
  player.y = 0;
  hallScene.add(playerPivot);
  playerPivot.visible = true;                    // 馆内也保留游客身体，随时可走
  playerPivot.position.set(player.x, 0, player.z);
  yaw = 0; pitch = .10;
  placeCam(1);
  mapDraw();
}

function exitHall(){
  state.where = 'village';
  /* 兜底：无论回位动画是否走完（玩家可能极快逛完馆），出馆这一刻强制把
     小周对齐到原位——位置/朝向/贴地都归位，保证玩家出来一定看到她在原位。 */
  if(guideGrp && GUIDE_HOME){
    guideGrp.position.set(GUIDE_HOME.x, groundY(GUIDE_HOME.x,GUIDE_HOME.z), GUIDE_HOME.z);
    var hb=guideGrp.userData.body;
    if(hb){ hb.rotation.y=GUIDE_HOME.yaw; if(hb.userData&&hb.userData.rig){ hb.userData.rig.amp=0; hb.userData.rig.ampTarget=0; } }
    guideReturn=null;
  }
  colliders = villageData.colliders.slice();
  anchors = villageData.anchors.slice();
  /* villageData.anchors 是初始快照，guide 锚点已指原位；这里再按 GUIDE_HOME 校正一次，
     确保与讲解员实际归位位置一致（tickGuide 下一帧也会同步）。 */
  if(guideGrp && GUIDE_HOME) for(var gi=0;gi<anchors.length;gi++) if(anchors[gi].id==='guide'){
    anchors[gi].x=GUIDE_HOME.x; anchors[gi].z=GUIDE_HOME.z;
    anchors[gi].y=groundY(GUIDE_HOME.x,GUIDE_HOME.z)+2.30;
  }
  player.x = HALL_X; player.z = HALL_Z + HALL_D/2 + 2.0;
  player.y = groundY(player.x, player.z);
  village.add(playerPivot);
  playerPivot.visible = true;
  playerPivot.position.set(player.x, player.y, player.z);
  yaw = 0; pitch = .12; dist = 5.6;
  placeCam(1);
  mapDraw();
}

/* v3.7 民居室内：进/出。黑屏转场到独立场景，门有推门/关门动画。 */
var homeReturn = null;   // 进屋前在村里的位置
function enterHome(){
  if(!homeView || !homeScene) return false;
  homeReturn = {x:player.x, z:player.z, y:player.y};
  state.where = 'home';
  /* v3.7：播放推门动画（黑屏期间进行，转场结束门已打开） */
  if(homeView.door && homeView.door.open) homeView.door.open();
  colliders = homeView.colliders.slice();
  anchors = homeView.anchors.slice();
  player.x = homeView.spawn.x; player.z = homeView.spawn.z; player.y = 0;
  homeScene.add(playerPivot);
  playerPivot.visible = true;
  playerPivot.position.set(player.x, 0, player.z);
  yaw = Math.PI; pitch = .10; dist = 4.2;                       // 面向屋内（神龛/堂屋）
  placeCam(1);
  if(npcGrps.zhailao && npcGrps.zhailao.grp) npcGrps.zhailao.grp.visible = false;
  mapDraw();
  return true;
}
function exitHome(){
  if(state.where!=='home') return;
  /* v3.7：播放关门动画（黑屏期间进行） */
  if(homeView && homeView.door && homeView.door.close) homeView.door.close();
  state.where = 'village';
  colliders = villageData.colliders.slice();
  anchors = villageData.anchors.slice();
  var rx = homeReturn ? homeReturn.x : HALL_X, rz = homeReturn ? homeReturn.z : HALL_Z;
  player.x = rx; player.z = rz; player.y = groundY(rx, rz);
  village.add(playerPivot);
  playerPivot.visible = true;
  playerPivot.position.set(player.x, player.y, player.z);
  /* v10.9：回村后仍不恢复室外寨老，保证全场只有屋内一位。 */
  if(npcGrps.zhailao && npcGrps.zhailao.grp) npcGrps.zhailao.grp.visible = false;
  yaw = 0; pitch = .12; dist = 5.6;
  placeCam(1);
  mapDraw();
}

/* v3.92 以 NPC 为中心的区域导览：一组实测过的第三人称机位。
   pitch 抬到 .48~.55、dist 9 左右，让相机自然越过檐口（配合 camBlocked 的 5m 放行），
   一打开就能看全青石板街、沿街铺面、酉溪与石桥，而不是被墙夹到贴脸。 */
var ZONES = [
  {id:'bridge', name:'村口石桥 · 酉溪', x:21.1, z:0,    yaw:Math.PI/2, pitch:.40, dist:8.0},
  {id:'street', name:'酉州古城青石板街', x:0,    z:1.0,  yaw:-1.57, pitch:.52, dist:9.0},
  {id:'river',  name:'酉溪 · 石桥',      x:16,   z:3.0,  yaw:-2.2,  pitch:.62, dist:10.0},
  {id:'zhailao',name:'寨老宅 · 主房门口', x:-1.0, z:-2.6, yaw:0,     pitch:.52, dist:9.0},
  {id:'mujiang',name:'木匠工坊',         x:-7.6, z:-3.8, yaw:0,     pitch:.52, dist:9.0},
  {id:'apo',    name:'织锦铺 · 卖锦阿婆', x:6.7,  z:1.5,  yaw:3.14,  pitch:.52, dist:9.0},
  {id:'zhinv',  name:'非遗工坊 · 织锦女工',x:4.5, z:4.5,  yaw:2.4,   pitch:.52, dist:9.0},
  {id:'dye',    name:'独立染房 · 靛蓝大缸', x:7.0, z:-5.2, yaw:.06,   pitch:.44, dist:9.2},
  {id:'night',  name:'后坡 · 夜花台',      x:-5.5, z:-21.8, yaw:0,     pitch:.34, dist:10.0},
  {id:'dock',   name:'酉溪 · 对岸码头',    x:30.5, z:1.0,  yaw:1.57, pitch:.50, dist:9.0},
  {id:'hall',   name:'西兰卡普展馆',      x:-11.2, z:17.2, yaw:-.14, pitch:.46, dist:8.6}
];
function zoneInfo(){ return ZONES.map(function(z){ return {id:z.id,name:z.name}; }); }
function goZone(id){
  var z=null;
  for(var i=0;i<ZONES.length;i++) if(ZONES[i].id===id) z=ZONES[i];
  if(!z) return null;
  if(state.where !== 'village') return null;   // 展馆/室内请先退出
  stopLead();
  REAL.view(z.x, z.z, z.yaw, z.pitch, z.dist);
  return z.name;
}

var stick = {active:false,x:0,y:0};
function setStick(a,x,y){ stick.active=a; stick.x=x; stick.y=y; }
function freeze(v){ frozen=!!v; }

return {
  init:init, resize:resize, setStick:setStick, freeze:freeze,
  enterHall:enterHall, exitHall:exitHall, enterHome:enterHome, exitHome:exitHome, setWeather:setWeather,
  leadGuide:leadGuide, followPath:followPath, stopLead:stopLead, guideGoHome:guideGoHome, guidePos:guidePos,
  mapGoal:mapGoal, mapDraw:mapDraw,
  visitSpot:visitSpot,
  setSpeed:function(v){ player.baseSpeed = (v==null?WALK_SPEED:v); player.speed = player.baseSpeed; },
  /* v5.0 走路/跑步切换：返回当前是否跑步。跑步提高基准速度并让顶点步态幅度增大。 */
  setRunMode:function(v){
    player.runMode = (v===undefined) ? !player.runMode : !!v;
    player.baseSpeed = player.runMode ? RUN_SPEED : WALK_SPEED;
    player.speed = player.baseSpeed;
    return player.runMode;
  },
  get runMode(){ return player.runMode; },
  setFirstPerson:function(v){ fpMode = !!v; placeCam(1); return fpMode; },
  get firstPerson(){ return fpMode; },
  get hdReady(){ return !!(window.HD && HD.has('youke')); },
  get playerBody(){ return playerPivot && playerPivot.userData.body; },
  get playerVisible(){ return !!(playerPivot && playerPivot.visible); },
  upgradeNPC:upgradeNPC,
  upgradePlayer:upgradePlayer,
  get npcGrps(){ return npcGrps; },
  get npcReady(){ return Object.keys(npcGrps).filter(function(k){ return !!npcGrps[k].hd; }); },
  /* v10.8 验收探针：按 hdId 精确识别室内寨老，不再把进屋后的玩家高模误算进去 */
  get homeElderInfo(){
    if(!homeView || !homeScene) return null;
    var verts=0, meshes=0, elder=null;
    try{
      homeScene.traverse(function(o){
        if(!elder && o.userData && o.userData.hdId==='zhailao') elder=o;
        if(o.isMesh && o.geometry && o.geometry.attributes && o.geometry.attributes.position){
          verts+=o.geometry.attributes.position.count; meshes++;
        }
      });
    }catch(e){}
    return {totalVerts:verts, totalMeshes:meshes,
            hasHDCharacter:!!elder, elderVisible:!!(elder && elder.visible !== false)};
  },
  get spotCount(){ return spotCount(); },
  keysState:function(){ return {w:!!keys['w'], a:!!keys['a'], s:!!keys['s'], d:!!keys['d']}; },
  canWalk:function(x,z){ return walkable(x,z); },
  get spotIds(){ return SPOT_IDS.slice(); },
  get spots(){ return spots; },
  setHallLight:setHallLight,
  get hallLightOn(){ return hallLight.on; },
  get hallLightLevel(){ return hallLight.t; },
  /* 调试：瞬移视点（截图与自动化验收用，对照石篆山 __view） */
  /* v3.92 区域导览 */
  goZone:goZone, zones:zoneInfo(),
  view:function(x,z,y2,p2,d2){
    player.x=x; player.z=z;
    if(y2!=null) yaw=y2; if(p2!=null) pitch=p2; if(d2!=null) dist=d2;
    player.y = indoor() ? 0 : groundY(x,z);
    if(playerPivot) playerPivot.position.set(player.x, player.y, player.z);
    placeCam(1);
  },
  gaitAt:function(v){ gait.phase=v; gait.amp=1; },
  busy:function(){ return {lead:!!lead, auto:!!auto}; },
  fpsTier:function(){ return fpsWatch.tier; },
  get where(){ return state.where; },
  get player(){ return player; },
  get anchors(){ return anchors; },
  camera:function(){ return activeCam(); },
  scene:function(){ return activeScene(); },
  renderer:function(){ return renderer; },
  debug:function(){
    var sc = activeScene(), c = activeCam();
    return {
      where:state.where, children: sc ? sc.children.length : -1,
      calls: renderer.info.render.calls, tris: renderer.info.render.triangles,
      size:[renderer.domElement.width, renderer.domElement.height],
      cam: c ? [ +c.position.x.toFixed(1), +c.position.y.toFixed(1), +c.position.z.toFixed(1) ] : null,
      player:[ +player.x.toFixed(1), +player.y.toFixed(1), +player.z.toFixed(1) ],
      yaw:+yaw.toFixed(2), dist:+dist.toFixed(2),
      fog: sc && sc.fog ? +(sc.fog.density||0).toFixed(4) : null,
      bg: sc && sc.background ? 'set' : 'null',
      ready: ready
    };
  }
};
})();
