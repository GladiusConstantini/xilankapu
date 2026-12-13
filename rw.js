/* ===========================================================
   RW — 写实微缩村落：材质 / 构件 / 建筑 / 地形 / 植被 / 水
   单位：米
   =========================================================== */
var RW = (function(){
'use strict';

/* 色彩管理：让 0xRRGGBB 按 sRGB 解释并转到线性工作空间，
   否则纯色材质会被提亮一遍（草丛发白、画面发灰） */
if(THREE.ColorManagement) THREE.ColorManagement.legacyMode = false;

var TEX = {};          // name -> THREE.Texture
var MATS = {};         // name -> MeshStandardMaterial
var GRASS_TEX = null;
var GRASS_TIME = {value:0};   // 草簇风摆时间 uniform（CPU 每帧只写一个数）
var _terrain = null;   // 地形网格参数缓存，供 terrainHeight 精确插值（贴地防陷）

/* ---------- 纹理 ---------- */
function loadTextures(base, cb){
  var names = ['tile','wood','lattice','brocade','brocade_flat','brocade_back_flat','baiguo_brocade','baiguo_brocade_back'];
  var loader = new THREE.TextureLoader();
  var left = names.length + 1;
  function done(){ if(--left === 0) cb(); }

  names.forEach(function(n){
    var src = (window.__TEXDATA__ && window.__TEXDATA__[n]) || (base + n + '.jpg');
    loader.load(src, function(t){
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = 8;
      t.encoding = THREE.sRGBEncoding;
      TEX[n] = t; makeMat(n); done();
    }, undefined, function(){ done(); });
  });

  // 程序化草地纹理（512：四层尺度，远看不糊、近看不塑料）
  var cv = document.createElement('canvas'); cv.width = 512; cv.height = 512;
  var g = cv.getContext('2d');
  g.fillStyle = '#394526'; g.fillRect(0,0,512,512);
  var rnd = 12345;
  function rndf(){ rnd = (rnd*1103515245+12345) & 0x7fffffff; return rnd/0x7fffffff; }
  /* 大块色斑：打破平铺重复感 */
  for(var b=0;b<90;b++){
    var bx=rndf()*512, by=rndf()*512, br=18+rndf()*54;
    g.fillStyle = rndf()>.55 ? 'rgba(92,104,58,.10)' : 'rgba(30,40,22,.12)';
    g.beginPath(); g.arc(bx,by,br,0,6.3); g.fill();
  }
  /* 中尺度草叶 */
  for(var i=0;i<18000;i++){
    var x = rndf()*512, y = rndf()*512, s = 1 + rndf()*3.2;
    var c = rndf();
    g.fillStyle = c>0.72 ? 'rgba(104,122,66,.40)'
                : (c>0.38 ? 'rgba(63,78,42,.46)' : 'rgba(35,46,26,.40)');
    g.fillRect(x,y,s,1);
  }
  /* 细叶 streaks：沿一个方向轻微倾斜，近看有草感 */
  g.lineWidth = 1;
  for(var f=0; f<5200; f++){
    var fx=rndf()*512, fy=rndf()*512, fl=3+rndf()*7, lean=(rndf()-.5)*3;
    g.strokeStyle = rndf()>.5 ? 'rgba(126,142,78,.24)' : 'rgba(28,38,22,.20)';
    g.beginPath(); g.moveTo(fx,fy); g.lineTo(fx+lean,fy-fl); g.stroke();
  }
  /* 土斑与湿斑：不要太多，只做微变化 */
  for(var k=0;k<46;k++){
    var wet = k%3===0;
    g.fillStyle = wet ? 'rgba(28,44,42,'+(0.05+rndf()*0.06)+')'
                      : 'rgba(126,104,66,'+(0.04+rndf()*0.06)+')';
    g.beginPath(); g.arc(rndf()*512, rndf()*512, 8+rndf()*26, 0, 6.3); g.fill();
  }
  var gt = new THREE.CanvasTexture(cv);
  gt.wrapS = gt.wrapT = THREE.RepeatWrapping; gt.anisotropy = 8;
  gt.encoding = THREE.sRGBEncoding;
  GRASS_TEX = gt;

  // 程序化石板（pave.jpg 不可用，改为生成：不规则石板 + 灰缝）
  var pv = document.createElement('canvas'); pv.width = 512; pv.height = 512;
  var pg = pv.getContext('2d');
  var pr = 87654;
  function prf(){ pr = (pr*1103515245+12345) & 0x7fffffff; return pr/0x7fffffff; }
  pg.fillStyle = '#3A3C38'; pg.fillRect(0,0,512,512);
  var rows = 3, ry0 = 0;
  for(var r0=0;r0<rows;r0++){
    var hh = 512/rows;
    var cols = 2 + (r0%2);
    var cw = 512/cols;
    for(var c0=0;c0<cols;c0++){
      var bx = c0*cw + (r0%2? cw*0.35 : 0), by = ry0 + r0*hh;
      var g0 = 74 + prf()*22;
      pg.fillStyle = 'rgb('+Math.round(g0)+','+Math.round(g0*1.01)+','+Math.round(g0*0.95)+')';
      pg.fillRect(bx+3, by+3, cw-6, hh-6);
      // 石面斑驳
      for(var sp=0; sp<160; sp++){
        var sx = bx+4 + prf()*(cw-9), sy = by+4 + prf()*(hh-9);
        var s2 = prf();
        pg.fillStyle = s2>.5 ? 'rgba(255,255,255,.055)' : 'rgba(40,42,38,.075)';
        pg.fillRect(sx, sy, 1+prf()*3, 1+prf()*3);
      }
      // 裂缝
      pg.strokeStyle = 'rgba(52,54,49,'+(0.35+prf()*0.3)+')';
      pg.lineWidth = 1;
      pg.beginPath();
      var cxp = bx+4+prf()*(cw*.5), cyp = by+4;
      pg.moveTo(cxp, cyp);
      for(var sg=1;sg<4;sg++) pg.lineTo(cxp+(prf()-.5)*14, cyp+sg*(hh/4.4));
      pg.stroke();
    }
    ry0 += 0;
  }
  // 灰缝阴影压一层
  pg.fillStyle = 'rgba(30,32,29,.10)'; pg.fillRect(0,0,512,512);
  var pt = new THREE.CanvasTexture(pv);
  pt.wrapS = pt.wrapT = THREE.RepeatWrapping; pt.anisotropy = 8;
  pt.encoding = THREE.sRGBEncoding;
  TEX.pave = pt;
  makeMat('pave');
  MATS.pave.bumpScale = .024;
  MATS.pave.roughness = .74;
  MATS.pave.color = new THREE.Color(0xBEC0B6);

  // 程序化白粉墙（plaster.jpg 是脏旧混凝土，不适合土家民居）
  var wv = document.createElement('canvas'); wv.width = 256; wv.height = 256;
  var wg = wv.getContext('2d');
  wg.fillStyle = '#CFC9BC'; wg.fillRect(0,0,256,256);
  var wr = 4455;
  function wrf(){ wr = (wr*1103515245+12345) & 0x7fffffff; return wr/0x7fffffff; }
  for(var wi=0;wi<3400;wi++){
    var wx = wrf()*256, wy = wrf()*256, ws = 1+wrf()*2.0;
    var wc = wrf();
    wg.fillStyle = wc>0.72 ? 'rgba(255,255,252,.16)' : (wc>0.4 ? 'rgba(182,176,164,.09)' : 'rgba(160,158,150,.06)');
    wg.fillRect(wx,wy,ws,ws);
  }
  for(var wj=0;wj<26;wj++){
    wg.fillStyle = 'rgba(156,158,146,'+(0.02+wrf()*0.03)+')';
    wg.beginPath(); wg.arc(wrf()*256, wrf()*256, 6+wrf()*20, 0, 6.3); wg.fill();
  }
  var wt = new THREE.CanvasTexture(wv);
  wt.wrapS = wt.wrapT = THREE.RepeatWrapping; wt.anisotropy = 8;
  wt.encoding = THREE.sRGBEncoding;
  TEX.plaster = wt;
  makeMat('plaster');
  MATS.plaster.bumpScale = .006;
  MATS.plaster.color = new THREE.Color(0xE2DED1);

  // 程序化毛石（大小不一的乱石砌体，用于台基与挡墙）
  var sv = document.createElement('canvas'); sv.width = 256; sv.height = 256;
  var sg2 = sv.getContext('2d');
  var sr = 13579;
  function srf(){ sr = (sr*1103515245+12345) & 0x7fffffff; return sr/0x7fffffff; }
  sg2.fillStyle = '#2E302B'; sg2.fillRect(0,0,256,256);
  var sy0 = 0, sh = 256/5;
  for(var srow=0;srow<5;srow++){
    var sx0 = -srf()*22;
    while(sx0 < 256){
      var sw2 = 34 + srf()*30;
      var yy0 = sy0 + srow*sh;
      var hh2 = sh - 4;
      var gv = 86 + srf()*34;
      sg2.fillStyle = 'rgb('+Math.round(gv)+','+Math.round(gv*0.99)+','+Math.round(gv*0.93)+')';
      sg2.beginPath();
      sg2.moveTo(sx0+3, yy0+3 + srf()*3);
      sg2.lineTo(sx0+sw2-4, yy0+3 + srf()*3);
      sg2.lineTo(sx0+sw2-3, yy0+hh2);
      sg2.lineTo(sx0+3, yy0+hh2 - srf()*2);
      sg2.closePath(); sg2.fill();
      // 石面颗粒
      for(var k3=0;k3<26;k3++){
        sg2.fillStyle = srf()>.5 ? 'rgba(255,255,255,.06)' : 'rgba(28,30,26,.10)';
        sg2.fillRect(sx0+4+srf()*(sw2-8), yy0+4+srf()*(hh2-6), 1+srf()*2, 1+srf()*2);
      }
      sx0 += sw2 + 3;
    }
    sy0 += 0;
  }
  var st2 = new THREE.CanvasTexture(sv);
  st2.wrapS = st2.wrapT = THREE.RepeatWrapping; st2.anisotropy = 8;
  st2.encoding = THREE.sRGBEncoding;
  TEX.stone = st2;
  makeMat('stone');
  MATS.stone.bumpScale = .035;
  MATS.stone.color = new THREE.Color(0xB2B0A8);

  /* 锦的背面：纬线一道道，中间断了一处，两头线头翘着
     （正面只在结局「翻面」时才出现） */
  var bv = document.createElement('canvas'); bv.width = 512; bv.height = 256;
  var bg2 = bv.getContext('2d');
  var br = 24680;
  function brf(){ br = (br*1103515245+12345) & 0x7fffffff; return br/0x7fffffff; }
  bg2.fillStyle = '#6A6055'; bg2.fillRect(0,0,512,256);
  // 纬线
  for(var by=0;by<256;by+=5){
    var tone = 96 + brf()*26;
    bg2.fillStyle = 'rgba('+Math.round(tone)+','+Math.round(tone*.94)+','+Math.round(tone*.84)+',.55)';
    bg2.fillRect(0,by,512,3);
  }
  // 经线
  for(var bx2=0;bx2<512;bx2+=3){
    bg2.fillStyle = 'rgba(58,52,44,'+(0.10+brf()*0.12)+')';
    bg2.fillRect(bx2,0,1,256);
  }
  // 断纬：中间断开的一道
  bg2.fillStyle = 'rgba(30,26,21,.94)';
  bg2.fillRect(148,116,216,13);
  bg2.fillStyle = 'rgba(20,17,13,.55)';
  bg2.fillRect(148,127,216,3);
  // 翘起的线头
  for(var ti=0;ti<7;ti++){
    bg2.strokeStyle = 'rgba(190,176,150,'+(0.55+brf()*0.3)+')';
    bg2.lineWidth = 1.4;
    bg2.beginPath();
    var sx2 = 150 + brf()*30, ex2 = 340 + brf()*30;
    bg2.moveTo(sx2, 122);
    bg2.bezierCurveTo(sx2-14, 106-brf()*10, sx2-4, 96, sx2-18, 84-brf()*14);
    bg2.moveTo(ex2, 122);
    bg2.bezierCurveTo(ex2+14, 106-brf()*10, ex2+6, 96, ex2+20, 84-brf()*14);
    bg2.stroke();
  }
  var bt2 = new THREE.CanvasTexture(bv);
  bt2.anisotropy = 8; bt2.encoding = THREE.sRGBEncoding;
  MATS.brocadeBack = new THREE.MeshStandardMaterial({
    color: 0xAFA896, map: bt2, roughness:.94, metalness:0, bumpMap: bt2, bumpScale:.012
  });

  /* 草簇：一张带 alpha 的贴图，交叉两片（比锥体自然得多） */
  var gcv = document.createElement('canvas'); gcv.width = 64; gcv.height = 64;
  var gg = gcv.getContext('2d');
  var gr2 = 9753;
  function grf(){ gr2 = (gr2*1103515245+12345) & 0x7fffffff; return gr2/0x7fffffff; }
  for(var gb=0; gb<11; gb++){
    var bx0 = 5 + grf()*54, hgt = 24 + grf()*36, lean = (grf()-.5)*16;
    var gg2 = 46 + grf()*34;
    gg.strokeStyle = 'rgb('+Math.round(gg2*.78)+','+Math.round(gg2*1.10)+','+Math.round(gg2*.62)+')';
    gg.lineWidth = 1.5 + grf()*1.3;
    gg.lineCap = 'round';
    gg.beginPath();
    gg.moveTo(bx0, 66);
    gg.quadraticCurveTo(bx0+lean*.5, 66-hgt*.62, bx0+lean, 66-hgt);
    gg.stroke();
  }
  var gt2 = new THREE.CanvasTexture(gcv);
  gt2.encoding = THREE.sRGBEncoding;
  MATS.grassTuft = new THREE.MeshStandardMaterial({
    map: gt2, transparent: true, alphaTest: .42, side: THREE.DoubleSide,
    roughness: 1, metalness: 0
  });
  /* P0 风摆：只在实例草簇上生效；用 instanceMatrix 的平移做相位差，
     CPU 每帧只写 GRASS_TIME.value，30 万顶点也不会掉帧。 */
  MATS.grassTuft.onBeforeCompile = function(shader){
    shader.uniforms.uGrassTime = GRASS_TIME;
    shader.vertexShader = 'uniform float uGrassTime;\n' + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n' +
      '#ifdef USE_INSTANCING\n' +
      '  float gPhase = uGrassTime*1.15 + instanceMatrix[3].x*0.73 + instanceMatrix[3].z*0.91;\n' +
      '  transformed.x += sin(gPhase) * 0.045 * max(0.0, position.y);\n' +
      '  transformed.z += cos(gPhase*0.83) * 0.030 * max(0.0, position.y);\n' +
      '#endif');
  };

  done();
}

function makeMat(n){
  var t = TEX[n];
  var cfg = {
    map: t, roughness: .92, metalness: .02,
    bumpMap: t, bumpScale: .018
  };
  if(n==='stone'){ cfg.roughness = .95; cfg.bumpScale = .03; }
  /* v3.5 酉州古城配色（按参考图细调）：
     图2 村寨红褐板壁 / 图3 非遗馆深褐木板墙 / 图1 古城冷灰瓦。
     板壁压深成"桐油旧木"的褐红，窗芯近黑褐（非遗馆花格窗感），瓦冷灰。 */
  if(n==='tile'){ cfg.roughness = .86; cfg.bumpScale = .034; cfg.color = new THREE.Color(0xB4B9B7); }
  if(n==='plaster'){ cfg.roughness = .99; cfg.bumpScale = .004; cfg.color = new THREE.Color(0xE6DFCF); }
  if(n==='brocade'){ cfg.roughness = .78; cfg.bumpScale = .01; }
  if(n==='wood'){ cfg.roughness = .78; cfg.color = new THREE.Color(0x8C6246); }    // 深褐红板壁（旧桐油）
  if(n==='lattice'){ cfg.roughness = .84; cfg.color = new THREE.Color(0x4A362A); } // 近黑褐花格窗芯
  MATS[n] = new THREE.MeshStandardMaterial(cfg);
}

/* ---------- 几何合并器 ---------- */
function MB(){
  this.buckets = {};
  this.stack = [new THREE.Matrix4()];
  this.uvScale = 1.5; // 1.5m 一个纹理循环
}
MB.prototype.top = function(){ return this.stack[this.stack.length-1]; };
MB.prototype.push = function(m){ this.stack.push(this.top().clone().multiply(m)); };
MB.prototype.pop = function(){ this.stack.pop(); };

MB.prototype.addGeo = function(key, geo){
  geo.applyMatrix4(this.top());
  if(!geo.attributes.uv){
    var c = geo.attributes.position.count;
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(c*2), 2));
  }
  (this.buckets[key] = this.buckets[key] || []).push(geo);
};

