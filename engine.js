/* ===========================================================
   VOX — 极简体素内核（可见面剔除 / 顶点AO / 图集纹理）
   依赖：THREE（已内嵌）
   =========================================================== */
var VOX = (function(){
'use strict';

/* ---------- 材质表：1..N，0 为空气 ---------- */
/* t=顶面  s=侧面  b=底面，取图集格号；不写则沿用 t */
var MAT = {
  0:{name:'air'},
  1:{name:'grass',  t:1,  s:2,  b:3},   // 草顶 / 土侧
  2:{name:'dirt',   t:2,  s:2,  b:3},
  3:{name:'stone',  t:4,  s:4,  b:4},   // 青石
  4:{name:'plank',  t:5,  s:5,  b:5},   // 深木板墙
  5:{name:'wood',   t:6,  s:6,  b:6},   // 浅木柱/梁
  6:{name:'tile',   t:7,  s:7,  b:7},   // 青瓦
  7:{name:'plaster',t:8,  s:8,  b:8},   // 白墙
  8:{name:'glass',  t:9,  s:9,  b:9},   // 窗
  9:{name:'cloth',  t:10, s:10, b:10},  // 蓝染布
  10:{name:'lamp',  t:11, s:11, b:11},  // 暖黄灯
  11:{name:'path',  t:12, s:12, b:12},  // 石板路
  12:{name:'ginkgo',t:13, s:13, b:13},  // 银杏叶
  13:{name:'leaf',  t:14, s:14, b:14},  // 绿叶
  14:{name:'trunk', t:15, s:15, b:15},  // 树干
  15:{name:'red',   t:16, s:16, b:16},  // 朱红
  16:{name:'water', t:17, s:17, b:17},  // 水
  17:{name:'hall',  t:18, s:18, b:18},  // 展馆墙
  18:{name:'brocade',t:19,s:19, b:19},  // 织锦面
  19:{name:'thatch',t:20, s:20, b:20},  // 草顶
  20:{name:'dark',  t:21, s:21, b:21}   // 暗木/阴影
};

/* ---------- 图集：5 列 × 5 行，每格 16px ---------- */
function rng(seed){
  var s = seed >>> 0;
  return function(){
    s ^= s << 13; s >>>= 0;
    s ^= s >> 17;
    s ^= s << 5;  s >>>= 0;
    return s / 4294967296;
  };
}
function px(g,x,y,w,h,c){ g.fillStyle = c; g.fillRect(x,y,w,h); }

function buildAtlas(){
  var CELL = 16, COLS = 5, ROWS = 5;
  var cv = document.createElement('canvas');
  cv.width = CELL*COLS; cv.height = CELL*ROWS;
  var g = cv.getContext('2d');
  g.imageSmoothingEnabled = false;
  // 0 号格留空（洋红，便于发现索引错误）
  px(g,0,0,CELL,CELL,'#FF00FF');

  function cell(i, fn){
    var cx = (i%COLS)*CELL, cy = Math.floor(i/COLS)*CELL;
    g.save(); g.beginPath(); g.rect(cx,cy,CELL,CELL); g.clip();
    g.translate(cx,cy); fn(g); g.restore();
  }

  // 1 草顶
  cell(1, function(g){
    px(g,0,0,16,16,'#4E6536');
    var r = rng(11);
    for(var i=0;i<46;i++){
      var x=Math.floor(r()*16), y=Math.floor(r()*16);
      px(g,x,y,1,1, r()>.5?'#5C7440':'#41552C');
    }
    for(var k=0;k<5;k++) px(g,Math.floor(r()*16),Math.floor(r()*16),2,1,'#7C9455');
  });
  // 2 土
  cell(2, function(g){
    px(g,0,0,16,16,'#6A5236');
    var r = rng(22);
    for(var i=0;i<40;i++) px(g,Math.floor(r()*16),Math.floor(r()*16),1,1, r()>.5?'#7A6040':'#57422B');
  });
  // 3 深土/石底
  cell(3, function(g){
    px(g,0,0,16,16,'#4A3A28');
    var r = rng(33);
    for(var i=0;i<30;i++) px(g,Math.floor(r()*16),Math.floor(r()*16),2,1,'#3D2F20');
  });
  // 4 青石
  cell(4, function(g){
    px(g,0,0,16,16,'#6E6F68');
    var r = rng(44);
    for(var i=0;i<24;i++){
      var x=Math.floor(r()*16), y=Math.floor(r()*16);
      px(g,x,y,2,2, r()>.5?'#7B7C74':'#61625B');
    }
    px(g,0,7,16,1,'#585951'); px(g,0,8,16,1,'#78796F');
  });
  // 5 深木板
  cell(5, function(g){
    px(g,0,0,16,16,'#4A3325');
    px(g,0,0,16,1,'#563D2C'); px(g,0,7,16,1,'#3B281C');
    px(g,0,12,16,1,'#3B281C');
    var r = rng(55);
    for(var i=0;i<14;i++) px(g,Math.floor(r()*16),Math.floor(r()*16),2,1,'#5C422F');
    px(g,5,0,1,16,'#392619'); px(g,12,0,1,16,'#392619');
  });
  // 6 浅木
  cell(6, function(g){
    px(g,0,0,16,16,'#8A6A46');
    px(g,0,0,16,1,'#9C7A50'); px(g,0,5,16,1,'#7A5C3B'); px(g,0,11,16,1,'#7A5C3B');
    var r = rng(66);
    for(var i=0;i<10;i++) px(g,Math.floor(r()*16),Math.floor(r()*16),3,1,'#95744C');
  });
  // 7 青瓦
  cell(7, function(g){
    px(g,0,0,16,16,'#3B4550');
    for(var y=0;y<16;y+=4){
      px(g,0,y,16,1,'#4C5866');
      px(g,0,y+1,16,1,'#323B45');
      for(var x=(y/4%2?2:0);x<16;x+=4) px(g,x,y,1,4,'#2A323B');
    }
  });
  // 8 白墙
  cell(8, function(g){
    px(g,0,0,16,16,'#D9D2C2');
    var r = rng(88);
    for(var i=0;i<20;i++) px(g,Math.floor(r()*16),Math.floor(r()*16),1,1,'#CFC7B6');
    px(g,0,15,16,1,'#B8AE9C');
  });
  // 9 窗（木棂 + 暗）
  cell(9, function(g){
    px(g,0,0,16,16,'#2A2E33');
    px(g,0,0,16,3,'#6E5334'); px(g,0,13,16,3,'#6E5334');
    px(g,0,0,2,16,'#6E5334'); px(g,14,0,2,16,'#6E5334');
    px(g,7,3,2,10,'#6E5334'); px(g,3,7,10,2,'#6E5334');
    px(g,3,4,3,2,'#3B4A56');
  });
  // 10 蓝染布
  cell(10, function(g){
    px(g,0,0,16,16,'#2E4F72');
    for(var y=0;y<16;y+=3) px(g,0,y,16,1,'#27466A');
    var r = rng(101);
    for(var i=0;i<16;i++) px(g,Math.floor(r()*16),Math.floor(r()*16),1,2,'#3A618A');
  });
  // 11 灯/暖黄
  cell(11, function(g){
    px(g,0,0,16,16,'#E8B45A');
    px(g,0,0,16,2,'#F3C978'); px(g,0,14,16,2,'#C08F3E');
    px(g,3,3,10,10,'#F7DCA0'); px(g,6,6,4,4,'#FFF2CE');
  });
  // 12 石板路
  cell(12, function(g){
    px(g,0,0,16,16,'#8A8778');
    var r = rng(121);
    for(var i=0;i<10;i++){
      var x=Math.floor(r()*14), y=Math.floor(r()*14);
      px(g,x,y,4,3, r()>.5?'#959183':'#7C7A6C');
    }
    for(var y2=0;y2<16;y2+=8) px(g,0,y2,16,1,'#6F6D61');
    for(var x2=0;x2<16;x2+=8) px(g,x2,0,1,16,'#6F6D61');
  });
  // 13 银杏叶
  cell(13, function(g){
    px(g,0,0,16,16,'#C9A23C');
    var r = rng(131);
    for(var i=0;i<52;i++){
      var x=Math.floor(r()*16), y=Math.floor(r()*16);
      px(g,x,y,2,1, r()>.55?'#E0BC55':(r()>.3?'#B08E2E':'#EDD07A'));
    }
  });
  // 14 绿叶
  cell(14, function(g){
    px(g,0,0,16,16,'#42592F');
    var r = rng(141);
    for(var i=0;i<44;i++){
      var x=Math.floor(r()*16), y=Math.floor(r()*16);
      px(g,x,y,2,1, r()>.5?'#4F6A38':'#364A26');
    }
  });
  // 15 树干
  cell(15, function(g){
    px(g,0,0,16,16,'#5B4430');
    px(g,0,0,3,16,'#4A3625'); px(g,7,0,2,16,'#6C5239'); px(g,13,0,3,16,'#46331F');
    var r = rng(151);
    for(var i=0;i<12;i++) px(g,Math.floor(r()*16),Math.floor(r()*16),1,3,'#4F3A27');
  });
  // 16 朱红
  cell(16, function(g){
    px(g,0,0,16,16,'#9C3A2A');
    px(g,0,0,16,2,'#B04A36'); px(g,0,13,16,3,'#82301F');
    px(g,0,0,2,16,'#B04A36'); px(g,14,0,2,16,'#7A2C1C');
  });
  // 17 水
  cell(17, function(g){
    px(g,0,0,16,16,'#2C4F63');
    for(var y=0;y<16;y+=4){
      px(g,0,y,16,1,'#37607A');
      for(var x=(y/4%2?3:0);x<16;x+=6) px(g,x,y+1,3,1,'#43708C');
    }
  });
  // 18 展馆墙（夯土/灰砖）
  cell(18, function(g){
    px(g,0,0,16,16,'#BFB6A4');
    for(var y=0;y<16;y+=4){
      px(g,0,y,16,1,'#CBC2AF');
      px(g,0,y+3,16,1,'#A79E8C');
      for(var x=(y/4%2?4:0);x<16;x+=8) px(g,x,y,1,4,'#ADA490');
    }
  });
  // 19 西兰卡普织锦面（菱形连续纹）
  cell(19, function(g){
    px(g,0,0,16,16,'#7C2B22');
    for(var y=0;y<16;y+=8){
      for(var x=0;x<16;x+=8){
        px(g,x+4,y+1,1,6,'#E0C077');
        px(g,x+1,y+4,6,1,'#E0C077');
        px(g,x+3,y+3,3,3,'#2E4F72');
        px(g,x+4,y+4,1,1,'#F0E4C8');
      }
    }
    px(g,0,0,16,1,'#5E1F18'); px(g,0,15,16,1,'#5E1F18');
  });
  // 20 草顶/茅草
  cell(20, function(g){
    px(g,0,0,16,16,'#8A7248');
    var r = rng(201);
    for(var i=0;i<40;i++){
      var x=Math.floor(r()*16);
      px(g,x,0,1,16, r()>.5?'#9C8254':'#77613C');
    }
  });
  // 21 暗木
  cell(21, function(g){
    px(g,0,0,16,16,'#2E2119');
    var r = rng(211);
    for(var i=0;i<18;i++) px(g,Math.floor(r()*16),Math.floor(r()*16),2,1,'#3A2A20');
  });

  var tex = new THREE.CanvasTexture(cv);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return {tex:tex, cols:COLS, rows:ROWS, cell:CELL};
}

/* ---------- 世界容器 ---------- */
function World(sx, sy, sz){
  this.sx = sx; this.sy = sy; this.sz = sz;
  this.map = new Map();
  this.group = new THREE.Group();
  this.pickables = [];
}
World.prototype.key = function(x,y,z){ return x + ',' + y + ',' + z; };
World.prototype.set = function(x,y,z,m){
  x|=0; y|=0; z|=0;
  if(x<0||y<0||z<0||x>=this.sx||y>=this.sy||z>=this.sz) return this;
  if(m) this.map.set(this.key(x,y,z), m);
  else this.map.delete(this.key(x,y,z));
  return this;
};
World.prototype.get = function(x,y,z){
  if(x<0||y<0||z<0||x>=this.sx||y>=this.sy||z>=this.sz) return 0;
  return this.map.get(this.key(x,y,z)) || 0;
};
World.prototype.solid = function(x,y,z){ return this.get(x,y,z) > 0; };

/* 长方体实心 */
World.prototype.box = function(x0,y0,z0,x1,y1,z1,m){
  for(var x=x0;x<=x1;x++) for(var y=y0;y<=y1;y++) for(var z=z0;z<=z1;z++) this.set(x,y,z,m);
  return this;
};
/* 空心墙盒（顶/底可选） */
World.prototype.shell = function(x0,y0,z0,x1,y1,z1,m,top,bottom){
  for(var x=x0;x<=x1;x++) for(var y=y0;y<=y1;y++) for(var z=z0;z<=z1;z++){
    var edge = (x===x0||x===x1||z===z0||z===z1);
    var cap  = (y===y0&&bottom) || (y===y1&&top);
    if(edge || cap) this.set(x,y,z,m);
  }
  return this;
};
/* 双坡屋顶：slope=每层内收格数（2 → 缓坡，1 → 陡坡） */
World.prototype.gable = function(x0,z0,x1,z1,yBase,m,overhang,slope){
  var oh = (overhang==null?1:overhang);
  var st = slope || 2;
  var zA = z0 - oh, zB = z1 + oh;
  var i = 0, guard = 0;
  while(guard++ < 40){
    var zf = zA + i*st, zb = zB - i*st;
    if(zf > zb) break;
    var y = yBase + i;
    for(var x=x0-oh;x<=x1+oh;x++){
      this.set(x, y, zf, m);
      if(zb !== zf) this.set(x, y, zb, m);
    }
    if(zb - zf <= st*2){
      // 收顶：补脊
      for(var x2=x0-oh;x2<=x1+oh;x2++)
        for(var z3=zf; z3<=zb; z3++) this.set(x2, y, z3, m);
      for(var x3=x0-oh;x3<=x1+oh;x3++) this.set(x3, y+1, Math.floor((zf+zb)/2), m);
      break;
    }
    i++;
  }
  return this;
};

/* ---------- 面数据 ---------- */
var DIRS = [
  {n:[ 1,0,0], u:[0,1,0], v:[0,0,1], sh:0.86, flip:0}, // +x
  {n:[-1,0,0], u:[0,1,0], v:[0,0,-1],sh:0.86, flip:0}, // -x
  {n:[0, 1,0], u:[1,0,0], v:[0,0,1], sh:1.00, flip:1}, // +y
  {n:[0,-1,0], u:[1,0,0], v:[0,0,-1],sh:0.62, flip:1}, // -y
  {n:[0,0, 1], u:[1,0,0], v:[0,1,0], sh:0.94, flip:0}, // +z
  {n:[0,0,-1], u:[1,0,0], v:[0,1,0], sh:0.78, flip:1}  // -z
];
var AO_LV = [0.55, 0.72, 0.86, 1.0];

function meshWorld(world, atlas){
  var pos = [], nor = [], uvs = [], col = [], idx = [];
  var vcount = 0;
  var COLS = atlas.cols, ROWS = atlas.rows;
  var eps = 0.0015; // UV 内缩，避免邻格渗色

  function uvFor(cellIdx, u, v){
    var cx = cellIdx % COLS, cy = Math.floor(cellIdx / COLS);
    var u0 = cx/COLS, v0 = 1 - (cy+1)/ROWS;
    var du = 1/COLS, dv = 1/ROWS;
    return [u0 + eps + u*(du-2*eps), v0 + eps + v*(dv-2*eps)];
  }

  world.map.forEach(function(m, key){
    var p = key.split(','), x=+p[0], y=+p[1], z=+p[2];
    var def = MAT[m]; if(!def) return;

    for(var d=0; d<6; d++){
      var D = DIRS[d];
      var nx = x+D.n[0], ny = y+D.n[1], nz = z+D.n[2];
      if(world.solid(nx,ny,nz)) continue;

      var cellIdx = (D.n[1] > 0 ? def.t : (D.n[1] < 0 ? (def.b||def.t) : def.s));

      // 4 顶点：沿 u/v 展开
      var corners = [[0,0],[1,0],[1,1],[0,1]];
      for(var c=0;c<4;c++){
        var cu = corners[c][0], cv = corners[c][1];
        var vx = x + (D.n[0]>0?1:0) + D.u[0]*cu + D.v[0]*cv;
        var vy = y + (D.n[1]>0?1:0) + D.u[1]*cu + D.v[1]*cv;
        var vz = z + (D.n[2]>0?1:0) + D.u[2]*cu + D.v[2]*cv;
        pos.push(vx, vy, vz);
        nor.push(D.n[0], D.n[1], D.n[2]);

        // 顶点 AO：法线方向上的两个切向邻居 + 角邻居
        var su = (cu?1:-1), sv = (cv?1:-1);
        var s1 = world.solid(nx + D.u[0]*su, ny + D.u[1]*su, nz + D.u[2]*su);
        var s2 = world.solid(nx + D.v[0]*sv, ny + D.v[1]*sv, nz + D.v[2]*sv);
        var sc = world.solid(nx + D.u[0]*su + D.v[0]*sv,
                             ny + D.u[1]*su + D.v[1]*sv,
                             nz + D.u[2]*su + D.v[2]*sv);
        var ao = (s1 && s2) ? 0 : (3 - (s1?1:0) - (s2?1:0) - (sc?1:0));
        var b = AO_LV[ao] * D.sh;

        // 极轻微色差，避免大平面死板
        var jit = ((x*7 + y*13 + z*17) % 5) * 0.006;
        b = Math.min(1.12, b + jit);

        col.push(b, b, b);
        var uv = uvFor(cellIdx, cu, cv);
        uvs.push(uv[0], uv[1]);
      }
      // 索引顺序：需保证法线朝外（flip 面反向）
      if(D.flip){
        idx.push(vcount, vcount+2, vcount+1, vcount, vcount+3, vcount+2);
      } else {
        idx.push(vcount, vcount+1, vcount+2, vcount, vcount+2, vcount+3);
      }
      vcount += 4;
    }
  });

  var g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal',   new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv',       new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('color',    new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeBoundingSphere();

  var mat = new THREE.MeshLambertMaterial({
    map: atlas.tex, vertexColors:true, side: THREE.FrontSide
  });
  var mesh = new THREE.Mesh(g, mat);
  mesh.castShadow = false; mesh.receiveShadow = false;
  return mesh;
}

/* ---------- 体素小人 ---------- */
function makePerson(opt){
  opt = opt || {};
  var g = new THREE.Group();
  var skin = new THREE.MeshLambertMaterial({color: opt.skin || 0xC79A6B});
  var cloth = new THREE.MeshLambertMaterial({color: opt.cloth || 0x2E4F72});
  var hair = new THREE.MeshLambertMaterial({color: opt.hair || 0x2A2018});

  function part(w,h,d,mat,x,y,z){
    var m = new THREE.Mesh(new THREE.BoxGeometry(w,h,d), mat);
    m.position.set(x,y,z); g.add(m); return m;
  }
  var head = part(.26,.26,.26, skin, 0,1.05,0);
  part(.20,.06,.22, hair, 0,1.19,0);      // 发
  part(.30,.34,.18, cloth, 0,.76,0);      // 身
  var legL = part(.11,.42,.12, cloth, -.08,.40,0);
  var legR = part(.11,.42,.12, cloth,  .08,.40,0);
  var armL = part(.08,.32,.09, cloth, -.19,.78,0);
  var armR = part(.08,.32,.09, cloth,  .19,.78,0);
  g.userData = {legL:legL, legR:legR, armL:armL, armR:armR, head:head, t:0};
  return g;
}

return {
  MAT:MAT, World:World, buildAtlas:buildAtlas, meshWorld:meshWorld,
  makePerson:makePerson, DIRS:DIRS
};
})();
