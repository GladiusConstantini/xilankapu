/* ===========================================================
   G — 主循环 / 相机 / 玩家 / 交互锚点
   =========================================================== */
var G = (function(){
'use strict';

var scene, cam, renderer, atlas, sun;
var village, current, curWorld, curMesh;
var playerPivot, playerMesh, player = {x:31.5, z:52.5, y:0, vx:0, vz:0, face:0, moving:0};
var yaw = Math.PI, PITCH = 0.86, DIST = 17;
var keys = {};
var spots = [], npcs = [], labels = [];
var clock, elapsed = 0;
var indoor = false, indoorKind = null;

var LABEL_LAYER, TOAST;

function init(opts){
  opts = opts || {};
  var host = opts.host;
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x1B2530);
  scene.fog = new THREE.Fog(0x1B2530, 58, 135);

  cam = new THREE.PerspectiveCamera(42, 1, .1, 300);

  renderer = new THREE.WebGLRenderer({antialias:false, alpha:false, powerPreference:'high-performance'});
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.setClearColor(0x1B2530, 1);
  host.appendChild(renderer.domElement);

  atlas = VOX.buildAtlas();

  var amb = new THREE.AmbientLight(0xA8BACB, .56); scene.add(amb);
  var hemi = new THREE.HemisphereLight(0xB6CCE0, 0x5A4630, .48); scene.add(hemi);
  sun = new THREE.DirectionalLight(0xFFCE8C, 1.02); sun.position.set(-22, 30, 16); scene.add(sun);
  var rim = new THREE.DirectionalLight(0x8FB0D8, .26); rim.position.set(20, 10, -18); scene.add(rim);

  playerPivot = new THREE.Group();
  playerMesh = VOX.makePerson({cloth:0x3B5B78, hair:0x241B14, skin:0xC79A6B});
  playerPivot.add(playerMesh);
  scene.add(playerPivot);

  LABEL_LAYER = host.parentNode.querySelector('#labels');
  TOAST = host.parentNode.querySelector('#toast');

  clock = new THREE.Clock();
  bindInput(renderer.domElement);
  resize();
  window.addEventListener('resize', resize);

  load(VILLAGE_INIT());
  requestAnimationFrame(loop);
}

function VILLAGE_INIT(){
  var v = VW.buildVillage();
  return {
    kind:'village', world:v.world, spawn:v.spawn, meta:v,
    spots:v.spots||[], npcs:v.npcs||[]
  };
}

/* ---------- 载入场景 ---------- */
function load(S){
  current = S;
  if(curMesh){ scene.remove(curMesh); curMesh.geometry.dispose(); }
  curWorld = S.world;
  curMesh = VOX.meshWorld(curWorld, atlas);
  scene.add(curMesh);
  player.x = S.spawn.x; player.z = S.spawn.z;
  player.y = floorHeight(player.x, player.z);
  yaw = Math.PI;
  indoor = (S.kind !== 'village');
  buildLabels(S);
}

function floorHeight(x, z){
  var ix = Math.floor(x), iz = Math.floor(z), h = 0;
  for(var y = 0; y < 20; y++){
    if(curWorld.solid(ix, y, iz)) h = y;
  }
  return h + 1;
}

/* ---------- 输入 ---------- */
var drag = false, lastX = 0, lastY = 0, touchMode = false;
function bindInput(el){
  window.addEventListener('keydown', function(e){
    keys[e.key.toLowerCase()] = true;
    if(['arrowup','arrowdown','arrowleft','arrowright',' '].indexOf(e.key.toLowerCase())>=0) e.preventDefault();
  });
  window.addEventListener('keyup', function(e){ keys[e.key.toLowerCase()] = false; });

  function down(x,y){ drag = true; lastX = x; lastY = y; }
  function move(x,y){
    if(!drag) return;
    var dx = x - lastX, dy = y - lastY;
    lastX = x; lastY = y;
    yaw -= dx * 0.006;
    PITCH = Math.max(0.55, Math.min(1.15, PITCH + dy * 0.004));
  }
  function up(){ drag = false; }

  el.addEventListener('mousedown', function(e){ if(e.button===0) down(e.clientX,e.clientY); });
  window.addEventListener('mousemove', function(e){ move(e.clientX,e.clientY); });
  window.addEventListener('mouseup', up);
  el.addEventListener('touchstart', function(e){ touchMode = true; var t=e.touches[0]; down(t.clientX,t.clientY); }, {passive:true});
  el.addEventListener('touchmove', function(e){ var t=e.touches[0]; move(t.clientX,t.clientY); }, {passive:true});
  el.addEventListener('touchend', up);
  el.addEventListener('wheel', function(e){ DIST = Math.max(9, Math.min(26, DIST + e.deltaY*0.02)); e.preventDefault(); }, {passive:false});
}

/* ---------- 标签 ---------- */
function buildLabels(S){
  if(!LABEL_LAYER) return;
  LABEL_LAYER.innerHTML = '';
  labels = [];
  (S.spots||[]).forEach(function(sp){
    var d = document.createElement('button');
    d.className = 'lb lb-' + (sp.kind||'look');
    d.type = 'button';
    d.innerHTML = '<b>' + (sp.icon||'◈') + '</b><span>' + sp.label + '</span>';
    d.addEventListener('click', function(ev){ ev.stopPropagation(); G.trigger(sp.id); });
    LABEL_LAYER.appendChild(d);
    labels.push({el:d, sp:sp});
  });
  (S.npcs||[]).forEach(function(np){
    var d = document.createElement('button');
    d.className = 'lb lb-npc';
    d.type = 'button';
    d.innerHTML = '<b>❝</b><span>' + np.name + '</span>';
    d.addEventListener('click', function(ev){ ev.stopPropagation(); G.talk(np.id); });
    LABEL_LAYER.appendChild(d);
    labels.push({el:d, sp:np});
  });
}

var v3 = new THREE.Vector3();
function updateLabels(){
  if(!LABEL_LAYER) return;
  var w = renderer.domElement.clientWidth, h = renderer.domElement.clientHeight;
  labels.forEach(function(L){
    var sp = L.sp;
    v3.set(sp.x, sp.y, sp.z);
    var dist = Math.hypot(player.x-sp.x, player.z-sp.z);
    v3.project(cam);
    var vis = v3.z < 1 && v3.x > -1.1 && v3.x < 1.1 && v3.y > -1.1 && v3.y < 1.1 && dist < (sp.r || 7.5);
    if(!vis){ L.el.style.display = 'none'; return; }
    L.el.style.display = 'flex';
    var sx = (v3.x*0.5+0.5)*w, sy = (-v3.y*0.5+0.5)*h;
    L.el.style.left = sx + 'px';
    L.el.style.top = sy + 'px';
    var near = dist < (sp.near || 3.2);
    L.el.classList.toggle('near', near);
    L.el.style.opacity = near ? 1 : Math.max(.45, 1 - (dist-3.2)/6);
  });
}

/* ---------- 逻辑 ---------- */
function step(dt){
  elapsed += dt;
  var mx = 0, mz = 0;
  if(keys['w']||keys['arrowup']) mz -= 1;
  if(keys['s']||keys['arrowdown']) mz += 1;
  if(keys['a']||keys['arrowleft']) mx -= 1;
  if(keys['d']||keys['arrowright']) mx += 1;
  if(stick.active){ mx = stick.x; mz = stick.y; }

  var len = Math.hypot(mx,mz);
  var speed = 4.6;
  if(len > 0.05){
    mx/=len; mz/=len;
    // 相机朝向：yaw 让 -z 指向"前"
    var cs = Math.cos(yaw), sn = Math.sin(yaw);
    var wx = mx*cs - mz*sn;
    var wz = mx*sn + mz*cs;
    var nx = player.x + wx*speed*dt;
    var nz = player.z + wz*speed*dt;
    if(canStand(nx, player.z)) player.x = nx;
    if(canStand(player.x, nz)) player.z = nz;
    player.face = Math.atan2(wx, wz);
    player.moving = 1;
  } else {
    player.moving = 0;
  }

  // 高度平滑
  var fy = floorHeight(player.x, player.z);
  player.y += (fy - player.y) * Math.min(1, dt*12);

  playerPivot.position.set(player.x, player.y, player.z);
  var targetRot = player.face;
  var cur = playerMesh.parent.rotation.y;
  var diff = ((targetRot - cur + Math.PI*3) % (Math.PI*2)) - Math.PI;
  playerMesh.parent.rotation.y += diff * Math.min(1, dt*10);

  // 走路摆腿
  var t = playerMesh.userData;
  var sw = player.moving ? Math.sin(elapsed*9)*0.5 : 0;
  t.legL.rotation.x = sw; t.legR.rotation.x = -sw;
  t.armL.rotation.x = -sw*0.7; t.armR.rotation.x = sw*0.7;
  playerMesh.position.y = player.moving ? Math.abs(Math.sin(elapsed*9))*0.045 : 0;

  // 相机
  if(!frozen){
    var target = new THREE.Vector3(player.x, player.y+1.05, player.z);
    var camOff = new THREE.Vector3(
      Math.sin(yaw) * DIST * Math.cos(PITCH),
      DIST * Math.sin(PITCH),
      Math.cos(yaw) * DIST * Math.cos(PITCH)
    );
    var desired = target.clone().add(camOff);
    cam.position.lerp(desired, Math.min(1, dt*6.5));
    cam.lookAt(target);
  }
}

function canStand(x, z){
  var ix = Math.floor(x), iz = Math.floor(z);
  if(ix < 1 || iz < 1 || ix >= curWorld.sx-1 || iz >= curWorld.sz-1) return false;
  var h = floorHeight(x, z);
  // 太高就不能上（> 1 格台阶）
  if(h - player.y > 1.15) return false;
  // 上方两格要有空
  if(curWorld.solid(ix, Math.floor(h)+1, iz)) return false;
  return true;
}

/* ---------- 循环 ---------- */
function loop(){
  requestAnimationFrame(loop);
  var dt = Math.min(.05, clock.getDelta());
  step(dt);
  updateLabels();
  renderer.render(scene, cam);
}

function resize(){
  var host = renderer.domElement.parentNode;
  var w = host.clientWidth, h = host.clientHeight;
  renderer.setSize(w, h, false);
  cam.aspect = w/h; cam.updateProjectionMatrix();
}

/* ---------- 虚拟摇杆 ---------- */
var stick = {active:false, x:0, y:0, id:null};
function setStick(active, dx, dy){
  stick.active = active;
  stick.x = dx; stick.y = dy;
}

var frozen = false;
function freeze(v){ frozen = !!v; }
function setCam(px,py,pz,tx,ty,tz){
  cam.position.set(px,py,pz); cam.lookAt(new THREE.Vector3(tx,ty,tz));
  cam.updateProjectionMatrix(); frozen = true;
}

return {
  init:init, load:load, loop:loop, resize:resize, setStick:setStick,
  freeze:freeze, setCam:setCam,
  get player(){ return player; },
  get scene(){ return scene; },
  get world(){ return curWorld; },
  get kind(){ return current && current.kind; },
  get indoor(){ return indoor; },
  camera:function(){ return cam; },
  trigger:function(id){ if(window.__ui) __ui.trigger(id); },
  talk:function(id){ if(window.__ui) __ui.talk(id); },
  toast:function(t){ if(TOAST){ TOAST.textContent=t; TOAST.classList.add('show'); clearTimeout(TOAST._t); TOAST._t=setTimeout(function(){TOAST.classList.remove('show');},1900);} }
};
})();