/* 长方体，UV 按尺寸铺 */
MB.prototype.box = function(w,h,d, x,y,z, key, opt){
  opt = opt || {};
  var g = new THREE.BoxGeometry(w,h,d);
  var s = opt.uvScale || this.uvScale;
  var uv = g.attributes.uv;
  // BoxGeometry 面序：px,nx,py,ny,pz,nz，每面 4 顶点
  var dims = [[d,h],[d,h],[w,d],[w,d],[w,h],[w,h]];
  for(var f=0;f<6;f++){
    var su = dims[f][0]/s, sv = dims[f][1]/s;
    for(var i=0;i<4;i++){
      var idx = f*4+i;
      uv.setXY(idx, uv.getX(idx)*su, uv.getY(idx)*sv);
    }
  }
  var m = new THREE.Matrix4();
  m.makeRotationFromEuler(new THREE.Euler(opt.rotX||0, opt.rotY||0, opt.rotZ||0));
  m.setPosition(x, y, z);
  var prev = this.top().clone();
  this.stack.push(prev.multiply(m));
  this.addGeo(key, g);
  this.stack.pop();
};

MB.prototype.cyl = function(r, h, x,y,z, key, seg){
  /* 7 参数（常规）：(半径, 高, x,y,z, 材质, 段数)
     8 参数（v3.9 兼容重载）：(上半径, 下半径, 高, 材质, x,y,z, 段数)
     real.js 的晒谷竹匾/陶罐/石臼/竹篱笆用的是后者。此前错按 7 参数解析，
     材质 key 变成 0.23/0.62 这类小数、矩阵平移被写入字符串而产出 NaN 几何，
     computeBoundingSphere 会报 "Computed radius is NaN"。 */
  var eight = arguments.length >= 8;
  var rt = r, rb = eight ? h : r, hh = eight ? x : h;
  var k  = eight ? y : key;
  var px = eight ? z : x, py = eight ? key : y, pz = eight ? seg : z;
  var sg = eight ? arguments[7] : seg;
  var g = new THREE.CylinderGeometry(rt, rb, hh, sg||8);
  var m = new THREE.Matrix4(); m.setPosition(px,py,pz);
  var prev = this.top().clone();
  this.stack.push(prev.multiply(m));
  this.addGeo(k, g);
  this.stack.pop();
};

/* v6.3 旋转体：profile = [[r,y],...] 自下而上的剖面（可含内壁回折做中空缸）。
   用 LatheGeometry 车出真实陶缸/陶罐，不再拿圆柱冒充大缸。 */
MB.prototype.lathe = function(profile, x,y,z, key, seg, opt){
  opt = opt || {};
  var pts = profile.map(function(p){ return new THREE.Vector2(p[0], p[1]); });
  var g = new THREE.LatheGeometry(pts, seg || 20);
  var m = new THREE.Matrix4();
  m.makeRotationFromEuler(new THREE.Euler(opt.rotX||0, opt.rotY||0, opt.rotZ||0));
  m.setPosition(x, y, z);
  var prev = this.top().clone();
  this.stack.push(prev.multiply(m));
  this.addGeo(key, g);
  this.stack.pop();
};

/* 任意平面（宽度 w，高度 h），默认竖直朝 +z */
MB.prototype.plane = function(w,h, x,y,z, key, rx,ry,rz, uvScale){
  var g = new THREE.PlaneGeometry(w,h);
  var s = uvScale || this.uvScale;
  var uv = g.attributes.uv;
  for(var i=0;i<uv.count;i++) uv.setXY(i, uv.getX(i)*w/s, uv.getY(i)*h/s);
  var m = new THREE.Matrix4();
  m.makeRotationFromEuler(new THREE.Euler(rx||0, ry||0, rz||0));
  m.setPosition(x,y,z);
  var prev = this.top().clone();
  this.stack.push(prev.multiply(m));
  this.addGeo(key, g);
  this.stack.pop();
};

/* v4.0 任意方向的方木/斜梁：用四元数把 Z 轴对准起终点连线。
   戗脊、翼角、雀替、斜撑、垂花都靠它，避免用 Euler 猜角度造成歪斜。 */
MB.prototype.beam = function(ax,ay,az, bx,by,bz, w,h, key){
  var dx=bx-ax, dy=by-ay, dz=bz-az;
  var len=Math.hypot(dx,dy,dz);
  if(!isFinite(len) || len<1e-4) return;
  var g = new THREE.BoxGeometry(w,h,len);
  var q = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0,0,1), new THREE.Vector3(dx/len,dy/len,dz/len));
  var m = new THREE.Matrix4().compose(
    new THREE.Vector3((ax+bx)/2,(ay+by)/2,(az+bz)/2), q, new THREE.Vector3(1,1,1));
  var prev = this.top().clone();
  this.stack.push(prev.multiply(m));
  this.addGeo(key,g);
  this.stack.pop();
};

MB.prototype.build = function(){
  var group = new THREE.Group();
  var self = this;
  Object.keys(this.buckets).forEach(function(key){
    var geos = self.buckets[key];
    var merged = mergeGeos(geos);
    var mat = MATS[key];
    if(!mat){
      // 数字 key = 直接指定颜色（v3.4 七色布条等小装饰）
      if(/^\d+$/.test(key)) mat = new THREE.MeshStandardMaterial({color:parseInt(key,10), roughness:.85});
      else mat = new THREE.MeshStandardMaterial({color:0x888888});
      MATS[key]=mat;
    }
    var mesh = new THREE.Mesh(merged, mat);
    mesh.castShadow = true; mesh.receiveShadow = true;
    group.add(mesh);
  });
  return group;
};

function mergeGeos(geos){
  var pos=[], nor=[], uv=[], idxArr=[], off=0;
  geos.forEach(function(g){
    var p = g.attributes.position, n = g.attributes.normal, u = g.attributes.uv;
    for(var i=0;i<p.count;i++){
      pos.push(p.getX(i), p.getY(i), p.getZ(i));
      nor.push(n.getX(i), n.getY(i), n.getZ(i));
      uv.push(u.getX(i), u.getY(i));
    }
    if(g.index){
      var ix = g.index.array;
      for(var j=0;j<ix.length;j++) idxArr.push(ix[j]+off);
    } else {
      for(var k=0;k<p.count;k++) idxArr.push(k+off);
    }
    off += p.count;
  });
  var out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos,3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor,3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uv,2));
  out.setIndex(idxArr);
  out.computeBoundingSphere();
  return out;
}

/* ---------- 构件 ---------- */
/* 石台基 */
function plinth(mb, w, d, h, x, y, z){
  mb.box(w, h, d, x, y + h/2, z, 'stone', {uvScale:1.1});
  mb.box(w+0.06, 0.08, d+0.06, x, y + h + 0.04, z, 'stone', {uvScale:1.1});
}

/* 木构架 + 墙板：一面墙（沿 x 或 z） */
function wallPanel(mb, len, hgt, x, y, z, rotY, opt){
  opt = opt || {};
  mb.push(new THREE.Matrix4().makeRotationY(rotY).setPosition(x,y,z));
  // 下槛/上槛
  mb.box(len, .16, .14, 0, .08, 0, 'wood');
  mb.box(len, .18, .16, 0, hgt-.09, 0, 'wood');
  // 立柱（每开间）
  var bays = opt.bays || Math.max(2, Math.round(len/2.4));
  var door = opt.door;   // v3.6 门洞：{w, h} —— 可进入主房一层正面留真门洞
  for(var i=0;i<=bays;i++){
    var bx = -len/2 + i*(len/bays);
    if(door && Math.abs(bx) < door.w/2 + .12) continue;   // 门洞内不落柱
    mb.box(.22, hgt, .22, bx, hgt/2, 0, 'wood');
  }
  // 墙板：木板 / 白墙；有门洞时拆成左右两段 + 门楣上方
  var fill = opt.fill || 'wood';
  if(door){
    var seg = (len - door.w)/2;
    mb.box(seg-.05, hgt-.34, .06, -(door.w/2+seg/2), hgt/2, 0, fill, {uvScale:2.6});
    mb.box(seg-.05, hgt-.34, .06,  (door.w/2+seg/2), hgt/2, 0, fill, {uvScale:2.6});
    mb.box(door.w-.05, hgt-door.h-.34, .06, 0, door.h+(hgt-door.h)/2-.02, 0, fill, {uvScale:2.6});
  } else {
    mb.box(len-.1, hgt-.34, .06, 0, hgt/2, 0, fill, {uvScale:2.6});
  }
  // 窗：深色窗芯 + 木棂条
  if(opt.window !== false){
    var wn = opt.windows || bays-1;
    for(var w2=0; w2<wn; w2++){
      var cx = -len/2 + (len/bays)*(w2+0.5) + (opt.winShift||0);
      if(door && Math.abs(cx) < door.w/2 + .8) continue;  // 门洞两侧留白，不压窗
      var wy = hgt*0.60, ww = Math.min(1.5, len/bays-0.75), wh = Math.min(1.1, hgt*0.40);
      /* v6.1 窗洞内阴影：比窗芯略大的暗底，让窗棂有凹进去的深度，不再像贴在板壁上。 */
      mb.box(ww+.12, wh+.10, .012, cx, wy, .032, 'dark', {uvScale:1.2});
      /* v3.5 深色几何花格窗（非遗馆样式）：近黑褐窗芯打底，木棂浮出成"井字+菱格"。 */
      mb.box(ww, wh, .05, cx, wy, .015, 'lattice', {uvScale:1.6});          // 深色窗芯
      for(var v=1;v<5;v++) mb.box(.038, wh, .075, cx-ww/2+ww*v/5, wy, .055, 'wood');   // 4 竖棂
      for(var hh=1;hh<4;hh++) mb.box(ww, .038, .075, cx, wy-wh/2+wh*hh/4, .055, 'wood'); // 3 横棂
      // 菱格斜棂（X 形交叉，几何花格辨识度）
      var dlen = Math.sqrt(ww*ww + wh*wh)*.92, dAng = Math.atan2(ww, wh);
      mb.box(.032, dlen, .07, cx, wy, .068, 'wood', {rotZ: dAng});
      mb.box(.032, dlen, .07, cx, wy, .068, 'wood', {rotZ:-dAng});
      // 窗框（上亮子 + 下窗台加厚）
      mb.box(.1, wh+.12, .18, cx-ww/2-.05, wy, .02, 'wood');
      mb.box(.1, wh+.12, .18, cx+ww/2+.05, wy, .02, 'wood');
      mb.box(ww+.2, .1, .18, cx, wy+wh/2+.05, .02, 'wood');
      mb.box(ww+.2, .12, .26, cx, wy-wh/2-.06, .04, 'wood');
    }
  }
  /* v4.0 穿斗式木构露明：柱础、两道穿枋、柱头雀替、板壁竖缝、窗下裙板雕花。
     酉州古城「从墙肘到屋檐、从门扇到窗户，精细的雕刻」。 */
  var bayW = len/bays;
  for(var i2=0;i2<=bays;i2++){
    var px2 = -len/2 + i2*bayW;
    if(door && Math.abs(px2) < door.w/2 + .12) continue;
    mb.box(.36,.06,.36, px2, -.005, 0, 'wetStone', {uvScale:.9});      // v6.1 柱脚潮痕
    mb.box(.30,.14,.30, px2, .07, 0, 'stoneBlue', {uvScale:.8});       // 柱础
    // 雀替：柱头两侧各一斜撑，托住上槛
    [-1,1].forEach(function(s){
      mb.beam(px2, hgt-.30, .06, px2+s*.42, hgt-.09, .06,
              .085,.085,'carve');
    });
  }
  [0.34, 0.72].forEach(function(fr){
    mb.box(len+.10,.085,.11, 0, hgt*fr, .035, 'beam', {uvScale:1.4});    // 穿枋
  });
  if(!door){
    var seams = Math.max(4, Math.round(len/.42));
    for(var s2=1;s2<seams;s2++)
      mb.box(.018, hgt-.42, .075, -len/2+s2*(len/seams), hgt/2, .045,
             'beam', {uvScale:1});                                     // 板壁竖缝
  }
  if(opt.window !== false && opt.skirt !== false){
    for(var w3=0;w3<(opt.windows||bays-1);w3++){
      var sx2 = -len/2 + bayW*(w3+.5) + (opt.winShift||0);
      if(door && Math.abs(sx2) < door.w/2 + .8) continue;
      mb.box(Math.min(1.6,bayW-.68), .46, .05, sx2, hgt*.24, .045, 'beam', {uvScale:1.2});
      for(var d2=0;d2<3;d2++)                                            // 菱形雕花
        mb.box(.12,.12,.025, sx2-.42+d2*.42, hgt*.24, .078, 'carve', {rotZ:Math.PI/4});
    }
  }
  mb.pop();
}

