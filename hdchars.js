/* hdchars.js v2 — GLB 解析 / 程序化骨架蒙皮 / 连续步态 / 防穿模
 * ------------------------------------------------------------------
 * v1 的致命问题：GLB 顶点是 Z-up（节点带 +90°X 旋转才转成 Y-up），
 * 而旧 gait 着色器直接拿 mesh 的【局部 position】按 position.y/uH 分区，
 * 于是 y 其实是「身体厚度」(-0.12~0.22)，z 才是身高 (-1.18~0)。
 * 结果：全身被判成腿、左右半身按 position.x 符号反向平移、
 * 「迈步」变成沿竖直轴上下撕扯 —— 这就是运动割裂与穿模的根因。
 *
 * v2 的做法（依据 GitHub，见 03_docs 调研文档）：
 *  1) 解析时把节点世界矩阵【烘焙进顶点】，再归一化到
 *     Y-up / 脚底=0 / 身高=1 / 中线 x=0 的统一骨架空间；
 *  2) img2threejs/img2threejs  PIPELINE.md Stage 5：
 *     capsule-radius 权重 + region→bone 白名单 + trunk-exclusion shield
 *     + 4 influences 反距离衰减 + 无硬跳变 + Fourier 步态(C¹ 连续)；
 *  3) three.js 官方 webgl_animation_skinning_blending：
 *     权重缓动 1-exp(-k·dt)、速度驱动幅度、相位对齐，消除动作切换折角；
 *  4) three.js CCDIKSolver：旋转限位 / 单轴约束，防止手臂穿躯干、两腿互穿；
 *  5) three.js games_fps + Octree/Capsule：沿法线推出穿透，用于角色互斥。
 * 外部 API（HD.load / instance / has / stat / prefetch / setGait / attachGait）
 * 全部保持兼容，real.js 只需少量增补。
 *
 * v2.1：把放松步行的摆臂收敛到自然幅度（肩峰值 0.35→0.19 rad，
 *       即 ≈20°→11°；肘峰值 0.34→0.19 rad），并开放 HD.armSwing(v) 运行时调节。
 * v2.3：修正脚尖扎地（root 步行微抬）、材质金属度、贴图 mipmap/aniso、
 *       关闭角色阴影改用贴地软影、恢复视锥剔除（解决卡与画面花）。
 * v2.2：自然步行。60/40 支撑摆动、双脚支撑、低离地间隙、脚跟→脚掌→前掌
 *       滚动、双骨解析 IK、按速度匹配步频/步幅、重心横移与骨盆/胸廓反向旋转。
 * v3.0：参考 three-procedural-locomotion(PabloMesquida) 的 armSwing=0（手臂作为
 *       阻尼摆自然垂放）与 opengame 动画规范（步相解耦、避免方波式关节跳变）：
 *       去掉与 cos(ph) 同步的前后大摆臂，改为手臂自然下垂 + 与步相无关的低频
 *       微动；肘部维持放松微屈，走动时手臂贴近身侧、不再跟腿摆。
 * v4.0：步态协调性——① 相位改由实际位移驱动（π·Δs/step），步频/步幅/位移
 *       恒等，加减速与被墙挡住时不再滑脚或原地踏步；② 去掉宿主与骨架之间的
 *       速度/幅度「二次平滑」；③ 步幅不受幅度淡入拖累；④ 髋横移由大腿局部
 *       反向补偿，支撑脚在世界空间真正锁地。手臂仍保持自然垂放不摆。
 * v5.0：无骨骼顶点分区变形（GPU uniform 驱动），避免旧骨骼的瘸/不对称。
 * v5.1：顶点版改为绕髋/膝枢轴旋转 + 摆动期屈膝抬脚 + 手臂低频微摆，
 *       修掉 v5.0「整条腿像布片被推着走」的怪异运动。
 * v10.8：按用户要求恢复正常人行走的「双臂前后自然摆动」——肩关节与同侧腿
 *       反相、左右差 180°，步行峰值约 17°、跑步约 24°，肘部保留放松微屈；
 *       不再使用与步相解耦的低频微动（那会让手臂看起来僵在身侧）。
 * v10.9：按真实步态研究重做为「肩—肘—手」三段：正常成人肩矢状面 ROM 约
 *       30°（Hejrati 2016 实测 29.6°），肘并非伸直而是保持约 20°~30° 屈曲，
 *       肘最大屈曲多数比肩滞后约 20°~24°，前臂/手作为远端双摆继续滞后。
 *       因此这里让肩摆动、肘屈曲、手腕跟随各有相位差，手不再跟着上臂当刚体甩。
 */
