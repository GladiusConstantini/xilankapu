/* ============================================================
   ginkgo_v2.js — 精致银杏树（从 build-web-3d-models / ginkgo-v2 移植）
   依赖：全局 THREE（r149+）。自包含，不依赖 addons 与 renderer。
   对外：GINKGO_V2.build(H) -> THREE.Group
         group.userData.updateWind(t)  —— 每帧调用，驱动枝叶微风
         group.userData.bird           —— 树上那只鸟（化鸟母题）
   ============================================================ */
(function(global){
  'use strict';
  var T = global.THREE;

  function mulberry32(seed){
    return function(){
      var t = (seed += 0x6d2b79f5);
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  var clamp = function(v,a,b){ return Math.max(a, Math.min(b, v)); };

  /* three r149 全局版没有 BufferGeometryUtils，这里实现所需的最小合并：
     只合并属性集合一致的 BufferGeometry（position/normal/uv，均带 index） */
  function mergeGeometries(list){
    if(!list.length) return new T.BufferGeometry();
    var totalV = 0, totalI = 0;
    list.forEach(function(g){
      totalV += g.attributes.position.count;
      totalI += g.index ? g.index.count : g.attributes.position.count;
    });
    var pos = new Float32Array(totalV*3);
    var nor = new Float32Array(totalV*3);
    var uv  = new Float32Array(totalV*2);
    var idx = totalV > 65535 ? new Uint32Array(totalI) : new Uint16Array(totalI);
    var vo = 0, io = 0;
    list.forEach(function(g){
      var p = g.attributes.position.array;
      var n = g.attributes.normal ? g.attributes.normal.array : null;
      var u = g.attributes.uv ? g.attributes.uv.array : null;
      var c = g.attributes.position.count;
      pos.set(p, vo*3);
      if(n) nor.set(n, vo*3);
      if(u) uv.set(u, vo*2);
      if(g.index){
        var ia = g.index.array;
        for(var i=0;i<ia.length;i++) idx[io+i] = ia[i] + vo;
        io += ia.length;
      } else {
        for(var j=0;j<c;j++) idx[io+j] = vo + j;
        io += c;
      }
      vo += c;
    });
    var out = new T.BufferGeometry();
    out.setAttribute('position', new T.BufferAttribute(pos,3));
    out.setAttribute('normal',   new T.BufferAttribute(nor,3));
    out.setAttribute('uv',       new T.BufferAttribute(uv,2));
    out.setIndex(new T.BufferAttribute(idx,1));
    out.computeBoundingSphere();
    return out;
  }

  /* ---------- 纹理（canvas 程序化，无外部资源） ---------- */
  function barkTexture(){
    var size = 512;
    var cv = document.createElement('canvas'); cv.width = cv.height = size;
    var c = cv.getContext('2d');
    c.fillStyle = '#99958b'; c.fillRect(0,0,size,size);
    var rnd = mulberry32(44013);
    for(var x=-14; x<size+18; x += 9 + rnd()*9){
      c.beginPath(); c.moveTo(x,-5);
      for(var y=0;y<=size+10;y+=13){
        var drift = Math.sin(y*.033 + x*.04)*4 + (rnd()-.5)*5;
        c.lineTo(x+drift, y);
      }
      c.lineWidth = 2 + rnd()*4;
      c.strokeStyle = 'rgba(51,47,42,'+(.22+rnd()*.24)+')';
      c.stroke();
    }
    for(var i=0;i<150;i++){
      c.fillStyle = 'rgba(235,229,211,'+(.035+rnd()*.08)+')';
      c.fillRect(rnd()*size, rnd()*size, 1+rnd()*3, 8+rnd()*24);
    }
    var tex = new T.CanvasTexture(cv);
    tex.wrapS = tex.wrapT = T.RepeatWrapping;
    tex.repeat.set(3, 4.5);
    if(T.SRGBColorSpace) tex.colorSpace = T.SRGBColorSpace;
    tex.name = 'Generated longitudinal bark detail';
    return tex;
  }
  function veinTexture(){
    var size = 256;
    var cv = document.createElement('canvas'); cv.width = cv.height = size;
    var c = cv.getContext('2d');
    var g = c.createLinearGradient(0,size,0,0);
    g.addColorStop(0,'#dfe5b8'); g.addColorStop(.35,'#f3f0cd'); g.addColorStop(1,'#fff9d9');
    c.fillStyle = g; c.fillRect(0,0,size,size);
    c.lineCap = 'round';
    for(var i=0;i<=30;i++){
      var a = -1.24 + (2.48)*(i/30);
      var r = size*(.43 - .1*Math.exp(-Math.pow(a/.18,2)));
      var ex = size*.5 + Math.sin(a)*r*.9;
      var ey = size*.96 - Math.cos(a)*r*1.72;
      c.beginPath(); c.moveTo(size*.5, size*.98);
      c.quadraticCurveTo(size*.5+Math.sin(a)*r*.35, size*.55-Math.cos(a)*r*.55, ex, ey);
      c.strokeStyle = 'rgba(88,88,42,'+(i%3===0?.58:.34)+')';
      c.lineWidth = i%3===0?1.8:1.05; c.stroke();
    }
    var lr = mulberry32(8839);
    for(var k=0;k<160;k++){
      c.fillStyle = 'rgba(123,111,56,'+(lr()*.055)+')';
      c.beginPath(); c.arc(lr()*size, lr()*size, .5+lr()*1.7, 0, 6.283); c.fill();
    }
    var tex = new T.CanvasTexture(cv);
    if(T.SRGBColorSpace) tex.colorSpace = T.SRGBColorSpace;
    tex.name = 'Generated ginkgo dichotomous vein map';
    return tex;
  }

  /* ---------- 叶几何：带中裂与波缘的二歧扇叶 ---------- */
  function makeLeafGeometry(){
    var positions = [0,0,0], normals=[0,0,1], uvs=[.5,.98], indices=[];
    var segments = 28;
    for(var i=0;i<=segments;i++){
      var a = -1.25 + 2.5*(i/segments);
      var notch = .36*Math.exp(-Math.pow(a/.18,2));
      var scallop = .012*Math.sin(i*2.25);
      var radius = 1 - notch + scallop;
      var x = Math.sin(a)*radius*.78;
      var y = Math.cos(a)*radius;
      var z = Math.sin(a*2.1)*.018 + Math.sin(i*1.7)*.008;
      positions.push(x,y,z); normals.push(0,0,1);
      uvs.push(.5+x*.49, .98-y*.92);
      if(i>0) indices.push(0, i, i+1);
    }
    var geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(positions,3));
    geo.setAttribute('normal', new T.Float32BufferAttribute(normals,3));
    geo.setAttribute('uv', new T.Float32BufferAttribute(uvs,2));
    geo.setIndex(indices); geo.computeBoundingSphere();
    geo.name = 'Scalloped two-lobed ginkgo fan';
    return geo;
  }

  /* ---------- 管状枝干几何 ---------- */
  function makeTubeGeometry(points, radii, sides, ribbed, phase){
    sides = sides || 7; ribbed = !!ribbed; phase = phase || 0;
    var positions=[], normals=[], uvs=[], indices=[];
    for(var i=0;i<points.length;i++){
      var prev = points[Math.max(0,i-1)], next = points[Math.min(points.length-1,i+1)];
      var tangent = next.clone().sub(prev).normalize();
      var ref = Math.abs(tangent.y)>.86 ? new T.Vector3(0,0,1) : new T.Vector3(0,1,0);
      var normal = new T.Vector3().crossVectors(tangent, ref).normalize();
      var binormal = new T.Vector3().crossVectors(tangent, normal).normalize();
      for(var j=0;j<sides;j++){
        var ang = j/sides*6.283;
        var ridge = ribbed
          ? 1 + .075*Math.sin(ang*11+phase) + .028*Math.sin(ang*5-i*.72)
          : 1 + .025*Math.sin(ang*3+phase+i*.4);
        var rad = radii[i]*ridge;
        var rv = normal.clone().multiplyScalar(Math.cos(ang)).addScaledVector(binormal, Math.sin(ang));
        var p = points[i].clone().addScaledVector(rv, rad);
        positions.push(p.x,p.y,p.z); normals.push(rv.x,rv.y,rv.z);
        uvs.push(j/sides, i/(points.length-1));
      }
    }
    for(var ii=0;ii<points.length-1;ii++) for(var jj=0;jj<sides;jj++){
      var nj = (jj+1)%sides;
      var a = ii*sides+jj, b = (ii+1)*sides+jj, c = (ii+1)*sides+nj, d = ii*sides+nj;
      indices.push(a,b,d, b,c,d);
    }
    var geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(positions,3));
    geo.setAttribute('normal', new T.Float32BufferAttribute(normals,3));
    geo.setAttribute('uv', new T.Float32BufferAttribute(uvs,2));
    geo.setIndex(indices); geo.computeBoundingSphere();
    return geo;
  }

  function branchPath(start, direction, length, segments, lift, sideCurve){
    sideCurve = sideCurve || 0;
    var pts = [], dir = direction.clone().normalize();
    var side = new T.Vector3(-dir.z, 0, dir.x).normalize();
    for(var i=0;i<=segments;i++){
      var t = i/segments;
      pts.push(start.clone()
        .addScaledVector(dir, length*t)
        .addScaledVector(new T.Vector3(0,1,0), lift*(t*.68 + Math.sin(t*Math.PI)*.22))
        .addScaledVector(side, sideCurve*Math.sin(t*Math.PI)));
    }
    return pts;
  }
  function pointAndTangent(pts, t){
    var scaled = clamp(t,0,.9999)*(pts.length-1);
    var i = Math.floor(scaled), a = scaled-i;
    var p = pts[i].clone().lerp(pts[Math.min(i+1,pts.length-1)], a);
    var prev = pts[Math.max(0,i-1)], next = pts[Math.min(pts.length-1,i+1)];
    return { point:p, tangent:next.clone().sub(prev).normalize() };
  }
  function radiusSeries(a, b, count, exp){
    exp = exp || .8;
    var arr = [];
    for(var i=0;i<count;i++){
      var t = i/(count-1);
      arr.push(a + (b-a)*Math.pow(t,exp));
    }
    return arr;
  }
  function leafQuaternion(direction, normalHint){
    var y = direction.clone().normalize();
    var z = normalHint.clone().normalize();
    var x = new T.Vector3().crossVectors(y,z);
    if(x.lengthSq()<.001) x = new T.Vector3(1,0,0);
    x.normalize();
    z = new T.Vector3().crossVectors(x,y).normalize();
    return new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(x,y,z));
  }
  function matrixFromCylinder(start, end, rs){
    rs = rs || 1;
    var dir = end.clone().sub(start), len = dir.length();
    var q = new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0), dir.clone().normalize());
    return new T.Matrix4().compose(start, q, new T.Vector3(rs,len,rs));
  }

  /* ================= build(H) ================= */
  function build(H){
    H = H || 8.4;
    var g = new T.Group();
    g.name = 'GinkgoV2';
    var S = H / 9.55;                       // 原模型主干高 9.55，缩放到 H

    var random = mulberry32(19760123);
    function rand(a,b){ return a + (b-a)*random(); }
    function choose(arr){ return arr[Math.floor(random()*arr.length)]; }

    var pal = {
      bark:new T.Color(0x766452), barkDark:new T.Color(0x40382f),
      leafGreen:new T.Color(0xc2cf5a), leafChartreuse:new T.Color(0xdfd465),
      leafGold:new T.Color(0xefbd3e)
    };
    var barkTex = barkTexture(), veinTex = veinTexture();
    var barkMat = new T.MeshStandardMaterial({
      color:pal.bark, map:barkTex, bumpMap:barkTex, bumpScale:.075, roughness:.94, metalness:0
    });
    var twigMat = new T.MeshStandardMaterial({
      color:0x594d3e, map:barkTex, bumpMap:barkTex, bumpScale:.035, roughness:.9, metalness:0
    });
    var petioleMat = new T.MeshStandardMaterial({ color:0x8c7b3f, roughness:.82, metalness:0 });

    var wind = { uWindTime:{value:0}, uWindStrength:{value:.18} };
    var leafMat = new T.MeshPhysicalMaterial({
      color:0xffffff, map:veinTex, vertexColors:true, side:T.DoubleSide,
      roughness:.7, metalness:0,
      clearcoat:.08, clearcoatRoughness:.78,
      sheen:.18, sheenColor:new T.Color(0xcfc577)
    });
    if(leafMat.emissive){ leafMat.emissive.set(0x55581a); leafMat.emissiveIntensity = .46; }
    leafMat.onBeforeCompile = function(shader){
      shader.uniforms.uWindTime = wind.uWindTime;
      shader.uniforms.uWindStrength = wind.uWindStrength;
      shader.vertexShader =
        'attribute float instancePhase;\nattribute float instanceFlex;\nuniform float uWindTime;\nuniform float uWindStrength;\n' + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', [
        'vec3 transformed = vec3(position);',
        'float attached = smoothstep(0.02, 0.82, position.y);',
        'float flutter = sin(uWindTime * 3.8 + instancePhase) * uWindStrength * instanceFlex;',
        'float ripple = sin(uWindTime * 5.1 + instancePhase * 1.73 + position.x * 19.0);',
        'transformed.x += flutter * attached * 0.065;',
        'transformed.z += (flutter * 0.72 + ripple * 0.012 * uWindStrength) * attached;'
      ].join('\n'));
    };
    if(leafMat.customProgramCacheKey) leafMat.customProgramCacheKey = function(){ return 'ginkgo-leaf-wind-v2'; };

    var leafTpl = makeLeafGeometry();
    var petioleGeo = new T.CylinderGeometry(.006,.009,1,5,1,false);
    petioleGeo.translate(0,.5,0);

    /* 主干 + 板根 */
    var trunkPieces = [], trunkPts = [], trunkR = [], rings = 28;
    for(var i=0;i<rings;i++){
      var t = i/(rings-1), y = t*9.55;
      trunkPts.push(new T.Vector3(
        Math.sin(t*5.2)*.13 + Math.sin(t*12.3)*.025, y, Math.sin(t*3.7+.8)*.11
      ));
      var base = .72 + (.14-.72)*Math.pow(t,.72);
      trunkR.push(base + .27*Math.exp(-t*13));
    }
    trunkPieces.push(makeTubeGeometry(trunkPts, trunkR, 26, true, .4));
    for(var r=0;r<9;r++){
      var ang = r/9*6.283 + rand(-.16,.16), len = rand(1.25,2.05);
      var rp=[], rr=[];
      for(var s=0;s<7;s++){
        var st = s/6, bend = Math.sin(st*Math.PI)*rand(-.05,.05);
        rp.push(new T.Vector3(
          Math.cos(ang+bend)*len*st, .15 - Math.pow(st,1.25)*.35, Math.sin(ang+bend)*len*st
        ));
        rr.push((rand(.24,.34)) + (.025-rand(.24,.34))*Math.pow(st,.72));
      }
      trunkPieces.push(makeTubeGeometry(rp, rr, 10, true, r*.71));
    }
    var trunkMesh = new T.Mesh(mergeGeometries(trunkPieces), barkMat);
    trunkPieces.forEach(function(p){ p.dispose(); });
    trunkMesh.name = 'Mature trunk + root flare';
    trunkMesh.castShadow = trunkMesh.receiveShadow = true;
    g.add(trunkMesh);

    /* 七支主枝 */
    var configs = [
      { origin:[-.02,2.85,.02], angle:.12, up:.28, length:4.35, lift:1.25, radius:.255, curve:.38, phase:.2, flex:.46 },
      { origin:[ .03,3.72,-.01], angle:2.3, up:.34, length:4.05, lift:1.42, radius:.23,  curve:-.34, phase:1.4, flex:.54 },
      { origin:[-.01,4.55,.03], angle:4.08, up:.4, length:3.8, lift:1.55, radius:.205, curve:.28, phase:2.2, flex:.62 },
      { origin:[ .02,5.37,-.02], angle:1.16, up:.46, length:3.55, lift:1.72, radius:.185, curve:-.24, phase:3.5, flex:.7 },
      { origin:[-.03,6.15,.02], angle:3.38, up:.53, length:3.16, lift:1.88, radius:.16,  curve:.2, phase:4.4, flex:.78 },
      { origin:[ .02,6.85,-.01], angle:5.22, up:.62, length:2.8, lift:1.98, radius:.14,  curve:-.16, phase:5.5, flex:.86 },
      { origin:[-.01,7.5,.01], angle:.9, up:.72, length:2.32, lift:1.9, radius:.115, curve:.12, phase:.9, flex:.94 }
    ];
    var boughs = [];

    configs.forEach(function(cfg, index){
      var bg = new T.Group();
      bg.name = 'PrimaryBough_'+(index+1);
      bg.position.set(cfg.origin[0], cfg.origin[1], cfg.origin[2]);
      bg.userData.phase = cfg.phase; bg.userData.flex = cfg.flex;

      var wood = [], shoots = [], leaves = [], petioles = [];
      var mainDir = new T.Vector3(Math.cos(cfg.angle), cfg.up, Math.sin(cfg.angle)).normalize();
      var main = branchPath(new T.Vector3(), mainDir, cfg.length, 8, cfg.lift, cfg.curve);
      wood.push(makeTubeGeometry(main, radiusSeries(cfg.radius, cfg.radius*.17, main.length), 10, false, index));

      function addCluster(anchor, branchDir, weight){
        weight = weight || 1;
        var sd = branchDir.clone().multiplyScalar(.38)
          .add(new T.Vector3(rand(-.45,.45), rand(.55,.92), rand(-.45,.45))).normalize();
        var sl = rand(.105,.19)*weight;
        var se = anchor.clone().addScaledVector(sd, sl);
        shoots.push(makeTubeGeometry(
          [anchor.clone(), anchor.clone().lerp(se,.55), se.clone()],
          [.019,.014,.008], 5, false, rand(0,6.283)
        ));
        var count = 8 + Math.floor(random()*4);
        for(var li=0;li<count;li++){
          var around = li/count*6.283 + rand(-.28,.28);
          var radial = new T.Vector3(Math.cos(around), rand(-.1,.3), Math.sin(around));
          radial.addScaledVector(branchDir, .35).normalize();
          var ps = se.clone().add(new T.Vector3(rand(-.01,.01), rand(-.005,.018), rand(-.01,.01)));
          var pl = rand(.09,.145);
          var lb = ps.clone().addScaledVector(radial, pl);
          var ld = radial.clone().multiplyScalar(.55)
            .add(new T.Vector3(rand(-.22,.22), rand(.52,.93), rand(-.22,.22))).normalize();
          var pn = new T.Vector3(rand(-1,1), rand(-.28,.28), rand(-1,1)).normalize();
          var sc = rand(.18,.255)*weight;
          leaves.push({ pos:lb, quat:leafQuaternion(ld,pn), scale:sc,
            phase:rand(0,6.283), flex:rand(.72,1.18), mix:random() });
          petioles.push({ start:ps, end:lb });
        }
      }

      var secN = 9;
      for(var si=0;si<secN;si++){
        var tt = .2 + si/(secN-1)*.69 + rand(-.025,.025);
        var sample = pointAndTangent(main, tt);
        var sign = si%2===0 ? 1 : -1;
        var perp = new T.Vector3(-sample.tangent.z, 0, sample.tangent.x).normalize();
        var sdir = sample.tangent.clone().multiplyScalar(.3)
          .addScaledVector(perp, sign*rand(.58,.94))
          .add(new T.Vector3(rand(-.12,.12), rand(.34,.68), rand(-.12,.12))).normalize();
        var slen = cfg.length*rand(.41,.64)*(1.05-tt*.25);
        var sec = branchPath(sample.point, sdir, slen, 6, rand(.28,.72), sign*rand(.08,.3));
        var sr = .42*cfg.radius + (.19*cfg.radius-.42*cfg.radius)*tt;
        wood.push(makeTubeGeometry(sec, radiusSeries(sr,.024,sec.length), 7, false, index+si*.2));

        for(var ti=0;ti<4;ti++){
          var tertT = .32 + ti*.2 + rand(-.035,.035);
          var ts = pointAndTangent(sec, tertT);
          var twist = (ti%2===0?1:-1)*rand(.5,.9);
          var tp = new T.Vector3(-ts.tangent.z,0,ts.tangent.x).normalize();
          var td = ts.tangent.clone().multiplyScalar(.36)
            .addScaledVector(tp, twist)
            .add(new T.Vector3(rand(-.12,.12), rand(.28,.64), rand(-.12,.12))).normalize();
          var tert = branchPath(ts.point, td, slen*rand(.36,.58), 4, rand(.11,.34), rand(-.1,.1));
          wood.push(makeTubeGeometry(tert, radiusSeries(.034,.011,tert.length), 5, false, ti));
          var tip = pointAndTangent(tert,.98);
          addCluster(tip.point, tip.tangent, rand(.92,1.08));
          if(ti>0){
            var mid = pointAndTangent(tert, rand(.5,.76));
            addCluster(mid.point, mid.tangent, rand(.84,1.02));
          }
        }
        var secTip = pointAndTangent(sec,.98);
        addCluster(secTip.point, secTip.tangent, 1.02);
      }
      [.72,.86,.97].forEach(function(t){
        var mt = pointAndTangent(main, t);
        addCluster(mt.point, mt.tangent, 1.05);
      });

      var woodMesh = new T.Mesh(mergeGeometries(wood), barkMat);
      wood.forEach(function(w){ w.dispose(); });
      woodMesh.castShadow = index<4; woodMesh.receiveShadow = true;
      bg.add(woodMesh);
      var shootMesh = new T.Mesh(mergeGeometries(shoots), twigMat);
      shoots.forEach(function(w){ w.dispose(); });
      shootMesh.castShadow = false;
      bg.add(shootMesh);

      var lg = leafTpl.clone();
      lg.setAttribute('instancePhase', new T.InstancedBufferAttribute(new Float32Array(leaves.map(function(l){return l.phase;})),1));
      lg.setAttribute('instanceFlex',  new T.InstancedBufferAttribute(new Float32Array(leaves.map(function(l){return l.flex;})),1));
      var lm = new T.InstancedMesh(lg, leafMat, leaves.length);
      lm.castShadow = index===0; lm.receiveShadow = true; lm.frustumCulled = false;
      var pm = new T.InstancedMesh(petioleGeo, petioleMat, petioles.length);
      pm.castShadow = false; pm.frustumCulled = false;
      var dummy = new T.Object3D();
      leaves.forEach(function(l, i){
        dummy.position.copy(l.pos); dummy.quaternion.copy(l.quat); dummy.scale.setScalar(l.scale);
        dummy.updateMatrix(); lm.setMatrixAt(i, dummy.matrix);
        var col = l.mix < .58
          ? pal.leafGreen.clone().lerp(pal.leafChartreuse, l.mix/.58)
          : pal.leafChartreuse.clone().lerp(pal.leafGold, (l.mix-.58)/.42);
        col.offsetHSL(rand(-.018,.018), rand(-.035,.035), rand(-.035,.035));
        lm.setColorAt(i, col);
      });
      lm.instanceMatrix.needsUpdate = true;
      if(lm.instanceColor) lm.instanceColor.needsUpdate = true;
      petioles.forEach(function(p, i){
        pm.setMatrixAt(i, matrixFromCylinder(p.start, p.end, rand(.88,1.12)));
      });
      pm.instanceMatrix.needsUpdate = true;
      bg.add(pm, lm);
      g.add(bg);
      boughs.push(bg);
    });

    /* 落叶（树池外圈） */
    var litterMat = new T.MeshBasicMaterial({ color:0xf2d56c, map:veinTex, side:T.DoubleSide, vertexColors:true });
    var litterN = 46, litter = new T.InstancedMesh(leafTpl.clone(), litterMat, litterN);
    litter.receiveShadow = true;
    var lo = new T.Object3D();
    for(var k=0;k<litterN;k++){
      var a = rand(0,6.283), rr = Math.sqrt(random())*4.5;
      lo.position.set(Math.cos(a)*rr, -.071+rand(0,.012), Math.sin(a)*rr);
      lo.rotation.set(-Math.PI/2+rand(-.08,.08), rand(0,6.283), rand(-.08,.08));
      lo.scale.setScalar(rand(.095,.155)); lo.updateMatrix();
      litter.setMatrixAt(k, lo.matrix);
      litter.setColorAt(k, choose([new T.Color(0xe2c953),new T.Color(0xf0dc75),new T.Color(0xbdb84f)]));
    }
    litter.instanceMatrix.needsUpdate = true;
    if(litter.instanceColor) litter.instanceColor.needsUpdate = true;
    g.add(litter);

    /* 树上那只鸟（化鸟母题的落点）——沿用原游戏造型 */
    var bird = new T.Group();
    var bd = new T.Mesh(new T.SphereGeometry(.12,10,8), new T.MeshStandardMaterial({color:0x2B3038,roughness:.86}));
    bd.scale.set(1.5,.95,.95); bird.add(bd);
    var tail = new T.Mesh(new T.BoxGeometry(.26,.03,.09), new T.MeshStandardMaterial({color:0x232A31,roughness:.9}));
    tail.position.set(.19,.01,0); tail.rotation.z=.16; bird.add(tail);
    var head = new T.Mesh(new T.SphereGeometry(.072,9,7), new T.MeshStandardMaterial({color:0x2B3038,roughness:.86}));
    head.position.set(-.15,.07,0); bird.add(head);
    var bib = new T.Mesh(new T.SphereGeometry(.055,8,6), new T.MeshStandardMaterial({color:0xD2A24A,roughness:.9}));
    bib.position.set(-.11,-.02,.055); bib.scale.set(.9,1.1,.6); bird.add(bib);
    var beak = new T.Mesh(new T.ConeGeometry(.018,.06,6), new T.MeshStandardMaterial({color:0xB68A3C,roughness:.8}));
    beak.position.set(-.22,.06,0); beak.rotation.z=Math.PI/2; bird.add(beak);
    bird.position.set(.75, H*.63, .42); bird.rotation.y=-.5; bird.castShadow=true;
    g.add(bird);
    g.userData.bird = bird;

    /* 树池：土盘 + 一圈矮石（沿用原游戏，与地面衔接） */
    var soil = new T.Mesh(new T.CylinderGeometry(2.02,2.06,.10,20),
      new T.MeshStandardMaterial({color:0x3C3225,roughness:.99}));
    soil.position.y=.19; soil.receiveShadow=true; g.add(soil);
    var stoneM = new T.MeshStandardMaterial({color:0x6E685D,roughness:.96});
    for(var s1=0;s1<14;s1++){
      var as = s1/14*6.283+.11;
      var sb = new T.Mesh(new T.BoxGeometry(.40,.17,.26), stoneM);
      sb.position.set(Math.cos(as)*2.10,.145,Math.sin(as)*2.10);
      sb.rotation.y = -as + (s1%2)*.16;
      sb.castShadow=sb.receiveShadow=true; g.add(sb);
    }

    /* 微风：叶 shader + 主枝轻摆。t 为秒 */
    g.userData.updateWind = function(t){
      wind.uWindTime.value = t;
      var strength = .18;
      boughs.forEach(function(bg){
        var ph = bg.userData.phase, fx = bg.userData.flex;
        var slow = Math.sin(t*.62+ph);
        var gust = Math.sin(t*1.14+ph*1.7)*.28;
        bg.rotation.z = (slow+gust)*strength*fx*.095;
        bg.rotation.x = Math.sin(t*.48+ph*.73)*strength*fx*.055;
        bg.rotation.y = Math.sin(t*.37+ph*1.11)*strength*fx*.025;
      });
    };

    /* 统一缩放：让 9.55 高的模型适配传入的 H */
    var holder = new T.Group();
    holder.name = 'GinkgoV2_' + H.toFixed(1);
    holder.add(g);
    holder.scale.setScalar(S);
    holder.userData.bird = bird;
    holder.userData.updateWind = g.userData.updateWind;
    holder.userData.isGinkgoV2 = true;
    return holder;
  }

  global.GINKGO_V2 = { build:build, mergeGeometries:mergeGeometries };
})(window);