/* 挑廊（外挑 + 栏杆）—— v4.0 走栏 + 美人靠 + 垂花柱 + 走马转角。
   土家吊脚楼「优雅的丝檐和宽绰的走栏」「廊外半人高栏杆，内有一大排长凳」。 */
function porch(mb, len, depth, x, y, z, rotY, opt){
  opt = opt || {};
  mb.push(new THREE.Matrix4().makeRotationY(rotY).setPosition(x,y,z));
  // 地板 + 挑梁
  mb.box(len, .1, depth, 0, -.05, depth/2, 'wood', {uvScale:1.2});
  var n = Math.max(2, Math.round(len/2));
  for(var i=0;i<=n;i++){
    var bx = -len/2 + i*(len/n);
    mb.box(.14, .18, depth, bx, -.2, depth/2, 'beam');
    /* 垂花柱（吊瓜）：挑梁端头垂下的短雕柱，吊脚楼标志构件 */
    mb.box(.13, .46, .13, bx, -.42, depth-.09, 'timber');
    mb.cyl(.085, .16, bx, -.70, depth-.09, 'carve', 8);
    mb.beam(bx, -.28, depth*.35, bx, -.02, depth-.08, .07,.07,'beam'); // 斜撑
  }
  // 栏杆：扶手 + 地栿 + 立柱 + 竖棂
  var zr = depth-.06;
  mb.box(len, .08, .08, 0, .95, zr, 'timber');
  mb.box(len, .1, .1, 0, .12, zr, 'beam');
  var posts = Math.max(3, Math.round(len/1.4));
  for(var p=0;p<=posts;p++){
    var px = -len/2 + p*(len/posts);
    mb.box(.1, .95, .1, px, .48, zr, 'beam');
    mb.box(.16,.09,.16, px, 1.01, zr, 'gold', {uvScale:.8});   // 望柱头
  }
  var rails = Math.max(4, Math.round(len/0.22));
  for(var r=1;r<rails;r++){
    var rx = -len/2 + r*(len/rails);
    mb.box(.045, .75, .045, rx, .55, zr, 'timber');
  }
  /* 美人靠：栏杆内侧一条斜靠背 + 坐板，沿走栏陈设 */
  mb.box(len-.16, .07, .34, 0, .60, zr-.28, 'timber', {uvScale:1.1});
  mb.box(len-.16, .34, .055, 0, .78, zr-.46, 'beam', {rotX:.32, uvScale:1.1});
  for(var m2=0;m2<=posts;m2++)
    mb.box(.065,.42,.065, -len/2+.08+m2*(len-.16)/posts, .70, zr-.44, 'carve', {rotX:.32});
  /* 走马转角：栏杆绕到两侧各回 0.75m */
  [-1,1].forEach(function(s){
    mb.box(.08,.08,.80, s*(len/2-.04), .95, zr-.40, 'timber');
    mb.box(.08,.75,.05, s*(len/2-.04), .48, zr-.78, 'timber');
    mb.box(.10,.95,.10, s*(len/2-.04), .48, zr-.78, 'beam');
  });
  if(opt.lanterns){
    opt.lanterns.forEach(function(lx){
      mb.box(.26,.42,.26, lx, .72, zr-.12, 'lantern');
      mb.box(.03,.18,.03, lx, 1.00, zr-.12, 'gold');
    });
  }
  mb.pop();
}

/* 屋顶：双坡（悬山）+ 瓦垄 + 脊 + 檐口 */
function roof(mb, w, d, x, y, z, rotY, opt){
  opt = opt || {};
  var pitch = opt.pitch || .52;
  var oh = opt.overhang || .95;
  var halfD = d/2 + oh;
  var ridgeH = halfD * pitch;
  var W = w + oh*2;
  var slopeLen = Math.sqrt(halfD*halfD + ridgeH*ridgeH);
  var ang = Math.atan2(ridgeH, halfD);
  mb.push(new THREE.Matrix4().makeRotationY(rotY).setPosition(x,y,z));

  // 两坡底板（木望板）
  mb.plane(W, slopeLen, 0, ridgeH/2 - .04, halfD/2, 'wood', -Math.PI/2 + ang, 0, 0, 1.4);
  mb.plane(W, slopeLen, 0, ridgeH/2 - .04, -halfD/2, 'wood', -Math.PI/2 - ang, 0, Math.PI, 1.4);

  // 瓦垄（沿坡向的窄条，等距排列）
  var rows = Math.max(10, Math.round(W / 0.30));
  var step = W / rows;
  for(var i=0;i<rows;i++){
    var bx = -W/2 + (i + .5)*step;
    // 前坡
    mb.box(step*0.92, .055, slopeLen, bx, ridgeH/2 + .02, halfD/2, 'tile',
           {rotX: ang, uvScale:.55});
    // 后坡
    mb.box(step*0.92, .055, slopeLen, bx, ridgeH/2 + .02, -halfD/2, 'tile',
           {rotX: -ang, uvScale:.55});
  }
  // 檐口：压边 + 小青瓦瓦当 + 露明椽头
  [-1,1].forEach(function(sg){
    mb.box(W+.12, .12, .22, 0, .01, sg*halfD, 'beam', {uvScale:1.0});
    var n = Math.round(W/0.30);
    for(var k=0;k<n;k++){
      var cx = -W/2 + (k+.5)*(W/n);
      mb.box(.19,.17,.12, cx, .02, sg*(halfD+.06), 'tileDeep', {uvScale:.4});
    }
    /* v4.0 「司檐悬空」：檐下再出一道短披檐（丝檐），是土家吊脚楼最辨识度的层次。
       椽头一排露明，末端压深色瓦当。 */
    var raf = Math.max(10, Math.round(W/.52));
    for(var r=0;r<raf;r++){
      var rx = -W/2 + (r+.5)*(W/raf);
      mb.box(.075,.085,.60, rx, -.11, sg*(halfD-.10), 'timber', {uvScale:.8});
      mb.box(.11,.10,.10, rx, -.11, sg*(halfD+.14), 'tileDeep', {uvScale:.8});
    }
    mb.box(W+.18,.075,.58, 0, -.42, sg*(halfD-.02), 'timber',
           {uvScale:1.2, rotX:sg*.14});
    mb.box(W+.22,.055,.60, 0, -.37, sg*(halfD-.02), 'tileDeep',
           {uvScale:1.2, rotX:sg*.14});
  });
  // 正脊：脊筒 + 压顶 + 中央宝顶
  mb.box(W+.16, .26, .34, 0, ridgeH+.10, 0, 'tileDeep', {uvScale:.7});
  mb.box(W+.10, .10, .44, 0, ridgeH+.24, 0, 'beam');
  mb.cyl(.10, .26, 0, ridgeH+.40, 0, 'gold', 8);
  // 脊端起翘
  [-1,1].forEach(function(sg){
    mb.box(.42,.34,.36, sg*(W/2+.06), ridgeH+.12, 0, 'tileDeep', {uvScale:.5});
    mb.box(.16,.5,.16, sg*(W/2+.18), ridgeH+.32, 0, 'beam', {rotZ: sg*0.35});
  });
  /* v4.0 戗脊 + 四角翼角上翻（「楼檐翘角上翻如展翼欲飞」）。
     从两端脊头沿 gable 斜下到四个檐角，再向外上方挑出角梁与宝珠。 */
  for(var sx=-1; sx<=1; sx+=2){
    for(var sz=-1; sz<=1; sz+=2){
      var ex = sx*(W/2), ez = sz*halfD;
      mb.beam(ex, ridgeH+.10, 0, ex, .06, ez, .17, .15, 'tileDeep');
      mb.beam(ex, .06, ez, ex+sx*.52, .44, ez+sz*.26, .13, .13, 'beam');
      mb.box(.15,.30,.15, ex+sx*.56, .56, ez+sz*.28, 'tileDeep', {rotZ:-sx*.28});
      mb.cyl(.065,.10, ex+sx*.59, .70, ez+sz*.30, 'tileDeep', 8);
    }
  }
  mb.pop();
}

/* 吊脚支撑柱 */
function stilts(mb, w, d, yTop, yGap, rotY){
  mb.push(new THREE.Matrix4().makeRotationY(rotY));
  var xs = [-w/2+.4, w/2-.4];
  xs.forEach(function(x){
    [-d/2+.4, 0, d/2-.4].forEach(function(z){
      var h = yTop + yGap;
      mb.cyl(.11, h, x, yTop - h/2, z, 'wood', 7);
      // 斜撑
      mb.box(.09, .09, 1.1, x, yTop-0.55, z+.4, 'wood', {rotY:0});
    });
  });
  mb.pop();
}

/* ===========================================================
   v6.3 独立染房 —— 土家靛染作坊
   不套 house() 民居形制：单层高敞门面、前檐全开敞，专为三口大陶缸
   留出操作空间；小青瓦双坡、木板墙、花格窗、黑金「染坊」门匾。
   =========================================================== */
