/* ============================================================
   hall_detail.js —— 展馆模型细节增强（只加几何，不改布局/碰撞/交互）
   依赖：three.min.js（全局 THREE）、rw.js（RW.MATS / RW.TEX）
   在 real.js 的 buildHallInterior() 中 s.add(mb.build()) 之后调用：
     if(window.HALL_DETAIL) HALL_DETAIL.enhance(s, {W,D,H,cx,cz,cw,cd,ch});
   ============================================================ */
(function(){
  'use strict';

  var M = {};   // 本模块专用材质（不污染 RW.MATS，避免被 FX 贴图接管覆盖）

  function ensureMats(){
    if(M.ready) return;
    M.wood    = new THREE.MeshStandardMaterial({color:0x4A3828, roughness:.78, metalness:.04});
    M.woodDk  = new THREE.MeshStandardMaterial({color:0x2C211A, roughness:.86});
    M.trim    = new THREE.MeshStandardMaterial({color:0x8A6E48, roughness:.55, metalness:.18});
    M.velvet  = new THREE.MeshStandardMaterial({color:0x2B3038, roughness:1.0});
    M.carpet  = new THREE.MeshStandardMaterial({color:0x40343C, roughness:1.0});
    M.groove  = new THREE.MeshStandardMaterial({color:0x8C8478, roughness:.92});   // 地砖分缝
    M.brass   = new THREE.MeshStandardMaterial({color:0xB99A5E, roughness:.38, metalness:.55});
    M.paper   = new THREE.MeshStandardMaterial({color:0xDDD6C4, roughness:.95});   // 小展签纸
    M.lampBody= new THREE.MeshStandardMaterial({color:0x23272B, roughness:.48, metalness:.42});
    M.lampFace= new THREE.MeshStandardMaterial({color:0xEDE3CD, emissive:0xFFF1D8,
                 emissiveIntensity:.70, roughness:.7});
    M.glint   = new THREE.MeshBasicMaterial({color:0xFFFFFF, transparent:true, opacity:.020,
                 depthWrite:false, side:THREE.DoubleSide});
    M.ready = true;
  }

  function bx(s, w,h,d, x,y,z, mat, opt){
    var mesh = new THREE.Mesh(new THREE.BoxGeometry(w,h,d), mat);
    mesh.position.set(x,y,z);
    if(opt && opt.rotY) mesh.rotation.y = opt.rotY;
    mesh.castShadow = true; mesh.receiveShadow = true;
    s.add(mesh);
    return mesh;
  }
  function cy(s, rt,rb,h, x,y,z, mat, seg){
    var mesh = new THREE.Mesh(new THREE.CylinderGeometry(rt,rb,h,seg||16), mat);
    mesh.position.set(x,y,z);
    mesh.castShadow = true; mesh.receiveShadow = true;
    s.add(mesh);
    return mesh;
  }

  /* ---------- 展柜：顶帽线脚、分段角柱、玻璃斜光带、柜内衬布 ---------- */
  function caseDetail(s, c){
    var cx=c.cx, cz=c.cz, cw=c.cw, cd=c.cd, ch=c.ch;
    var y0 = .62, yT = y0 + ch;

    // 柜内深色衬布：织锦四周露出一圈，立刻不像"贴在台面上"
    bx(s, cw-.18, .012, cd-.18, cx, .712, cz, M.velvet);

    // 顶帽：细窄的木质线脚（不封顶，保留俯视看织锦的视线）
    bx(s, cw+.14, .045, .055, cx, yT+.026, cz-cd/2-.035, M.woodDk);
    bx(s, cw+.14, .045, .055, cx, yT+.026, cz+cd/2+.035, M.woodDk);
    bx(s, .055, .045, cd+.08, cx-cw/2-.035, yT+.026, cz, M.woodDk);
    bx(s, .055, .045, cd+.08, cx+cw/2+.035, yT+.026, cz, M.woodDk);
    // 顶帽内侧一道极细金线
    bx(s, cw+.10, .008, .014, cx, yT+.006, cz-cd/2-.028, M.trim);
    bx(s, cw+.10, .008, .014, cx, yT+.006, cz+cd/2+.028, M.trim);

    // 四角立柱分段：底座法兰 + 中段细柱 + 顶部轴头，替代原来一根平细杆
    [[-1,-1],[1,-1],[-1,1],[1,1]].forEach(function(p){
      var x = cx + p[0]*cw/2, z = cz + p[1]*cd/2;
      cy(s, .052,.058,.085, x, y0+.04, z, M.woodDk, 12);
      cy(s, .036,.036,ch-.20, x, y0+ch/2, z, M.trim, 10);
      cy(s, .050,.044,.075, x, yT-.04, z, M.woodDk, 12);
    });

    // 玻璃斜光带：两条很淡的斜面高光，让"空框"读成玻璃
    var g1 = new THREE.Mesh(new THREE.PlaneGeometry(.22, ch-.24), M.glint);
    g1.position.set(cx-.82, y0+ch/2, cz+cd/2+.006);
    g1.rotation.z = -.20;
    s.add(g1);
    var g2 = g1.clone();
    g2.position.set(cx+.62, y0+ch/2, cz+cd/2+.006);
    g2.scale.x = .45;
    s.add(g2);

    // 织物四边的压条（黄铜卡条）——贴在布边外侧，不压到花纹上
    bx(s, 2.96, .010, .018, cx, .715, cz-.585, M.brass).castShadow=false;
    bx(s, 2.96, .010, .018, cx, .715, cz+.585, M.brass).castShadow=false;
    bx(s, .018, .010, 1.17, cx-1.48, .715, cz, M.brass).castShadow=false;
    bx(s, .018, .010, 1.17, cx+1.48, .715, cz, M.brass).castShadow=false;
    // 四个压角
    [[-1,-1],[1,-1],[-1,1],[1,1]].forEach(function(p){
      bx(s, .055,.012,.055, cx+p[0]*1.48, .718, cz+p[1]*.585, M.brass).castShadow=false;
    });

    // 柜内角落：一卷待展的织锦（小圆柱，呼应"织"的物性）
    var rollMat = new THREE.MeshStandardMaterial({
      color:0xA89070, roughness:.96,
      map: RW.TEX() ? RW.TEX().brocade_back_flat : null
    });
    var roll = new THREE.Mesh(new THREE.CylinderGeometry(.055,.055,.62,20), rollMat);
    roll.rotation.z = Math.PI/2;
    roll.position.set(cx-cw/2+.34, .785, cz-cd/2+.24);
    roll.castShadow = true;
    s.add(roll);
    // 卷轴两头的木轴
    cy(s, .028,.028,.66, cx-cw/2+.34, .785, cz-cd/2+.24, M.wood, 10).rotation.z = Math.PI/2;
  }

  /* ---------- 展台：木饰面台口、正面凹框、踢脚 ---------- */
  function plinthDetail(s, c){
    var cx=c.cx, cz=c.cz, cw=c.cw, cd=c.cd;
    var zf = cz + cd/2 + .012;   // 正面略前移，避免 z-fighting

    // 台口木线（上沿）
    bx(s, cw+.06, .045, .05, cx, .595, cz+cd/2+.025, M.wood);
    bx(s, cw+.06, .045, .05, cx, .595, cz-cd/2-.025, M.wood);
    bx(s, .05, .045, cd+.06, cx-cw/2-.025, .595, cz, M.wood);
    bx(s, .05, .045, cd+.06, cx+cw/2+.025, .595, cz, M.wood);
    // 正面凹框：四条细木条围出一块"面板"，打散大灰块
    bx(s, cw-.5, .022, .018, cx, .45, zf, M.trim);
    bx(s, cw-.5, .022, .018, cx, .16, zf, M.trim);
    bx(s, .022, .31, .018, cx-cw/2+.25, .305, zf, M.trim);
    bx(s, .022, .31, .018, cx+cw/2-.25, .305, zf, M.trim);
    // 踢脚
    bx(s, cw-.04, .06, .05, cx, .03, cz+cd/2+.02, M.woodDk);
    bx(s, cw-.04, .06, .05, cx, .03, cz-cd/2-.02, M.woodDk);
  }

  /* ---------- 展板：木画框 + 顶部洗墙灯筒 ---------- */
  function boardDetail(s, c){
    [-4.6, 0, 4.6].forEach(function(bx0){
      var zf = -c.D/2 + .325;
      // 画框四条（贴在贴图平面外沿，不遮字）
      bx(s, 3.34, .07, .10, bx0, 2.3+.98, zf, M.wood);
      bx(s, 3.34, .07, .10, bx0, 2.3-.98, zf, M.wood);
      bx(s, .07, 2.03, .10, bx0-1.67, 2.3, zf, M.wood);
      bx(s, .07, 2.03, .10, bx0+1.67, 2.3, zf, M.wood);
      bx(s, 3.16, .012, .012, bx0, 2.3+.92, zf+.052, M.trim);
      bx(s, 3.16, .012, .012, bx0, 2.3-.92, zf+.052, M.trim);
      // 展板下沿说明条：一条窄木托 + 一块小展签纸（浅色，不做黑块）
      bx(s, 1.90, .026, .12, bx0, 1.20, zf+.05, M.wood);
      bx(s, 1.70, .14, .012, bx0, 1.29, zf+.055, M.paper);
      bx(s, .62, .008, .014, bx0-.45, 1.32, zf+.063, M.trim).castShadow=false;
      bx(s, 1.20, .008, .014, bx0-.15, 1.26, zf+.063, M.trim).castShadow=false;
      // 展板顶端洗墙灯：灯筒 + 暖白发光面（与 real.js 的洗墙 SpotLight 同位置）
      cy(s, .075,.09,.14, bx0, 3.56, -2.40, M.lampBody, 14);
      cy(s, .058,.058,.012, bx0, 3.485, -2.40, M.lampFace, 14);
    });
  }

  /* ---------- 天花：嵌入式灯槽框 + 三盏筒灯实体 ---------- */
  function ceilingDetail(s, c){
    var H = c.H, D = c.D, W = c.W || 15;
    for(var i=-2;i<=2;i++){
      var x = i*2.6;
      // 光管两侧的暗木槽边，把"悬空亮条"变成嵌入式灯带（不覆盖原灯管，避免 z-fighting）
      bx(s, .055, .16, D-2, x-.13, H-.03, 0, M.woodDk);
      bx(s, .055, .16, D-2, x+.13, H-.03, 0, M.woodDk);
    }
    // 顶部轨道：博物馆射灯挂在轨道上，而不是悬空
    bx(s, W-.8, .06, .09, 0, H-.16, 3.05, M.lampBody).castShadow=false;
    bx(s, W-.8, .06, .09, 0, H-.16, -2.45, M.lampBody).castShadow=false;
    // 三处重点照明的吊灯筒：与主射灯实际光源 y=3.9 对齐，避免灯具和光分离
    [-4.2, 0, 4.2].forEach(function(x){
      var z = (x===0) ? 3.2 : 3.0;
      cy(s, .012,.012,.55, x, 3.9+.28, z, M.woodDk, 8);        // 吊杆
      cy(s, .11,.13,.20, x, 4.00, z, M.lampBody, 16);          // 灯筒
      cy(s, .085,.085,.014, x, 3.895, z, M.lampFace, 16);      // 发光面
    });
  }

  /* ---------- 墙脚：四面踢脚线 + 左右/后墙木墙裙 ---------- */
  function wallDetail(s, c){
    var W=c.W, D=c.D;
    // 踢脚
    bx(s, W, .14, .035, 0, .07, -D/2+.18, M.woodDk);
    bx(s, .035, .14, D, -W/2+.18, .07, 0, M.woodDk);
    bx(s, .035, .14, D,  W/2-.18, .07, 0, M.woodDk);
    // 墙裙（后墙 + 左右墙，高 1.05；不碰展板/织机/开关）
    bx(s, W, 1.00, .028, 0, .57, -D/2+.19, M.wood);
    bx(s, .028, 1.00, D, -W/2+.19, .57, 0, M.wood);
    bx(s, .028, 1.00, D,  W/2-.19, .57, 0, M.wood);
    // 墙裙压条
    bx(s, W, .035, .045, 0, 1.085, -D/2+.205, M.trim);
    bx(s, .045, .035, D, -W/2+.205, 1.085, 0, M.trim);
    bx(s, .045, .035, D,  W/2-.205, 1.085, 0, M.trim);
    // 挂镜线（博物馆标配上沿），在展板上方一点
    bx(s, W, .045, .05, 0, 3.42, -D/2+.20, M.trim);
    bx(s, .05, .045, D, -W/2+.20, 3.42, 0, M.trim);
    bx(s, .05, .045, D,  W/2-.20, 3.42, 0, M.trim);
    // 墙裙分格线：每隔一段一道细竖线，打破一整片木墙
    for(var x=-W/2+1.5; x<W/2; x+=1.5){
      bx(s, .016, 1.0, .034, x, .57, -D/2+.206, M.woodDk).castShadow=false;
    }
  }

  /* ---------- 说明牌：落地底座 + 牌面边框 ---------- */
  function labelDetail(s){
    var x=1.6, z=2.4;
    cy(s, .16,.19,.045, x, .023, z, M.woodDk, 20);
    cy(s, .055,.065,.48, x, .26, z, M.trim, 12);
    // 牌面四周细框（正反两面）
    [2.427, 2.373].forEach(function(zf){
      bx(s, .90, .035, .014, x, 1.05+.26, zf, M.wood);
      bx(s, .90, .035, .014, x, 1.05-.26, zf, M.wood);
      bx(s, .035, .55, .014, x-.45, 1.05, zf, M.wood);
      bx(s, .035, .55, .014, x+.45, 1.05, zf, M.wood);
    });
  }

  /* ---------- 地面：展柜前一小块导视地毯，切出"观看区" ---------- */
  function floorDetail(s, c){
    var z = 3.15;
    // 地砖分缝：细浅槽线，让一整片地面读得出铺装尺度
    for(var x=-c.W/2+1.5; x<c.W/2; x+=1.5){
      bx(s, .012, .004, c.D-.4, x, .003, 0, M.groove).castShadow=false;
    }
    for(var zz=-c.D/2+1.5; zz<c.D/2; zz+=1.5){
      bx(s, c.W-.4, .004, .012, 0, .003, zz, M.groove).castShadow=false;
    }
    bx(s, 4.3, .014, 1.55, 0, .008, z, M.carpet).castShadow = false;
    // 地毯两道细金边
    bx(s, 4.1, .004, .016, 0, .017, z-.72, M.trim).castShadow = false;
    bx(s, 4.1, .004, .016, 0, .017, z+.72, M.trim).castShadow = false;
  }

  /* ---------- 入口：门框线脚，给出口一个明确的"馆门"轮廓 ---------- */
  function doorDetail(s, c){
    var z = c.D/2 - .12;
    bx(s, .16, 3.0, .16, -1.22, 1.5, z, M.wood);
    bx(s, .16, 3.0, .16,  1.22, 1.5, z, M.wood);
    bx(s, 2.60, .18, .20, 0, 3.02, z, M.woodDk);
    bx(s, 2.42, .022, .03, 0, 2.91, z+.11, M.trim);
  }

  function enhance(s, cfg){
    ensureMats();
    var c = cfg || {};
    c.W = c.W || 15; c.D = c.D || 11; c.H = c.H || 4.6;
    c.cx = c.cx==null ? 0 : c.cx;  c.cz = c.cz==null ? 1.0 : c.cz;
    c.cw = c.cw || 3.4; c.cd = c.cd || 1.6; c.ch = c.ch || 1.05;
    try { wallDetail(s,c); } catch(e){ console.warn('HD wall',e); }
    try { ceilingDetail(s,c); } catch(e){ console.warn('HD ceil',e); }
    try { caseDetail(s,c); } catch(e){ console.warn('HD case',e); }
    try { plinthDetail(s,c); } catch(e){ console.warn('HD plinth',e); }
    try { boardDetail(s,c); } catch(e){ console.warn('HD board',e); }
    try { labelDetail(s); } catch(e){ console.warn('HD label',e); }
    try { floorDetail(s,c); } catch(e){ console.warn('HD floor',e); }
    try { doorDetail(s,c); } catch(e){ console.warn('HD door',e); }
  }

  window.HALL_DETAIL = { enhance: enhance };
})();