(function(global){
  'use strict';

  var TOE_ROLL = 0.070;               // pitch>0 脚尖下压时脚踝抬升（v2.2 基线，保持 IK 平滑）
  var ROOT_LIFT = 0.010;              // v2.3：步行时整体上抬（真实蒙皮测量标定，抵消脚尖扎地）
  var HEEL_ROLL = 0.040;              // pitch<0 脚跟下压时脚踝抬升（v2.2 基线）
  var DEFAULT_HEIGHT = 2.2;
  var BODY_RADIUS_RATIO = 0.17;      // 身体碰撞半径 = 身高 × 该系数
  var armGain = 1.0;                 // v10.8 前后摆臂倍率：默认 1，HD.armSwing(0) 可关闭摆臂、HD.armSwing(1.3) 加大

  function clamp(v,a,b){ return v<a?a:(v>b?b:v); }
  function smoothstep(a,b,v){ var t=clamp((v-a)/(b-a),0,1); return t*t*(3-2*t); }
  /* C¹ 连续的单侧脉冲：Math.max(0,sin) 在过零处一阶导不连续，关节会有可见折角 */
  function pulse(p){ var u=(1-Math.cos(p))*0.5; return u*u; }

  /* ============================================================
     1. GLB 解析：烘焙节点世界矩阵 + 归一化到单位人形空间
     ============================================================ */
  function parseGLB(buf, THREE){
    var dv = new DataView(buf);
    if(dv.getUint32(0, true) !== 0x46546C67) throw new Error('不是有效的 GLB 文件');
    var total = dv.getUint32(8, true), off = 12, gl = null, bin = null;
    while(off + 8 <= total){
      var clen = dv.getUint32(off, true), ctype = dv.getUint32(off + 4, true), st = off + 8;
      if(ctype === 0x4E4F534A) gl = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, st, clen)));
      else if(ctype === 0x004E4942) bin = buf.slice(st, st + clen);
      off = st + clen + (clen % 4 ? 4 - (clen % 4) : 0);
    }
    if(!gl) throw new Error('GLB 缺少 JSON 块');

    var CT = {5120:Int8Array, 5121:Uint8Array, 5122:Int16Array, 5123:Uint16Array, 5125:Uint32Array, 5126:Float32Array};
    var NC = {SCALAR:1, VEC2:2, VEC3:3, VEC4:4, MAT2:4, MAT3:9, MAT4:16};
    function accessor(i){
      var a = gl.accessors[i]; if(!a) return null;
      var bv = gl.bufferViews[a.bufferView], T = CT[a.componentType], n = NC[a.type];
      if(!T || !n) return null;
      var base = (bv.byteOffset || 0) + (a.byteOffset || 0);
      var stride = bv.byteStride || n * T.BYTES_PER_ELEMENT;
      var out = new T(a.count * n), view = new DataView(bin || buf);
      var R = {5120:'getInt8',5121:'getUint8',5122:'getInt16',5123:'getUint16',5125:'getUint32',5126:'getFloat32'}[a.componentType];
      var maxv = {5120:127,5121:255,5122:32767,5123:65535,5125:4294967295,5126:1}[a.componentType];
      for(var k=0;k<a.count;k++) for(var c=0;c<n;c++){
        var v = view[R](base + k*stride + c*T.BYTES_PER_ELEMENT, true);
        out[k*n+c] = a.normalized && a.componentType !== 5126 ? v/maxv : v;
      }
      if(a.normalized && a.componentType !== 5126){
        var f = new Float32Array(a.count*n);
        for(var q=0;q<f.length;q++) f[q]=out[q];
        return f;
      }
      return out;
    }
    var texCache = {};
    function texture(idx, srgb){
      if(idx === undefined) return null;
      var key = idx + '_' + (srgb?1:0);
      if(texCache[key]) return texCache[key];
      var t = gl.textures && gl.textures[idx]; if(!t) return null;
      var im = gl.images && gl.images[t.source !== undefined ? t.source : idx]; if(!im) return null;
      var src;
      if(im.bufferView !== undefined){
        var bv = gl.bufferViews[im.bufferView];
        var blob = new Blob([new Uint8Array(bin, bv.byteOffset||0, bv.byteLength)], {type:im.mimeType||'image/png'});
        src = URL.createObjectURL(blob);
      } else src = im.uri;
      if(!src) return null;
      var tex = new THREE.TextureLoader().load(src);
      if(srgb) tex.encoding = THREE.sRGBEncoding;
      tex.flipY = false;
      if(t.sampler !== undefined && gl.samplers && gl.samplers[t.sampler]){
        var s = gl.samplers[t.sampler];
        var WRAP = {33071:THREE.ClampToEdgeWrapping,10497:THREE.RepeatWrapping,33648:THREE.MirroredRepeatWrapping};
        tex.wrapS = WRAP[s.wrapS] || THREE.RepeatWrapping;
        tex.wrapT = WRAP[s.wrapT] || THREE.RepeatWrapping;
        tex.magFilter = s.magFilter === 9728 ? THREE.NearestFilter : THREE.LinearFilter;
        /* minFilter 用 glTF 采样器指定的 mipmap；默认 LinearMipmapLinear。
           不设 mipmap 会让远景角色贴图剧烈闪烁（画面"花"的主因之一）。 */
        var MINF = {9728:THREE.NearestFilter,9729:THREE.LinearFilter,
                    9984:THREE.NearestMipmapNearestFilter,9985:THREE.LinearMipmapNearestFilter,
                    9986:THREE.NearestMipmapLinearFilter,9987:THREE.LinearMipmapLinearFilter};
        tex.minFilter = MINF[s.minFilter] || THREE.LinearMipmapLinearFilter;
      } else {
        tex.wrapS = THREE.RepeatWrapping; tex.wrapT = THREE.RepeatWrapping;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
      }
      tex.generateMipmaps = true;
      tex.anisotropy = 8;   // 与场景其它贴图一致，斜视角地面角色不再糊
      texCache[key] = tex; return tex;
    }
    function material(mi){
      var m = (gl.materials && gl.materials[mi]) || {}, p = m.pbrMetallicRoughness || {};
      /* 这些角色是布料/皮肤/木材的漫反射模型，GLB 未写 metallicFactor 时
         glTF 规范默认 1（金属），没有环境贴图会渲染得又暗又花。
         v2.3：没有金属粗糙度贴图时按 dielectric 处理（金属度 0）。 */
      var hasMR = !!p.metallicRoughnessTexture;
      var o = {color:0xffffff,
               metalness: hasMR ? (p.metallicFactor === undefined ? 1 : p.metallicFactor)
                                : (p.metallicFactor === undefined ? 0 : p.metallicFactor),
               roughness: p.roughnessFactor === undefined ? 0.88 : p.roughnessFactor,
               side:m.doubleSided ? THREE.DoubleSide : THREE.FrontSide};
      if(p.baseColorFactor) o.color = new THREE.Color(p.baseColorFactor[0],p.baseColorFactor[1],p.baseColorFactor[2]);
      if(m.alphaMode === 'BLEND'){ o.transparent = true; if(p.baseColorFactor) o.opacity = p.baseColorFactor[3]; }
      if(m.alphaMode === 'MASK') o.alphaTest = m.alphaCutoff === undefined ? .5 : m.alphaCutoff;
      var mat = new THREE.MeshStandardMaterial(o);
      if(p.baseColorTexture) mat.map = texture(p.baseColorTexture.index, true);
      if(p.metallicRoughnessTexture){ var mr = texture(p.metallicRoughnessTexture.index,false); mat.metalnessMap = mr; mat.roughnessMap = mr; }
      if(m.normalTexture) mat.normalMap = texture(m.normalTexture.index,false);
      if(m.occlusionTexture) mat.aoMap = texture(m.occlusionTexture.index,false);
      if(m.emissiveTexture) mat.emissiveMap = texture(m.emissiveTexture.index,true);
      if(m.emissiveFactor) mat.emissive = new THREE.Color(m.emissiveFactor[0],m.emissiveFactor[1],m.emissiveFactor[2]);
      /* 旧版 three 需要显式 skinning；新版自动检测，多设一个属性无害 */
      mat.skinning = true;
      if(mat.map) mat.needsUpdate = true;
      return mat;
    }

    var stats = {tris:0, meshes:0, textures:0, vertices:0};
    var geos = [];
    function primitive(p, world){
      var geo = new THREE.BufferGeometry(), at = p.attributes || {};
      if(at.POSITION === undefined) return;
      var pos = accessor(at.POSITION); if(!pos) return;
      if(!(pos instanceof Float32Array)){ var f=new Float32Array(pos.length); for(var i=0;i<pos.length;i++) f[i]=pos[i]; pos=f; }
      geo.setAttribute('position', new THREE.BufferAttribute(pos,3));
      if(at.NORMAL !== undefined){
        var no = accessor(at.NORMAL);
        if(no){ if(!(no instanceof Float32Array)){ var nf=new Float32Array(no.length); for(var j=0;j<no.length;j++) nf[j]=no[j]; no=nf; }
          geo.setAttribute('normal', new THREE.BufferAttribute(no,3)); }
      }
      if(at.TEXCOORD_0 !== undefined){
        var uv = accessor(at.TEXCOORD_0);
        if(uv){ if(!(uv instanceof Float32Array)){ var uf=new Float32Array(uv.length); for(var k=0;k<uv.length;k++) uf[k]=uv[k]; uv=uf; }
          geo.setAttribute('uv', new THREE.BufferAttribute(uv,2)); }
      }
      if(at.COLOR_0 !== undefined){
        var co = accessor(at.COLOR_0);
        if(co){ if(!(co instanceof Float32Array)){ var cf=new Float32Array(co.length); for(var q=0;q<co.length;q++) cf[q]=co[q]; co=cf; }
          geo.setAttribute('color', new THREE.BufferAttribute(co, NC[gl.accessors[at.COLOR_0].type])); }
      }
      if(p.indices !== undefined){ var ix = accessor(p.indices); if(ix){ geo.setIndex(new THREE.BufferAttribute(ix,1)); stats.tris += ix.length/3; } }
      else stats.tris += pos.length/9;
      if(!geo.getAttribute('normal')) geo.computeVertexNormals();
      /* 关键：把节点（含 +90°X 的 Z-up→Y-up 旋转）烘焙进顶点，
         否则顶点永远是躺着/错轴的，任何按 y 分区的动画都会全盘错位。 */
      geo.applyMatrix4(world);
      stats.vertices += geo.getAttribute('position').count;
      stats.meshes++;
      geos.push({geometry:geo, material:material(p.material)});
    }
    function node(ni, parentWorld){
      var n = gl.nodes[ni], local = new THREE.Matrix4();
      if(n.matrix) local.fromArray(n.matrix);
      else {
        var p = n.translation ? new THREE.Vector3().fromArray(n.translation) : new THREE.Vector3();
        var q = n.rotation ? new THREE.Quaternion().fromArray(n.rotation) : new THREE.Quaternion();
        var s = n.scale ? new THREE.Vector3().fromArray(n.scale) : new THREE.Vector3(1,1,1);
        local.compose(p,q,s);
      }
      var world = parentWorld ? parentWorld.clone().multiply(local) : local.clone();
      if(n.mesh !== undefined && gl.meshes[n.mesh])
        (gl.meshes[n.mesh].primitives || []).forEach(function(p){ primitive(p, world); });
      (n.children || []).forEach(function(c){ node(c, world); });
    }
    var sceneIdx = gl.scene || 0, sc = (gl.scenes && gl.scenes[sceneIdx]) || {nodes:[]};
    (sc.nodes || []).forEach(function(i){ node(i, null); });
    if(!geos.length) throw new Error('GLB 中没有可用网格');

    /* ---- 归一化：Y-up / 脚底 0 / 身高 1 / 中线 x=0 / 前后居中 ---- */
    var box = new THREE.Box3();
    geos.forEach(function(g){ g.geometry.computeBoundingBox(); box.union(g.geometry.boundingBox); });
    var H = box.max.y - box.min.y;
    if(!(H > 1e-6)) throw new Error('模型高度异常');
    /* PIPELINE.md：脊柱轴要从【腿】量，不能用整体 bbox 中心（手臂/背包会把它拉偏） */
    var legSum = 0, legN = 0, zMin = Infinity, zMax = -Infinity;
    geos.forEach(function(g){
      var a = g.geometry.getAttribute('position').array;
      for(var i=0;i<a.length;i+=3){
        if(a[i+1] < box.min.y + H*0.28){ legSum += a[i]; legN++; }
        if(a[i+2] < zMin) zMin = a[i+2];
        if(a[i+2] > zMax) zMax = a[i+2];
      }
    });
    var spineX = legN ? legSum/legN : (box.min.x + box.max.x)*0.5;
    var midZ = (zMin + zMax)*0.5;
    var norm = new THREE.Matrix4().makeScale(1/H, 1/H, 1/H);
    norm.setPosition(-spineX/H, -box.min.y/H, -midZ/H);
    geos.forEach(function(g){
      g.geometry.applyMatrix4(norm);
      g.geometry.computeBoundingSphere();
      if(g.geometry.boundingSphere) g.geometry.boundingSphere.radius *= 1.15; // 给蒙皮变形留余量
    });
    stats.textures = Object.keys(texCache).length;

    var root = new THREE.Group();
    geos.forEach(function(g){ root.add(new THREE.Mesh(g.geometry, g.material)); });
    return {geos:geos, root:root, stats:stats, gl:gl,
            meta:{sourceHeight:H, spineX:spineX, midZ:midZ,
                  normalizedBox:{min:box.min.toArray(), max:box.max.toArray()}}};
  }

  /* ============================================================
     2. 程序化人形骨架（归一化身高 1，正面 +Z，X 为左右）
     ============================================================ */
  var BONES = [
    /* 0..5 中轴 */
    {n:'root',    h:[0,0.000,0],      t:[0,0.480,0],        p:-1, g:'trunk', r:0.155},
    {n:'hips',    h:[0,0.480,0],      t:[0,0.620,0],        p:0,  g:'trunk', r:0.140},
    {n:'spine',   h:[0,0.620,0],      t:[0,0.740,0],        p:1,  g:'trunk', r:0.125},
    {n:'chest',   h:[0,0.740,0],      t:[0,0.845,0],        p:2,  g:'trunk', r:0.145},
    {n:'neck',    h:[0,0.845,0],      t:[0,0.885,0],        p:3,  g:'head',  r:0.052},
    {n:'head',    h:[0,0.885,0],      t:[0,1.000,0],        p:4,  g:'head',  r:0.095},
    /* 6..8 左臂（世界 +X 侧） */
    {n:'shoulderL',h:[ 0.105,0.815,0],t:[ 0.150,0.655,0],   p:3,  g:'armL',  r:0.072},
    {n:'elbowL',   h:[ 0.150,0.655,0],t:[ 0.160,0.525,0],   p:6,  g:'armL',  r:0.062},
    {n:'wristL',   h:[ 0.160,0.525,0],t:[ 0.165,0.455,0.01],p:7,  g:'armL',  r:0.052},
    /* 9..11 右臂 */
    {n:'shoulderR',h:[-0.105,0.815,0],t:[-0.150,0.655,0],   p:3,  g:'armR',  r:0.072},
    {n:'elbowR',   h:[-0.150,0.655,0],t:[-0.160,0.525,0],   p:9,  g:'armR',  r:0.062},
    {n:'wristR',   h:[-0.160,0.525,0],t:[-0.165,0.455,0.01],p:10, g:'armR',  r:0.052},
    /* 12..14 左腿 */
    {n:'thighL',   h:[ 0.062,0.475,0],t:[ 0.066,0.265,0],   p:1,  g:'legL',  r:0.082},
    {n:'kneeL',    h:[ 0.066,0.265,0],t:[ 0.068,0.070,0],   p:12, g:'legL',  r:0.068},
    {n:'ankleL',   h:[ 0.068,0.070,0],t:[ 0.068,0.028,0.055],p:13,g:'legL',  r:0.058},
    /* 15..17 右腿 */
    {n:'thighR',   h:[-0.062,0.475,0],t:[-0.066,0.265,0],   p:1,  g:'legR',  r:0.082},
    {n:'kneeR',    h:[-0.066,0.265,0],t:[-0.068,0.070,0],   p:15, g:'legR',  r:0.068},
    {n:'ankleR',   h:[-0.068,0.070,0],t:[-0.068,0.028,0.055],p:16,g:'legR',  r:0.058}
  ];
  var NB = BONES.length;

  function createBones(THREE){
    var bones = BONES.map(function(d){ var b = new THREE.Bone(); b.name = d.n; return b; });
    BONES.forEach(function(d,i){
      var pa = d.p >= 0 ? BONES[d.p].h : [0,0,0];
      bones[i].position.set(d.h[0]-pa[0], d.h[1]-pa[1], d.h[2]-pa[2]);
      if(d.p >= 0) bones[d.p].add(bones[i]);
    });
    return bones;
  }

  /* --- region → bone 白名单 + trunk-exclusion shield + 袍摆抑制 --- */
  function regionMasks(x,y,z){
    var ax = Math.abs(x);
    var armLat = smoothstep(0.052,0.125,ax);
    var armY   = smoothstep(0.43,0.54,y) * (1 - smoothstep(0.82,0.91,y));
    var legY   = 1 - smoothstep(0.46,0.57,y);
    var legLat = smoothstep(0.004,0.045,ax);
    /* 长袍/围裙的下摆横向很宽，若按普通腿权重绑到腿骨，走路会把袍子撕开。
       在 y∈[.16,.60] 且 |x| 大的区域抑制腿权重，让外层衣料跟髋走。 */
    var robe = smoothstep(0.105,0.205,ax) * smoothstep(0.16,0.30,y) * (1 - smoothstep(0.48,0.62,y));
    var arm = armLat*armY, leg = legLat*legY*(1 - 0.78*robe);
    var head = smoothstep(0.83,0.90,y) * (1 - smoothstep(0.075,0.145,ax));
    var limb = arm + leg;
    var trunk = Math.max(0.015, (1 - Math.min(1,limb)) * (1 - head*0.94));
    return {
      trunk:trunk, head:head,
      armL:(x>0?arm:0), armR:(x<0?arm:0),
      legL:(x>0?leg:0), legR:(x<0?leg:0)
    };
  }
  function segDist2(px,py,pz,a,c){
    var abx=c[0]-a[0], aby=c[1]-a[1], abz=c[2]-a[2];
    var apx=px-a[0], apy=py-a[1], apz=pz-a[2];
    var den = abx*abx+aby*aby+abz*abz || 1;
    var t = clamp((apx*abx+apy*aby+apz*abz)/den,0,1);
    var dx=apx-t*abx, dy=apy-t*aby, dz=apz-t*abz;
    return dx*dx+dy*dy+dz*dz;
  }

  /* capsule-radius weighting：4 影响、反距离衰减、全程平滑无硬切 */
  function bindWeights(geometry, THREE, progress){
    var pos = geometry.getAttribute('position'), count = pos.count;
    if(geometry.getAttribute('skinIndex')) return;   // geometry 是共享的，只算一次
    var si = new Uint16Array(count*4), sw = new Float32Array(count*4);
    var score = new Float32Array(NB);
    var idx = [0,0,0,0], val = [0,0,0,0];
    var a = pos.array;
    var chunk = Math.max(1, Math.floor(count/12));
    for(var i=0;i<count;i++){
      var x=a[i*3], y=a[i*3+1], z=a[i*3+2];
      var m = regionMasks(x,y,z);
      for(var b=0;b<NB;b++){
        var d = BONES[b];
        var mask = m[d.g];
        if(mask <= 1e-4){ score[b]=0; continue; }
        var d2 = segDist2(x,y,z,d.h,d.t);
        score[b] = mask / (d2 + d.r*d.r);
      }
      val[0]=val[1]=val[2]=val[3]=0; idx[0]=idx[1]=idx[2]=idx[3]=0;
      for(var s=0;s<NB;s++){
        var v = score[s];
        for(var k=0;k<4;k++) if(v > val[k]){
          for(var q=3;q>k;q--){ val[q]=val[q-1]; idx[q]=idx[q-1]; }
          val[k]=v; idx[k]=s; break;
        }
      }
      var sum = val[0]+val[1]+val[2]+val[3];
      if(sum < 1e-9){ idx[0]=0; val[0]=1; val[1]=val[2]=val[3]=0; sum=1; }
      for(var w=0;w<4;w++){ si[i*4+w]=idx[w]; sw[i*4+w]=val[w]/sum; }
      if(progress && i % chunk === 0) progress(i/count);
    }
    geometry.setAttribute('skinIndex',  new THREE.Uint16BufferAttribute(si,4));
    geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw,4));
    if(progress) progress(1);
  }

  /* ============================================================
     3. Locomotion 控制器：Fourier 步态 + 平滑混合 + 关节限位 + 足部锁地
     ============================================================ */
  /* 速度→步频/步幅。正常步行支撑期约 60%，快走略缩短但不引入腾空期。
     rate 是完整左右腿周期的角速度；step 是单步距离（场景单位）。 */
  function locomotion(speed, height){
    speed = clamp(isFinite(speed) ? speed : 0, 0, 4);
    height = height > 0 ? height : DEFAULT_HEIGHT;
    var brisk = smoothstep(1.45, 2.15, speed);
    var cadence = clamp(112 + speed*12, 112, 142); // 步/分钟，两骨周期包含两步
    var stance = 0.60 - 0.06*brisk;
    var cycle = 120/cadence;
    var step = speed > 0.001 ? speed/(cadence/60) : 0;
    return {cadence:cadence, rate:2*Math.PI/cycle, stance:stance,
            step:step, footTravel:stance*step/height, brisk:brisk};
  }

  function Rig(holder, sets, THREE){
    this.holder = holder; this.sets = sets; this.THREE = THREE;
    this.phase = 0; this.ampTarget = 0; this.amp = 0;
    this.speedTarget = 1.20; this.speed = 1.20;
    this.t = 0; this.turn = 0; this.lastYaw = holder.rotation.y;
    this.tempo = 0.96 + ((rigSeq||0)%5)*0.02;
    this.idleSeed = ((rigSeq||0)+1)*1.731;
    this.lastTick = 0; this.alive = true;
    this.base = sets.map(function(s){
      return s.bones.map(function(b){
        return {rx:b.rotation.x, ry:b.rotation.y, rz:b.rotation.z,
                px:b.position.x, py:b.position.y, pz:b.position.z};
      });
    });
  }
  Rig.prototype.update = function(dt, phase, amp){
    if(!this.alive) return;
    dt = clamp(dt || 0.016, 0, 0.05);
    if(phase !== undefined) this.phase = phase;
    if(amp !== undefined) this.ampTarget = amp;
    this.t += dt*this.tempo;
    /* three.js blending 示例的指数缓动：与帧率无关，切动作不跳 */
    var ease = 1 - Math.exp(-9*dt);
    this.amp += (this.ampTarget - this.amp)*ease;
    this.speed += (this.speedTarget - this.speed)*(1-Math.exp(-7*dt));
    var a = this.amp;
    var ph = this.phase, s1 = Math.sin(ph), c1 = Math.cos(ph);
    var g = locomotion(this.speed, this.holder.scale.y || DEFAULT_HEIGHT);
    /* v4.0 步幅优先跟住身体位移：a 只负责「姿态淡入」，不应把脚的行程按比例缩短，
       否则起步/停步的 0.2~0.3 秒里脚会在地上打滑。a≥.56 时行程已到满值。 */
    var span = g.footTravel * clamp(a*1.8,0,1);
    var clearance = (0.013 + 0.005*g.brisk)*a; // 约 3~4 cm：不跨大步、不高抬脚
    /* 重心横移 / 骨盆胸廓反向扭转提前算，供足部锁地补偿使用 */
    var sway = 0.010*a*s1;
    var twist = 0.030*a*s1;

    /* 转身内倾：把「整体刚性旋转」变成有重心变化的动作 */
    var dyaw = this.holder.rotation.y - this.lastYaw;
    this.lastYaw = this.holder.rotation.y;
    var dYaw = dyaw > Math.PI ? dyaw-2*Math.PI : (dyaw < -Math.PI ? dyaw+2*Math.PI : dyaw);
    this.turn += (clamp(dYaw/Math.max(dt,0.001), -3, 3)/3 - this.turn)*ease;

    /* 单脚轨迹。支撑期脚相对身体匀速后移；摆动期用 Hermite 曲线接回前方，
       两端水平速度与支撑期一致，避免落地/离地瞬间折角。 */
    function foot(offset){
      var u = (ph/(2*Math.PI) + offset) % 1; if(u<0) u+=1;
      var z, pitch, lift=0, contact=false;
      if(u < g.stance){
        contact = true;
        z = span*(1 - 2*u/g.stance);
        pitch = -0.08*(1-smoothstep(0,0.14,u)) + 0.16*smoothstep(0.38,g.stance,u);
      }else{
        var v = (u-g.stance)/(1-g.stance);
        var v2=v*v, v3=v2*v;
        var h00=2*v3-3*v2+1, h10=v3-2*v2+v, h01=-2*v3+3*v2, h11=v3-v2;
        var m = -2*span*(1-g.stance)/g.stance;
        z = h00*(-span) + h10*m + h01*span + h11*m;
        lift = clearance*Math.pow(Math.sin(Math.PI*v),2);
        pitch = 0.16*(1-smoothstep(0,0.32,v)) - 0.08*smoothstep(0.70,1,v);
      }
      pitch *= a;
      /* 脚踝随足部滚动抬起，保持 v2.2 的不对称平滑结构
         （abs() 在过零点不可导会触发 IK 奇异点）。脚尖扎地的最终修正在 root 整体上抬。 */
      var y = 0.070 + Math.max(0,pitch)*TOE_ROLL + Math.max(0,-pitch)*HEEL_ROLL + lift;
      return {z:z, y:y, pitch:pitch, contact:contact, cycle:u};
    }
    var L = foot(0), Rt = foot(0.5);

    /* 双骨 IK：先让骨盆降到两条腿都可到达的高度，再求髋/膝角。
       这样重心低值出现在双脚接触附近，而不是额外给 root 加上下弹跳。 */
    /* 保留 0.003 身高的屈伸余量，不让腿到达 acos 的完全伸直奇异点；
       相当于支撑期保留约 14° 的柔软膝，避免膝盖在伸直线上突然弹起。 */
    var L1=0.210, L2=0.195, reach=L1+L2-0.007;
    var hipY = 0.475 - 0.005*a;
    var solveReach = reach + 0.007*(1-a); // 静止时恢复完整腿部长度，不保持屈膝
    [L,Rt].forEach(function(f){
      f.z = clamp(f.z, -solveReach*0.92, solveReach*0.92);
      var allowed = f.y + Math.sqrt(Math.max(0, solveReach*solveReach-f.z*f.z));
      hipY = Math.min(hipY, allowed);
    });
    hipY = clamp(hipY, 0.35, 0.475);
    function solveLeg(f){
      var down = Math.max(0.02, hipY-f.y), z=f.z;
      var r2 = down*down+z*z;
      var ck = clamp((r2-L1*L1-L2*L2)/(2*L1*L2),-1,1);
      var knee = Math.acos(ck);
      /* reach 已预留 0.007 身高的屈曲余量，避免进入 acos 的完全伸直奇异区；
         这里保持精确解，不用近似膝角换取平滑而把脚压进地面。 */
      var theta = Math.atan2(-z,down);
      var hip = theta - Math.atan2(L2*Math.sin(knee),L1+L2*Math.cos(knee));
      return {hip:hip, knee:knee, ankle:f.pitch-(hip+knee)};
    }
    var legL=solveLeg(L), legR=solveLeg(Rt);
    this.debug={speed:this.speed,cadence:g.cadence,stance:g.stance,footTravel:span,
                hipY:hipY,left:L,right:Rt,legL:legL,legR:legR};

    /* v10.9 真实步态的三段摆臂：肩前后摆（与同侧腿反相、左右差半周期），
       肘保持 20°~30° 屈曲且最大屈曲比肩滞后约 1/15 周期，手腕只做很小的
       跟随角。手不是上臂的刚体延长，而是经肘、腕两级递滞后摆。 */
    var ag = armGain;
    var armBreath = Math.sin(this.t*0.9 + this.idleSeed)*0.5;             // 仅作呼吸级微调
    var armInertia = clamp(this.turn, -1, 1)*(1-Math.exp(-7*(dt||0.016)));
    var armAmp = ag*a*0.29*(1 + 0.22*g.brisk);
    /* 真实步行肩后伸略大于前屈（临床约 21° 后伸 / 17° 前屈），故加 0.06rad 后伸偏置 */
    var armSwing = armAmp*Math.cos(ph) + 0.06*a*ag + 0.012*ag*a*armInertia;
    var shL = clamp( armSwing + 0.010*ag*a*armBreath, -0.60, 0.60);
    var shR = clamp(-armSwing - 0.010*ag*a*armBreath, -0.60, 0.60);
    /* 肘波峰：左侧肩最大前屈在 cycle=.5，滞后后落在 .565；右侧整体错开 .5 */
    var armCyc = ((ph/(2*Math.PI))%1+1)%1;
    var elwL = 0.5 - 0.5*Math.cos(2*Math.PI*(armCyc-0.065));
    var elwR = 0.5 - 0.5*Math.cos(2*Math.PI*(armCyc+0.435));
    var elbowBase = 0.24 + 0.06*g.brisk;
    var elL = -clamp((elbowBase + 0.12*elwL)*a*ag, 0, 0.72);
    var elR = -clamp((elbowBase + 0.12*elwR)*a*ag, 0, 0.72);
    var wrL = 0.030*a*ag*Math.sin(ph-0.62);
    var wrR = 0.030*a*ag*Math.sin(ph+Math.PI-0.62);
    var tilt = 0.012*a*s1 + 0.035*this.turn;
    var breath = Math.sin(this.t*1.15 + this.idleSeed)*0.5 + 0.5;
    var headIdle = Math.sin(this.t*0.63 + this.idleSeed*1.37)*0.016;
    var spread = 0.088;                            // 固定贴身外展，不再随 c1 鼓出

    for(var si=0; si<this.sets.length; si++){
      var B = this.sets[si].bones, base = this.base[si];
      function R(i,x,y,z){
        B[i].rotation.set(base[i].rx + (x||0), base[i].ry + (y||0), base[i].rz + (z||0));
      }
      /* 重心横移、骨盆/胸廓反向扭转；头反向补偿，避免边走边摇头 */
      R(0, 0, 0, 0);
      /* v2.3：步行时整体上抬 ROOT_LIFT*a，抵消 IK 耦合导致的脚尖扎地。
         作用于 root（所有骨骼的祖先），不改变 IK 相对解算 → 无跳变、静止(a=0)不受影响。 */
      B[0].position.set(base[0].px, base[0].py + ROOT_LIFT*a, base[0].pz);
      R(1, 0, twist, tilt);
      B[1].position.set(base[1].px + sway, base[1].py + hipY-0.475, base[1].pz);
      R(2, 0.010*a, -twist*0.45, -tilt*0.35-0.035*this.turn);
      R(3, 0.006*a, -twist*0.55, -tilt*0.25);
      var bs = 1 + 0.008*breath;
      B[3].scale.set(bs, 1 + 0.004*breath, 1 + 0.012*breath);
      R(4, -0.006*a, -twist*0.20, -0.020*this.turn);
      R(5, -0.008*a, -twist*0.35 + headIdle, -tilt*0.25);

      /* v10.9：放宽旧版误留的 ±0.10rad 肩限位（把 17° 摆臂压成 6° 的元凶）。
         肘/腕在此按各自相位叠加，手随前臂走而不是整条手臂刚性摆动。 */
      R(6,  clamp(shL,-0.60,0.60), 0, clamp( spread, 0.075, 0.18));
      R(7,  clamp(elL,-0.72,-0.015), 0, 0);
      R(8,  clamp(wrL,-0.09,0.09), 0, 0);
      R(9,  clamp(shR,-0.60,0.60), 0, clamp(-spread, -0.18, -0.075));
      R(10, clamp(elR,-0.72,-0.015), 0, 0);
      R(11, clamp(wrR,-0.09,0.09), 0, 0);

      /* v4.0 足部锁地：髋骨因 sway 横移时，两条大腿在局部反向补偿同量，
         支撑脚在世界空间里才真正钉住（否则每一步都有 1~2cm 横向搓动）。 */
      B[12].position.set(base[12].px - sway, base[12].py, base[12].pz);
      B[15].position.set(base[15].px - sway, base[15].py, base[15].pz);

      /* 保留小幅外展作为身体/长袍的安全间隔，绝不靠两条腿互穿来换步幅 */
      R(12, clamp(legL.hip,-0.68,0.68), 0, clamp( 0.024 + 0.006*a, 0, 0.060));
      R(13, clamp(legL.knee,0,0.85), 0, 0);
      R(14, clamp(legL.ankle,-0.60,0.60), 0, 0);
      R(15, clamp(legR.hip,-0.68,0.68), 0, clamp(-0.024 - 0.006*a, -0.060, 0));
      R(16, clamp(legR.knee,0,0.85), 0, 0);
      R(17, clamp(legR.ankle,-0.60,0.60), 0, 0);
    }
  };
  Rig.prototype.dispose = function(){ this.alive = false; };

  /* ============================================================
     3b. 顶点分区变形器（v5.0）—— 无骨骼的程序化步态
     ------------------------------------------------------------
     按用户要求：不用骨骼动画，改用「数学驱动的程序化动画」——对模型顶点分区变形，
       腿部（Y 下半）sin 前后交替摆、左右差 180°；
       躯干上下起伏 + 左右微摆；手臂与同侧腿反向摆；幅度自然不夸张。
     模型在 parseGLB 已归一化到【身高 1、脚底 y=0、正面 +Z、X 左右】的单位空间，
     故区域边界可直接用归一化 y/|x| 划分（与 regionMasks 同一坐标约定）。
     变形在顶点着色器里完成（30 万顶点/角色，CPU 逐顶点会掉帧）：
     把 GLSL 注入 <begin_vertex> 之后，CPU 每帧只写 4 个 uniform。
     只改顶点位置、不旋转模型根节点，走路/转向天然叠加。
     ============================================================ */
  var VMODE = false;              // 全局开关：HD.useVertexDeform(true) 打开
  var vdefs = [];                 // 所有顶点变形实例
  /* 顶点版不再是「整条腿平移」：改成绕髋/膝枢轴的旋转，摆腿期才屈膝抬脚。
     这样没有骨骼也能保留关节弯折，但不会像 v5.0 那样把腿当布片推来推去。 */
  var VD_HELPER = [
    'uniform float vPhase;',
    'uniform float vAmp;',
    'uniform float vRun;',
    'uniform float vArm;',
    'vec3 vdRotX(vec3 p, vec3 pivot, float ang){',
    '  float c = cos(ang), s = sin(ang);',
    '  vec3 q = p - pivot;',
    '  return vec3(q.x, q.y*c - q.z*s, q.y*s + q.z*c) + pivot;',
    '}'
  ].join('\n');
  var VD_GLSL = [
    '{',
    '  float vax = abs(position.x);',
    '  float vside = position.x >= 0.0 ? 1.0 : -1.0;',
    /* 分区沿用 regionMasks：手臂横向、腿纵向、宽袍下摆抑制腿权重 */
    '  float varmY = smoothstep(0.38,0.50,position.y) * (1.0 - smoothstep(0.80,0.90,position.y));',
    '  float varmLat = smoothstep(0.055,0.15,vax);',
    /* v10.9：手掌/手指比袖口更低、更靠外，单独补权重，确保手也真正跟着摆动 */
    '  float vhandLat = smoothstep(0.10,0.18,vax) * (1.0 - smoothstep(0.44,0.54,position.y));',
    '  float varm = max(varmLat * varmY, vhandLat * 0.90);',
    '  float vrobe = smoothstep(0.105,0.205,vax) * smoothstep(0.16,0.30,position.y) * (1.0 - smoothstep(0.48,0.62,position.y));',
    '  float vlegY = 1.0 - smoothstep(0.46,0.56,position.y);',
    '  float vlegLat = smoothstep(0.010,0.055,vax);',
    '  float vleg = vlegLat * vlegY * (1.0 - 0.72*vrobe) * (1.0 - varm);',
    '  float vtorso = clamp(1.0 - vleg - varm, 0.0, 1.0) * (1.0 - smoothstep(0.84,0.93,position.y));',
    '  float va = vAmp;',
    '  float vrunk = 1.0 + 0.65 * vRun;',
    /* 步态周期：右侧 u=phase/2π，左侧错开半周期（cos：u=0 脚在前，u=.5 脚在后） */
    '  float vcyc = fract(vPhase * 0.15915494 + (vside > 0.0 ? 0.0 : 0.5));',
    '  float vhip = cos(vcyc * 6.2831853) * 0.340 * va * vrunk;',
    '  float vswing = clamp((vcyc - 0.60) / 0.40, 0.0, 1.0);',
    '  float vknee = sin(vswing * 3.14159265) * 0.42 * va * vrunk;',
    '  float vlift = smoothstep(0.60,0.74,vcyc) * (1.0 - smoothstep(0.88,1.0,vcyc)) * 0.026 * va * vrunk;',
    /* 髋枢轴旋转 + 膝枢轴屈曲；权重在膝盖附近平滑过渡，避免关节断口 */
    '  vec3 vhipP = vec3(position.x, 0.475, 0.0);',
    '  vec3 vkneeP = vdRotX(vec3(position.x, 0.265, 0.0), vhipP, -vhip);',
    '  vec3 vq = vdRotX(transformed, vhipP, -vhip);',
    '  float vlower = 1.0 - smoothstep(0.245,0.305,position.y);',
    '  vq = mix(vq, vdRotX(vq, vkneeP, vknee), vlower);',
    '  vq.y += vlift * vlower * smoothstep(0.02,0.10,position.y);',
    '  transformed = mix(transformed, vq, vleg);',
    /* v10.9 肩—肘—手三段：肩前后摆约 17°；肘保持 14°~21° 基础屈曲，
       屈曲峰值比肩滞后约 1/15 周期（远段惯性）；手腕再小幅滞后。
       手由肘、腕两级枢轴带动，不再和上臂一起像橡皮棒整体摆。 */
    '  float varmSwing = (cos(vcyc * 6.2831853) * 0.29 * (1.0 + 0.22 * vRun) + 0.06) * va * vArm;',
    '  vec3 vshoulderP = vec3(position.x, 0.805, 0.0);',
    '  vec3 vupperPos = vdRotX(transformed, vshoulderP, varmSwing);',
    '  vec3 velbowP = vdRotX(vec3(position.x, 0.635, 0.0), vshoulderP, varmSwing);',
    '  float velw = 0.5 - 0.5 * cos(6.2831853 * (vcyc - 0.065));',
    '  float velbowFlex = (0.24 + 0.06 * vRun + 0.12 * velw) * va * vArm;',
    '  vec3 vforePos = vdRotX(vupperPos, velbowP, -velbowFlex);',
    '  vec3 vwristP0 = vec3(position.x, 0.520, 0.0);',
    '  vec3 vwristP = vdRotX(vdRotX(vwristP0, vshoulderP, varmSwing), velbowP, -velbowFlex);',
    '  float vwristAng = 0.030 * va * vArm * sin(vcyc * 6.2831853 - 0.62);',
    '  vec3 vhandPos = vdRotX(vforePos, vwristP, vwristAng);',
    '  float vforeMask = varm * (1.0 - smoothstep(0.615, 0.665, position.y));',
    '  float vhandMask = varm * (1.0 - smoothstep(0.495, 0.545, position.y));',
    '  vec3 vaPos = mix(vupperPos, vforePos, vforeMask);',
    '  vaPos = mix(vaPos, vhandPos, vhandMask);',
    '  transformed = mix(transformed, vaPos, varm);',
    /* 躯干：2 倍频轻起伏 + 极小横摆；头随躯干，不单独点头 */
    '  transformed.y += vtorso * sin(vPhase*2.0) * va * 0.006 * vrunk;',
    '  transformed.x += vtorso * vside * vhip * 0.012;',
    '}'
  ].join('\n');

  function VDeformer(holder, meshes, THREE){
    this.holder=holder; this.isVD=true; this.alive=true;
    this.u={vPhase:{value:0}, vAmp:{value:0}, vRun:{value:0}, vArm:{value:armGain}};
    this.phase=0; this.amp=0; this.ampTarget=0; this.speed=1.2; this.t=0;
    var self=this;
    meshes.forEach(function(mesh){
      var mat=mesh.material;
      mat.skinning=false;                       // 普通 Mesh 不做骨骼蒙皮
      mat.onBeforeCompile=function(shader){
        shader.uniforms.vPhase=self.u.vPhase;
        shader.uniforms.vAmp=self.u.vAmp;
        shader.uniforms.vRun=self.u.vRun;
        shader.uniforms.vArm=self.u.vArm;
        shader.vertexShader=VD_HELPER+'\n'+shader.vertexShader;
        shader.vertexShader=shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n'+VD_GLSL);
      };
      mat.needsUpdate=true;
    });
  }
  VDeformer.prototype.update=function(dt, phase, amp){
    if(!this.alive) return;
    dt=clamp(dt||0.016,0,0.05);
    if(phase!==undefined) this.phase=phase;
    if(amp!==undefined) this.ampTarget=amp;
    var ease=1-Math.exp(-12*dt);
    this.amp+=(this.ampTarget-this.amp)*ease;
    this.t+=dt;
    this.u.vPhase.value=this.phase;
    this.u.vAmp.value=this.amp;
    this.u.vRun.value=clamp((this.speed-1.9)/1.4,0,1);
    this.u.vArm.value=armGain;
  };
  VDeformer.prototype.dispose=function(){ this.alive=false; };

  /* ============================================================
     4. 模板 / 实例 / 注册表
     ============================================================ */
  var templates = {}, pending = {}, failed = {};
  var defaults = {height:DEFAULT_HEIGHT, base:'assets/models/'};
  var rigs = [], rigSeq = 0;
  /* v10.7：解析队列。微信里 7 个高模若同帧一起 parseGLB+bindWeights（每个 ~30 万顶点），
     主线程会被连续占住数秒，摇杆拖动事件排不上队 → "进村后很卡、摇杆没反应"。
     这里把"下载"与"解析"解耦：XHR 仍并行下载，但解析一次只做一个，之间让出一帧。 */
  var parseQ = [], parseBusy = false;
  function parseQueue(item){
    parseQ.push(item);
    if(!parseBusy) parseNext();
  }
  function parseNext(){
    if(!parseQ.length){ parseBusy = false; return; }
    parseBusy = true;
    var it = parseQ.shift();
    var run = function(){
      try{
        var parsed = parseGLB(it.buf, it.THREE);
        parsed.geos.forEach(function(g){ bindWeights(g.geometry, it.THREE); });
        templates[it.id] = {id:it.id, geos:parsed.geos, root:parsed.root, stats:parsed.stats,
                            meta:parsed.meta, height:it.opts.height || defaults.height,
                            yaw:it.opts.yaw || 0, url:it.url};
        it.flush(templates[it.id]);
      }catch(e){
        failed[it.id] = e.message;
        if(global.console) console.error('[HD] '+it.id, e);
        it.flush(null);
      }
      /* 让出一帧再解析下一个：摇杆/渲染得以插空，不再整段冻结 */
      setTimeout(parseNext, 16);
    };
    if(global.requestAnimationFrame) global.requestAnimationFrame(function(){ setTimeout(run, 0); });
    else setTimeout(run, 0);
  }

  function now(){ return (global.performance && performance.now) ? performance.now() : Date.now(); }

  function load(id, opts, cb){
    if(typeof opts === 'function'){ cb = opts; opts = {}; }
    opts = opts || {};
    if(templates[id]){ if(cb) cb(templates[id]); return; }
    if(failed[id]){ if(cb) cb(null); return; }
    if(pending[id]){ if(cb) pending[id].push(cb); return; }
    pending[id] = cb ? [cb] : [];
    var THREE = opts.THREE || global.THREE;
    if(!THREE) throw new Error('HD.load 需要 THREE');
    var url = opts.url || (defaults.base + id + '.glb');
    requestUrl(url, false);
    function requestUrl(u, retried){
      var req = new XMLHttpRequest();
      req.open('GET', u + (opts.cacheBust ? '?v=' + Date.now() : ''), true);
      req.responseType = 'arraybuffer';
      function fail(reason){
        /* v10.7 保险：手机低模若漏推/404，自动回退原高模，绝不变成方块人 */
        if(!retried && /models_lo\//.test(u)){ requestUrl('assets/models/' + id + '.glb', true); return; }
        failed[id] = reason; flush(null);
      }
      req.onload = function(){
        if(req.status !== 200 && req.status !== 0){ fail(String(req.status)); return; }
        /* v10.7：入队串行解析，解析完才回调换身；下载仍然并行 */
        parseQueue({id:id, buf:req.response, THREE:THREE, opts:opts, url:u, flush:flush});
      };
      req.onerror = function(){ fail('网络错误'); };
      req.send();
    }
    function flush(t){
      var list = pending[id] || []; delete pending[id];
      list.forEach(function(f){ if(f) f(t); });
    }
  }

  /* 贴地软圆影：角色不再 castShadow（省 300 万面阴影 pass），
     改用一个半透明渐变圆面贴地，保留接地感且几乎零成本。纹理全局共享。 */
  var blobTex = null;
  function getBlobTexture(THREE){
    if(blobTex) return blobTex;
    try{
      var c = document.createElement('canvas'); c.width = c.height = 128;
      var ctx = c.getContext('2d');
      var grd = ctx.createRadialGradient(64,64,4,64,64,62);
      grd.addColorStop(0,'rgba(0,0,0,0.46)');
      grd.addColorStop(0.55,'rgba(0,0,0,0.26)');
      grd.addColorStop(1,'rgba(0,0,0,0)');
      ctx.fillStyle = grd; ctx.fillRect(0,0,128,128);
      blobTex = new THREE.CanvasTexture(c);
    }catch(e){ blobTex = null; }
    return blobTex;
  }
  function makeBlob(THREE, radius){
    var tex = getBlobTexture(THREE);
    if(!tex) return null;
    var m = new THREE.Mesh(
      new THREE.PlaneGeometry(radius*2.6, radius*2.6),
      new THREE.MeshBasicMaterial({map:tex, transparent:true, depthWrite:false,
                                   opacity:0.9, toneMapped:false}));
    m.rotation.x = -Math.PI/2;
    m.position.y = 0.012;
    m.renderOrder = -1;
    return m;
  }

  function instance(id, opts){
    opts = opts || {};
    var t = templates[id];
    if(!t) return null;
    var THREE = global.THREE;
    var holder = new THREE.Group();
    var useVD = VMODE && !opts.forceBone;   // 全局顶点变形开关；预览页可 forceBone 回退骨骼
    var meshes = [];
    var sets = t.geos.map(function(g){
      /* 几何共享（30 万顶点只存一份），材质按实例克隆：
         预览页的线框开关若改共享材质，会把所有角色一起变成线框。 */
      var mat = g.material.clone();
      if(useVD){
        /* v5.0 顶点分区变形：普通 Mesh + 注入变形 shader，不建骨骼、不蒙皮。
           geometry 上残留的 skinIndex/skinWeight 属性对普通 Mesh 无害（shader 不读取）。 */
        var vmesh = new THREE.Mesh(g.geometry, mat);
        vmesh.castShadow = false; vmesh.receiveShadow = true;
        vmesh.frustumCulled = true;
        holder.add(vmesh);
        meshes.push(vmesh);
        return {mesh:vmesh};
      }
      var bones = createBones(THREE);
      var skeleton = new THREE.Skeleton(bones);
      mat.skinning = true;
      var mesh = new THREE.SkinnedMesh(g.geometry, mat);
      /* v2.3 性能：300 万面角色若 castShadow，阴影 pass 每帧要再画 300 万面，
         这是卡顿主因。角色改用贴地软圆影（real.js 的 foot shadow），自身不投影。 */
      mesh.castShadow = false; mesh.receiveShadow = true;
      /* 恢复视锥剔除：包围球在 parseGLB 已按蒙皮余量放大 1.15 倍，
         画面外的角色不再浪费 50 万面 draw call。 */
      mesh.frustumCulled = true;
      mesh.add(bones[0]);                        // 官方写法：根骨挂在 SkinnedMesh 下
      mesh.bind(skeleton);                       // bindMatrix = mesh.matrixWorld（含 holder 变换）
      holder.add(mesh);
      return {bones:bones, skeleton:skeleton, mesh:mesh};
    });
    holder.scale.setScalar(opts.height || t.height);
    holder.rotation.y = (opts.yaw !== undefined ? opts.yaw : t.yaw);
    /* 贴地软影：几何半径按 scale 反算，缩放后覆盖约 0.5m；y 抬 0.012 防与地面 z-fighting */
    var blob = makeBlob(THREE, BODY_RADIUS_RATIO*1.35/(opts.height || t.height));
    if(blob){ blob.name = 'blobShadow'; holder.add(blob); holder.userData.blob = blob; }
    holder.userData.hd = t;
    holder.userData.hdId = id;
    holder.userData.bodyRadius = BODY_RADIUS_RATIO * (opts.height || t.height);
    var drv;
    if(useVD){
      drv = new VDeformer(holder, meshes, THREE);
      vdefs.push(drv);
    }else{
      drv = new Rig(holder, sets, THREE);
      drv.seq = ++rigSeq;
      rigs.push(drv);
    }
    holder.userData.rig = drv;
    holder.userData.gait = drv;       // real.js 用 ud.gait 判断是否为高清网格，保持兼容
    return holder;
  }

  /* 兼容旧接口：现在返回的是 rig 而不是 shader uniforms */
  function attachGait(obj){ return obj && obj.userData && obj.userData.rig; }

  /* real.js 每帧调用：设置相位/幅度；若宿主没跑 tickAll，则自行兜底驱动 */
  function setGait(obj, phase, amp, speed){
    var rig = obj && obj.userData && obj.userData.rig;
    if(!rig) return false;
    rig.phase = phase || 0;
    rig.ampTarget = amp || 0;
    if(speed !== undefined){
      var sv = clamp(isFinite(speed)?speed:0,0,4);
      rig.speedTarget = sv;
      rig.speed = sv;
    }
    if(rig.isVD){
      /* v5.0 顶点变形：实时写 uniform。amp 这里直接对齐宿主（宿主已平滑），
         避免 shader 端二次平滑造成起步滞后。 */
      rig.amp = rig.ampTarget;
      rig.u.vPhase.value = rig.phase;
      rig.u.vAmp.value = rig.amp;
      rig.u.vRun.value = clamp((rig.speed-1.9)/1.4,0,1);
      rig.u.vArm.value = armGain;
      return true;
    }
    /* v4.0 骨架：宿主已对幅度做过平滑，这里直接对齐，避免二次滞后 */
    rig.amp = rig.ampTarget;
    var t = now();
    if(t - rig.lastTick > 120){ rig.update(clamp((t - (rig.lastTick||t-16))/1000,0,0.05)); rig.lastTick = t; }
    return true;
  }

  /* 全局心跳：所有实例（含静止 NPC）都有 idle 呼吸与幅度平滑 */
  function tickAll(dt){
    var t = now(), i, r;
    /* v5.0 顶点变形实例：宿主每帧已 setGait 驱动，这里只兜底同步 uniform（不改 amp，
       否则静止 NPC 会被 tickAll 用 ampTarget=0 反复平滑，与宿主的幅度淡入打架）。 */
    for(i=vdefs.length-1;i>=0;i--){
      r=vdefs[i];
      if(!r.alive){ vdefs.splice(i,1); continue; }
      r.u.vPhase.value=r.phase; r.u.vAmp.value=r.amp;
      r.u.vArm.value=armGain;
    }
    if(!rigs.length) return;
    for(i=rigs.length-1;i>=0;i--){
      r = rigs[i];
      if(!r.alive){ rigs.splice(i,1); continue; }
      r.update(dt);
      r.lastTick = t;
    }
  }

  /* 角色互斥：沿法线推出穿透（three.js games_fps 的 capsule 推出思路，2D 圆柱版）
     bodies: [{x, z, r, fixed}]，返回每个 body 修正后的 {x,z}；可传 setter 直接写回 */
  function separate(bodies, iterations){
    var n = bodies.length, it = iterations || 2;
    for(var k=0;k<it;k++){
      for(var i=0;i<n;i++) for(var j=i+1;j<n;j++){
        var A=bodies[i], B=bodies[j];
        var dx=A.x-B.x, dz=A.z-B.z;
        var d2=dx*dx+dz*dz, rr=A.r+B.r;
        if(d2 >= rr*rr) continue;
        var d=Math.sqrt(d2);
        if(d < 1e-5){ dx=1; dz=0; d=1; }
        var push=(rr-d)*0.5;
        var nx=dx/d, nz=dz/d;
        /* 可动权重：静态 NPC 不被玩家推走；两个静态体本身重叠时各让一半，
           否则初始摆放一旦有交叠就永远解不开。 */
        var wa = A.fixed ? 0 : 1, wb = B.fixed ? 0 : 1;
        if(wa + wb === 0){ wa = 0.5; wb = 0.5; }
        var tot = wa + wb;
        A.x += nx*push*2*wa/tot; A.z += nz*push*2*wa/tot;
        B.x -= nx*push*2*wb/tot; B.z -= nz*push*2*wb/tot;
      }
    }
    return bodies;
  }

  function prefetch(ids, onProgress, onDone){
    /* v10.6：并行拉取。旧版串行（一个下完才下一个），7 个高模共 ~100MB，
       微信里前几个就把 90 秒窗口耗光，后面的 NPC 永远换不上 → 全是方块。
       并行发起后各自回调，谁到谁换身，互不拖累。 */
    var total=ids.length, done=0, ok=0;
    if(!total){ if(onDone) onDone(0,0); return; }
    ids.forEach(function(id){
      load(id, {}, function(t){
        done++;
        if(t) ok++;
        if(onProgress) onProgress(done, total, id, !!t);
        if(done>=total && onDone) onDone(ok, total);
      });
    });
  }

  /* 保留旧导出，语义改为「把 obj 归一化到目标高度」的便捷函数 */
  function normalizeTo(obj, THREE, height, yaw){
    obj.updateMatrixWorld(true);
    var box = new THREE.Box3().setFromObject(obj);
    var size = new THREE.Vector3(); box.getSize(size);
    var center = new THREE.Vector3(); box.getCenter(center);
    var h = size.y || 1, s = (height || DEFAULT_HEIGHT)/h;
    obj.scale.setScalar(s);
    obj.position.set(-center.x*s, -box.min.y*s, -center.z*s);
    obj.rotation.y = yaw || 0;
    return {height:h*s, scale:s, sourceHeight:h, box:box,
            pos:[-center.x*s, -box.min.y*s, -center.z*s], rot:yaw||0};
  }

  global.HD = {
    version:5.3,
    /* v5.1 顶点分区变形开关：必须在 instance() 之前调用（游戏 init 里设）。
       传 true 启用无骨骼的顶点着色器步态（髋/膝枢轴旋转）；false 回退 18 骨骨架（预览页默认）。 */
    useVertexDeform:function(v){ if(v!==undefined) VMODE=!!v; return VMODE; },
    vertexMode:function(){ return VMODE; },
    locomotion:locomotion,
    parseGLB:parseGLB,
    bindWeights:bindWeights,
    createBones:createBones,
    BONES:BONES,
    normalizeTo:normalizeTo,
    load:load,
    instance:instance,
    prefetch:prefetch,
    attachGait:attachGait,
    setGait:setGait,
    /* 前后摆臂倍率：无参返回当前倍率，运行时可调（0~1.6，1.0 = 正常人步行基线） */
    armSwing:function(v){ if(v!==undefined) armGain = clamp(parseFloat(v)||0, 0, 1.6); return armGain; },
    tickAll:tickAll,
    separate:separate,
    bodyRadius:function(h){ return BODY_RADIUS_RATIO*(h||defaults.height); },
    rigs:function(){ return rigs.slice(); },
    vdefs:function(){ return vdefs.slice(); },
    has:function(id){ return !!templates[id]; },
    stat:function(id){
      var t=templates[id];
      return t ? {tris:t.stats.tris, meshes:t.stats.meshes, textures:t.stats.textures,
                  vertices:t.stats.vertices, height:t.height, bones:NB,
                  sourceHeight:t.meta.sourceHeight} : null;
    },
    meta:function(id){ return templates[id] ? templates[id].meta : null; },
    base:function(v){ if(v) defaults.base=v; return defaults.base; },
    height:function(v){ if(v) defaults.height=v; return defaults.height; },
    ids:function(){ return Object.keys(templates); }
  };
})(window);
