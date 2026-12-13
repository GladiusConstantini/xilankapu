/* ===========================================================
   FX — 渲染层轻升级
   · 程序化纹理 + 由高度场生成的法线贴图（木 / 墙 / 石 / 瓦 / 布 / 草）
   · 光照重新配平：降低环境底光，拉大主光与补光的明暗差
   · 轻量 bloom：阈值提取 → 双向高斯 → ACES 合成
   不改任何模型结构，只接管材质与最终渲染。
   URL: ?fx=0 可关闭，用于对比。
   =========================================================== */
var FX = (function(){
'use strict';

var enabled = (function(){
  try { return new URLSearchParams(location.search).get('fx') !== '0'; }
  catch(e){ return true; }
})();

var POST = {on:enabled, ready:false, w:0, h:0};
var rtScene=null, rtBright=null, rtBlurA=null, rtBlurB=null;
var quadScene=null, quadCam=null, quad=null;
var matBright=null, matBlur=null, matComposite=null;
var patchedMats=false;

/* ---------------- 基础工具 ---------------- */
function canvas(S){
  var c = document.createElement('canvas'); c.width=c.height=S; return c;
}
function rng(seed){
  var s = seed>>>0;
  return function(){ s = (s*1664525 + 1013904223)>>>0; return s/4294967296; };
}
/* 可平铺的值噪声：格点按 cells 取模，边界无缝 */
function noise(seed, cells){
  var r = rng(seed), g = new Float32Array(cells*cells);
  for(var i=0;i<g.length;i++) g[i]=r();
  return function(u,v){
    var x=u*cells, y=v*cells;
    var x0=Math.floor(x), y0=Math.floor(y);
    var fx=x-x0, fy=y-y0;
    var sx=fx*fx*(3-2*fx), sy=fy*fy*(3-2*fy);
    function at(ix,iy){ return g[((iy%cells+cells)%cells)*cells + ((ix%cells+cells)%cells)]; }
    var a=at(x0,y0), b=at(x0+1,y0), c=at(x0,y0+1), d=at(x0+1,y0+1);
    return (a*(1-sx)+b*sx)*(1-sy)+(c*(1-sx)+d*sx)*sy;
  };
}
function fbm(seed, cells, oct){
  var layers=[];
  for(var i=0;i<oct;i++) layers.push(noise(seed+i*7919, cells*(1<<i)));
  return function(u,v){
    var s=0, a=.5, sum=0;
    for(var i=0;i<layers.length;i++){ s+=a*layers[i](u,v); sum+=a; a*=.5; }
    return s/sum;
  };
}
function tex(cv, srgb){
  var t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if(srgb !== false) t.encoding = THREE.sRGBEncoding;
  return t;
}
/* 高度图 → 切线空间法线贴图（环绕采样，保证平铺） */
function normalFrom(heightCanvas, strength){
  var S=heightCanvas.width;
  var src=heightCanvas.getContext('2d').getImageData(0,0,S,S).data;
  var out=canvas(S), ctx=out.getContext('2d');
  var dst=ctx.createImageData(S,S);
  function H(x,y){
    x=(x+S)%S; y=(y+S)%S;
    return src[(y*S+x)*4]/255;
  }
  for(var y=0;y<S;y++) for(var x=0;x<S;x++){
    var dx=(H(x+1,y)-H(x-1,y))*strength;
    var dy=(H(x,y+1)-H(x,y-1))*strength;
    var nx=-dx, ny=-dy, nz=1;
    var l=Math.sqrt(nx*nx+ny*ny+1);
    var i=(y*S+x)*4;
    dst.data[i]   = (nx/l*.5+.5)*255;
    dst.data[i+1] = (ny/l*.5+.5)*255;
    dst.data[i+2] = (1/l*.5+.5)*255;
    dst.data[i+3] = 255;
  }
  ctx.putImageData(dst,0,0);
  return tex(out,false);
}
/* 高度图 → 粗糙度图：凹缝更粗糙，磨光边更平滑。
   three.js 里 roughness 是「系数 × 贴图绿通道」，所以贴图围绕 base 波动。 */
function roughnessFrom(heightCanvas, base, contrast){
  var S=heightCanvas.width;
  var src=heightCanvas.getContext('2d').getImageData(0,0,S,S).data;
  var out=canvas(S), dst=out.getContext('2d').createImageData(S,S);
  for(var i=0;i<S*S;i++){
    var h=src[i*4]/255;
    var r=Math.max(.14,Math.min(1,base+(.5-h)*contrast));
    var v=r*255;
    dst.data[i*4]=dst.data[i*4+1]=dst.data[i*4+2]=v; dst.data[i*4+3]=255;
  }
  out.getContext('2d').putImageData(dst,0,0);
  return tex(out,false);
}
/* 高度图 → AO：只压暗缝隙，平面接近白，避免整片发灰 */
function aoFrom(heightCanvas, strength){
  var S=heightCanvas.width;
  var src=heightCanvas.getContext('2d').getImageData(0,0,S,S).data;
  var out=canvas(S), dst=out.getContext('2d').createImageData(S,S);
  for(var i=0;i<S*S;i++){
    var h=src[i*4]/255;
    var v=Math.max(.38,Math.min(1,1-(1-h)*strength))*255;
    dst.data[i*4]=dst.data[i*4+1]=dst.data[i*4+2]=v; dst.data[i*4+3]=255;
  }
  out.getContext('2d').putImageData(dst,0,0);
  return tex(out,false);
}
/* 同时产出颜色图与高度图 */
function bake(S, fn){
  var col=canvas(S), hgt=canvas(S);
  var cg=col.getContext('2d'), hg=hgt.getContext('2d');
  var ci=cg.createImageData(S,S), hi=hg.createImageData(S,S);
  for(var y=0;y<S;y++) for(var x=0;x<S;x++){
    var u=x/S, v=y/S;
    var p=fn(u,v,x,y);
    var i=(y*S+x)*4;
    ci.data[i]=p[0]; ci.data[i+1]=p[1]; ci.data[i+2]=p[2]; ci.data[i+3]=255;
    var h=Math.max(0,Math.min(255,p[3]*255));
    hi.data[i]=hi.data[i+1]=hi.data[i+2]=h; hi.data[i+3]=255;
  }
  cg.putImageData(ci,0,0); hg.putImageData(hi,0,0);
  return {col:col, hgt:hgt};
}
function clamp255(v){ return v<0?0:(v>255?255:v); }

/* ---------------- 纹理配方 ---------------- */
function wood(){
  var n1=fbm(101,6,3), n2=fbm(202,24,2), n3=fbm(303,64,2);
  return bake(512,function(u,v){
    var flow = n1(u,v)*.13 + n2(u,v)*.035;
    var g = Math.sin((u+flow)*Math.PI*2*9)*.5+.5;
    var grain = g*.62 + n3(u,v)*.20 + n2(u,v)*.18;
    var lum = 88 + grain*76;
    return [clamp255(lum*1.20), clamp255(lum*.89), clamp255(lum*.62), .18+grain*.70];
  });
}
function plaster(){
  var n1=fbm(404,4,4), n2=fbm(505,28,3), n3=fbm(606,80,2);
  return bake(512,function(u,v,x,y){
    var m = n1(u,v)*.55 + n2(u,v)*.30 + n3(u,v)*.15;
    // 抹刀横纹
    var stroke = Math.sin(v*Math.PI*2*13 + n1(u,v)*3.0)*.5+.5;
    var stain = n1(u+.37,v+.21) > .68 ? (n1(u+.37,v+.21)-.68)*.9 : 0;
    var lum = 196 + (m-.5)*40 + (stroke-.5)*9 - stain*70;
    return [clamp255(lum*1.02), clamp255(lum*.995), clamp255(lum*.95), .34+(m-.5)*.34+(stroke-.5)*.16];
  });
}
function stone(){
  var nb=fbm(707,7,3), nf=fbm(808,42,3);
  return bake(512,function(u,v){
    // 错缝砌体：4 行，行内 4 块，奇数行错半块
    var row=Math.floor(v*4), rv=v*4-row;
    var off=(row%2)*.5;
    var cu=u*4+off, col=Math.floor(cu), cv=cu-col;
    var edge=Math.min(cv,1-cv,rv,1-rv);
    var mortar = edge < .035 ? 1 : (edge < .075 ? .55 : 0);
    var tone = 118 + ((col*13+row*29)%7)*5 + (nb(u,v)-.5)*30 + (nf(u,v)-.5)*22;
    var h = mortar ? .13 : .46 + (nb(u,v)-.5)*.22 + (nf(u,v)-.5)*.10;
    return [clamp255(tone*(1-mortar*.46)), clamp255(tone*.99*(1-mortar*.46)),
            clamp255(tone*.93*(1-mortar*.46)), h];
  });
}
function pave(){
  var nb=fbm(909,5,3), nf=fbm(111,38,3), nw=fbm(313,12,2);
  return bake(512,function(u,v){
    var row=Math.floor(v*3), rv=v*3-row;
    var off=(row%2)*.5;
    var cu=u*3+off, col=Math.floor(cu), cv=cu-col;
    var edge=Math.min(cv,1-cv,rv,1-rv);
    var mortar = edge < .028 ? 1 : (edge<.06 ? .5 : 0);
    /* P0：石边磨光 + 局部湿斑，让石板不再是一块块平灰 */
    var wear = edge<.12 ? (.12-edge)/.12 : 0;
    var wet = nw(u+.21,v+.43)<.34 ? 1 : 0;
    var tone = 126 + ((col*17+row*11)%5)*7 + (nb(u,v)-.5)*30 + (nf(u,v)-.5)*20
               + wear*13 - wet*20;
    var h = mortar ? .14 : .45+(nb(u,v)-.5)*.2 - wear*.10 - wet*.06;
    var k = (1-mortar*.42)*(wet?.94:1);
    return [clamp255(tone*k), clamp255(tone*1.012*k), clamp255(tone*.955*k), h];
  });
}
function tile(){
  var nf=fbm(1212,30,3), nc=fbm(1313,5,2);
  return bake(512,function(u,v){
    // 筒瓦：横向 12 垄，纵向 6 道搭接
    var cu=u*12, cv=v*6;
    var iu=cu-Math.floor(cu), iv=cv-Math.floor(cv);
    var dome=Math.sin(iu*Math.PI);            // 瓦垄拱起
    var lap = iv < .10 ? 1 : (iv<.18 ? .45 : 0);
    var tone=84+dome*30+(nf(u,v)-.5)*22+(nc(u,v)-.5)*12-lap*24;
    return [clamp255(tone*.93), clamp255(tone*.985), clamp255(tone*1.02), .20+dome*.58-lap*.26];
  });
}
function cloth(){
  var nf=fbm(1414,60,2);
  return bake(256,function(u,v,x,y){
    var warp=(x%4<2)?1:.86, weft=(y%4<2)?1:.88;
    var weave=warp*weft;
    var m=nf(u,v);
    return [clamp255((40+m*16)*weave), clamp255((54+m*18)*weave),
            clamp255((78+m*20)*weave), .3+weave*.4];
  });
}
function grassGround(){
  var n1=fbm(1515,5,4), n2=fbm(1616,32,3), n3=fbm(1717,96,2);
  return bake(512,function(u,v,x,y){
    var patch=n1(u,v);
    var fine=n2(u,v)*.6+n3(u,v)*.4;
    /* P0 多尺度：soil/wet 只做低对比斑块；streak 给近景细草走向 */
    var soil=n3(u+.37,v+.11)>.68?1:0;
    var wet=n2(u+.62,v+.27)<.29?1:0;
    var streak=Math.sin((u*48+v*13)*Math.PI*2 + n2(u,v)*5.0)*.5+.5;
    var grass=patch>.42?1:0;
    var r=48+patch*26+fine*20+(grass?10:0)+soil*16-wet*10;
    var g=60+patch*36+fine*24+(grass?15:0)-soil*10-wet*12;
    var b=34+patch*19+fine*16+soil*5+wet*14;
    var h=.28+patch*.24+fine*.20+streak*.07-soil*.07-wet*.03;
    return [clamp255(r),clamp255(g),clamp255(b), h];
  });
}
/* v6.3 陶缸釉面：褐胎酱釉 + 流釉痕 + 靛蓝旧渍，轮制拉坯的横向旋纹 */
function crock(){
  var n1=fbm(2424,5,4), n2=fbm(2525,34,3), n3=fbm(2626,90,2);
  return bake(512,function(u,v){
    var wheel=Math.sin(v*Math.PI*2*46 + n1(u,v)*2.0)*.5+.5;  // 拉坯旋纹
    var drip=n2(u,v)>.62 ? (n2(u,v)-.62)*2.2 : 0;             // 流釉
    var stain=n1(u+.31,v+.47)>.66 ? (n1(u+.31,v+.47)-.66)*1.8 : 0; // 靛渍
    var m=n1(u,v)*.5+n3(u,v)*.28+n2(u,v)*.22;
    var lum=118 + (m-.5)*44 + (wheel-.5)*12 - drip*26 - stain*16;
    return [clamp255(lum*1.16), clamp255(lum*.82), clamp255(lum*.60), .40+(m-.5)*.30+(wheel-.5)*.16-drip*.10];
  });
}
function concrete(){
  var n1=fbm(1818,4,4), n2=fbm(1919,48,3);
  return bake(512,function(u,v,x,y){
    var m=n1(u,v)*.65+n2(u,v)*.35;
    var pores=n2(u+.31,v+.63)>.72?1:0;
    var lum=126+(m-.5)*30-pores*16;
    return [clamp255(lum*1.01),clamp255(lum*.995),clamp255(lum*.965), .34+(m-.5)*.30-pores*.12];
  });
}

/* ---------------- 材质接管 ---------------- */
var RECIPES = {
  wood:wood, plaster:plaster, stone:stone, pave:pave, tile:tile, cloth:cloth,
  hallConcrete:concrete, plinth:stone, dark:concrete, ground:grassGround,
  crock:crock
};
function mat(key, normalStrength, rough, colorHex, aoStrength){
  var M=RW.MATS;
  var cfg=RECIPES[key]();
  var t=tex(cfg.col), n=normalFrom(cfg.hgt, normalStrength);
  var m=new THREE.MeshStandardMaterial({
    map:t, normalMap:n,
    roughnessMap:roughnessFrom(cfg.hgt, rough, .24),
    aoMap:aoFrom(cfg.hgt, aoStrength==null?.34:aoStrength),
    aoMapIntensity:.66,
    roughness:rough, metalness:0
  });
  if(colorHex) m.color=new THREE.Color(colorHex);
  M[key]=m;
  RW.TEX()[key]=t;
  return m;
}
/* 给 rw.js 里已创建的纯色材质套上同族贴图；不重建材质，避免打乱 MB 分桶引用 */
function skin(targetName, recipeKey, normalStrength, rough, colorHex, aoStrength){
  var m=RW.MATS[targetName];
  if(!m) return null;
  var cfg=RECIPES[recipeKey]();
  m.map=tex(cfg.col);
  m.normalMap=normalFrom(cfg.hgt, normalStrength);
  m.roughnessMap=roughnessFrom(cfg.hgt, rough, .20);
  m.aoMap=aoFrom(cfg.hgt, aoStrength==null?.30:aoStrength);
  m.aoMapIntensity=.54;
  m.roughness=rough;
  if(colorHex) m.color=new THREE.Color(colorHex);
  m.needsUpdate=true;
  return m;
}
/* 石板色阶变体共用一张 pave 贴图，只换颜色/粗糙度，省显存也保持街面同族 */
function inheritStoneMaps(targetName){
  var m=RW.MATS[targetName], src=RW.MATS.pave;
  if(!m || !src) return;
  m.map=src.map; m.normalMap=src.normalMap;
  m.roughnessMap=src.roughnessMap; m.aoMap=src.aoMap;
  m.aoMapIntensity=src.aoMapIntensity;
  m.needsUpdate=true;
}

function applyMats(){
  if(patchedMats || !window.RW) return;
  patchedMats=true;
  mat('wood',      2.6, .86, null, .34);
  mat('plaster',   1.5, .96, 0xEDE8DC, .28);
  mat('stone',     3.4, .95, null, .40);
  mat('pave',      3.0, .84, null, .38);
  mat('tile',      3.2, .86, 0xBFC3C2, .32);
  mat('hallConcrete',1.4,.94, 0xC9C7C0, .26);
  mat('plinth',    2.4, .92, null, .36);
  mat('dark',      1.2, .92, 0x24262A, .30);
  /* v6.1：v4.0 精修构件原本是纯色，近看发塑料。统一套同族程序贴图 + AO。 */
  /* 注意：贴图本身已有颜色，系数必须用浅色调，不能再用原来的深色值，
     否则「深色系数 × 深色贴图」会二次压暗，整条街像夜景。 */
  skin('tileDeep',  'tile',    3.0, .88, 0xB8C0C2, .30);
  skin('beam',      'wood',    2.6, .86, 0xC0A990, .30);
  skin('timber',    'wood',    2.2, .82, 0xE0CBB0, .26);
  skin('carve',     'wood',    1.8, .88, 0x8A7565, .32);
  skin('lattice',   'wood',    1.6, .90, 0x9A8A7A, .30);
  skin('stoneBlue', 'stone',   2.8, .94, 0xE0E6E8, .28);
  skin('lime',      'plaster', 1.4, .96, 0xFFFDF5, .22);
  skin('gold',      'plaster',  .8, .46, 0xC9A24A, .16);
  skin('lantern',   'plaster', 1.0, .70, 0xC04030, .18);
  /* v6.3 陶缸：贴图本身是褐釉色，系数用浅色，避免二次压暗 */
  skin('crock',     'crock',   2.4, .74, 0xEADCC8, .32);
  skin('crockLip',  'crock',   1.5, .52, 0xCFBEAA, .24);
  if(RW.MATS.lantern){ RW.MATS.lantern.emissive=new THREE.Color(0x8A1F14); RW.MATS.lantern.emissiveIntensity=.72; }
  ['street','wetStone','streetWarm','streetCool','bridgeStone','riverStone'].forEach(inheritStoneMaps);
  // 布类
  var cfg=cloth(), ct=tex(cfg.col), cn=normalFrom(cfg.hgt,1.8);
  RW.MATS.indigo = new THREE.MeshStandardMaterial({
    map:ct, normalMap:cn,
    roughnessMap:roughnessFrom(cfg.hgt,.92,.18), aoMap:aoFrom(cfg.hgt,.24), aoMapIntensity:.65,
    roughness:.96, side:THREE.DoubleSide
  });
  // 地面：找到用 GRASS_TEX 的地形网格
  var gt=grassGround();
  RW.MATS.ground = new THREE.MeshStandardMaterial({
    map:tex(gt.col), normalMap:normalFrom(gt.hgt,2.2),
    roughnessMap:roughnessFrom(gt.hgt,.95,.16), aoMap:aoFrom(gt.hgt,.24), aoMapIntensity:.42,
    roughness:.98, color:0xAEB8A0, vertexColors:true
  });
}
function applyScene(sc){
  if(!sc) return;
  sc.traverse(function(o){
    if(!o.isMesh || !o.geometry) return;
    /* v6.1：aoMap 在 three r149 走 uv2；合批网格原本只有 uv，这里统一补一份。 */
    var uv=o.geometry.getAttribute('uv');
    if(uv && !o.geometry.getAttribute('uv2')) o.geometry.setAttribute('uv2', uv.clone());
    var m=o.material;
    if(!m || !m.map) return;
    if(RW.GRASS && m.map === RW.GRASS()){
      /* P0：地形带顶点色（坡度/河岸/道路混合）；clone 避免把 vertexColors 强加给别的地面网格 */
      var gm=RW.MATS.ground.clone();
      gm.vertexColors = !!o.geometry.getAttribute('color');
      o.material = gm;
    }
  });
}

/* ---------------- 光照配平 ---------------- */
function lighting(scene, sun, isHall){
  if(!scene) return;
  scene.traverse(function(o){
    if(o.isAmbientLight) o.intensity *= isHall ? 1.15 : .50;
    else if(o.isHemisphereLight) o.intensity *= isHall ? 1.20 : .72;
    else if(o.isDirectionalLight && o!==sun) o.intensity *= .7;
    else if(o.isPointLight) o.intensity *= .82;
  });
  if(sun){
    /* 偏暖的斜射光：屋檐、柱廊、桥栏杆的体积关系更清楚，但不把白墙晒爆。 */
    sun.color.setHex(0xFFEBCB);
    sun.intensity = isHall ? sun.intensity : 1.72;
    if(sun.shadow){
      sun.shadow.bias = -.00042;
      sun.shadow.normalBias = .016;
      sun.shadow.radius = 2.1;
    }
  }
  if(!isHall){
    var fill=new THREE.DirectionalLight(0x91B0C8, .25);
    fill.position.set(28, 14, -26);
    scene.add(fill);
    var rim=new THREE.DirectionalLight(0xF0D2A0, .15);
    rim.position.set(-16, 10, -30);
    scene.add(rim);
    if(scene.fog){
      scene.fog.color.setHex(0xC3C8C3);
      scene.fog.density = .0088;
    }
  }
}

/* ---------------- 轻量后处理 ---------------- */
var VS = 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.0,1.0); }';
var FS_BRIGHT = [
  'varying vec2 vUv; uniform sampler2D tDiffuse; uniform float threshold;',
  'void main(){',
  '  vec3 c=texture2D(tDiffuse,vUv).rgb;',
  '  float l=dot(c,vec3(.2126,.7152,.0722));',
  '  float k=smoothstep(threshold,threshold+.35,l);',
  '  gl_FragColor=vec4(c*k,1.0);',
  '}'
].join('\n');
var FS_BLUR = [
  'varying vec2 vUv; uniform sampler2D tDiffuse; uniform vec2 step;',
  'void main(){',
  '  vec3 s=texture2D(tDiffuse,vUv).rgb*.227027;',
  '  s+=texture2D(tDiffuse,vUv+step*1.3846).rgb*.316216;',
  '  s+=texture2D(tDiffuse,vUv-step*1.3846).rgb*.316216;',
  '  s+=texture2D(tDiffuse,vUv+step*3.2308).rgb*.070270;',
  '  s+=texture2D(tDiffuse,vUv-step*3.2308).rgb*.070270;',
  '  gl_FragColor=vec4(s,1.0);',
  '}'
].join('\n');
var FS_COMPOSITE = [
  'varying vec2 vUv;',
  'uniform sampler2D tScene; uniform sampler2D tBloom;',
  'uniform float strength; uniform float exposure; uniform float vignette;',
  'vec3 aces(vec3 x){',
  '  return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.0,1.0);',
  '}',
  'void main(){',
  '  vec3 base=texture2D(tScene,vUv).rgb;',
  '  vec3 bloom=texture2D(tBloom,vUv).rgb;',
  '  vec3 c=base+bloom*strength;',
  '  c=aces(c*exposure);',
  '  c=pow(c,vec3(1.0/2.2));',
  /* 极轻的暗角与暖冷统一：压住边缘杂物，不引入 bloom 泛滥 */
  '  float d=distance(vUv,vec2(0.5));',
  '  c*=1.0-smoothstep(0.34,0.86,d)*vignette;',
  '  c=mix(c,c*vec3(1.018,1.0,0.985),0.55);',
  '  gl_FragColor=vec4(c,1.0);',
  '}'
].join('\n');