/* 真实大陶缸剖面：鼓腹、收颈、厚唇、内壁回折到底（中空），高约 1.1m、腹径 1.1m */
var VAT_PROFILE = [
  [0,.00],[.30,.00],[.34,.05],[.43,.16],[.51,.33],[.55,.52],
  [.54,.70],[.48,.87],[.42,1.00],[.44,1.06],[.42,1.10],
  [.38,1.10],[.36,1.02],[.40,.87],[.46,.60],[.44,.34],[.36,.16],[.27,.10],[0,.10]
];
/* 小陶罐剖面（染料罐 / 量器） */
var JAR_PROFILE = [
  [0,.00],[.16,.00],[.22,.06],[.27,.20],[.25,.34],[.19,.42],
  [.20,.46],[.17,.46],[.16,.40],[.21,.26],[.17,.08],[0,.06]
];
function dyeHouse(mb, o){
  o = o || {};
  var cx = o.x==null ? 7.0 : o.x, cz = o.z==null ? -6.0 : o.z;
  var w = o.w==null ? 4.2 : o.w, d = o.d==null ? 5.2 : o.d;
  var base = o.y==null ? .17 : o.y;                 // 庭院石板顶面
  var wallH = 3.02;
  mb.push(new THREE.Matrix4().makeTranslation(cx, 0, cz));

  // ① 青石台基 + 踏步（正面朝 +z，即朝主街）
  mb.box(w+.62, .34, d+.62, 0, base-.17, 0, 'stone', {uvScale:1.2});
  mb.box(w+.26, .10, d+.26, 0, base+.03, 0, 'plinth', {uvScale:1.2});
  mb.box(1.9, .12, .62, 0, base+.06, d/2+.42, 'stoneBlue', {uvScale:1});
  var fy = base + .08;

  // ② 四角柱 + 前檐两柱：明间全敞开，看得见室内大缸
  [-1,1].forEach(function(sx){
    [-1,1].forEach(function(sz){
      mb.box(.22, wallH, .22, sx*(w/2-.14), fy+wallH/2, sz*(d/2-.14), 'beam');
      mb.box(.34, .14, .34, sx*(w/2-.14), fy+.07, sz*(d/2-.14), 'stoneBlue', {uvScale:.9});
    });
  });
  [-1,1].forEach(function(sx){
    mb.box(.15, wallH-.30, .15, sx*1.32, fy+(wallH-.30)/2, d/2-.14, 'beam');
  });

  // ③ 墙：两侧木板墙（下半实板 + 上半花格窗），后墙整板
  [-1,1].forEach(function(sx){
    mb.box(.10, 1.35, d-.5, sx*(w/2-.06), fy+.68, 0, 'wood', {uvScale:1.3});
    mb.box(.10, 1.30, d-.5, sx*(w/2-.06), fy+2.05, 0, 'lattice', {uvScale:1.4});
    mb.box(.14, .10, d-.4, sx*(w/2-.06), fy+1.40, 0, 'beam');
    mb.box(.14, .10, d-.4, sx*(w/2-.06), fy+2.72, 0, 'beam');
  });
  mb.box(w-.3, wallH-.30, .10, 0, fy+(wallH-.30)/2, -d/2+.08, 'wood', {uvScale:1.3});
  // 正面两侧短墙 + 花格窗（中央 2.6m 全开敞）
  [-1,1].forEach(function(sx){
    var wx = sx*(w/2-.62);
    mb.box(1.04, 1.25, .10, wx, fy+.63, d/2-.12, 'wood', {uvScale:1.2});
    mb.box(1.04, 1.20, .10, wx, fy+1.98, d/2-.12, 'lattice', {uvScale:1.3});
    mb.box(1.14, .10, .16, wx, fy+1.30, d/2-.12, 'beam');
  });
  // 门楣横枋 + 雀替
  mb.box(w+.10, .26, .30, 0, fy+wallH-.18, d/2-.12, 'beam', {uvScale:1.1});
  [-1,1].forEach(function(sx){
    mb.beam(sx*1.44, fy+wallH-.22, d/2-.10, sx*1.80, fy+wallH-.62, d/2-.10, .14,.12,'carve');
  });

  // ④ 小青瓦双坡屋顶
  roof(mb, w, d, 0, fy+wallH, 0, 0, {pitch:.44, overhang:.78});

  // ⑤ 室内三口真大陶缸（前檐可见），错落摆放
  [[-1.18, .55],[.15,-.28],[1.25,.62]].forEach(function(v, vi){
    var vx=v[0], vz=v[1];
    mb.cyl(.58, .03, vx, fy+.02, vz, 'crockLip', 20);        // 缸底湿痕
    mb.lathe(VAT_PROFILE, vx, fy+.04, vz, 'crock', 24);       // 真陶大缸
    mb.cyl(.385, .025, vx, fy+.96, vz, 'indigo', 20);         // 靛蓝液面
    if(vi!==1) mb.box(.86,.06,.86, vx, fy+1.20, vz-.30, 'wood',
                      {rotZ: vi===0 ? .12 : -.10, uvScale:1}); // 斜靠缸盖
  });

  // ⑥ 煮靛灶台 + 铁锅 + 燃料堆（后部）
  mb.box(1.05, .72, .78, -1.30, fy+.36, -d/2+.72, 'stone', {uvScale:1});
  mb.box(1.18, .10, .90, -1.30, fy+.77, -d/2+.72, 'stoneBlue', {uvScale:1});
  mb.cyl(.36, .20, -1.30, fy+.82, -d/2+.72, 'dark', 18);
  mb.cyl(.30, .03, -1.30, fy+.92, -d/2+.72, 'indigo', 18);
  for(var k=0;k<5;k++) mb.box(.14,.12,.62, -2.05+(k%2)*.20, fy+.08+k*.11, -d/2+.72, 'wood');

  // ⑦ 染案 + 染料罐：板蓝根 / 蓼蓝 / 石灰
  mb.box(1.35, .10, .62, 1.28, fy+.86, -d/2+.78, 'wood', {uvScale:1.2});
  [[.70,-d/2+.55],[1.28,-d/2+.98],[1.86,-d/2+.55]].forEach(function(p){
    mb.box(.09, .82, .09, p[0], fy+.42, p[1], 'wood');
  });
  [0x3E5A6A, 0x5E7C52, 0x8A8372].forEach(function(col,i){
    mb.lathe(JAR_PROFILE, .90+i*.38, fy+.92, -d/2+.78, ''+col, 14);
  });

  // ⑧ 檐下晾布：挂在两侧短墙上、抬高收短，中央明间留空以便看见室内大缸
  [-1,1].forEach(function(s){
    for(var b=0;b<2;b++){
      var bx = s*(1.62+b*.34);
      mb.box(.30, .62, .02, bx, fy+2.28, d/2+.30, 'indigo', {uvScale:1.1});
      mb.box(.34, .04, .05, bx, fy+2.60, d/2+.30, 'wood');
    }
  });

  mb.pop();
  return {x:cx, z:cz, w:w, d:d, y:base, h:fy+wallH};
}

/* ===========================================================
   v6.6 新区域 ②：后坡夜花台
   叙事：白果花「寅时开、卯时谢」，姑娘把开过即谢的花织进锦里。
   台地选在后坡（SHELF_Z 以北），三层青石台 + 汉白玉栏板 + 六角攒尖亭
   + 一夜盛放的白果花丛（自发光花瓣）+ 两盏长明灯。站在这里俯瞰全村。
   =========================================================== */
function nightFlowerTerrace(mb, o){
  o = o || {};
  var cx = o.x==null ? -5.5 : o.x, cz = o.z==null ? -25.5 : o.z;
  var base = o.y==null ? 1.90 : o.y;   // 后坡台地顶面
  mb.push(new THREE.Matrix4().makeTranslation(cx, 0, cz));

  // ① 三层青石台基，逐级收进
  mb.box(9.4, .30, 8.0, 0, base-.15, 0, 'stone', {uvScale:1.6});
  mb.box(8.6, .14, 7.2, 0, base+.06, 0, 'stoneBlue', {uvScale:1.4});
  var fy = base + .13;               // 台面顶

  // ② 南侧出入口踏步（朝村寨，即 +z）
  for(var s=0;s<3;s++) mb.box(2.6, .16, .52, 0, fy-.08-s*.12, 4.0+s*.46, 'stoneBlue', {uvScale:1.0});

  // ③ 汉白玉栏板：三面围合，南侧留口
  function rail(x0,z0,x1,z1){
    var len = Math.hypot(x1-x0, z1-z0), ang = Math.atan2(x1-x0, z1-z0);
    mb.box(len, .62, .16, (x0+x1)/2, fy+.31, (z0+z1)/2, 'lime', {rotY:ang, uvScale:1.1});
    mb.box(len, .08, .26, (x0+x1)/2, fy+.66, (z0+z1)/2, 'stoneBlue', {rotY:ang, uvScale:1.0});
    var n = Math.max(2, Math.round(len/1.5));
    for(var i=0;i<=n;i++){
      var t=i/n, px=x0+(x1-x0)*t, pz=z0+(z1-z0)*t;
      mb.box(.22, .18, .22, px, fy+.75, pz, 'lime', {uvScale:.9});
    }
  }
  rail(-4.2,-3.5, 4.2,-3.5);
  rail(-4.2,-3.5, -4.2,3.5);
  rail( 4.2,-3.5,  4.2,3.5);
  // 南侧两段短栏，中间 2.6 宽开口
  rail(-4.2,3.5, -1.35,3.5);
  rail( 1.35,3.5,  4.2,3.5);

  // ④ 六角攒尖亭（中心偏北，不挡入口视线）
  var px=0, pz=-1.0, pr=1.85, py=fy;
  for(var k=0;k<6;k++){
    var a=k*Math.PI/3, sx=px+Math.cos(a)*pr, sz=pz+Math.sin(a)*pr;
    mb.cyl(.11, 2.65, sx, py+1.32, sz, 'beam', 10);
    mb.box(.28,.12,.28, sx, py+.06, sz, 'stoneBlue', {uvScale:.8});
    // 额枋连相邻柱
    var a2=(k+1)*Math.PI/3, nx=px+Math.cos(a2)*pr, nz=pz+Math.sin(a2)*pr;
    mb.beam(sx,py+2.40,sz, nx,py+2.40,nz, .13,.16, 'carve');
  }
  // 六角顶：每面一片斜瓦坡 + 宝顶
  for(var k2=0;k2<6;k2++){
    var a3=k2*Math.PI/3, a4=(k2+1)*Math.PI/3;
    var sx2=px+Math.cos(a3)*pr, sz2=pz+Math.sin(a3)*pr;
    var nx2=px+Math.cos(a4)*pr, nz2=pz+Math.sin(a4)*pr;
    var mx=(sx2+nx2)/2, mz=(sz2+nz2)/2;
    var eaveR=pr+.42, emx=px+(mx-px)/pr*eaveR, emz=pz+(mz-pz)/pr*eaveR;
    mb.beam(emx,py+2.52,emz, px,py+3.85,pz, .09, 1.9, 'tileDeep');
  }
  mb.cyl(.16,.42, px, py+3.95, pz, 'gold', 10);
  // 亭中石案 + 蒲团
  mb.cyl(.66,.10, px, py+.82, pz, 'stoneBlue', 16);
  mb.cyl(.14,.80, px, py+.42, pz, 'stoneBlue', 10);
  [-1,1].forEach(function(sg){
    mb.cyl(.30,.12, px+sg*1.05, py+.16, pz+.30, 'timber', 12);
  });

  // ⑤ 白果花丛：一圈自发光花簇，寅时开放的意象
  var flowers = [[-3.1,1.6],[-2.4,2.3],[-3.4,2.6],[3.1,1.6],[2.4,2.3],[3.4,2.6],
                 [-3.0,-1.9],[-2.3,-2.7],[3.0,-1.9],[2.3,-2.7]];
  flowers.forEach(function(f, i){
    var fx=f[0], fz=f[1];
    mb.box(.30,.46,.30, fx, fy+.23, fz, 'plinth', {uvScale:.8});   // 花池
    // 一簇 5 片花瓣 + 花心，自发光
    for(var p=0;p<5;p++){
      var pa=p*Math.PI*2/5 + i*.3;
      var pr2=.16;
      mb.box(.20,.02,.12, fx+Math.cos(pa)*pr2, fy+.52+((i+p)%3)*.04, fz+Math.sin(pa)*pr2,
             'petal', {rotY:pa, uvScale:.6});
    }
    mb.cyl(.055,.05, fx, fy+.55, fz, 'gold', 8);
  });
  // 散落花瓣
  for(var d=0; d<24; d++){
    var da=(d*2.399), dr=.8+(d%7)*.42;
    mb.box(.13,.012,.09, Math.cos(da)*dr, fy+.008, Math.sin(da)*dr, 'petal', {rotY:da, uvScale:.5});
  }

  // ⑥ 两盏长明石灯（灯罩自发光，实灯由 real.js 补 PointLight）
  [-1,1].forEach(function(sg){
    var lx=sg*3.5, lz=3.0;
    mb.box(.40,.20,.40, lx, fy+.10, lz, 'stoneBlue', {uvScale:.9});
    mb.box(.20,.92,.20, lx, fy+.66, lz, 'lime', {uvScale:.8});
    mb.box(.44,.10,.44, lx, fy+1.16, lz, 'stoneBlue', {uvScale:.9});
    mb.box(.32,.30,.32, lx, fy+1.36, lz, 'lampWarm', {uvScale:.8});
    mb.box(.46,.09,.46, lx, fy+1.56, lz, 'tileDeep', {uvScale:.9});
  });

  // ⑦  narratively 立一块小石碑（题字由 real.js 用独立贴图 Mesh 补）
  mb.box(.12, 1.30, .84, -2.9, fy+.78, -2.4, 'stoneBlue', {uvScale:1.0});
  mb.box(.30,.14,.98, -2.9, fy+1.46, -2.4, 'stone', {uvScale:.9});

  mb.pop();
  return {x:cx, z:cz, y:fy, h:fy+4.0};
}

/* ===========================================================
   v6.6 新区域 ③：对岸码头（酉溪东岸）
   叙事：白果花锦顺着酉溪运出去，渡口是"花离开寨子"的地方。
   石阶驳岸 + 木栈桥（可站立实体甲板，与 walkHeight 同源）
   + 两条乌篷船 + 吊脚楼货栈 + 竹篓货箱 + 缆桩 + 水上灯影。
   =========================================================== */
