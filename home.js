/* ===========================================================
   home.js — 土家民居室内（v3.6）
   参考酉阳酉州古城 / 土家族主屋「一明两暗」形制：
     堂屋居中（神龛「天地君亲师」+ 八仙桌），左右次间前为火塘屋、
     后为卧房。家具、尺度、配色依据建筑学资料与地方政府文史记载。
   对外：
     HOME.build(THREE,RW,figure)                    → 独立场景（兼容旧调用）
     HOME.embed(THREE,RW,figure,{parent,x,y,z,rotY,w,d}) → v3.6 把室内陈设直接建进
           村庄主房内部（玩家从真门洞走入门即可看到，全程不切场景），返回 {anchors,elder}
   =========================================================== */
(function(global){
  'use strict';

  /* cfg（v3.6 嵌入模式）：{parent, x,y,z, rotY, w,d}。
     传入 parent 时，室内陈设直接挂到该 group 并带世界变换（不建独立 Scene / 围护墙 / 门），
     供玩家从村庄主房真门洞走入室内。未传则维持旧独立场景行为。 */
  function build(THREE, RW, figureFactory, cfg){
    cfg = cfg || {};
    var embedded = !!cfg.parent;
    var s = cfg.parent || new THREE.Scene();
    if(!embedded){ s.background = new THREE.Color(0x14100c); s.fog = null; }

    /* 房间尺寸：堂屋居中明间，两侧次间。嵌入时按主房净空缩放 */
    var W = cfg.w || 12.6, D = cfg.d || 8.4, H = cfg.h || 2.9;
    var doorW = 2.2, doorH = 2.2;   // 独立模式门洞尺寸（嵌入模式门洞由 rw.house 生成）
    // 嵌入：把整间屋子放到一个带世界变换的子 group，家具仍用局部坐标
    var root = s;
    if(embedded){
      root = new THREE.Group();
      root.position.set(cfg.x||0, cfg.y||0, cfg.z||0);
      root.rotation.y = cfg.rotY||0;
      s.add(root);
    }
    var mb = new RW.MB();

    // 材质色板：红板壁 / 黑柱头 / 白格子 / 灰瓦 —— 土家装饰常用配色
    var woodWall = new THREE.MeshStandardMaterial({color:0x6b4a32, roughness:.8, metalness:0});
    var woodDark = new THREE.MeshStandardMaterial({color:0x3a2a20, roughness:.78, metalness:0});
    var woodWarm = new THREE.MeshStandardMaterial({color:0x8a5a3a, roughness:.72, metalness:0});
    var sootWall = new THREE.MeshStandardMaterial({color:0x241c16, roughness:.85, metalness:0}); // 火塘熏黑
    var plaster  = new THREE.MeshStandardMaterial({color:0xded6c4, roughness:.96, metalness:0});
    var paper    = new THREE.MeshStandardMaterial({color:0xd9cfae, roughness:.95, metalness:0, side:THREE.DoubleSide});
    var red      = new THREE.MeshStandardMaterial({color:0x8f2f26, roughness:.85, metalness:0});
    var gold     = new THREE.MeshStandardMaterial({color:0xb08a4e, roughness:.6, metalness:.1});
    var iron     = new THREE.MeshStandardMaterial({color:0x2c2e30, roughness:.65, metalness:.35});
    var stone    = new THREE.MeshStandardMaterial({color:0x6e685d, roughness:.95, metalness:0});
    var clothBed = new THREE.MeshStandardMaterial({color:0x8f3b30, roughness:.92, metalness:0}); // 西兰卡普被面
    var rice     = new THREE.MeshStandardMaterial({color:0xb9a15c, roughness:.9, metalness:0});

    function box(w,h,d, mat, x,y,z, rx,ry,rz){
      var m = new THREE.Mesh(new THREE.BoxGeometry(w,h,d), mat);
      m.position.set(x,y,z); m.rotation.set(rx||0, ry||0, rz||0);
      m.castShadow = true; m.receiveShadow = true;
      root.add(m); return m;
    }
    function cyl(rt,rb,h, mat, x,y,z, seg){
      var m = new THREE.Mesh(new THREE.CylinderGeometry(rt,rb,h, seg||10), mat);
      m.position.set(x,y,z); m.castShadow = true; m.receiveShadow = true;
      root.add(m); return m;
    }

    /* ---------- 地面：堂屋泥土地 + 两侧木地板 ----------
       嵌入模式：主房台基已提供地面，这里只铺一层很薄的室内地表，避免与主房台基 z-fighting。 */
    if(!embedded) box(W, .12, D, stone, 0, -.06, 0);          // 独立模式基础
    box(4.5, .02, D-.4, new THREE.MeshStandardMaterial({color:0x7a6447, roughness:1}), 0, .01, 0); // 堂屋泥地
    [-1,1].forEach(function(sg){
      box((W-4.5)/2-.06, .04, D-.4, woodWall, sg*(2.25+(W-4.5)/4), .02, 0); // 次间木地板
    });

    /* ---------- 围护墙 / 门：仅独立场景需要；嵌入模式主房外壳已由 RW.house 生成 ---------- */
    if(!embedded){
      box(W, H, .18, woodWall, 0, H/2, -D/2);                // 后墙
      box(.18, H, D, woodWall, -W/2, H/2, 0);                 // 左山墙
      box(.18, H, D, woodWall,  W/2, H/2, 0);                 // 右山墙
      box((W-doorW)/2, H, .18, woodWall, -(doorW+(W-doorW)/2)/2, H/2, D/2);
      box((W-doorW)/2, H, .18, woodWall,  (doorW+(W-doorW)/2)/2, H/2, D/2);
      box(doorW, H-doorH, .18, woodWall, 0, doorH+(H-doorH)/2, D/2);
      [-W/2+.12, -2.25, 2.25, W/2-.12].forEach(function(px){
        cyl(.13,.13,H, woodDark, px, H/2, D/2-.16, 8);
        cyl(.13,.13,H, woodDark, px, H/2, -D/2+.16, 8);
      });
      box(W, .16, .18, woodDark, 0, H-.18, -D/2+.2);
      box(W, .16, .18, woodDark, 0, H-.18,  D/2-.2);
    }

    /* ---------- 堂屋：神龛 + 八仙桌（居中轴线，最肃穆） ---------- */
    // 神壁：后墙明间一段做成神龛区
    box(2.6, 1.5, .05, red, 0, 1.95, -D/2+.13);              // 红底神壁
    box(1.7, .9, .22, woodDark, 0, 1.98, -D/2+.28);          // 内凹神龛
    box(1.5, .62, .03, paper, 0, 2.0, -D/2+.41);             // 牌位纸面
    box(.9, .06, .06, gold, 0, 2.12, -D/2+.44);              // 天地君亲师横梁
    // 香案 + 香炉 + 烛台
    box(1.9, .12, .5, woodWarm, 0, 1.44, -D/2+.52);
    cyl(.12,.14,.16, iron, 0, 1.58, -D/2+.52, 10);           // 香炉
    [-.6,.6].forEach(function(px){ cyl(.03,.05,.22, red, px, 1.59, -D/2+.52, 8); }); // 烛
    // 八仙桌（靠神龛，居中）
    box(1.25, .09, 1.25, woodWarm, 0, .78, -D/2+1.35);       // 桌面
    [[-.52,-.52],[-.52,.52],[.52,-.52],[.52,.52]].forEach(function(p){
      box(.09,.74,.09, woodDark, p[0], .38, -D/2+1.35+p[1]);
    });

    /* ---------- 左侧次间：火塘屋（熏黑柱壁 + 火塘 + 三脚架 + 炕架 + 矮凳） ---------- */
    var fireX = -(2.25 + (W-4.5)/4), fireZ = -.6;
    box((W-4.5)/2-.12, H-.4, .04, sootWall, fireX, H/2, -D/2+.12); // 熏黑板壁
    // 火塘：下沉方坑（青条石围）
    box(1.3, .1, 1.3, stone, fireX, .04, fireZ);
    box(.95, .06, .95, new THREE.MeshStandardMaterial({color:0x1a1512, roughness:1}), fireX, .09, fireZ);
    // 四条青石边框：前后两条横向、左右两条纵向
    box(1.36, .22, .16, stone, fireX, .12, fireZ-.62);
    box(1.36, .22, .16, stone, fireX, .12, fireZ+.62);
    box(.16, .22, 1.36, stone, fireX-.62, .12, fireZ);
    box(.16, .22, 1.36, stone, fireX+.62, .12, fireZ);
    // 三脚架 + 鼎锅
    for(var a=0;a<3;a++){
      var ang = a*Math.PI*2/3;
      var leg = cyl(.025,.03,.5, iron, fireX+Math.cos(ang)*.22, .35, fireZ+Math.sin(ang)*.22, 6);
      leg.rotation.z = Math.cos(ang)*.22; leg.rotation.x = -Math.sin(ang)*.22;
    }
    cyl(.24,.20,.24, iron, fireX, .6, fireZ, 12);            // 鼎锅
    // 炕架（横杆）+ 腊肉剪影
    box(1.5, .04, .05, woodDark, fireX, 1.7, fireZ);
    [-.45,0,.45].forEach(function(o){
      box(.16,.30,.06, new THREE.MeshStandardMaterial({color:0x5a2b20, roughness:.95}), fireX+o, 1.5, fireZ);
    });
    // 矮凳三只
    [[-1.0,.6],[1.0,.6],[0,1.25]].forEach(function(p){
      box(.42,.06,.42, woodWarm, fireX+p[0], .40, fireZ+p[1]);
      [[-.15,-.15],[-.15,.15],[.15,-.15],[.15,.15]].forEach(function(q){
        box(.06,.36,.06, woodDark, fireX+p[0]+q[0], .20, fireZ+p[1]+q[1]);
      });
    });
    // 壁柜（放杯盘）
    box(.5, 1.0, .35, woodWarm, -W/2+.42, .6, -D/2+1.1);

    /* ---------- 右侧次间：卧房（床 + 衣柜，陈设极简） ---------- */
    var bedX = 2.25 + (W-4.5)/4;
    box(1.45, .28, 2.0, woodWarm, bedX, .30, -1.2);          // 床架
    box(1.35, .10, 1.85, clothBed, bedX, .48, -1.2);          // 西兰卡普被面
    box(1.35, .12, .34, paper, bedX, .52, -2.05);             // 枕
    box(.95, 1.9, .5, woodDark, W/2-.46, 1.0, -2.6);          // 衣柜
    box(.06,.16,.06, gold, W/2-.46, 1.0, -2.32);              // 柜钮

    /* ---------- v10.5 民居陈设丰富：更像有人住的老屋 ---------- */
    // 堂屋：八仙桌两侧太师椅 + 条案摆件 + 供果 + 牌位 candles
    [-.95,.95].forEach(function(px){
      box(.5, .09, .5, woodWarm, px, .62, -D/2+1.35);         // 椅面
      box(.5, .62, .08, woodDark, px, .93, -D/2+1.62);         // 椅背
      [-.19,.19].forEach(function(q){
        box(.05,.55,.05, woodDark, px+q, .31, -D/2+1.35);
      });
    });
    cyl(.10,.13,.14, gold, -.32, .88, -D/2+1.35, 12);         // 桌上香炉/摆件
    box(.30,.05,.22, woodDark, .32, .85, -D/2+1.35);          // 桌上茶盘
    cyl(.05,.06,.09, plaster, .24, .92, -D/2+1.35, 10);        // 茶碗
    cyl(.05,.06,.09, plaster, .40, .92, -D/2+1.35, 10);
    // 神龛供品：三碟供果 + 长明灯
    [-.4,0,.4].forEach(function(px){
      cyl(.11,.09,.05, gold, px, 1.53, -D/2+.52, 12);
      cyl(.06,.06,.07, new THREE.MeshStandardMaterial({color:0x9a3326,roughness:.9}), px, 1.58, -D/2+.52, 8);
    });
    cyl(.07,.09,.12, gold, 0, 1.72, -D/2+.34, 10);            // 长明灯盏
    // 堂屋板壁：挂一幅春联式竖轴 + 年画色块
    [-W/2+.28, W/2-.28].forEach(function(px){
      box(.02, 1.5, .34, red, px, 1.75, -D/2+1.9);
      box(.025, 1.3, .26, paper, px+(px<0?.015:-.015), 1.75, -D/2+1.9);
    });
    // 火塘屋：柴垛 + 烤架 + 竹编靠椅 + 坛罐
    var chaiMat = new THREE.MeshStandardMaterial({color:0x4a3524, roughness:.95});
    for(var ci=0; ci<5; ci++){
      var lg = cyl(.05,.06,.7, chaiMat, fireX-1.5, .12+ci*.035, -1.6+(ci%2)*.12, 6);
      lg.rotation.z = Math.PI/2 + (ci%2?.06:-.06);
      lg.rotation.y = .1*ci;
    }
    box(.9,.04,.5, iron, fireX, 1.05, fireZ+.05);             // 烤架横板
    // 竹编矮靠椅（火塘边）
    box(.7,.08,.7, woodWarm, fireX-1.35, .34, fireZ+.15);
    box(.7,.7,.07, woodWarm, fireX-1.35, .68, fireZ+.48);
    // 坛罐两只
    cyl(.24,.20,.44, new THREE.MeshStandardMaterial({color:0x6B4A32,roughness:.85}), -W/2+.5, .24, -D/2+2.2, 10);
    cyl(.20,.17,.36, new THREE.MeshStandardMaterial({color:0x4A4038,roughness:.9}), -W/2+.5, .20, -D/2+2.75, 10);
    // 卧房：梳妆台 + 木箱 + 墙上织锦挂幅
    box(1.0,.08,.42, woodWarm, bedX, .82, -2.4);             // 梳妆台面
    box(.9,.7,.36, woodDark, bedX, .44, -2.4);                // 台体
    box(.30,.36,.03, paper, bedX, 1.02, -2.6);                // 镜面（贴纸）
    box(.7,.45,.5, woodWarm, bedX-.55, .24, -.1);             // 木箱
    box(.72,.06,.52, woodDark, bedX-.55, .48, -.1);           // 箱盖
    box(1.1,.9,.03, clothBed, W/2-.12, 1.9, -1.2);           // 墙上西兰卡普挂幅
    // 堂屋地面蒲团两只
    [-1.2,1.2].forEach(function(px){
      cyl(.3,.32,.10, new THREE.MeshStandardMaterial({color:0x9a7b4f,roughness:1}), px, .06, -D/2+2.4, 12);
    });

    /* ----------  spines / 小物件：竹篮、水缸、晾晒 ---------- */
    cyl(.22,.26,.34, woodWarm, -W/2+.5, .2, D/2-1.2, 9);      // 竹篮
    cyl(.30,.24,.5, stone, W/2-.6, .26, D/2-1.3, 12);         // 水缸

    /* ---------- 火塘暖光 + 神龛柔光（都挂 root，跟随世界变换） ---------- */
    var fireLight = new THREE.PointLight(0xff8a3d, embedded ? 3.6 : 2.4, 7, 2);
    fireLight.position.set(fireX, 1.05, fireZ); root.add(fireLight);
    var hallLight = new THREE.PointLight(0xffe9c4, embedded ? 2.2 : 1.3, 8, 2);
    hallLight.position.set(0, 2.3, -D/2+1.2); root.add(hallLight);
    if(!embedded){ var amb = new THREE.AmbientLight(0xb9ad9a, .55); s.add(amb); }

    /* ---------- 门板：仅独立场景模式需要（嵌入模式门扇由 rw.house 的 hero 门生成） ----------
       v3.7：恢复 v3.4 的推门动画——初始关闭（angle=0），door.open() 把门平滑转到 -0.55π。 */
    var DOOR_OPEN = -Math.PI*0.55;
    var doorState = {angle:0, target:0};
    var doorPivot = null;
    if(!embedded){
      var pivot = new THREE.Group();
      pivot.position.set(-doorW/2, 0, D/2-.02);
      var leaf = new THREE.Mesh(new THREE.BoxGeometry(doorW, doorH, .08), woodWall);
      leaf.position.set(doorW/2, doorH/2, 0);
      leaf.castShadow = true; s.add(pivot); pivot.add(leaf);
      for(var g=1;g<4;g++){
        var vl = new THREE.Mesh(new THREE.BoxGeometry(.05, doorH-.2, .10), woodDark);
        vl.position.set(g*(doorW/4), doorH/2, .03); pivot.add(vl);
      }
      var ring = new THREE.Mesh(new THREE.TorusGeometry(.09,.018,6,14), gold);
      ring.position.set(doorW-.30, doorH/2, .06); pivot.add(ring);
      pivot.rotation.y = 0;                       // 初始关闭
      doorPivot = pivot;
    }

    /* ---------- 寨老：站在火塘屋，可对话 ----------
       v10.5：把原先守在民居门口的寨老「搬进屋里」。优先用传入的高模本体
       （cfg.elderObject，来自村庄的高精度寨老），没有才回退程序化低模。 */
    var elder = cfg.elderObject || (figureFactory ? figureFactory({coat:0x4a4034, coat2:0x393127, skin:0xbe9270, hair:0x2b2119, belt:0x241f19, trim:0x8a6a3c}) : null);
    if(elder){
      /* v10.8：HD.instance() 返回的已经是全新实例，直接复用即可。
         旧逻辑对 HD holder 调 clone(true) 会触发 three.js 对 userData.hd 的 JSON
         深拷贝；其中含循环引用而抛错，导致室内高模寨老始终放不进来。
         程序化低模仍保留 clone，避免移动调用方对象。 */
      if(cfg.elderObject && elder.clone && !(elder.userData && elder.userData.hdId)) elder = elder.clone(true);
      /* 归一化到与屋内低模相当的高度（约 1.78m），脚底贴地 */
      if(cfg.elderObject){
        try{
          elder.updateMatrixWorld(true);
          var bb = new THREE.Box3().setFromObject(elder), sz = new THREE.Vector3();
          bb.getSize(sz);
          if(sz.y>0.01) elder.scale.multiplyScalar(1.78/sz.y);
          elder.updateMatrixWorld(true);
          bb = new THREE.Box3().setFromObject(elder);
          elder.position.y -= bb.min.y;   // 脚底落到 y=0（下面再整体抬到 .04）
        }catch(e){}
      }
      elder.position.set(fireX+.15, .04, fireZ+1.0);
      elder.rotation.y = Math.PI;                              // 面朝火塘（背对门）
      if(elder.userData && elder.userData.a1) elder.userData.a1.rotation.x = -.7;
      if(elder.userData && elder.userData.a2) elder.userData.a2.rotation.x = -.7;
      root.add(elder);
    }

    // 局部坐标 → 世界坐标（嵌入模式锚点要落在主房里的实际位置）
    function W2(lx, lz){
      if(!embedded) return {x:lx, z:lz};
      var ry = cfg.rotY||0, c = Math.cos(ry), sn = Math.sin(ry);
      return {x:(cfg.x||0) + lx*c + lz*sn, z:(cfg.z||0) - lx*sn + lz*c};
    }
    var ea = W2(fireX+.15, fireZ+1.0), ex = W2(0, D/2-1.0);
    var gy = cfg.y || 0;
    var anchors = [
      {id:'zhailaoIn', x:ea.x, y:gy+1.5, z:ea.z, label:'寨老（火塘边）', kind:'npc', icon:'❝'},
      {id:'homeExit',  x:ex.x, y:gy+1.7, z:ex.z, label:'出门', kind:'door', icon:'▷'}
    ];
    var colliders = embedded ? [] : [
      {x0:-W/2, z0:-D/2, x1:W/2, z1:-D/2+.3, y0:0, y1:H},
      {x0:-W/2, z0:-D/2, x1:-W/2+.3, z1:D/2, y0:0, y1:H},
      {x0: W/2-.3, z0:-D/2, x1:W/2, z1:D/2, y0:0, y1:H}
    ];

    function tick(dt){
      // v3.7：推门动画——门角平滑趋近目标；火塘火光呼吸
      if(doorPivot && Math.abs(doorState.angle-doorState.target) > .002){
        doorState.angle += (doorState.target-doorState.angle) * Math.min(1, (dt||.016)*6);
        doorPivot.rotation.y = doorState.angle;
      }
      if(fireLight) fireLight.intensity = 2.2 + Math.sin(performance.now()*.004)*.35;
    }

    return {
      scene:s, anchors:anchors, colliders:colliders,
      spawn:{x:0, z:D/2-1.6},
      /* v3.7：open/close 触发推门/关门动画（黑屏转场期间播放） */
      door:{ open:function(){ doorState.target=DOOR_OPEN; }, close:function(){ doorState.target=0; },
             get openNow(){ return Math.abs(doorState.target-DOOR_OPEN)<.01; } },
      tick:tick,
      elder:elder,
      /* v10.5：高模寨老晚到时替换室内低模（室外寨老搬进屋）。传入已实例化的 THREE 对象。 */
      attachElder:function(obj){
        if(!obj || !root) return false;
        var use=obj;
        /* v10.8：HD holder 的 userData 含模板引用，不能 Object3D.clone；
           调用方传入的本来就是独立实例，直接使用。 */
        if(obj.clone && !(obj.userData && obj.userData.hdId)) use=obj.clone(true);
        try{
          use.updateMatrixWorld(true);
          var bb=new THREE.Box3().setFromObject(use), sz=new THREE.Vector3(); bb.getSize(sz);
          if(sz.y>0.01) use.scale.multiplyScalar(1.78/sz.y);
          use.updateMatrixWorld(true); bb=new THREE.Box3().setFromObject(use);
          use.position.y -= bb.min.y;
        }catch(e){}
        use.position.x=fireX+.15; use.position.z=fireZ+1.0;
        use.position.y+=.04; use.rotation.y=Math.PI;
        if(elder && elder.parent) elder.parent.remove(elder);
        root.add(use); elder=use;
        return true;
      },
      dims:{W:W,D:D,H:H,doorW:doorW,doorH:doorH}
    };
  }

  /* v3.6：把土家室内陈设直接嵌进村庄主房（带世界变换），返回室内锚点与寨老。
     参数 cfg = {parent, x,y,z, rotY, w,d,h}。 */
  function embed(THREE, RW, figureFactory, cfg){
    cfg = cfg || {}; cfg.parent = cfg.parent || null;
    // 这里 parent 必填；build 内部以 cfg.parent 判定嵌入模式
    return build(THREE, RW, figureFactory, cfg);
  }

  global.HOME = { build:build, embed:embed };
})(window);