function initPost(renderer){
  if(POST.ready || !POST.on) return;
  try{
    var hdr = (renderer.capabilities && renderer.capabilities.isWebGL2) ? THREE.HalfFloatType : THREE.UnsignedByteType;
    var opt={minFilter:THREE.LinearFilter,magFilter:THREE.LinearFilter,format:THREE.RGBAFormat,
             type:hdr,depthBuffer:true,stencilBuffer:false};
    /* 后处理会绕过默认帧缓冲的 antialias；WebGL2 用 4x MSAA 离屏目标补回来。 */
    if(renderer.capabilities && renderer.capabilities.isWebGL2) opt.samples=4;
    rtScene=new THREE.WebGLRenderTarget(2,2,opt);
    var opt2={minFilter:THREE.LinearFilter,magFilter:THREE.LinearFilter,format:THREE.RGBAFormat,
              type:hdr,depthBuffer:false,stencilBuffer:false};
    rtBright=new THREE.WebGLRenderTarget(2,2,opt2);
    rtBlurA=new THREE.WebGLRenderTarget(2,2,opt2);
    rtBlurB=new THREE.WebGLRenderTarget(2,2,opt2);

    /* 提高 bloom 阈值、降低强度：室外高亮（天空/阳光1.72/白墙/水面）大量越过旧阈值 0.72
       导致泛光溢出发花。0.90/0.16 只保留真正的强高光，室内暗景几乎不受影响。 */
    matBright=new THREE.ShaderMaterial({uniforms:{tDiffuse:{value:null},threshold:{value:.90}},
      vertexShader:VS,fragmentShader:FS_BRIGHT,depthTest:false,depthWrite:false});
    matBlur=new THREE.ShaderMaterial({uniforms:{tDiffuse:{value:null},step:{value:new THREE.Vector2()}},
      vertexShader:VS,fragmentShader:FS_BLUR,depthTest:false,depthWrite:false});
    matComposite=new THREE.ShaderMaterial({uniforms:{
      tScene:{value:null},tBloom:{value:null},strength:{value:.14},exposure:{value:.84},
      vignette:{value:.14}
    },vertexShader:VS,fragmentShader:FS_COMPOSITE,depthTest:false,depthWrite:false});

    quadScene=new THREE.Scene();
    quadCam=new THREE.OrthographicCamera(-1,1,1,-1,0,1);
    quad=new THREE.Mesh(new THREE.PlaneGeometry(2,2),matBright);
    quad.frustumCulled=false;
    quadScene.add(quad);
    POST.ready=true;
  }catch(e){
    POST.on=false;
    console.warn('[FX] 后处理不可用，回退到直接渲染',e);
  }
}
function resize(w,h){
  if(!POST.ready) return;
  if(POST.w===w && POST.h===h) return;
  POST.w=w; POST.h=h;
  rtScene.setSize(w,h);
  var bw=Math.max(2,Math.floor(w/2)), bh=Math.max(2,Math.floor(h/2));
  rtBright.setSize(bw,bh); rtBlurA.setSize(bw,bh); rtBlurB.setSize(bw,bh);
}
function render(renderer, scene, cam){
  if(!POST.ready || !POST.on){ renderer.render(scene,cam); return; }
  var oldTone=renderer.toneMapping;
  renderer.toneMapping=THREE.NoToneMapping;
  renderer.setRenderTarget(rtScene);
  renderer.clear();
  renderer.render(scene,cam);
  renderer.toneMapping=oldTone;

  quad.material=matBright;
  matBright.uniforms.tDiffuse.value=rtScene.texture;
  renderer.setRenderTarget(rtBright); renderer.clear(); renderer.render(quadScene,quadCam);

  var bw=rtBright.width, bh=rtBright.height;
  quad.material=matBlur;
  matBlur.uniforms.tDiffuse.value=rtBright.texture;
  matBlur.uniforms.step.value.set(1.4/bw,0);
  renderer.setRenderTarget(rtBlurA); renderer.clear(); renderer.render(quadScene,quadCam);

  matBlur.uniforms.tDiffuse.value=rtBlurA.texture;
  matBlur.uniforms.step.value.set(0,1.4/bh);
  renderer.setRenderTarget(rtBlurB); renderer.clear(); renderer.render(quadScene,quadCam);

  quad.material=matComposite;
  matComposite.uniforms.tScene.value=rtScene.texture;
  matComposite.uniforms.tBloom.value=rtBlurB.texture;
  renderer.setRenderTarget(null);
  renderer.render(quadScene,quadCam);
}

/* ---------------- 对外 ---------------- */
return {
  active:function(){ return enabled; },
  enabled:function(){ return POST.on && POST.ready; },
  applyMats:applyMats,
  applyScene:applyScene,
  lighting:lighting,
  info:function(){
    return {
      post:!!(POST.on && POST.ready),
      samples:rtScene ? (rtScene.samples||0) : 0,
      strength:matComposite ? matComposite.uniforms.strength.value : 0,
      vignette:matComposite ? matComposite.uniforms.vignette.value : 0
    };
  },
  initPost:initPost,
  resize:resize,
  render:render
};
})();
window.FX = FX;