function ferryDock(mb, o){
  o = o || {};
  var cx = o.x==null ? 27.0 : o.x, cz = o.z==null ? .7 : o.z;
  var top = o.top==null ? DOCK.top : o.top;
  var x0=DOCK.x0, x1=DOCK.x1, z0=DOCK.z0, z1=DOCK.z1;
  mb.push(new THREE.Matrix4().makeTranslation(cx, 0, cz));

  // ① 木栈桥甲板：与 dockWeight 覆盖区同源（x→z 轴互换后按世界坐标摆放）
  //    DOCK 用世界 x/z 定义，这里换算到以 (cx,cz) 为原点的局部坐标
  var lx0=x0-cx, lx1=x1-cx, lz0=z0-cz, lz1=z1-cz;
  var w=lx1-lx0, d=lz1-lz0, mx=(lx0+lx1)/2, mz=(lz0+lz1)/2;
  mb.box(w, .22, d, mx, top-.11, mz, 'timber', {uvScale:1.4});      // 甲板面
  // 甲板下横梁 + 桩脚（插入水中）
  for(var zz=lz0+.4; zz<lz1; zz+=1.1){
    mb.box(w+.16, .14, .14, mx, top-.30, zz, 'beam', {uvScale:1.0});
  }
  [lx0+.35, lx1-.35].forEach(function(px){
    for(var zz2=lz0+.5; zz2<lz1; zz2+=1.4){
      mb.cyl(.11, 1.7, px, top-1.0, zz2, 'beam', 8);
    }
  });
  // 岸边石砌驳岸（栈桥与岸的接缝，世界 x≈x1）
  mb.box(.9, 1.25, d+.7, lx1+.20, top-.55, mz, 'stone', {uvScale:1.5});
  mb.box(1.1, .14, d+.9, lx1+.20, top+.06, mz, 'stoneBlue', {uvScale:1.2});
  // 下河石阶（码头南端，朝向水中）
  for(var st=0; st<5; st++)
    mb.box(1.5, .16, .46, lx1-1.0, top-.14-st*.13, lz0-.20-st*.42, 'stoneBlue', {uvScale:1.0});

  // ② 木栏杆（栈桥临水一侧，西侧）
  for(var rz=lz0+.6; rz<lz1; rz+=1.5){
    mb.box(.12, .74, .12, lx0+.22, top+.37, rz, 'beam', 8);
  }
  mb.box(.10,.10, d-.6, lx0+.22, top+.72, mz, 'timber', {uvScale:1.0});

  // ③ 两条乌篷船（泊在栈桥西侧水面）
  function boat(bx, bz, rot, scale){
    scale = scale || 1;
    mb.push(new THREE.Matrix4().makeRotationY(rot).
      multiply(new THREE.Matrix4().makeScale(scale,scale,scale)).
      setPosition(bx, 0, bz));
    // 船体：两头尖的梭形（用 lathe 横躺近似 + 甲板）
    mb.box(2.9, .34, .92, 0, -.28, 0, 'hull', {uvScale:1.0});
    mb.box(2.2, .10, .70, 0, -.08, 0, 'timber', {uvScale:.9});
    mb.beam(-1.45,-.28,0, -1.95,-.08,0, .28,.30, 'hull');
    mb.beam( 1.45,-.28,0,  1.95,-.08,0, .28,.30, 'hull');
    // 乌篷：半圆拱（分段木板）
    for(var a=0;a<5;a++){
      var t=a/4, ang=Math.PI*t;
      mb.box(.10, .12, .96, -.55+t*1.5, -.02+Math.sin(ang)*.52, 0,
             'sail', {rotZ: Math.cos(ang)*.9, uvScale:.8});
    }
    // 撑篙
    mb.beam(.9,.10,.2, 1.7,1.4,.45, .06,.06, 'beam');
    mb.pop();
  }
  boat(lx0-1.55, lz0+1.5, .18, 1.0);
  boat(lx0-1.75, lz1-1.6, -.12, .88);

  // ④ 岸上吊脚楼货栈
  house(mb, {x:cx+3.6, z:cz-.4, y:.05, w:6.2, d:4.6, floors:1, stilt:true, baseH:1.0, rotY:-.10});

  // ⑤ 货箱 / 竹篓 / 陶罐 / 缆桩
  var goodsX=lx1+.9;
  [[goodsX,-2.2],[goodsX+.9,-1.2],[goodsX+.2,2.1],[goodsX+1.1,2.6]].forEach(function(g,i){
    mb.box(.62,.58,.58, g[0], top+.18, g[1], 'wood', {uvScale:.9});
    mb.box(.66,.06,.62, g[0], top+.49, g[1], 'beam');
  });
  [[goodsX+.4,-2.8],[goodsX+1.5,1.6]].forEach(function(g){
    mb.lathe(JAR_PROFILE, g[0], top, g[1], 'crock', 14);
  });
  [-2.4,-1.0,.9,2.3].forEach(function(bz2){
    mb.cyl(.13,.62, lx1-.25, top+.20, bz2, 'beam', 10);
    mb.cyl(.20,.08, lx1-.25, top+.54, bz2, 'stoneBlue', 10);
    // 缆绳垂到船
    mb.beam(lx1-.25, top+.48, bz2, lx0-.9, -.05, bz2-.3, .035,.035, 'rope');
  });

  // ⑥ 水上灯：两盏暖色灯罩（实灯由 real.js 补 PointLight）
  [lz0+1.0, lz1-1.0].forEach(function(lz3){
    mb.box(.12,1.9,.12, lx1-.4, top+.95, lz3, 'beam', 8);
    mb.box(.12,.55,.12, lx1-.4, top+2.05, lz3, 'beam');
    mb.box(.34,.34,.34, lx1-.66, top+2.22, lz3, 'lampWarm', {uvScale:.8});
  });

  mb.pop();
  return {x:cx, z:cz, top:top, dock:[x0,x1,z0,z1]};
}

/* 一栋吊脚楼 */
function house(mb, opt){
  opt = opt || {};
  var w = opt.w || 9.6, d = opt.d || 6.2;
  var floors = opt.floors || 2, fh = 2.85;
  var x = opt.x||0, z = opt.z||0, y = opt.y||0, rotY = opt.rotY||0;
  var baseH = opt.baseH==null ? .9 : opt.baseH;
  var DW = 1.9, DH = 2.45;   // v3.6 可进入主房门洞尺寸（墙板留洞 + 门框共用）

  mb.push(new THREE.Matrix4().makeRotationY(rotY).setPosition(x,y,z));

  // 台基
  plinth(mb, w+.7, d+.7, baseH, 0, 0, 0);
  // 吊脚柱（若台基高）
  if(opt.stilt){
    stilts(mb, w, d, 0, baseH, 0);
    // 底层架空：加一层木地板 + 支柱
    mb.box(w+.6, .12, d+.6, 0, baseH+.06, 0, 'wood');
  }

  var y0 = baseH;
  for(var f=0; f<floors; f++){
    var fy = y0 + f*fh;

    // 四面墙：v3.6 可进入主房一层正面留真门洞（door），其余照旧花格窗
    wallPanel(mb, w, fh, 0, fy, d/2, 0, {
      fill:'wood', bays:4, window:true, windows:4,
      /* v3.7：一层正面恢复完整墙——主房不再直接走入，点门走黑屏转场进独立场景。
         v3.6 的真空门洞会造成相机/人物钻进房内穿模，已废止。 */
      door: null
    });
    wallPanel(mb, w, fh, 0, fy, -d/2, Math.PI, {fill:'wood', bays:4, window:true, windows:3});
    wallPanel(mb, d, fh, w/2, fy, 0, Math.PI/2, {fill:'plaster', bays:2, window:f>0});
    wallPanel(mb, d, fh, -w/2, fy, 0, -Math.PI/2, {fill:'plaster', bays:2, window:f>0});

    // 楼板 / 挑廊
    if(f>0){
      porch(mb, w+.4, .95, 0, fy, d/2, 0, {
        lanterns: opt.lanterns ? [ -w/2+1.2, w/2-1.2 ] : null
      });
    }
    // 层间腰枋
    mb.box(w+.12, .14, d+.12, 0, fy+fh-.07, 0, 'wood');
    if(f<floors-1){
      mb.box(w+.5, .1, d+.5, 0, fy+fh, 0, 'wood');
    }
  }

  // 屋顶
  roof(mb, w, d, 0, y0 + floors*fh, 0, 0, {pitch:.44, overhang:.9});

  /* v3.5 一层正立面大门。
     hero = 主房：关闭的双扇花格门（点门 → 黑屏转场 → 独立室内场景，门在场景内播放推开动画），
     配青石门框台阶、黑金匾额（real.js 单独贴文字）、彩色竖幅、红灯笼串 —— 参考酉阳非遗馆立面。
     普通民居：保留关闭的花格门芯。 */
  var doorZ = d/2 + .03;
  if(opt.hero){
    // v3.7：门洞暗底 + 两扇关闭的花格门（实体，不再留可穿行的洞）
    mb.box(DW-.06, DH, .08, 0, y0+DH/2, d/2+.02, 0x1A120C, {uvScale:1});
    [-1,1].forEach(function(sg){
      mb.box(DW/2-.08, DH-.10, .07, sg*(DW/4), y0+DH/2, d/2+.09, 'lattice', {uvScale:1});
      mb.box(.08, DH-.10, .10, sg*(DW/2-.05), y0+DH/2, d/2+.13, 'wood');
      mb.box(DW/2-.08, .09, .10, sg*(DW/4), y0+DH-.10, d/2+.13, 'wood');
      mb.box(DW/2-.08, .09, .10, sg*(DW/4), y0+.05, d/2+.13, 'wood');
      mb.box(.10,.10,.06, sg*.16, y0+DH*.5, d/2+.16, 0xC9A24A);   // 门环
    });
    // 青石门框：左右方柱 + 横枋（图3青石门框台阶）
    [-1,1].forEach(function(sg){
      mb.box(.28, DH+.55, .36, sg*(DW/2+.14), y0+(DH+.55)/2, doorZ+.07, 'stone', {uvScale:.9});
    });
    mb.box(DW+.82, .30, .42, 0, y0+DH+.38, doorZ+.07, 'stone', {uvScale:.9});
    // 青石台阶两级
    mb.box(DW+.9, .15, .66, 0, y0+.09,  doorZ+.30, 'stone', {uvScale:.9});
    mb.box(DW+1.2, .15, .66, 0, y0-.05, doorZ+.64, 'stone', {uvScale:.9});
    // 门楣黑底金字匾额（贴图由 real.js 贴到门洞上方）
    // 打门锤
    [-.72,.72].forEach(function(dx){
      mb.box(.22,.28,.22, dx, y0+DH+.60, doorZ+.14, 'wood', {uvScale:.7});
      mb.box(.14,.14,.14, dx, y0+DH+.70, doorZ+.24, 0xC9A24A, {uvScale:.7});
    });
    // 门顶七色布条
    var ribC = [0xB23A2E,0xD9A441,0x3E6B4F,0x2F5A78,0x8A4A8C,0xC96A32,0xD8C7A0];
    for(var r2=0;r2<7;r2++) mb.box(.06,.34,.02, -.45+r2*.15, y0+DH+.12, doorZ+.18, ribC[r2%ribC.length], {uvScale:.5});
    // 彩色竖幅（图3非遗馆门侧粉/黄/蓝/紫竖幅）
    var bans = [0xE06A8A,0xE8C24A,0x4E9ABE,0xB984CE];
    [-1,1].forEach(function(sg){
      for(var q=0;q<2;q++){
        var bx2 = sg*(DW/2+.70+q*.42);
        mb.box(.34, 2.0, .04, bx2, y0+1.72, doorZ+.12, bans[(q+(sg>0?2:0))%4], {uvScale:1});
        mb.box(.40,.09,.12, bx2, y0+2.75, doorZ+.12, 0xC9A24A);   // 竖幅上轴
        mb.box(.40,.09,.12, bx2, y0+.70,  doorZ+.12, 0xC9A24A);   // 竖幅下轴
      }
    });
    // 红灯笼串：门两侧各一串四只（图3非遗馆檐下灯笼）
    [-1,1].forEach(function(sg){
      var lx = sg*(DW/2+1.58);
      for(var li=0;li<4;li++){
        var ly = y0+3.55-li*.52;
        mb.cyl(.19,.28, lx, ly, doorZ+.18, 'lantern', 10);
        mb.cyl(.08,.06, lx, ly+.17, doorZ+.18, 0xC9A24A, 8);       // 灯笼金顶
        mb.box(.05,.10,.05, lx, ly-.20, doorZ+.18, 0xC9A24A);       // 灯笼穗
      }
    });
  } else {
    mb.box(1.25, 2.15, .1, 0, y0+1.08, doorZ, 'lattice', {uvScale:1.0});
    mb.box(.14, 2.3, .16, -.72, y0+1.15, doorZ+.01, 'wood');
    mb.box(.14, 2.3, .16,  .72, y0+1.15, doorZ+.01, 'wood');
    mb.box(1.6, .16, .16, 0, y0+2.3, doorZ+.01, 'wood');
    [-.66,.66].forEach(function(dx){
      mb.box(.20,.26,.20, dx, y0+2.44, doorZ+.07, 'wood', {uvScale:.7});
      mb.box(.13,.13,.13, dx, y0+2.52, doorZ+.16, 0xC9A24A, {uvScale:.7});
    });
    var ribC2 = [0xB23A2E,0xD9A441,0x3E6B4F,0x2F5A78,0x8A4A8C,0xC96A32,0xD8C7A0];
    for(var r3=0;r3<7;r3++) mb.box(.06,.30,.02, -.45+r3*.15, y0+2.10, doorZ+.12, ribC2[r3%ribC2.length], {uvScale:.5});
    mb.box(1.5, .16, .5, 0, y0+.08, doorZ+.13, 'stone', {uvScale:.8});
  }

  /* ================= v4.0 酉州古城民居立面精修 ================= */
  /* ① 一层门脸「司檐」：主檐之下再出一重短披檐，遮门挡雨，吊脚楼典型层次 */
  (function(){
    var ey = y0 + 2.62, ez = d/2 + .46;
    mb.box(w+1.10, .085, .92, 0, ey, ez, 'timber', {uvScale:1.2, rotX:.11});
    mb.box(w+1.16, .055, .94, 0, ey+.065, ez, 'tileDeep', {uvScale:1.2, rotX:.11});
    var rn2 = Math.max(8, Math.round((w+1)/.50));
    for(var q2=0;q2<rn2;q2++){
      var qx = -(w+1)/2 + (q2+.5)*((w+1)/rn2);
      mb.beam(qx, ey-.06, d/2-.05, qx, ey-.16, d/2+.82, .065,.065,'beam');
    }
    [-1,1].forEach(function(s){
      mb.beam(s*(w/2+.28), ey-.30, d/2-.02, s*(w/2+.28), ey-.02, d/2+.42,
              .09,.09,'carve');   // 披檐斜撑
    });
    // 门枕石 + 阶条石
    mb.box(DW+1.5, .10, .34, 0, y0-.02, d/2+.92, 'stoneBlue', {uvScale:1});
    [-1,1].forEach(function(s){
      mb.box(.30,.22,.48, s*(DW/2+.10), y0+.09, d/2+.10, 'stoneBlue', {uvScale:.8});
    });
  })();

  /* ② 山墙穿斗构架露明：白墙上立柱、穿枋、斜撑外露，不做整片死白墙 */
  for(var s3=-1; s3<=1; s3+=2){
    var gx = s3*(w/2+.035);
    for(var f2=0; f2<floors; f2++){
      var fy2 = y0 + f2*fh;
      for(var c2=0;c2<=2;c2++){
        var cz = -d/2 + c2*(d/2);
        mb.box(.10, fh, .10, gx, fy2+fh/2, cz, 'beam');
      }
      [0.30,0.72].forEach(function(fr){
        mb.box(.10, .085, d+.04, gx, fy2+fh*fr, 0, 'beam');
      });
    }
  }
  /* ③ 封火墙（马头墙）：部分民居山墙做两级阶梯，古城街景天际线错落 */
  if(opt.gable){
    for(var s4=-1; s4<=1; s4+=2){
      var bx3 = s4*(w/2+.02);
      for(var st=0; st<2; st++){
        var zz = -d/2 + st*(d/2);
        var hh = y0+floors*fh + (st===0?.80:.30);
        mb.box(.20, hh, d/2-.06, bx3, hh/2, zz+d/4, 'lime', {uvScale:1.4});
        mb.box(.34,.12,d/2+.02, bx3, hh+.04, zz+d/4, 'tileDeep', {uvScale:1});
      }
    }
  }
  /* ④ 檐下两盏灯笼（普通民居；hero 已有一串） */
  if(!opt.hero){
    [-1,1].forEach(function(s){
      var lx2 = s*(w/2-1.15);
      mb.cyl(.16,.30, lx2, y0+floors*fh-.20, d/2+.36, 'lantern', 10);
      mb.box(.04,.12,.04, lx2, y0+floors*fh-.40, d/2+.36, 0xC9A24A);
    });
  }

  mb.pop();
  return {w:w, d:d, h:baseH + floors*fh + 1.2};
}

/* 挡土墙 / 石阶 */
function retaining(mb, len, h, x,y,z, rotY){
  mb.push(new THREE.Matrix4().makeRotationY(rotY).setPosition(x,y,z));
  mb.box(len, h, .5, 0, h/2, 0, 'stone', {uvScale:2.8});
  mb.box(len+.2, .12, .62, 0, h+.06, 0, 'stone', {uvScale:2.8});
  mb.pop();
}
function stairFlight(mb, w, steps, rise, run, x,y,z, rotY){
  mb.push(new THREE.Matrix4().makeRotationY(rotY).setPosition(x,y,z));
  for(var i=0;i<steps;i++){
    mb.box(w, rise*(i+1), run, 0, rise*(i+1)/2, -i*run, 'stone', {uvScale:1.0});
  }
  mb.pop();
}

/* ---------- 地形 ---------- */
function terrain(size, seg, heightFn){
  _terrain = {size:size, seg:seg, step:size/seg, half:size/2, h:heightFn};
  var g = new THREE.PlaneGeometry(size, size, seg, seg);
  g.rotateX(-Math.PI/2);
  var p = g.attributes.position;
  var step = size/seg;
  var colors = new Float32Array(p.count*3);
  for(var i=0;i<p.count;i++){
    var x = p.getX(i), z = p.getZ(i);
    p.setY(i, heightFn(x,z));
    /* P0 顶点色：只改颜色不改几何 → terrainHeight 贴地解算完全不受影响。
       坡度→土色，河岸→冷湿色，石板/基座→灰化，避免全图一张平铺草绿。 */
    var dhx=(heightFn(x+step,z)-heightFn(x-step,z))/(2*step);
    var dhz=(heightFn(x,z+step)-heightFn(x,z-step))/(2*step);
    var slope=Math.min(1, Math.hypot(dhx,dhz)/0.55);
    var rw=Math.min(1, Math.max(0, riverWeight(x,z)));
    var pw=Math.min(1, Math.max(0, Math.max(paveWeight(x,z), hallBaseWeight(x,z))));
    var r=.94, gg=1.0, b=.90;
    var e=slope*.52;
    r+=(.80-r)*e; gg+=(.76-gg)*e; b+=(.62-b)*e;
    var w=rw*.62;
    r+=(.66-r)*w; gg+=(.84-gg)*w; b+=(.78-b)*w;
    var q=pw*.55;
    r+=(.86-r)*q; gg+=(.88-gg)*q; b+=(.86-b)*q;
    colors[i*3]=r; colors[i*3+1]=gg; colors[i*3+2]=b;
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors,3));
  g.computeVertexNormals();
  var uv = g.attributes.uv;
  for(var j=0;j<uv.count;j++) uv.setXY(j, uv.getX(j)*size/2.6, uv.getY(j)*size/2.6);
  var mat = new THREE.MeshStandardMaterial({
    map: GRASS_TEX, roughness: .97, metalness: 0, color: 0xA0AA92,
    bumpMap: GRASS_TEX, bumpScale: .006, vertexColors: true
  });
  var m = new THREE.Mesh(g, mat);
  m.receiveShadow = true;
  return m;
}
/* 地形三角网格的真实插值高度——与渲染用 PlaneGeometry 完全同一套剖分。
   所有贴地对象（玩家/NPC/道具/软影）用它，而不是解析 heightFn，
   否则解析值与网格面在台阶/起伏处最大差可达 0.36 单位≈80cm，导致陷地。 */
function terrainHeight(x,z){
  if(!_terrain) return 0;
  var t=_terrain, step=t.step, half=t.half, seg=t.seg, h=t.h;
  var fx=(x+half)/step, fz=(z+half)/step;   // PlaneGeometry 顶点: x=-half+i*step, z=-half+j*step
  var i=Math.floor(fx), j=Math.floor(fz);
  if(i<0||j<0||i>=seg||j>=seg) return h(x,z); // 网格外回退解析
  var tx=fx-i, tz=fz-j;
  var x0=-half+i*step, z0=-half+j*step;
  var h00=h(x0,z0), h10=h(x0+step,z0), h01=h(x0,z0+step), h11=h(x0+step,z0+step);
  // PlaneGeometry 每格三角剖分: (00,10,01) 与 (10,11,01)，对角 tx+tz=1
  return (tx+tz<=1) ? (h00*(1-tx-tz)+h10*tx+h01*tz)
                    : (h10*(1-tz)+h01*(1-tx)+h11*(tx+tz-1));
}

/* 石阶实体顶面高度 —— 与 real.js 的 stairFlight(mb,STAIRW*2,7,.272,.40,0,0,SHELF_Z+1.7)
   完全同一套几何。角色/讲解员走后坡石阶时必须踩在这个高度上，
   否则按平滑斜坡 terrainHeight 贴地会比石阶顶面低 23~64cm，脚陷进石体。
   返回 null 表示不在石阶覆盖范围。 */
var STAIR = { halfW:1.8, zStart:-12.3, rise:0.272, run:0.40, steps:7 };
function stairTopHeight(x,z){
  var s=STAIR;
  if(Math.abs(x) > s.halfW) return null;
  // 每级 box 顶面 = rise*(i+1)，中心 z = zStart - i*run，覆盖 z ± run/2
  var i = Math.round((s.zStart - z)/s.run);
  if(i<0 || i>=s.steps) return null;
  var zc = s.zStart - i*s.run;
  if(z > zc + s.run/2 + 0.02 || z < zc - s.run/2 - 0.02) return null;
  return s.rise*(i+1);
}
/* 庭院实体铺装顶面 —— 与 real.js 的庭院石板几何一致。
   石板 mb.box(27,.22,32, 2.0,.06,4.0) 顶面 y=0.17，覆盖 x∈[-11.5,15.5] z∈[-12,20]。
   角色出生点 (3.5,20) 就在石板上：地形约 0.06、石板顶 0.17，按地形贴地会陷 11cm。
   返回 0..1 的覆盖权重（边缘 0.3 宽平滑过渡，避免走出石板瞬间下沉）。 */
var PAVE = {x0:-11.5, x1:15.5, z0:-12.0, z1:20.0, top:0.17};
function paveWeight(x,z){
  var p=PAVE;
  var dx=Math.min(x-p.x0, p.x1-x), dz=Math.min(z-p.z0, p.z1-z);
  var d=Math.min(dx,dz);                 // >0 在石板内，<0 在外
  if(d<-0.3) return 0;
  if(d>=0) return 1;
  var t=(d+0.3)/0.3; return t*t*(3-2*t); // 边缘平滑过渡
}
/* 展厅混凝土基座顶面 —— 与 real.js exhibitionHall 的基座几何一致：
   mb.box(w+2.4, .45, d+2.4, 0, hallY+.22, 0)，中心 hallY+.22、高 .45 → 顶面 hallY+.445，
   hallY = groundY(HALL_X,HALL_Z)-.06。覆盖 x∈[cx±(w+2.4)/2], z∈[cz±(d+2.4)/2]。
   讲解员小周站在 (-8.9,16.15) 正落在此基座上：基座顶≈0.35，庭院石板仅 0.17，
   只按石板贴地会陷基座 18cm——这正是"小周脚陷地"的根因。 */
var HALL_BASE = {cx:-13.5, cz:10.0, halfW:(15+2.4)/2, halfD:(10.5+2.4)/2, _top:null};
function hallBaseTop(){
  if(HALL_BASE._top===null) HALL_BASE._top = terrainHeight(HALL_BASE.cx,HALL_BASE.cz) - 0.06 + 0.445;
  return HALL_BASE._top;
}
function hallBaseWeight(x,z){
  var b=HALL_BASE;
  var dx=Math.min(x-(b.cx-b.halfW), (b.cx+b.halfW)-x);
  var dz=Math.min(z-(b.cz-b.halfD), (b.cz+b.halfD)-z);
  var d=Math.min(dx,dz);                    // >0 在基座内，<0 在外
  if(d<-0.28) return 0;
  if(d>=0) return 1;
  var t=(d+0.28)/0.28; return t*t*(3-2*t);  // 基座边缘平滑过渡
}

/* 统一贴地高度（与所有实体地面一致）：
   展厅基座 > 石阶实体 > 庭院石板/压边 > 地形三角网格。
   石阶入口前做预抬升：脚尖探出约 0.2 单位，到台阶才抬脚会插进第一级石体。 */
function walkHeight(x,z){
  /* v3.9 石桥面：河槽地形在此下沉，桥是硬边实体，优先返回桥面高度 */
  if(bridgeWeight(x,z)>0.5) return BRIDGE.top;
  /* v6.6 对岸码头木栈桥：河滩地形下沉，码头栈台为硬边实体，顶面对齐桥面 */
  if(dockWeight(x,z)>0.5) return DOCK.top;
  var s=STAIR;
  if(Math.abs(x)<=s.halfW){
    var st=stairTopHeight(x,z);
    if(st!==null) return st;
    var zEntry=s.zStart+s.run/2;              // -12.10
    if(z>zEntry && z<zEntry+0.22){
      var t=(zEntry+0.22-z)/0.22; t=t*t*(3-2*t);
      return terrainHeight(x,z)*(1-t) + s.rise*t;
    }
  }
  var g=terrainHeight(x,z);
  var bw=hallBaseWeight(x,z);
  if(bw>0){ var bt=Math.max(hallBaseTop(),g); g=g*(1-bw)+bt*bw; }   // 基座顶（硬边实体）
  var pw=paveWeight(x,z);
  if(pw>0) return g*(1-pw) + Math.max(PAVE.top, g)*pw;              // 石板区踩石面 0.17，边缘平滑
  return g;
}

/* 草簇网格：两片交叉，法线朝上（避免侧面发黑） */
function tuftGeo(w, h){
  var a = new THREE.PlaneGeometry(w, h);
  var b = new THREE.PlaneGeometry(w, h);
  a.translate(0, h/2, 0);
  b.rotateY(Math.PI/2); b.translate(0, h/2, 0);
  function merge2(x, y){
    var p1 = x.attributes.position.array, p2 = y.attributes.position.array;
    var n1 = x.attributes.normal.array, n2 = y.attributes.normal.array;
    var u1 = x.attributes.uv.array, u2 = y.attributes.uv.array;
    var i1 = x.index.array, i2 = y.index.array;
    var pos = Array.prototype.slice.call(p1).concat(Array.prototype.slice.call(p2));
    var nor = new Array(pos.length);
    for(var i=0;i<nor.length;i+=3){ nor[i]=0; nor[i+1]=1; nor[i+2]=0; }
    var uv = Array.prototype.slice.call(u1).concat(Array.prototype.slice.call(u2));
    var idx = Array.prototype.slice.call(i1);
    var off = p1.length/3;
    for(var j=0;j<i2.length;j++) idx.push(i2[j]+off);
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos,3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor,3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv,2));
    g.setIndex(idx);
    return g;
  }
  return merge2(a, b);
}

/* 低模树 */
function tree(scale, tint){
  var g = new THREE.Group();
  var trunkMat = new THREE.MeshStandardMaterial({color:0x5A4632, roughness:.95});
  var leafMat = new THREE.MeshStandardMaterial({color:tint||0x4C6338, roughness:.92, flatShading:true});
  var tr = new THREE.Mesh(new THREE.CylinderGeometry(.12*scale,.2*scale,2.2*scale,6), trunkMat);
  tr.position.y = 1.1*scale; tr.castShadow = true; g.add(tr);
  var rnd = 99;
  for(var i=0;i<7;i++){
    rnd = (rnd*16807)%2147483647;
    var a = (i/7)*6.283 + (rnd%100)/100;
    var rr = (0.6 + (rnd%70)/100) * scale;
    var s = new THREE.Mesh(new THREE.IcosahedronGeometry((0.9 + (rnd%50)/100)*scale, 1), leafMat);
    s.position.set(Math.cos(a)*rr, 2.3*scale + (rnd%60)/100*scale, Math.sin(a)*rr);
    s.castShadow = true; s.receiveShadow = true;
    g.add(s);
  }
  return g;
}

/* 水面 */
function water(w, d){
  var g = new THREE.PlaneGeometry(w, d, 1, 1);
  g.rotateX(-Math.PI/2);
  var mat = new THREE.MeshStandardMaterial({
    color:0x2B4451, roughness:.16, metalness:.55,
    transparent:true, opacity:.92
  });
  var m = new THREE.Mesh(g, mat);
  m.receiveShadow = false;
  return m;
}

/* ===========================================================
   v3.9 酉溪（河流）/ 酉州古城青石板街 / 沿街铺面
   GitHub 方法参考（详见 03_docs 记录）：
     hxtnv/citygen                river/village 性格城镇、主街+不等距巷道、临街 frontage
     threejs-city                 tensor field 沿水岸/等高线避让水面、FlattenPath 压平道路
     aceliuchanghong/suzhou-in-miniature  按材质合并静态几何、程序化法线水面、水域边界检测
     fatasia/within               沿河路线串起店铺/桥/城门、merged geometry、自定义水 shader
     threejs-water                河流流向沿坡度、flow-map 波纹、waterAt 查询
     lhlGitHub/threejs-architecture-effects  中式古建构件参数化
   =========================================================== */
var RIVER = { z0:-12, z1:28, base:21, amp:1.2, freq:.09,
              halfW:3.2, level:-.55, depth:1.05, edge:1.4 };
function riverCenter(z){ return RIVER.base + RIVER.amp*Math.sin(z*RIVER.freq); }
/* 河道覆盖权重：1=河心，0=岸外；边缘 1.7m 平滑过渡，避免地形网格出现断崖 */
function riverWeight(x,z){
  if(z<RIVER.z0 || z>RIVER.z1) return 0;
  var d=Math.abs(x-riverCenter(z));
  if(d>RIVER.halfW+RIVER.edge) return 0;
  if(d<=RIVER.halfW-.3) return 1;
  var t=(RIVER.halfW+RIVER.edge-d)/(.3+RIVER.edge);
  return t*t*(3-2*t);
}
function riverDepth(x,z){ return RIVER.depth*riverWeight(x,z); }
/* 石桥：主街东端跨河。桥面与庭院石板同高，供 walkHeight 硬边贴地 */
var BRIDGE = {x0:17.2, x1:25.0, z0:-2.0, z1:2.0, top:.19};
function bridgeWeight(x,z){
  var b=BRIDGE;
  var dx=Math.min(x-b.x0,b.x1-x), dz=Math.min(z-b.z0,b.z1-z);
  var d=Math.min(dx,dz);
  if(d<-.25) return 0;
  if(d>=0) return 1;
  var t=(d+.25)/.25; return t*t*(3-2*t);
}
function bridgeTop(){ return BRIDGE.top; }

/* v6.6 对岸码头木栈桥：硬边实体甲板，玩家可站立不落水。
   世界坐标矩形 x∈[24.8,30.6] z∈[-2.5,3.9]，与 ferryDock 几何同源。 */
var DOCK = {x0:24.8, x1:30.6, z0:-2.5, z1:3.9, top:.19};
function dockWeight(x,z){
  var d=DOCK;
  var dx=Math.min(x-d.x0, d.x1-x), dz=Math.min(z-d.z0, d.z1-z);
  var dd=Math.min(dx,dz);
  if(dd<-.2) return 0;
  if(dd>=0) return 1;
  var t=(dd+.2)/.2; return t*t*(3-2*t);
}

MATS.street = new THREE.MeshStandardMaterial({
  color:0x737C79, roughness:.91, metalness:.02,
  map: MATS.pave ? MATS.pave.map : null,
  bumpMap: MATS.pave ? MATS.pave.bumpMap : null, bumpScale:.018
});
/* P0 石板色阶：同材质不同色，靠 MB 分桶合批，draw call 只多 3 个 */
MATS.wetStone = MATS.street.clone();
MATS.wetStone.color = new THREE.Color(0x5D6A69); MATS.wetStone.roughness = .78; MATS.wetStone.bumpScale = .012;
MATS.streetWarm = MATS.street.clone();
MATS.streetWarm.color = new THREE.Color(0x7C7F77);
MATS.streetCool = MATS.street.clone();
MATS.streetCool.color = new THREE.Color(0x6D7678);
MATS.bridgeStone = MATS.street.clone();
MATS.bridgeStone.color = new THREE.Color(0x7F857E); MATS.bridgeStone.roughness = .88;
MATS.riverStone = new THREE.MeshStandardMaterial({
  color:0x6C6B62, roughness:.97, metalness:0,
  map: MATS.pave ? MATS.pave.map : null,
  bumpMap: MATS.pave ? MATS.pave.bumpMap : null, bumpScale:.03
});
MATS.hangCloth = new THREE.MeshStandardMaterial({
  color:0xB23A2E, roughness:.88, metalness:0, side:THREE.DoubleSide
});

/* ===========================================================
   v4.0 酉州古城形制精修材质
   形制依据（酉阳桃花源景区/百度百科/携程游记）：土家吊脚楼「小青瓦、
   花格窗、司檐悬空、木栏扶手、走马转角、楼檐翘角上翻如展翼欲飞」；
   酉州古城「依山而建、青砖碧瓦、雕梁画栋、城楼翘角飞檐、旌旗飞扬、
   店铺林立」，35 栋吊脚楼沿 1.3 km 青石板街排布。
   =========================================================== */
(function(){
  function solid(c, rough, metal){
    return new THREE.MeshStandardMaterial({
      color:c, roughness:rough==null?.90:rough, metalness:metal||0
    });
  }
  MATS.tileDeep  = solid(0x465155, .88);        // 小青瓦：戗脊、翼角、瓦当、脊饰
  MATS.beam      = solid(0x5B3A26, .84);        // 桐油旧木：梁枋、穿枋、门框、角梁
  MATS.timber    = solid(0xA0764B, .86);        // 杉木新料：椽子、栏杆、铺板门
  MATS.carve     = solid(0x33231A, .80);        // 深雕：雀替、垂花柱、花格窗芯
  MATS.lime      = solid(0xEAE2D0, .98);        // 石灰白：封火墙、照壁
  MATS.gold      = solid(0xC9A24A, .52, .18);   // 金漆：匾额框、门环、门簪
  MATS.stoneBlue = solid(0x87949A, .96);        // 青石：桥栏、柱础、门枕、阶条
  /* v6.3 染房专用：真实陶缸釉面（褐胎酱釉 + 靛渍），不复用青石材质 */
  MATS.crock     = solid(0x7A4A32, .72);        // 陶缸外壁
  MATS.crockLip  = solid(0x5E3826, .60);        // 缸口厚唇（磨亮）
  MATS.indigo    = solid(0x1E3448, .55);        // 缸内靛液
  /* v6.6 夜花台 / 对岸码头专用细节材质。fx.applyMats 只接管同名键，这些保持独立。 */
  MATS.bloom  = new THREE.MeshStandardMaterial({color:0xF3F1E2, emissive:0x879A72, emissiveIntensity:.42, roughness:.72, side:THREE.DoubleSide});
  MATS.petal  = new THREE.MeshStandardMaterial({color:0xE9EDE0, emissive:0x9FB08A, emissiveIntensity:.38, roughness:.82, side:THREE.DoubleSide});
  MATS.rope   = solid(0xB9A177, .95);           // 缆绳 / 棕索
  MATS.hull   = solid(0x4A3426, .88);           // 乌篷船船体桐油木
  MATS.sail   = solid(0xD8CDB0, .90);           // 船篷旧帆布
  MATS.lampWarm = new THREE.MeshStandardMaterial({color:0xFFD9A0, emissive:0xFF9B42, emissiveIntensity:1.15, roughness:.55});
})();

var _riverMat = null;
/* 带状水面：沿弯曲中心线采样，UV.y 沿流向，shader 里叠加多层顺流波纹。
   （对应 threejs-water 的 flow-map 与 suzhou 的程序化法线水面，简化为片元波纹） */
function river(){
  var seg=80, half=RIVER.halfW-.12;
  var pos=[], uvs=[], idx=[];
  for(var i=0;i<=seg;i++){
    var z=RIVER.z0+(RIVER.z1-RIVER.z0)*i/seg;
    var cx=riverCenter(z);
    pos.push(cx-half,RIVER.level,z, cx+half,RIVER.level,z);
    var v=(z-RIVER.z0)/6;
    uvs.push(0,v, 1,v);
    if(i<seg){ var a=i*2; idx.push(a,a+1,a+2, a+1,a+3,a+2); }
  }
  var g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2));
  g.setIndex(idx); g.computeVertexNormals(); g.computeBoundingSphere();
  var mat=new THREE.ShaderMaterial({
    /* v3.91：收敛水面高光。原版 uSun 近白 + 0.26 glint 会在斜俯视下形成
       过亮的白色宽条，像瓷砖；改为青碧深色底 + 细密弱闪，接近酉溪山溪水色。 */
    uniforms:{ uTime:{value:0}, uDeep:{value:new THREE.Color(0x18363C)},
               uShallow:{value:new THREE.Color(0x3E7C86)}, uSun:{value:new THREE.Color(0xAFCBD0)},
               uFoam:{value:new THREE.Color(0xB9D0CB)} },
    vertexShader:'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader:[
      'uniform float uTime; uniform vec3 uDeep; uniform vec3 uShallow; uniform vec3 uSun; uniform vec3 uFoam;',
      'varying vec2 vUv;',
      'void main(){',
      '  float t=uTime;',
      '  float w1=sin(vUv.y*20.0 - t*1.7 + sin(vUv.x*8.0)*0.8);',
      '  float w2=sin(vUv.y*41.0 - t*2.6 + vUv.x*13.0);',
      '  float w3=sin(vUv.x*27.0 + t*0.8);',
      '  float wave=w1*0.5+w2*0.28+w3*0.12;',
      '  float edge=abs(vUv.x-0.5)*2.0;',
      '  vec3 col=mix(uDeep,uShallow,clamp(0.26+wave*0.10+edge*0.20,0.0,1.0));',
      '  col*=0.965+0.055*w1*w2;',
      '  float shore=smoothstep(0.70,1.0,edge);',
      '  float foamWave=sin(vUv.y*54.0 - t*2.2 + wave*4.0)*0.5+0.5;',
      '  col=mix(col,uFoam,shore*foamWave*0.20);',
      '  float glint=pow(max(0.0,w1*0.5+0.5),14.0)*0.055;',
      '  col=mix(col,uSun,glint);',
      '  gl_FragColor=vec4(col,0.92+shore*0.05);',
      '}'
    ].join('\n'),
    transparent:true, side:THREE.DoubleSide, depthWrite:true
  });
  _riverMat=mat;
  var m=new THREE.Mesh(g,mat); m.renderOrder=1;
  return m;
}
function tickRiver(t){ if(_riverMat) _riverMat.uniforms.uTime.value=t; }

/* 青石板主街：路基 + 不等长石板（citygen 不等距巷道感）+ 两侧排水明沟。
   贴地仍由 PAVE 负责，这里只叠视觉层，不改地面高度 → 不会造成陷脚。 */
function street(mb, o){
  o=o||{};
  var x0=o.x0==null?-10:o.x0, x1=o.x1==null?17.5:o.x1;
  var zc=o.z||0, hw=(o.w||4.6)/2, top=o.top==null?.205:o.top;
  var L=x1-x0, cx=(x0+x1)/2;
  mb.box(L,.05,hw*2,cx,top-.025,zc,'street',{uvScale:2.4});
  var x=x0, rnd=7919;
  while(x<x1-.05){
    rnd=(rnd*16807)%2147483647;
    var seg=Math.min(.72+(rnd%55)/100*.62, x1-x);
    var tone = rnd%11;
    var stoneKey = tone===0 ? 'wetStone' : (tone<4 ? 'streetWarm' : (tone<8 ? 'streetCool' : 'street'));
    for(var c=0;c<3;c++){
      var zw=hw*2/3;
      mb.box(seg-.04,.032,zw-.055, x+seg/2, top+.016, zc-hw+zw*(c+.5),
             tone===c%3 ? stoneKey : ((tone+c)%7===0 ? 'wetStone' : 'streetCool'), {uvScale:1.3});
    }
    x+=seg;
  }
  [-1,1].forEach(function(s){
    mb.box(L,.05,.30,cx,top-.004,zc+s*(hw+.17),'riverStone',{uvScale:1.5});
  });
}

/* 沿街铺面：v4.0 按酉州古城「店铺林立」的实景精修——
   可拆卸铺板门、门楣匾额、楹联、柜台格栅、幌子横杆、挑檐椽头、阶条石。
   参考用户图3「酉阳非遗馆」黑木立面与古城南城传统商铺形制。 */
function shopFront(mb, o){
  o=o||{};
  var x=o.x||0, z=o.z||0, w=o.w||5, d=o.d||2.8, h=o.h||3.15;
  var face=o.face||1;
  var banner=o.banner||0xB984CE;
  var kind=o.kind||'brocade';
  mb.push(new THREE.Matrix4().makeRotationY(o.rotY||0).setPosition(x,0,z));
  // 台基 + 阶条石 + 门枕
  mb.box(w+.3,.24,d+.3,0,.10,0,'stone',{uvScale:1.2});
  mb.box(w+.5,.08,.40,0,.20,face*(d/2+.34),'stoneBlue',{uvScale:1});
  // 后墙 + 两侧山墙
  mb.box(w,h,.12,0,h/2+.22,-d/2,'wood',{uvScale:1.6});
  [-1,1].forEach(function(s){
    mb.box(.16,h,d,s*(w/2-.08),h/2+.22,0,'wood',{uvScale:1.4});
    // 山墙穿斗露明
    [0,-d/4,d/4].forEach(function(cz){
      mb.box(.09,h,.09,s*(w/2+.01),h/2+.22,cz,'beam');
    });
    [0.36,0.74].forEach(function(fr){
      mb.box(.09,.075,d+.06,s*(w/2+.01),h*fr+.22,0,'beam');
    });
  });
  var fz=face*(d/2-.02);
  // 前檐柱：柱础 + 柱身 + 雀替 + 柱头
  [-1,1].forEach(function(s){
    var px=s*(w/2-.08);
    mb.box(.34,.16,.34,px,.30,fz,'stoneBlue',{uvScale:.8});
    mb.box(.22,h+.25,.22,px,(h+.25)/2+.22,fz,'beam',{uvScale:1.0});
    mb.beam(px,h-.22,fz,px-s*.44,h+.06,fz,.085,.085,'carve');
    mb.box(.30,.10,.30,px,h+.32,fz,'gold',{uvScale:.8});
  });
  /* 可拆卸铺板门：下半一排杉木竖板，板缝 + 上下横槽 + 门环 */
  var boards=Math.max(5,Math.round((w-.8)/.44));
  for(var b=0;b<boards;b++){
    var bxp=-w/2+.40+(b+.5)*((w-.80)/boards);
    mb.box((w-.80)/boards-.035, 1.02, .055, bxp, .86, fz+face*.03,'timber',{uvScale:1.1});
    mb.box(.016,1.00,.065, bxp+(w-.8)/boards/2, .86, fz+face*.055,'beam');
  }
  mb.box(w-.66,.10,.10,0,1.40,fz+face*.07,'beam');
  mb.box(w-.66,.10,.10,0,.31,fz+face*.07,'beam');
  [-1,1].forEach(function(s){
    mb.cyl(.055,.055,s*.14,1.10,fz+face*.11,'gold',8);
  });
  /* 上半开敞店面：横向格栅 + 挂货横杆（不开洞，避免与碰撞不一致） */
  mb.box(w-.5,.10,.10,0,h-.48,fz,'beam');
  for(var g=0;g<4;g++)
    mb.box(.045,.44,.045,-w/2+.85+g*(w-1.7)/3,1.86,fz+face*.02,'carve');
  mb.box(w-.7,.06,.06,0,2.10,-d/2+.40,'timber',{uvScale:1});
  // 柜台：台面 + 格栅裙板
  mb.box(w-.6,.92,.42,0,.68,fz+face*.30,'wood',{uvScale:1.5});
  mb.box(w-.5,.09,.56,0,1.18,fz+face*.36,'timber',{uvScale:1.2});
  for(var c=0;c<6;c++)
    mb.box(.05,.62,.035,-w/2+.55+c*(w-1.1)/5,.62,fz+face*.53,'beam');
  // 门楣横枋 + 挑檐（roof 内含椽头/丝檐/戗脊/翼角）
  mb.box(w+.2,.20,.26,0,h+.18,fz,'beam',{uvScale:1.2});
  roof(mb,w+1.0,d+1.0,0,h+.42,0,0,{pitch:.34,overhang:.55});
  /* 黑底金框匾额：横匾 + 两侧楹联（金漆小方块示意题字，避免贴图依赖） */
  mb.box(Math.min(2.5,w*.48),.52,.10,0,h+.18,fz+face*.18,0x1A120C,{uvScale:1});
  mb.box(Math.min(2.5,w*.48)+.10,.06,.12,0,h+.46,fz+face*.19,'gold');
  mb.box(Math.min(2.5,w*.48)+.10,.06,.12,0,h-.10,fz+face*.19,'gold');
  for(var t2=0;t2<3;t2++)
    mb.box(.15,.22,.02,(t2-1)*.42,h+.18,fz+face*.25,'gold',{uvScale:1});
  [-1,1].forEach(function(s){
    mb.box(.26,1.30,.055,s*(w/2-.34),h-.62,fz+face*.20,0x241A12);
    for(var q3=0;q3<3;q3++)
      mb.box(.12,.16,.02,s*(w/2-.34),h-.18-q3*.40,fz+face*.24,'gold');
  });
  // 竖幅幌子（竹竿 + 布幅 + 下摆）
  [-1,1].forEach(function(s){
    var hx=s*(w/2-.62);
    mb.box(.36,1.85,.035,hx,h-.05,fz+face*.22,banner,{uvScale:1});
    mb.box(.42,.07,.10,hx,h+.88,fz+face*.22,'gold',{uvScale:1});
    mb.box(.09,.16,.09,hx,h-.98,fz+face*.22,'carve');
    mb.cyl(.028,.52,hx,h+.98,fz+face*.24,'timber',6);
  });
  // 灯笼串（檐下）
  [-1,1].forEach(function(s){
    for(var i=0;i<2;i++){
      var ly=h-.02-i*.36;
      mb.cyl(.15,.30,s*(w/2-.30),ly,fz+face*.28,'lantern',10);
      mb.box(.04,.12,.04,s*(w/2-.30),ly-.21,fz+face*.28,'gold');
    }
  });
  // 铺内陈设
  if(kind==='brocade'){
    for(var k=0;k<4;k++)
      mb.box(.26,.16,.60,-w/2+.85+k*.62,1.32,-d/2+.55,
             [0xB23A2E,0xD9A441,0x3E6B4F,0x2F5A78][k],{uvScale:1});
    mb.box(1.1,1.5,.04,w/2-.95,1.75,fz+face*.10,'baiguo_brocade',{uvScale:1});
    // 织锦挂杆
    mb.box(1.5,.055,.055,w/2-.95,2.52,fz+face*.12,'timber');
  } else if(kind==='tea'){
    [-.9,.2,1.1].forEach(function(px){
      mb.box(.55,.72,.55,px,.58,-d/2+.7,'wood',{uvScale:1});
      mb.cyl(.17,.07,px,1.0,-d/2+.7,'gold',10);
    });
  }
  mb.pop();
}

/* 木匠工棚：开放四柱 + 坡顶 + 锯台 + 木料堆 + 刨花，对应「木匠」NPC */
function workShed(mb, o){
  o=o||{};
  var x=o.x||0, z=o.z||0, w=o.w||4.6, d=o.d||3.4, h=2.65;
  mb.push(new THREE.Matrix4().makeRotationY(o.rotY||0).setPosition(x,0,z));
  mb.box(w+.2,.18,d+.2,0,.09,0,'stone',{uvScale:1.2});
  [[-1,-1],[-1,1],[1,-1],[1,1]].forEach(function(p){
    mb.box(.19,h,.19,p[0]*(w/2-.16),h/2+.18,p[1]*(d/2-.16),'wood',{uvScale:1});
  });
  roof(mb,w+.8,d+.8,0,h+.22,0,0,{pitch:.40,overhang:.45});
  // 锯台 / 长凳
  mb.box(2.0,.12,.85,0,.86,-.35,'wood',{uvScale:1.2});
  [[-.8,-.7],[-.8,.1],[.8,-.7],[.8,.1]].forEach(function(p){
    mb.box(.12,.80,.12,p[0],.45,-.35+p[1],'wood');
  });
  // 木料堆（错落）
  for(var i=0;i<5;i++)
    mb.box(.20,.20,2.3,-w/2+.45+i*.26,.30+i*.21,.55, i%2?0x8C6246:0xA6794F,{uvScale:1});
  // 刨花与半成品
  for(var j=0;j<7;j++)
    mb.box(.30,.035,.16,(j%3)*.34-.34,1.0+j*.02,-.35+(j%4)*.16,0xD9C08A,{uvScale:1});
  mb.pop();
}

/* 石驳岸 + 河埠头：沿河流中心线两侧分段砌石，留一处下水的石阶 */
function riverBanks(mb){
  var step=2.0;
  for(var z=RIVER.z0; z<=RIVER.z1; z+=step){
    var cx=riverCenter(z+step/2);
    [-1,1].forEach(function(s){
      var bx=cx+s*(RIVER.halfW+.22);
      mb.box(.46,.62,step+.06,bx,-.06,z+step/2,'riverStone',{uvScale:1.4});
      mb.box(.62,.14,step+.10,bx,.30,z+step/2,'stone',{uvScale:1.4});
    });
  }
  // 河埠头：z≈7 处西岸三级石阶下到水边
  var pz=7.0, pc=riverCenter(pz);
  for(var i=0;i<3;i++){
    mb.box(1.5,.16,.52,pc-RIVER.halfW-.55-i*.42,-.10-i*.19,pz,'stone',{uvScale:1.2});
  }
  // 岸边芦苇（数字色小簇）
  var rnd=3331;
  for(var j=0;j<26;j++){
    rnd=(rnd*16807)%2147483647;
    var zz=RIVER.z0+(rnd%1000)/1000*(RIVER.z1-RIVER.z0);
    var sg=(rnd%2)?1:-1;
    mb.box(.05,.75,.05,riverCenter(zz)+sg*(RIVER.halfW+.55),.32,zz,
           (rnd%3===0)?0x7C8A50:0x5E6B3E,{uvScale:1});
  }
}

/* 石桥：v4.0 村口石桥。桥面分缝石板、望柱石鼓、拱券、分水尖、桥头匾额石碑。
   主角出生在桥心，故桥本身要有可看的细节，而不能只是一块平板。 */
function stoneBridge(mb){
  var b=BRIDGE, cx=(b.x0+b.x1)/2, L=b.x1-b.x0, zc=(b.z0+b.z1)/2, W=b.z1-b.z0;
  // 桥面：整板 + 纵向分缝石板 + 两侧阶条
  mb.box(L,.16,W,cx,b.top-.08,zc,'street',{uvScale:2.0});
  var stones=Math.max(6,Math.round(L/.85));
  for(var i=0;i<stones;i++){
    var sx=b.x0+(i+.5)*(L/stones);
    var bk = (i%6===0) ? 'bridgeStone' : (i%4===0 ? 'wetStone' : (i%3===0 ? 'streetWarm' : 'streetCool'));
    for(var c=0;c<3;c++)
      mb.box(L/stones-.05,.035,W/3-.06,sx,b.top+.012,zc-W/2+W/3*(c+.5),
             bk,{uvScale:1.2});
  }
  [-1,1].forEach(function(s){
    var rz=zc+s*(W/2-.10);
    mb.box(L,.46,.20,cx,b.top+.16,rz,'riverStone',{uvScale:1.6});
    mb.box(L,.10,.30,cx,b.top+.42,rz,'stoneBlue',{uvScale:1.4});
    // 望柱：柱身 + 柱础 + 柱头石鼓/宝珠
    for(var p=0;p<6;p++){
      var px=b.x0+.45+p*(L-.90)/5;
      mb.box(.24,.72,.24,px,b.top+.28,rz,'stoneBlue',{uvScale:1});
      mb.box(.30,.10,.30,px,b.top+.02,rz,'stone',{uvScale:1});
      mb.cyl(.11,.14,px,b.top+.74,rz,'stoneBlue',8);
      mb.cyl(.065,.11,px,b.top+.87,rz,'stone',8);
    }
  });
  /* 桥墩 + 分水尖 + 拱券：水面下的石作，桥下仍可过水 */
  [-1,1].forEach(function(s){
    var px2=cx+s*L*.28;
    mb.box(.9,1.3,W-.3,px2,-.30,zc,'riverStone',{uvScale:1.4});
    mb.box(.62,.86,.30,px2+s*.70,-.38,zc,'stoneBlue',{uvScale:1});   // 分水尖
  });
  for(var a=0;a<3;a++){
    var ax=b.x0+(a+.5)*(L/3);
    for(var sg=-1;sg<=1;sg+=2){
      mb.beam(ax-.42,-.30,sg*(W/2-.10),ax,.10,sg*(W/2-.10),.16,.14,'stoneBlue');
      mb.beam(ax,.10,sg*(W/2-.10),ax+.42,-.30,sg*(W/2-.10),.16,.14,'stoneBlue');
    }
  }
  /* 桥头匾额石碑：两端各一块，标注「村口」意象（不写字，靠形制） */
  [-1,1].forEach(function(s){
    var ex=b.x0-.55, ee=b.x1+.55;
    var hx=s<0?ex:ee;
    mb.box(.22,1.20,.80,hx,.62,zc,'stoneBlue',{uvScale:1});
    mb.box(.30,.10,.92,hx,1.26,zc,'stone',{uvScale:1});
    mb.box(.06,.60,.50,hx+s*.04,.84,zc,'gold',{uvScale:1});
  });
}

/* 灯笼（发光） */
function lanternMat(){
  return new THREE.MeshStandardMaterial({
    color:0xB03A2A, emissive:0x8A1F14, emissiveIntensity:.9, roughness:.6
  });
}
/* 灯笼注册进 MB 材质表（build() 里 key='lantern' 命中，避免落到灰色 fallback） */
MATS.lantern = lanternMat();

/* 黑底金字匾额贴图（非遗馆门头样式）——返回 CanvasTexture，供独立 Mesh 使用 */
function signTexture(text){
  var cv = document.createElement('canvas'); cv.width = 512; cv.height = 128;
  var g = cv.getContext('2d');
  g.fillStyle = '#18130E'; g.fillRect(0,0,512,128);
  g.strokeStyle = '#C9A24A'; g.lineWidth = 6; g.strokeRect(9,9,494,110);
  g.strokeStyle = '#7E6331'; g.lineWidth = 2; g.strokeRect(17,17,478,94);
  g.fillStyle = '#E8CB7A'; g.font = 'bold 72px serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 256, 68);
  var t = new THREE.CanvasTexture(cv);
  t.encoding = THREE.sRGBEncoding; t.anisotropy = 8;
  return t;
}

return {
  loadTextures:loadTextures, MATS:MATS, TEX:function(){ return TEX; },
  MB:MB, house:house, dyeHouse:dyeHouse, roof:roof, porch:porch, wallPanel:wallPanel,
  terrain:terrain, terrainHeight:terrainHeight, stairTopHeight:stairTopHeight,
  paveWeight:paveWeight, hallBaseWeight:hallBaseWeight, hallBaseTop:hallBaseTop, walkHeight:walkHeight,
  tree:tree, water:water, retaining:retaining, stairFlight:stairFlight,
  plinth:plinth, lanternMat:lanternMat, signTexture:signTexture, GRASS:function(){ return GRASS_TEX; }, tuftGeo:tuftGeo,
  /* v3.9 酉溪 / 古城街 */
  river:river, tickRiver:tickRiver, tickGrass:function(t){ GRASS_TIME.value=t; },
  riverCenter:riverCenter, riverWeight:riverWeight, riverDepth:riverDepth,
  bridgeWeight:bridgeWeight, bridgeTop:bridgeTop, street:street, shopFront:shopFront,
  /* v6.6 新区域：夜花台 / 对岸码头 */
  dockWeight:dockWeight, dockTop:function(){ return DOCK.top; },
  nightFlowerTerrace:nightFlowerTerrace, ferryDock:ferryDock,
  workShed:workShed, riverBanks:riverBanks, stoneBridge:stoneBridge
};
})();
