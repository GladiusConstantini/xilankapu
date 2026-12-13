/* ===========================================================
   WEAVE — 织境层：线是墙
   =========================================================== */
var WEAVE = (function(){
'use strict';

var root, cv, ctx, stage, noteEl, topEl;
var W = null;
var anim = {
  t:0, flower:0, shake:0, threads:[], flash:0, heddle:0, heddleIdx:0, dim:0,
  pull:[0,0,0], pullDrag:-1, pullReach:0,   /* 线头拖拽：实时拉下量 / 正在拖第几根 / 拖拽像素 */
  dip:null,                                  /* 浸染动画 {key,t0} */
  shed:0, shedTarget:0,                      /* 综片开口：当前 / 目标（缓动） */
  flowerBreakT0:0                            /* 花碎：起始时刻，驱动花瓣飘落 */
};
var flowerTimer = null, flowerHold = false, flowerAcc = 0;
var STORE = 'xlkp_weave_v1';

var TEXT = {
  threads: {
    sister: {role:'嫂子', tight:.92, line:'她怕不是去会什么人吧，夜夜不归。', tag:'紧'},
    father: {role:'阿爹', tight:.58, line:'伤风败俗的事，得查清楚。那晚我拿了柴刀。', tag:'半紧'},
    flower: {role:'邻家女', tight:.12, line:'白果花半夜才开。她只是想看一眼。', tag:'松'}
  },
  dye: {
    red:   {name:'赤 · 红花', who:'嫂子的后人', rewrite:'她怕是去会什么人吧，夜夜不归。'},
    black: {name:'黑 · 五倍子', who:'父亲 / 土司', rewrite:'伤风败俗的事，得查清楚。'},
    yellow:{name:'黄 · 栀子', who:'织锦传承人', rewrite:'这孩子就是迷上了花，从小就这样。'},
    cyan:  {name:'青 · 靛蓝', who:'寨上的老人', rewrite:'白果花半夜才开，她只是想看一眼。'},
    white: {name:'白 · 纺线', who:'洗去最上面一层', rewrite:'——'}
  },
  boards: {
    b1:['命名','1950 年代，民族识别工作队进入武陵山。「土家」被写进档案，织锦被命名为「西兰卡普」，传说被整理成文本，收进资料本。','土家语里，「西兰」是铺盖，「卡普」是花。西兰卡普的本义是「花铺盖」——不是一个姑娘的名字。'],
    b2:['工序','通经断纬，反面挑花。十二道工序，一天只织八到十厘米。','传说把技术写成天赋，把劳动写成殉道。'],
    b3:['传承人','技艺被制度保护时，集体技艺容易被个人化为少数署名者。','展签上有名字的人很少。织的人很多。']
  },
  names: [
    {role:'嫂子', func:'嫉妒者', real:'田幺妹'},
    {role:'阿爹', func:'权威', real:'向老四'},
    {role:'织娘', func:'（无角色）', real:'彭氏'},
    {role:'卡普哥', func:'旁观者', real:'田家老二'}
  ]
};

/* ---------- 存档 ---------- */
function load(){
  try{
    var raw = localStorage.getItem(STORE);
    if(raw) return JSON.parse(raw);
  }catch(e){}
  return {runs:0, tight:{sister:.92,father:.58,flower:.12}, lastDye:null, done:[]};
}
function save(){
  try{ localStorage.setItem(STORE, JSON.stringify(W.save)); }catch(e){}
}

/* ---------- 初始化 ---------- */
function init(host){
  root = host;
  cv = document.getElementById('wcanvas');
  ctx = cv.getContext('2d');
  stage = document.getElementById('wstage');
  noteEl = document.getElementById('wnote');
  topEl = document.getElementById('wtop');
  resize();
  window.addEventListener('resize', resize);
  if(window.MutationObserver){
    new MutationObserver(function(){ armHint(W ? W.step : ''); })
      .observe(stage, {childList:true});
  }
  start();
}

function visible(){ return !!(root && root.classList.contains('on')); }
function resize(){
  if(!cv) return;
  var r = root.getBoundingClientRect();
  if(!r.width || !r.height) return;          // 收起时不改画布，避免按 320 拉伸
  cv.width = Math.round(r.width * Math.min(2, window.devicePixelRatio||1));
  cv.height = Math.round(r.height * Math.min(2, window.devicePixelRatio||1));
}

/* ---------- 状态 ---------- */
function start(){
  var s = load();
  W = {
    step:'flower',
    seen:false,
    pulled:{},
    tight: s.tight,
    dye:[],
    lastDye: s.lastDye || null,   /* 上一次调查留下的布底色，洗不掉 */
    verdict:null,
    accepted:false,
    names:[],
    heart:null,
    heddleSeen:{},
    waited:0,
    save:s
  };
  s.runs = (s.runs||0)+1;
  flowerAcc = 0; flowerHold = false;
  anim.pullDrag = -1; anim.pull = [0,0,0];
  anim.dip = null; anim.shed = 0; anim.shedTarget = 0;
  renderTop();
  stepFlower();
  // 只启动一条绘制循环：点「再调查一次」时不能重复注册，否则每轮翻倍
  if(!draw.loop){ draw.loop = true; requestAnimationFrame(draw); }
}

function renderTop(){
  var dyed = W.dye.length
    ? W.dye.map(function(d){ return TEXT.dye[d].name.split(' ')[0]; }).join(' · ')
    : (W.lastDye ? '底 · ' + TEXT.dye[W.lastDye].name.split(' ')[0] : '未染色');
  topEl.innerHTML = '<span class="wl"><span class="wrun">织境 · 第 ' + W.save.runs + ' 次调查</span>'
    + '<span class="wsep"></span><span>通经断纬 · 线是墙</span></span>'
    + '<span class="wdye">' + dyed + '</span>';
}

/* ---------- 画布：线是墙 ---------- */
function draw(){
  requestAnimationFrame(draw);
  // 收起时整帧跳过：3D 还在跑，2D 再满负荷画线条会直接拖垮帧率
  if(!ctx || !visible()){ draw.skip = true; return; }
  if(draw.skip || draw.w !== cv.width || draw.h !== cv.height){
    draw.skip = false; draw.w = cv.width; draw.h = cv.height;
    var rr = root.getBoundingClientRect();
    if(Math.abs(cv.width/(window.devicePixelRatio||1) - rr.width) > 2) resize();
  }
  var w = cv.width, h = cv.height;
  anim.t += .016;
  /* 花碎之后：按时间推动花瓣飘落，而不是一帧跳到碎片 */
  if(anim.flowerBreakT0 && W && W.step==='flower'){
    anim.flower = -Math.min(1, (Date.now() - anim.flowerBreakT0)/900);
  }
  if(anim.shake > 0) anim.shake *= .90;
  /* 综片开口缓动：踩下张开，松开合拢，用物理插值让开口"活"起来 */
  anim.shed += ((anim.heddle ? 1 : 0) - anim.shed) * .09;
  /* 拖拽松手后线缓缓回弹 */
  for(var pi=0; pi<3; pi++){
    if(anim.pullDrag !== pi && anim.pull[pi] > 0) anim.pull[pi] *= .88;
  }

  ctx.clearRect(0,0,w,h);
  // 底
  var g = ctx.createLinearGradient(0,0,0,h);
  g.addColorStop(0,'#0C0B09'); g.addColorStop(.6,'#131010'); g.addColorStop(1,'#090807');
  ctx.fillStyle = g; ctx.fillRect(0,0,w,h);

  var sh = anim.shake;
  ctx.save();
  ctx.translate((Math.random()-.5)*sh*6, (Math.random()-.5)*sh*6);

  // 经线（竖）
  var n = Math.floor(w/9);
  for(var i=0;i<n;i++){
    var x = i*9 + 4;
    var bright = .17 + (i%7===0 ? .08 : 0);
    ctx.strokeStyle = 'rgba(214,200,172,'+bright+')';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
  }
  // 纬线（横，断续）
  for(var y=0;y<h;y+=14){
    ctx.strokeStyle = 'rgba(190,178,152,.09)';
    ctx.beginPath();
    for(var x2=0;x2<w;x2+=26){
      if((x2+y)%78 !== 0){ ctx.moveTo(x2,y); ctx.lineTo(x2+18,y); }
    }
    ctx.stroke();
  }

  // 断纬（中央那道口）
  var cx = w/2, cy = h*.30;
  ctx.strokeStyle = 'rgba(168,58,44,.35)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx-90, cy); ctx.lineTo(cx-18, cy-4);
  ctx.moveTo(cx+18, cy+4); ctx.lineTo(cx+96, cy);
  ctx.stroke();

  // 花：画在卡片上方可见区，不让卡片吃掉花瓣
  if(W && W.step==='flower'){
    drawFlower(cx, h*.235, anim.flower);
  }

  // 线头（三根垂下）：可拖拽。松紧不同 → 下拉阻力、抖动、音色都不同
  if(W && (W.step==='threads' || W.step==='dye' || W.step==='knot')){
    var KS=['sister','father','flower'];
    for(var k=0;k<3;k++){
      var tx = cx + (k-1)*70;
      var tight = W.tight[KS[k]];
      var done = W.pulled[KS[k]] ? 1 : 0;
      var drag = anim.pull[k] || 0;                 /* 0..1 实时拖拽量 */
      /* 紧线拽不动多少：实际拉伸 = 拖拽 × (1 - 紧度*0.62)；松线一拽就长 */
      var give = drag * (1 - tight*.62);
      var len = h*.30 + tight*70 + done*40 + give*130;
      var taut = drag > .04;
      var jit = taut ? (0.6 + tight*2.8) * Math.sin(anim.t*38 + k) * drag : 0;
      ctx.strokeStyle = 'rgba('+(taut?'238,216,152':'226,212,184')+','+(0.5+tight*0.4)+')';
      ctx.lineWidth = 1.6 + tight*1.6 + (taut?0.9:0);
      ctx.beginPath();
      ctx.moveTo(tx, cy+10);
      ctx.bezierCurveTo(tx-6+jit, cy+40, tx+8-jit, cy+len*.6, tx+(k-1)*3+jit, cy+len);
      ctx.stroke();
      // 线结：拉过之后留一个结
      if(done){
        ctx.fillStyle = 'rgba(194,151,62,.9)';
        ctx.beginPath(); ctx.arc(tx+(k-1)*3, cy+len, 3.4, 0, 6.3); ctx.fill();
      }
      // 拖拽中：指腹的抓握点 + 张力环
      if(anim.pullDrag===k){
        ctx.fillStyle = 'rgba(238,216,152,.95)';
        ctx.beginPath(); ctx.arc(tx+(k-1)*3+jit, cy+len, 5.5, 0, 6.3); ctx.fill();
        ctx.strokeStyle = 'rgba(238,216,152,.45)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(tx+(k-1)*3+jit, cy+len, 10+tight*5, 0, 6.3); ctx.stroke();
      }
    }
  }

  // 染缸：动画全部画在卡片上方（cy 附近），否则会被卡片盖住看不见
  if(W && W.step==='dye'){
    var DYECOLS = {red:'168,58,44',black:'36,30,26',yellow:'194,151,62',cyan:'46,79,114',white:'224,220,208'};
    var inkY = cy - 18;                        /* 卡片上方可见区 */
    /* 上一次调查留下的布底：极淡、洗不掉，像渗进纤维里 */
    if(W.lastDye){
      ctx.fillStyle = 'rgba('+DYECOLS[W.lastDye]+',.045)';
      ctx.beginPath(); ctx.arc(cx, inkY, 62, 0, 6.3); ctx.fill();
    }
    /* 本周目染的层：在可见区留一圈淡淡的色晕，层数越多越浊 */
    W.dye.forEach(function(d,i){
      ctx.fillStyle = 'rgba('+DYECOLS[d]+','+(.05 + i*.012)+')';
      ctx.beginPath(); ctx.arc(cx, inkY, 70 + i*18, 0, 6.3); ctx.fill();
    });
    /* 已染的线：最后一层颜色渗进三根线头 */
    if(W.dye.length){
      var lc = DYECOLS[W.dye[W.dye.length-1]];
      ctx.strokeStyle = 'rgba('+lc+',.55)'; ctx.lineWidth = 3;
      for(var kk=-1;kk<=1;kk++){
        ctx.beginPath(); ctx.moveTo(cx+kk*70, cy+12); ctx.lineTo(cx+kk*70, cy+72); ctx.stroke();
      }
    }
    if(anim.dip){
      var dp = Math.min(1, (anim.t - anim.dip.t0)/1.6);
      var dcol = DYECOLS[anim.dip.key] || '224,220,208';
      /* 一束线扎进染液：三根线头下沉再提起 */
      var dipY = cy + 6 + Math.sin(dp*Math.PI)*46;
      for(var di=-1;di<=1;di++){
        ctx.strokeStyle = 'rgba('+dcol+','+(.85*(1-dp*.35))+')';
        ctx.lineWidth = 2.6;
        ctx.beginPath(); ctx.moveTo(cx+di*16, cy-90); ctx.lineTo(cx+di*16, dipY); ctx.stroke();
      }
      /* 染液沿线下洇：从浸点向上爬的湿痕 */
      var wet = 20 + dp*54;
      var wg = ctx.createLinearGradient(0, dipY-wet, 0, dipY+10);
      wg.addColorStop(0,'rgba('+dcol+',0)');
      wg.addColorStop(1,'rgba('+dcol+',.42)');
      ctx.fillStyle = wg; ctx.fillRect(cx-26, dipY-wet, 52, wet+10);
      /* 液面涟漪扩散 */
      if(dp < .88){
        var rp = dp/.88;
        ctx.strokeStyle = 'rgba('+dcol+','+(.7*(1-rp))+')'; ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.ellipse(cx, dipY+5, 14+rp*96, 5+rp*24, 0, 0, 6.3); ctx.stroke();
      }
    }
  }

  ctx.restore();

  // 综片换开口：踩下踏板 → 经线分层张开一个梭口，像织机真的提起一片综
  if(anim.heddle){
    var HV = [
      {c:'168,58,44',  t:'一片 · 嫂子的版本'},
      {c:'120,86,52',  t:'二片 · 阿爹的版本'},
      {c:'46,79,114',  t:'三片 · 邻家女的版本'},
      {c:'196,198,190',t:'四片 · 展签的版本'}
    ][anim.heddle-1] || {c:'200,200,200',t:''};
    var op = anim.shed;                    /* 0..1 开口张开度 */
    var shedY = cy + h*.10;                /* 下移到卡片上沿附近，和卡片连成一体 */
    var shedH = (h*.03 + h*.13*op);        /* 梭口高度随按住时长张开 */
    /* 张开的梭口：上片经线抬起、下片压低，中间透出这一版的颜色 */
    ctx.fillStyle = 'rgba('+HV.c+','+(.06+op*.22)+')';
    ctx.beginPath();
    ctx.moveTo(0, shedY-shedH/2); ctx.lineTo(w, shedY-shedH/2+op*10);
    ctx.lineTo(w, shedY+shedH/2+op*10); ctx.lineTo(0, shedY+shedH/2);
    ctx.closePath(); ctx.fill();
    /* 上下两层经线：奇数线上抬、偶数线下压，梭口处出现清晰的开口 */
    for(var hx=0; hx<w; hx+=9){
      var odd = (hx/9)%2;
      var lift = (odd? -1:1) * op * shedH*.5;
      ctx.strokeStyle = 'rgba(226,214,190,'+(.14+op*.26)+')';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(hx+4, 0); ctx.lineTo(hx+4, shedY + lift);
      ctx.moveTo(hx+4, shedY + lift + shedH*.95); ctx.lineTo(hx+4, h);
      ctx.stroke();
    }
    /* 综片框：两条横梁把经线分成两层，随开口上下移动 */
    ctx.strokeStyle = 'rgba('+HV.c+','+(.35+op*.6)+')'; ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(0, shedY - shedH*.5 - op*7); ctx.lineTo(w, shedY + op*10 - shedH*.5 - op*7);
    ctx.moveTo(0, shedY + shedH*.5 + op*7); ctx.lineTo(w, shedY + op*10 + shedH*.5 + op*7);
    ctx.stroke();
    ctx.fillStyle = 'rgba('+HV.c+','+(.5+op*.5)+')';
    ctx.font = '11px "PingFang SC","Microsoft YaHei",sans-serif';
    ctx.fillText(HV.t, 24, shedY - shedH/2 - 12);
  }

  // 暗角
  var vg = ctx.createRadialGradient(w*.5,h*.46,h*.12,w*.5,h*.5,h*.78);
  vg.addColorStop(0,'rgba(0,0,0,0)'); vg.addColorStop(1,'rgba(0,0,0,.82)');
  ctx.fillStyle = vg; ctx.fillRect(0,0,w,h);
  if(anim.dim > 0){ ctx.fillStyle = 'rgba(0,0,0,' + anim.dim + ')'; ctx.fillRect(0,0,w,h); }
}

function drawFlower(cx, cy, k){
  // k: 0..1 开放度；k<0 表示已经碎了
  if(k < 0){
    var br = Math.min(1, -k);
    ctx.save(); ctx.translate(cx, cy);
    /* 六瓣脱落，旋转着往下飘——"它碎了"要看得见 */
    for(var j=0;j<6;j++){
      var a = j/6*6.283 - 1.57;
      var px = Math.cos(a)*(26+br*66) + Math.sin(br*7+j)*9;
      var py = Math.sin(a)*(26+br*52) + br*br*86;
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(a + br*2.6*(j%2 ? 1 : -1));
      ctx.beginPath();
      ctx.ellipse(0, 0, 7+br*4, 14+br*5, 0, 0, 6.283);
      ctx.fillStyle = 'rgba(232,220,198,'+(0.52*(1-br*0.55))+')';
      ctx.fill();
      ctx.strokeStyle = 'rgba(244,236,216,'+(0.22*(1-br*0.6))+')';
      ctx.lineWidth = 1; ctx.stroke();
      ctx.restore();
    }
    for(var q=0;q<22;q++){
      var qa = q/22*6.283 + br*.4;
      var qr = 20 + br*130*(0.5 + (q%5)/5);
      ctx.fillStyle = 'rgba(240,232,212,'+(0.52*(1-br*0.5))+')';
      ctx.fillRect(Math.cos(qa)*qr, Math.sin(qa)*qr, 1.8, 1.8);
    }
    ctx.restore();
    return;
  }
  var open = Math.max(0, Math.min(1, k));
  ctx.save();
  ctx.translate(cx, cy);

  /* 夜色转微明：按住五秒，光从冷青变暖金 */
  var wm = Math.round(open*100);
  var gl = ctx.createRadialGradient(0,0,8, 0,0, 150+open*70);
  gl.addColorStop(0,'rgba('+Math.round(206+wm*.40)+','+Math.round(222-wm*.08)+','+Math.round(232-wm*.24)+','+(0.13+open*0.30)+')');
  gl.addColorStop(.48,'rgba('+Math.round(190+wm*.36)+','+Math.round(196+wm*.12)+','+Math.round(198-wm*.22)+','+(0.05+open*0.12)+')');
  gl.addColorStop(1,'rgba(238,232,218,0)');
  ctx.fillStyle = gl;
  ctx.beginPath(); ctx.arc(0,0,160+open*70,0,6.283); ctx.fill();

  /* 光尘从四周向花心聚拢：看，就是把散开的视线一点点收回来 */
  for(var m=0;m<20;m++){
    var seed = m*2.39996;
    var ph = (anim.t*0.19 + m*0.137) % 1;
    var rad = 175*(1-ph) + 12;
    ctx.fillStyle='rgba(248,240,220,'+((0.10+open*0.42)*Math.sin(ph*Math.PI)).toFixed(3)+')';
    ctx.fillRect(Math.cos(seed)*rad, Math.sin(seed)*rad*.64, 1.6, 1.6);
  }

  /* 未开时：一枚看得见的蕾，三道丝线缠着，轻轻呼吸 */
  var bud = 1 - Math.min(1, open*3.4);
  if(bud > 0.01){
    var breathe = 1 + Math.sin(anim.t*1.6)*.04;
    ctx.save(); ctx.scale(breathe, breathe);
    ctx.beginPath();
    ctx.ellipse(0, -17, 8.5, 25, 0, 0, 6.283);
    var bg = ctx.createLinearGradient(0,-44,0,9);
    bg.addColorStop(0,'rgba(242,232,208,'+(0.34+0.32*bud)+')');
    bg.addColorStop(1,'rgba(186,170,138,'+(0.20+0.22*bud)+')');
    ctx.fillStyle = bg; ctx.fill();
    ctx.strokeStyle = 'rgba(246,238,218,'+(0.10+0.38*bud)+')';
    ctx.lineWidth = 1; ctx.stroke();
    for(var s=-1;s<=1;s++){
      ctx.beginPath();
      ctx.moveTo(-9+s*2, -5);
      ctx.quadraticCurveTo(s*5, -22, 8+s*2, -39);
      ctx.strokeStyle = 'rgba(194,151,62,'+(0.34*bud)+')';
      ctx.stroke();
    }
    ctx.restore();
  }

  /* 六瓣依次张开：每瓣独立进度，五秒里一瓣一瓣看清 */
  var petals = 6;
  for(var i=0;i<petals;i++){
    var po = Math.max(0, Math.min(1, (open - i*0.10) / 0.40));
    if(po <= 0) continue;
    var a = i/petals*6.283 - 1.57 + Math.sin(anim.t*.7+i)*.012;
    var len = 26 + po*78;
    var wid = 5 + po*16;
    ctx.save();
    ctx.rotate(a);
    ctx.beginPath();
    ctx.ellipse(0, -len*.52, wid, len*.52, 0, 0, 6.283);
    var g = ctx.createLinearGradient(0,0,0,-len);
    g.addColorStop(0,'rgba(214,198,164,'+(0.14+po*.18)+')');
    g.addColorStop(.55,'rgba(238,228,204,'+(0.30+po*.34)+')');
    g.addColorStop(1,'rgba(250,244,228,'+(0.18+po*.40)+')');
    ctx.fillStyle = g; ctx.fill();
    ctx.strokeStyle = 'rgba(244,236,216,'+(0.20+po*.40)+')';
    ctx.lineWidth = 1; ctx.stroke();
    /* 花瓣里的织纹线，随这一瓣打开才显出来 */
    ctx.strokeStyle = 'rgba(250,244,226,'+(0.08+po*.26)+')';
    ctx.lineWidth = .8;
    for(var v=-2;v<=2;v++){
      ctx.beginPath();
      ctx.moveTo(v*wid*.30, -len*.06);
      ctx.bezierCurveTo(v*wid*.52, -len*.36, v*wid*.55, -len*.68, v*wid*.16, -len*.93);
      ctx.stroke();
    }
    ctx.restore();
  }
  /* 蕊 */
  var cg = ctx.createRadialGradient(0,0,0,0,0,6+open*8);
  cg.addColorStop(0,'rgba(252,240,208,'+(0.44+open*.52)+')');
  cg.addColorStop(1,'rgba(200,170,110,0)');
  ctx.fillStyle = cg;
  ctx.beginPath(); ctx.arc(0,0, 7+open*9, 0, 6.283); ctx.fill();
  ctx.restore();
}

/* ---------- 分层提示 ----------
 * 病历：很多解谜游戏卡关不是难，是没告诉玩家「该动什么」。
 * 这里只指方向，不给答案；提示本身也写成叙事口吻，不跳出织境。
 */
var HINTS = {
  flower:['先别急着看懂它。手指按住不放。',
          '花不是一下开完的——按得够久，它才开到你能认出的程度。',
          '按住正中那朵花，数到五再松。'],
  threads:['三根线，松紧不一样。先都碰一遍。',
           '最紧的那根，是被讲过最多次的那一遍。',
           '三根都拉过，你才知道哪个版本最省力。'],
  dye:['三口缸，三只手。点一下染进去，再点一下退出来。',
       '同一句话丢进不同的缸，读起来就不一样。',
       '布底压着上一次的颜色——那一层是洗不掉的。'],
  knot:['两个版本都在讲同一晚。',
        '这里没有「正确答案」按钮，只有你愿意让锦上留下什么。',
        '拆，是替一个版本盖章；留，是让它继续被讲。'],
  heddle:['踏板要按住才有话音，松开就合上。',
          '四片对应四个版本，没有一片比另一片更真。',
          '按住某一片别松手，看经线怎么换开口。'],
  return:['展签已经改了，写成什么样，取决于你刚才做了什么。',
           '柜里多了三样没有署名的东西。',
           '「核对这些名字」是最费力的那条路。'],
  names:['名字不在空气里，在物件上。',
         '每个词牌后面都跟着一句物证。物证指向的那个身份，就是它的位置。',
         '先看物证，再动手填。'],
  heart:['最后一个名字悬在这里。',
         '写回去，她会变成一个符号；划掉，她会变成一个人。',
         '两种都不做，也是一种答案。'],
  wait:['灯灭了。别急着点。',
        '镜头停在这里，是有原因的。',
        '再等一会儿。这个游戏允许你什么都不做。']
};
var hintT = {step:'', t0:0, lvl:0, iv:null, el:null, btn:null, key:''};
function clearHint(){
  if(hintT.iv) clearInterval(hintT.iv);
  hintT.iv = null; hintT.lvl = 0; hintT.el = null; hintT.btn = null;
}
function showHint(lv){
  if(!hintT.el || !hintT.key) return;
  var arr = HINTS[hintT.key];
  if(lv > 3 || lv <= hintT.lvl) return;
  hintT.lvl = lv;
  hintT.el.innerHTML = '<span class="whlabel">提示 ' + lv + ' / 3</span>' + arr[lv-1];
  hintT.el.classList.add('on');
  if(lv >= 3 && hintT.btn) hintT.btn.style.display = 'none';
}
function armHint(k){
  clearHint();
  /* 同一张卡片里反复更新 DOM（染色点缸）会重复挂载提示按钮，先清旧的 */
  Array.prototype.forEach.call(stage.querySelectorAll('.whintbtn'), function(b){
    var wrap = b.parentNode;
    if(wrap && wrap.parentNode) wrap.parentNode.removeChild(wrap);
  });
  if(!HINTS[k]) return;
  hintT.step = k; hintT.t0 = Date.now(); hintT.key = k;
  var card = stage.querySelector('.wcard');
  if(!card) return;
  var wrap = document.createElement('div');
  var btn = document.createElement('button');
  btn.type = 'button'; btn.className = 'whintbtn'; btn.textContent = '卡住了？给一点提示';
  var el = document.createElement('div');
  el.id = 'whint'; el.className = 'whint';
  wrap.appendChild(btn); wrap.appendChild(el);
  card.appendChild(wrap);
  hintT.el = el; hintT.btn = btn;
  btn.addEventListener('click', function(){
    showHint(hintT.lvl + 1);
    hintT.t0 = Date.now() - [0,22,42,64][hintT.lvl] * 1000;
  });
  // 不点也在 22 / 42 / 64 秒时自己浮出来——分层提示，只指方向，不给答案
  hintT.iv = setInterval(function(){
    var dt = (Date.now() - hintT.t0)/1000;
    var want = dt > 64 ? 3 : (dt > 42 ? 2 : (dt > 22 ? 1 : 0));
    if(want > hintT.lvl) showHint(want);
  }, 1200);
}

/* ---------- 卡头：第几步 / 步骤名 / 进度轨 ----------
 * 病历：解谜游戏最怕「不知道自己在第几步」，进度轨比任何说明文字都省事。
 */
var STEPS = ['细看','线头','染色','辨纬','综片','回访','正名','锦心'];
function head(no, label){
  var rail = '';
  for(var i=0;i<STEPS.length;i++){
    rail += '<i class="' + (i+1 < no ? 'on' : (i+1 === no ? 'cur' : '')) + '"></i>';
  }
  return '<div class="whead"><span class="wstepno">' + (no<10?'0':'') + no + ' / 08</span>'
    + '<span class="wsteplb">' + (label || STEPS[no-1] || '') + '</span>'
    + '<span class="wrail">' + rail + '</span></div>';
}

/* ---------- 步骤 1：五秒看花 ---------- */
function stepFlower(){
  W.step='flower';
  anim.flower = 0; flowerAcc = 0; flowerHold = false; anim.flowerBreakT0 = 0;
  stage.innerHTML = '<div class="wcard">'
    + head(1, '寅时开 · 卯时谢')
    + '<p>白果花要开了。<b>你只有五秒。</b></p>'
    + '<p class="wdir">↓ 按住下方按钮，看画面上方：花蕾会一瓣一瓣张开</p>'
    + '<div class="whour"><span>寅时</span><span id="wTime">花还没醒</span><span>卯时</span></div>'
    + '<div class="wbar"><i id="wfill"></i></div>'
    + '<button class="wbtn hold" id="wHold">按住 · 细看</button>'
    + '<p class="wmiss" id="wMiss">松手会停下，再按住会接着开。没人真正看清过它——这不是设定，是时间。</p>'
    + '</div>';
  note('“我看到了白果花。”');

  var hold = document.getElementById('wHold');
  var fill = document.getElementById('wfill');
  var miss = document.getElementById('wMiss');
  var timeEl = document.getElementById('wTime');
  var HOUR = ['花还没醒','蕾在动','第一瓣开了','看得清了','卯时 · 要谢了'];
  var now = (window.performance && performance.now) ? function(){ return performance.now(); }
            : function(){ return Date.now(); };
  var t0 = 0, raf = null, spent = 0, done = false;

  function tick(){
    if(done) return;
    var ts = now();
    if(!t0) t0 = ts;
    if(flowerHold){
      spent = Math.min(5000, (ts - t0));
      flowerAcc = spent/5000;
      fill.style.width = (flowerAcc*100)+'%';
      timeEl.textContent = HOUR[Math.min(4, Math.floor(flowerAcc*5))];
      anim.flower = Math.min(1, flowerAcc*1.12);
      hold.textContent = spent >= 5000 ? '开满了' : '按住 · 细看（' + Math.ceil((5000-spent)/1000) + '）';
      if(spent >= 5000){
        done = true;
        flowerHold = false;
        anim.flower = -.0001;
        setTimeout(function(){ collapseFlower(); }, 420);
        return;
      }
    } else {
      t0 = ts - spent;
    }
    raf = requestAnimationFrame(tick);
  }
  function down(e){ e.preventDefault(); if(!flowerHold) audio('hold'); flowerHold = true; }
  function up(){
    if(!flowerHold) return;
    flowerHold = false;
    if(spent > 300 && spent < 5000) miss.textContent = '还没开到能认出的程度。再按住，直到它开满。';
  }

  hold.addEventListener('mousedown', down);
  hold.addEventListener('touchstart', down, {passive:false});
  window.addEventListener('mouseup', up);
  window.addEventListener('touchend', up);
  requestAnimationFrame(tick);

  function collapseFlower(){
    anim.flowerBreakT0 = Date.now();
    W.seen = true;
    audio('break');
    note('它碎了。你只记得自己盯着它看。');
    setTimeout(function(){ stepThreads(); }, 1500);
  }
}

/* ---------- 步骤 2：三根线头 ---------- */
function stepThreads(){
  W.step='threads';
  anim.flowerBreakT0 = 0;
  var html = '<div class="wcard">'
    + head(2, '三根线头 · 垂在织机下端')
    + '<p>越紧的线，被讲过的次数越多。<span class="wq">讲过多少次，不等于有多真。</span></p>'
    + '<div class="wthreads">';
  ['sister','father','flower'].forEach(function(k){
    var t = TEXT.threads[k];
    var tt = W.tight[k];
    var tag = tt >= .85 ? '紧' : (tt >= .5 ? '半紧' : '松');
    html += '<button class="wthread" data-k="'+k+'">'
      + '<span class="wgrip" aria-hidden="true"><i></i></span>'
      + '<span class="wname">'+t.role+'</span>'
      + '<span class="wtight">'+tag+'</span>'
      + '<span class="wline">'+t.line+'</span></button>';
  });
  html += '</div><p class="wdir">按住线头，往下拽。紧的线拽不动，松的线一拽就长。</p>'
    + '<p class="wcontra" id="wContra"></p>'
    + '<button class="wbtn" id="wNext">把线头理开</button></div>';
  stage.innerHTML = html;

  var contra = document.getElementById('wContra');
  var CONTRA = {
    1:'一根线说明不了什么。再拉一根。',
    2:'两个版本都讲得通——只有一处讲不通：锦上那一处断纬，只有一处，接不回去。',
    3:'三根线的松紧：0.92 / 0.58 / 0.12。<span class="wq">最松的那根，说的正是最不像故事的那个版本。</span>'
  };

  var KORD = ['sister','father','flower'];
  Array.prototype.forEach.call(stage.querySelectorAll('.wthread'), function(b){
    var k = b.getAttribute('data-k');
    var idx = KORD.indexOf(k);
    var dragging = false, y0 = 0, moved = 0;

    function pullOne(){
      if(W.pulled[k]) return;
      W.pulled[k] = true;
      anim.shake = W.tight[k];
      audio(W.tight[k]>.7 ? 'tight' : 'loose');
      if(W.tight[k] > .7){
        note('“'+TEXT.threads[k].line+'”　——这根线勒手，几乎拽不动。');
      } else {
        note('“'+TEXT.threads[k].line+'”　——这根线太松，一拽就快断了。');
      }
      b.classList.add('pulled');
      var n = Object.keys(W.pulled).length;
      contra.innerHTML = CONTRA[Math.min(3, n)] || '';
    }

    /* 按住线头往下拽：手势直接拉动 canvas 上对应的那根线 */
    b.addEventListener('pointerdown', function(e){
      if(W.pulled[k]) return;
      dragging = true; y0 = e.clientY; moved = 0;
      anim.pullDrag = idx;
      b.classList.add('dragging');
      try{ b.setPointerCapture(e.pointerId); }catch(err){}
    });
    b.addEventListener('pointermove', function(e){
      if(!dragging) return;
      moved = Math.max(0, e.clientY - y0);
      anim.pull[idx] = Math.min(1, moved/110);
      b.style.setProperty('--dy', Math.min(46, moved*.32) + 'px');
    });
    function endDrag(){
      if(!dragging) return;
      dragging = false;
      anim.pullDrag = -1;
      b.classList.remove('dragging');
      b.style.setProperty('--dy', '0px');
      if(moved > 26) pullOne();
      else anim.pull[idx] = .6;   /* 轻点也弹一下，给看得见的反馈 */
      moved = 0;
    }
    b.addEventListener('pointerup', endDrag);
    b.addEventListener('pointercancel', endDrag);
    /* 键盘可达：Enter / 空格仍可拉 */
    b.addEventListener('click', function(){
      if(W.pulled[k]) return;
      pullOne();
      anim.pull[idx] = .7;
    });
  });
  document.getElementById('wNext').addEventListener('click', function(){
    if(Object.keys(W.pulled).length === 0){ audio('no'); note('你还没碰过任何一根线。'); return; }
    stepDye();
  });
}

/* ---------- 步骤 3：三方染线 ---------- */
function stepDye(){
  W.step='dye';
  var html = '<div class="wcard">'
    + head(3, '三口染缸 · 谁在说话')
    + '<p>同一句话，谁来说，意思就不一样。<span class="wq">点一下染进去，再点一下退出来。最多三层。</span></p>'
    + '<div class="wdyes">';
  [['red','赤 · 红花','嫂子的后人'],['cyan','青 · 靛蓝','寨上的老人'],['black','黑 · 五倍子','父亲／土司']].forEach(function(d){
    html += '<button class="wdye" data-d="'+d[0]+'"><b>'+d[1]+'</b><span>'+d[2]+'</span></button>';
  });
  html += '</div><div class="wtext" id="wText">'+dyeText()+'</div>'
    + (W.lastDye ? '<p class="wdyeold">布底还压着上一次的「'+TEXT.dye[W.lastDye].name+'」。那一层洗不掉。</p>' : '')
    + '<button class="wbtn" id="wNext">去辨纬台</button></div>';
  stage.innerHTML = html;
  renderTop();

  Array.prototype.forEach.call(stage.querySelectorAll('.wdye'), function(b){
    function paint(){
      var d = b.getAttribute('data-d');
      var at = W.dye.indexOf(d);
      if(at >= 0){
        W.dye.splice(at, 1);           /* 再点一次 = 把这一层退出来 */
        anim.dip = {key:'white', t0:anim.t};
        audio('wash'); b.classList.remove('on');
      } else {
        if(W.dye.length >= 3){ audio('no'); return; }
        W.dye.push(d);
        anim.dip = {key:d, t0:anim.t};   /* 一束线扎进染缸，染液洇开 */
        audio('dye'); b.classList.add('on');
      }
      b.classList.remove('flash');
      void b.offsetWidth;                /* 重置动画，连染同色也能再洇一次 */
      b.classList.add('flash');
      document.getElementById('wText').innerHTML = dyeText();
      renderTop();
    }
    b.addEventListener('click', paint);
  });
  document.getElementById('wNext').addEventListener('click', function(){
    stepKnot();
  });
}

function dyeText(){
  if(!W.dye.length){
    return W.lastDye
      ? '<span class="wmute">这一层还没染。布底压着上一次的颜色。</span>'
      : '<span class="wmute">还没染。证词还是原话。</span>';
  }
  var last = TEXT.dye[W.dye[W.dye.length-1]];
  var s = '<p class="wquote">“'+last.rewrite+'”</p>'
    + '<p class="wmute">—— '+last.who+' 的口吻　·　第 '+W.dye.length+' 层</p>';
  if(W.dye.length >= 2){
    s += '<p class="wbreak">两层口吻压在一起，就分不清哪句是自己听来的了。</p>';
  }
  return s;
}

/* ---------- 步骤 4：辨纬 ---------- */
function stepKnot(){
  W.step='knot';
  stage.innerHTML = '<div class="wcard">'
    + head(4, '辨纬台 · 只打结，不裁决')
    + '<div class="wknots">'
    + '<div class="wk"><b>紧线</b><p>她怕不是去会什么人吧，夜夜不归。</p></div>'
    + '<div class="wk"><b>松线</b><p>白果花半夜才开，她只是想看一眼。</p></div>'
    + '</div>'
    + '<p class="wq">两条都在讲同一晚。系统只标出冲突，不告诉你哪个对。</p>'
    + '<div class="wrow"><button class="wbtn" id="wCut">拆开这个结 · 选一个相信</button>'
    + '<button class="wbtn ghost" id="wKeep">保留这个结 · 两种都说得通</button></div></div>';

  document.getElementById('wCut').addEventListener('click', function(){
    W.verdict='cut'; audio('cut');
    note('你拆了结，替一个版本盖了章。');
    stepHeddle();
  });
  document.getElementById('wKeep').addEventListener('click', function(){
    W.verdict='keep'; audio('knot');
    note('你把结留在锦上。两个版本并置着，又讲了一遍。');
    stepHeddle();
  });
}

/* ---------- 步骤 5：综片换版本 ---------- */
var HED = [
  {k:'sister', name:'一片 · 嫂子的',  col:'#A83A2C',
   txt:'“她怕不是去会什么人吧，夜夜不归。”',
   sub:'这是一句怀疑，不是一句证词。它被织得很紧。'},
  {k:'father', name:'二片 · 阿爹的',  col:'#8A6A3A',
   txt:'“伤风败俗的事，得查清楚。那晚我拿了柴刀。”',
   sub:'权威给了这件事一个处置办法。刀是后来才被写进故事的。'},
  {k:'girl',   name:'三片 · 邻家女的', col:'#2E4F72',
   txt:'“白果花半夜才开。她只是想看一眼。”',
   sub:'这一句最松，也最容易被剪掉。它没有提供一个凶手。'},
  {k:'board',  name:'四片 · 展签的',   col:'#8E918C',
   txt:'“西兰，土家织锦的化身。为美献身的姑娘。”',
   sub:'四片是最紧的一片——它把四个人压成了一个名字。'}
];
function stepHeddle(){
  W.step='heddle';
  var html = '<div class="wcard">'
    + head(5, '综片 · 四片，四个版本')
    + '<p>踩下哪一片，经线就换一个开口。<span class="wq">松开，它就合上——你没法同时看见两个版本。</span></p>'
    + '<div class="wpedals">';
  HED.forEach(function(h,i){
    html += '<button class="wpedal" data-v="'+i+'" style="--pc:'+h.col+'">'
      + '<b>'+h.name+'</b><span>按住 · 看</span></button>';
  });
  html += '</div><p class="wdir">按住一片别松手 —— 经线会张开一道梭口，露出那一版的开口。</p>'
    + '<div class="wsee" id="wSee"><span class="wmute">（四片都松着。锦面是一张空的开口。）</span></div>'
    + '<button class="wbtn" id="wNext">从织机前起身</button></div>';
  stage.innerHTML = html;

  var see = document.getElementById('wSee'), releaseT = null;
  function press(i){
    if(releaseT){ clearTimeout(releaseT); releaseT = null; }
    var h = HED[i];
    anim.heddle = i+1; anim.heddleIdx = 1;
    see.innerHTML = '<p class="wquote" style="border-left:2px solid '+h.col+';padding-left:14px;margin:0">'+h.txt+'</p>'
      + '<p class="wmute" style="margin:10px 0 0">'+h.sub+'</p>';
    audio('knot');
  }
  function release(){
    if(releaseT) return;
    releaseT = setTimeout(function(){
      anim.heddle = 0; anim.heddleIdx = 0;
      see.innerHTML = '<span class="wmute">（松开。开口合上了。你只记得大致轮廓。）</span>';
      releaseT = null;
    }, 140);
  }
  Array.prototype.forEach.call(stage.querySelectorAll('.wpedal'), function(b){
    var i = +b.getAttribute('data-v');
    b.addEventListener('mousedown', function(e){ e.preventDefault(); press(i); b.classList.add('on'); });
    b.addEventListener('mouseup', function(){ b.classList.remove('on'); release(); });
    // 原来只在 mouseup 时收尾：按住拖出按钮会一直停在「踩住」的状态
    b.addEventListener('mouseleave', function(){ b.classList.remove('on'); release(); });
    b.addEventListener('touchstart', function(e){ e.preventDefault(); press(i); b.classList.add('on'); }, {passive:false});
    b.addEventListener('touchend', function(e){ e.preventDefault(); b.classList.remove('on'); release(); }, {passive:false});
    b.addEventListener('touchcancel', function(){ b.classList.remove('on'); release(); });
    b.addEventListener('click', function(){ if(!W.heddleSeen[i]){ W.heddleSeen[i]=1; note(HED[i].txt); } });
  });
  document.getElementById('wNext').addEventListener('click', function(){
    anim.heddle = 0;
    note('你松开手。四个版本没有一个是能带走的。');
    toReturn();
  });
}

/* ---------- 步骤 6：回访展厅 ---------- */
function toReturn(){
  W.step='return';
  var label = W.verdict==='cut'
    ? '经考证，误伤致死。'
    : '学界尚有争议，但其献身精神确定无疑。';
  stage.innerHTML = '<div class="wcard">'
    + head(6, '回访 · 你的调查已经被写进展签')
    + '<p>你回到展厅。展签已经改了：</p>'
    + '<p class="wquote">“'+label+'”</p>'
    + '<p>玻璃柜里多了三样东西——<b>都没有署名</b>：</p>'
    + '<div class="wknots">'
    + '<div class="wk"><b>工时记录</b><p>一页磨破的纸，日期停在那一晚，末行按了手印。</p></div>'
    + '<div class="wk"><b>锦角小字</b><p>背面角落一行：老二记。写的人不敢写成故事。</p></div>'
    + '<div class="wk"><b>口述录音</b><p>三分十七秒。中间有很长一段，只有呼吸。</p></div>'
    + '</div>'
    + '<div class="wrow"><button class="wbtn" id="wAccept">接受这份展签</button>'
    + '<button class="wbtn ghost" id="wCheck">核对这些名字</button>'
    + '<button class="wbtn ghost" id="wSkip">什么都不做</button></div></div>';

  document.getElementById('wAccept').addEventListener('click', function(){
    W.accepted = true;
    if(W.verdict==='cut') ending('killed');
    else ending('bird');
  });
  document.getElementById('wCheck').addEventListener('click', function(){ stepNames(); });
  document.getElementById('wSkip').addEventListener('click', function(){
    W.accepted = true; ending('refuse');
  });
}

/* ---------- 步骤 7：正名 · 填词 ----------
 * 机制来自《The Case of the Golden Idol》：真相不是选出来的，是一句话一句话填出来的。
 * 关键词全部来自场景物证（族谱、柴刀、工时记录、锦角小字），不考冷知识；
 * 填错不指出位置，只给一条约束——「至多两个词是对的」。这就是这个游戏的立场：
 * 谁有资格替一个死人，把一句话填完整。
 */
var NAME_CHIPS = [
  {id:'tianyaomei', word:'田幺妹',
   ev:'族谱被剪掉一页，旁注：「嫁在同村，妒其名。」'},
  {id:'xianglaosi', word:'向老四',
   ev:'柴刀柄上刻着「向」；族谱里，那一支的家长写的是他。'},
  {id:'pengshi',    word:'彭氏',
   ev:'工时记录末行按了手印，名字挤在格外。'},
  {id:'tianlaoer',  word:'田家老二',
   ev:'锦的背面角落有一行小字：「老二记。」——他是看着的那一个。'},
  {id:'xilan',      word:'西兰',
   ev:'展签上的名字。查不到生卒年，也查不到她织过哪一匹。'},
  {id:'baiguo',     word:'白果花',
   ev:'锦心那一朵。它半夜才开——这是件植物的事，不是人的事。'},
  {id:'zhiniang',   word:'织娘',
   ev:'一个称谓。登记表上只写「织娘若干」。'},
  {id:'popo',       word:'田阿婆',
   ev:'展厅里那位老人。她还活着，不在这张表上。'}
];
var NAME_SLOTS = [
  {id:'s', hint:'嫁在同村、说过「夜夜不归」的那个人 · 嫉妒者', ans:'tianyaomei'},
  {id:'f', hint:'拿柴刀出门、替全寨定规矩的那个人 · 权威',     ans:'xianglaosi'},
  {id:'w', hint:'工时记录上按了手印、名字却挤在格外的那个 · 无角色的人', ans:'pengshi'},
  {id:'b', hint:'在场、没动手、后来把这件事织进锦里的那个 · 旁观者', ans:'tianlaoer'}
];

function stepNames(){
  W.step='names';
  var opts = NAME_CHIPS.map(function(c){
    return '<option value="'+c.id+'">'+c.word+'</option>';
  }).join('');
  var html = '<div class="wcard" style="max-width:880px">'
    + head(7, '正名 · 把这句死人的话填完整')
    + '<p>传说里所有人都只有关系身份：嫂子、阿爹、织娘、卡普哥。<b>没有一个人有名字。</b></p>'
    + '<p class="wquote wsentence">那天夜里，<b>〔1〕</b>说她夜夜不归；<b>〔2〕</b>拿了柴刀出门；'
    + '天亮时，<b>〔3〕</b>替她收了尸；后来，<b>〔4〕</b>把这件事织进锦里。</p>'
    + '<p class="wmute" style="margin-bottom:16px">每一格都要从右边的物证里认出来。填错的地方，不会标红。</p>'
    + '<div class="wfillgrid"><div class="wscroll">';
  NAME_SLOTS.forEach(function(sl, i){
    html += '<div class="wslot">'
      + '<div class="whintline"><span class="wno">'+(i+1)+'</span>'+sl.hint+'</div>'
      + '<select class="wsel" data-i="'+i+'"><option value="">—— 从物证里认一个人 ——</option>'+opts+'</select></div>';
  });
  html += '</div><div class="wrcol">'
    + '<div class="wsteplb" style="margin-bottom:10px">物证 · 都在这间屋里</div>'
    + '<div class="wevidence">';
  NAME_CHIPS.forEach(function(c){
    html += '<p class="wev"><b>'+c.word+'</b>　'+c.ev+'</p>';
  });
  html += '</div></div></div><p class="wfb" id="wfb"></p>'
    + '<div class="wrow"><button class="wbtn" id="wSubmit">把这句话填完整</button>'
    + '<button class="wbtn ghost" id="wGiveUp">一个都不填，走开</button></div></div>';
  stage.innerHTML = html;

  var tries = 0, solved = false;
  function vals(){
    return Array.prototype.map.call(stage.querySelectorAll('.wsel'), function(el){ return el.value; });
  }
  document.getElementById('wSubmit').addEventListener('click', function(){
    if(solved) return;
    var v = vals();
    if(v.some(function(x){ return !x; })){
      audio('no'); document.getElementById('wfb').textContent = '还有空格没填。'; return;
    }
    var right = 0;
    v.forEach(function(x,i){ if(x === NAME_SLOTS[i].ans) right++; });
    tries++;
    if(right === NAME_SLOTS.length){
      solved = true;
      W.names = [0,1,2,3];
      audio('name');
      document.getElementById('wfb').innerHTML =
        '填对了。<span class="wq">可是这句话是你填的——不是她说的。</span>';
      note('你把这句死人的话，替她说完了。');
      setTimeout(function(){ stepHeart(); }, 3000);
      return;
    }
    audio('no');
    // 原来三格对的时候也说「至多两个词是对的」，等于把玩家已经做对的事说错
    var msg = right >= 3 ? '几乎全对了。只差一格。'
            : (right === 2 ? '至多两个词是对的。' : '至多一个词是对的。');
    if(tries >= 3 && right < 3){
      var k = 0;
      for(var i=0;i<4;i++){ if(v[i] === NAME_SLOTS[i].ans){ k=i; break; } }
      msg += ' 第 ' + (k+1) + ' 格是对的——就到这里。';
    }
    document.getElementById('wfb').innerHTML = '<span class="wbreak">'+msg+'</span>';
  });
  document.getElementById('wGiveUp').addEventListener('click', function(){
    W.names = [];
    audio('cut');
    note('你什么都没填。这张表空着，被归档了。');
    stepHeart();
  });
}

/* ---------- 步骤 8：锦心 ---------- */
function stepHeart(){
  W.step='heart';
  stage.innerHTML = '<div class="wcard">'
    + head(8, '锦心 · 最后一个名字')
    + '<p>最后一个名字悬在锦心：<b>西兰</b>。前四个已经填完了，这一个没有人能替你填。</p>'
    + '<div class="wrow col">'
    + '<button class="wbtn" data-h="write"><b>把西兰写回锦心</b><span>她被认定为「活着的西兰」，请回村寨，每天对游客复述那套词。</span></button>'
    + '<button class="wbtn" data-h="erase"><b>划掉西兰之名</b><span>归还给「铺盖」这个普通词。她被允许会犯错、会老、手关节变形。</span></button>'
    + '<button class="wbtn ghost" data-h="none"><b>连划也不划</b><span>什么都不做。</span></button>'
    + '</div></div>';

  Array.prototype.forEach.call(stage.querySelectorAll('[data-h]'), function(b){
    b.addEventListener('click', function(){
      W.heart = b.getAttribute('data-h');
      if(W.heart==='write') ending('symbol');
      else if(W.heart==='none') ending('refuse');
      else stepWait();
    });
  });
}

/* ---------- 步骤 9：隐藏尾声 ----------
 * 原来这 8 秒是纯黑等一个按钮：玩家不知道在等什么，只会以为卡住了。
 * 现在把它做成一段有节拍的镜头，最后一句出现时才给「跟着她走」。
 */
function stepWait(){
  W.step='wait';
  W.waited = 0;
  anim.dim = 0;
  stage.innerHTML = '<div class="wcard">'
    + head(9, '灯灭了 · 不要急着点')
    + '<div id="wLines"></div>'
    + '<div id="wFollow" class="wfollow"></div></div>';

  var LINES = [
    [0,    '展馆的灯灭了。镜头没有停，跟着一个人，走到集市。'],
    [2400, '她在檐下铺开一块布，摊平。椅子花，针脚有一点歪。'],
    [4800, '有人问价。她说：这个不卖。'],
    [7200, '你可以现在就跟着她走，也可以再站一会儿。这个游戏允许你什么都不做。']
  ];
  var box = document.getElementById('wLines');
  LINES.forEach(function(l){
    setTimeout(function(){
      if(W.step!=='wait' || !box.parentNode) return;
      var p = document.createElement('p');
      p.className = 'wqline';
      p.textContent = l[1];
      box.appendChild(p);
    }, l[0]);
  });

  var t = 0;
  var iv = setInterval(function(){
    t += .1;
    W.waited = t;
    anim.dim = Math.min(.52, anim.dim + .010);
    if(t >= 8){
      clearInterval(iv);
      var f = document.getElementById('wFollow');
      if(!f) return;
      f.innerHTML = '<button class="wbtn" id="wGo">跟着她走</button>';
      document.getElementById('wGo').addEventListener('click', function(){
        ending(trueEndingOK() ? 'obscure' : 'blank');
      });
    }
  }, 100);
}

function trueEndingOK(){
  return W.names.length === TEXT.names.length && W.verdict === 'keep' && W.waited >= 8;
}

/* ---------- 结局 ---------- */
var ENDS = {
  killed:{t:'被杀 · 殉美',s:'神话给的',b:['你拆开了结，选了一个人相信。','父亲那晚拿了柴刀，展签上写“误杀”。','神话得到了它需要的死亡——只有死去的姑娘，才适合被放进玻璃柜。']},
  bird:{t:'化鸟 · 阳雀',s:'神话给的',b:['你没有裁决，说：她变成了鸟。','每年春天阳雀一叫，人们就说西兰回来了。','悲伤被改写成节气，凶手被改写成天气。']},
  refuse:{t:'拒答 · 反面留给下一个人',s:'玩家拒答',b:['你什么都没有提交。','展馆照常开门，下一位游客会碰到白果花、坐上织机、重新把那些线拽紧。','你什么都没有改变——除了你自己。']},
  symbol:{t:'永恒符号化 · 共谋',s:'玩家自选',b:['你把西兰写回锦心和展签。','她被请回村寨，每天复述那套词，不能说“我不是”。','织锦背后传来一句低语：“那不是我。”']},
  obscure:{t:'默默无闻 · 真结局',s:'玩家自选，隐藏',b:['你划掉了最后一个名字。','她被允许做一个会犯错、会老、手关节变形的老太太。','多年后的集市上，她在卖椅子花锦，没人在她面前提西兰。']},
  blank:{t:'空白 · 无人认领',s:'玩家自选',b:['你划掉了西兰之名，却没有把任何人找回来。','锦上什么都没有。','划掉一个名字，不等于找回一个人。']}
};
var END_ORDER = ['killed','bird','refuse','symbol','obscure','blank'];

/* ---------- 结局锦面：西兰卡普纹样 ----------
   四款取自传统谱系（阳雀纹 / 万字流水 / 四十八勾 / 椅子花），
   两款按工艺逻辑原创（断纬花 / 空经锦）——都从通经断纬里长出来。 */
function gridLines(step, col, op){
  var s='';
  for(var x=0;x<600;x+=step) s+='<path d="M'+x+' 0V380" stroke="'+col+'" stroke-opacity="'+op+'" stroke-width="1"/>';
  for(var y=0;y<380;y+=step) s+='<path d="M0 '+y+'H600" stroke="'+col+'" stroke-opacity="'+op+'" stroke-width="1"/>';
  return s;
}
function brocadeFrame(){
  return '<rect x="14" y="14" width="572" height="352" fill="none" stroke="#C2973E" stroke-opacity=".42" stroke-width="2"/>'
    + '<rect x="20" y="20" width="560" height="340" fill="none" stroke="#E2D4B8" stroke-opacity=".20" stroke-width="1"/>';
}
/* 断纬花：六瓣还在，中间那道纬线断了 */
function patBroken(){
  var s='', cx=300, cy=185, i, a;
  for(i=0;i<6;i++){
    a=i*Math.PI/3 - Math.PI/2;
    var dx=Math.cos(a), dy=Math.sin(a), nx=-dy, ny=dx;
    s+='<polygon points="'+(cx+dx*14+nx*13)+','+(cy+dy*14+ny*13)+' '
      +(cx+dx*96)+','+(cy+dy*96)+' '+(cx+dx*14-nx*13)+','+(cy+dy*14-ny*13)
      +'" fill="rgba(168,58,44,.58)" stroke="rgba(226,212,184,.52)" stroke-width="1.6"/>';
    for(var t=-1;t<=1;t++){
      s+='<path d="M'+(cx+dx*22+nx*t*5)+' '+(cy+dy*22+ny*t*5)+'L'+(cx+dx*82+nx*t*3)
        +' '+(cy+dy*82+ny*t*3)+'" stroke="rgba(238,228,204,.26)" stroke-width="1"/>';
    }
  }
  s+='<path d="M40 189H560" stroke="#0d0908" stroke-width="14" stroke-opacity=".96"/>';
  var z='M40 190';
  for(var x=40;x<560;x+=26) z+=' L'+(x+13)+' '+(x%52 ? 197 : 183)+' L'+(x+26)+' 190';
  s+='<path d="'+z+'" fill="none" stroke="rgba(226,212,184,.85)" stroke-width="2"/>';
  for(var q=246;q<=354;q+=12) s+='<path d="M'+q+' 198v'+(15+(q%3)*7)+'" stroke="rgba(168,58,44,.55)" stroke-width="1.4"/>';
  return s;
}
/* 阳雀纹：几何鸟形反复排列，报春、时序 */
function patBird(){
  var s='';
  for(var b=0;b<3;b++){
    var ox=92+b*168, oy=84+(b%2)*68;
    s+='<g transform="translate('+ox+' '+oy+')">';
    s+='<polygon points="70,50 108,80 70,110 32,80" fill="rgba(46,79,114,.82)" stroke="rgba(226,212,184,.55)" stroke-width="2"/>';
    s+='<polygon points="106,70 140,58 112,86" fill="rgba(194,151,62,.88)" stroke="rgba(226,212,184,.5)" stroke-width="1.5"/>';
    s+='<path d="M120 60l5-16 5 16" fill="rgba(168,58,44,.9)"/>';
    s+='<polygon points="56,68 92,60 100,88 64,96" fill="rgba(168,58,44,.68)" stroke="rgba(226,212,184,.42)" stroke-width="1.4"/>';
    s+='<polygon points="32,80 0,56 10,80 0,104" fill="rgba(46,79,114,.85)" stroke="rgba(226,212,184,.5)" stroke-width="1.5"/>';
    s+='<path d="M66 110v18m12-18v18" stroke="rgba(194,151,62,.75)" stroke-width="2"/>';
    s+='</g>';
  }
  return s;
}
/* 万字流水：回旋连绵，一圈接一圈 */
function patWanzi(){
  var s='';
  for(var row=0;row<3;row++) for(var col=0;col<5;col++){
    s+='<g transform="translate('+(24+col*118)+' '+(16+row*120)+') scale(1.06)">';
    s+='<path d="M50 50V16h30v34h36v30H80v36H50V80H16V50z" fill="none" stroke="rgba(194,151,62,.80)" stroke-width="4"/>';
    s+='<path d="M50 50V32h17v18h27v18H67v18H50V68H32V50z" fill="none" stroke="rgba(226,212,184,.30)" stroke-width="1.6"/>';
    s+='</g>';
  }
  return s;
}
/* 四十八勾：层层回旋的勾状骨架，最经典的符号 */
function patGou(){
  var s='<g transform="translate(300 190)">', layer, q;
  for(layer=0;layer<4;layer++){
    var r=34+layer*38;
    s+='<polygon points="0,'+(-r)+' '+r+',0 0,'+r+' '+(-r)+',0" fill="none" stroke="'
      +(layer%2 ? 'rgba(194,151,62,.76)' : 'rgba(168,58,44,.80)')+'" stroke-width="3"/>';
    for(q=0;q<4;q++){
      s+='<g transform="rotate('+(q*90)+')">';
      s+='<path d="M0 '+(-r)+'h16v16h-9v-8" fill="none" stroke="rgba(226,212,184,.68)" stroke-width="2.4"/>';
      s+='</g>';
    }
  }
  s+='<polygon points="0,-18 18,0 0,18 -18,0" fill="rgba(168,58,44,.9)" stroke="rgba(226,212,184,.8)" stroke-width="2"/>';
  return s+'</g>';
}
/* 椅子花：生活用品类，回到集市上的日用织锦 */
function patChair(){
  function chair(x,y,sc){
    var g='<g transform="translate('+x+' '+y+') scale('+sc+')">';
    g+='<rect x="18" y="8" width="44" height="46" fill="rgba(168,58,44,.62)" stroke="rgba(226,212,184,.6)" stroke-width="2"/>';
    g+='<path d="M29 14v34m11-34v34m11-34v34" stroke="rgba(226,212,184,.45)" stroke-width="1.5"/>';
    g+='<rect x="10" y="54" width="60" height="12" fill="rgba(194,151,62,.78)" stroke="rgba(226,212,184,.5)" stroke-width="1.6"/>';
    g+='<path d="M16 66v24m48-24v24" stroke="rgba(46,79,114,.9)" stroke-width="5"/>';
    g+='<path d="M18 82h44" stroke="rgba(226,212,184,.5)" stroke-width="2"/>';
    return g+'</g>';
  }
  var s=chair(256,104,1.5);
  [[96,36],[444,36],[96,252],[444,252],[250,296]].forEach(function(p){ s+=chair(p[0],p[1],.7); });
  return s;
}
/* 空经锦：经线还在，纬线没织上去 */
function patEmpty(){
  var s='';
  for(var x=24;x<600;x+=9) s+='<path d="M'+x+' 24V356" stroke="rgba(226,212,184,.22)" stroke-width="1"/>';
  s+='<path d="M24 190H420" stroke="rgba(194,151,62,.36)" stroke-width="3"/>';
  s+='<path d="M432 190h144" stroke="rgba(194,151,62,.10)" stroke-width="1.5" stroke-dasharray="4 8"/>';
  s+='<rect x="230" y="150" width="140" height="80" fill="none" stroke="rgba(226,212,184,.18)" stroke-width="1" stroke-dasharray="5 6"/>';
  return s;
}
var PATTERNS = {
  killed:{name:'断纬花',kind:'原创 · 由通经断纬衍生',bg:'#180f0e',draw:patBroken,
    flip:'翻过来是一朵断纬的花。花还在，那一处纬线断了——接不回去。'},
  bird:{name:'阳雀纹',kind:'传统 · 动物类',bg:'#0e1618',draw:patBird,
    flip:'翻过来是阳雀。人们说她变成了鸟，春天一叫，就是她回来了。'},
  refuse:{name:'万字流水纹',kind:'传统 · 文字类',bg:'#0d1418',draw:patWanzi,
    flip:'翻过来是万字流水，一圈接一圈，没有尽头。下一位游客会从头再来。'},
  symbol:{name:'四十八勾',kind:'传统 · 勾纹几何类',bg:'#1a1008',draw:patGou,
    flip:'翻过来是四十八勾——最经典的那个纹样。她终于成了符号，也终于不再是人。'},
  obscure:{name:'椅子花',kind:'传统 · 生活用品类',bg:'#151208',draw:patChair,
    flip:'翻过来是椅子花。集市上有人卖这个，没人提西兰。'},
  blank:{name:'空经锦',kind:'原创 · 由通经断纬衍生',bg:'#101010',draw:patEmpty,
    flip:'翻过来什么都没有。经线还在，纬线没织上去。'}
};
function brocadeURI(k){
  var p = PATTERNS[k] || PATTERNS.blank;
  var svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 380" preserveAspectRatio="xMidYMid slice">'
    + '<rect width="600" height="380" fill="'+p.bg+'"/>'
    + gridLines(14, '#E2D4B8', .055) + p.draw() + brocadeFrame() + '</svg>';
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

function record(){
  // 这一局到底做了什么——不给评价，只列动作
  var rows = [
    ['拉过的线', Object.keys(W.pulled).length + ' / 3 根'],
    ['染过的层', (W.dye.length || 0) + ' 层' + (W.lastDye ? '（布底 ' + TEXT.dye[W.lastDye].name.split(' ')[0] + '）' : '')],
    ['辨纬', W.verdict==='cut' ? '拆开，选了一个版本' : (W.verdict==='keep' ? '保留，两种都说得通' : '没有走到')],
    ['正名', W.names.length === 4 ? '四个名字都填对了' : (W.names.length ? '填了一部分' : '一个都没填')],
    ['锦心', W.heart==='write' ? '把西兰写回去' : (W.heart==='erase' ? '划掉了' : '没有动')],
    ['在灯灭后', W.waited >= 8 ? '站了 ' + W.waited.toFixed(0) + ' 秒' : '没有停留']
  ];
  var h = '<div class="wrec"><div class="wrec-t">这一局你做了什么</div><dl>';
  rows.forEach(function(r){ h += '<dt>' + r[0] + '</dt><dd>' + r[1] + '</dd>'; });
  h += '</dl></div>';
  return h;
}

function ending(k){
  W.step='ending';
  anim.dim = 0;
  var e = ENDS[k] || ENDS.refuse;
  var sv = W.save;
  sv.unlocked = sv.unlocked || [];
  var fresh = sv.unlocked.indexOf(k) < 0;
  if(fresh){ sv.unlocked.push(k); save(); }
  var idx = END_ORDER.indexOf(k) + 1;
  var dots = END_ORDER.map(function(x){
    return '<i class="' + (sv.unlocked.indexOf(x)>=0 ? 'got' : '') + '"></i>';
  }).join('');

  stage.innerHTML = '<div class="wcard end">'
    + '<div class="wsub">'+e.s+'　·　结局 '+(idx<10?'0':'')+idx+' / 06</div>'
    + '<h2>'+e.t+'</h2>'
    + e.b.map(function(p){ return '<p>'+p+'</p>'; }).join('')
    + record()
    + '<div class="wendrow"><span class="wendots">'+dots+'</span>'
    + '<span class="wendcount">已解锁 '+sv.unlocked.length+' / 6'+(fresh?'　·　新':'')+'</span></div>'
    + '<div class="wrow"><button class="wbtn" id="wFlip">翻面 · 看锦背</button>'
    + '<button class="wbtn ghost" id="wAgain">回到村寨</button></div></div>';
  audio('end');
  note('结局：'+e.t + (fresh ? '（第一次）' : ''));

  document.getElementById('wFlip').addEventListener('click', function(){
    flip(k);
  });
  document.getElementById('wAgain').addEventListener('click', function(){
    if(window.__ui && window.__ui.exitWeave) window.__ui.exitWeave(k);
  });
}

/* ---------- 翻面 ---------- */
function flip(k){
  var e = ENDS[k] || ENDS.refuse;
  var p = PATTERNS[k] || PATTERNS.blank;
  stage.innerHTML = '<div class="wflip"><div class="wflipimg"></div>'
    + '<p class="wquote" style="margin-top:20px">'+e.t+'</p>'
    + '<p class="wpattern">锦面纹样 · '+p.name+'　<span>'+p.kind+'</span></p>'
    + '<p class="wmute">'+p.flip+'</p>'
    + '<p class="wmute">而你现在知道它背面是什么了。</p>'
    + '<button class="wbtn" id="wEnd">合上</button></div>';
  setTimeout(function(){
    var img = stage.querySelector('.wflipimg');
    if(img){
      img.style.backgroundImage = 'url("'+brocadeURI(k)+'")';
      img.classList.add('on');
    }
  }, 120);
  document.getElementById('wEnd').addEventListener('click', function(){
    if(window.__ui && window.__ui.exitWeave) window.__ui.exitWeave(k);
  });
}

/* ---------- 旁注 ---------- */
function note(t){
  var d = document.createElement('div');
  d.className='wnote-item';
  d.textContent = t;
  noteEl.appendChild(d);
  while(noteEl.children.length > 40) noteEl.removeChild(noteEl.firstChild);
  noteEl.scrollTop = noteEl.scrollHeight;
}

/* ---------- 声音 ---------- */
var AC = null;
function audio(kind){
  try{
    if(!AC) AC = new (window.AudioContext||window.webkitAudioContext)();
    var t = AC.currentTime;
    function beep(f,d,type,v,to){
      var o=AC.createOscillator(), g=AC.createGain();
      o.type=type||'sine'; o.frequency.setValueAtTime(f,t);
      if(to) o.frequency.exponentialRampToValueAtTime(to,t+d);
      g.gain.setValueAtTime(.0001,t); g.gain.linearRampToValueAtTime(v||.04,t+.01);
      g.gain.exponentialRampToValueAtTime(.0001,t+d);
      o.connect(g); g.connect(AC.destination); o.start(t); o.stop(t+d+.03);
    }
    if(kind==='hold') beep(220,.2,'sine',.03,330);
    if(kind==='break'){ beep(880,.06,'square',.02,120); }
    if(kind==='tight'){ beep(90,.3,'sawtooth',.05,60); }
    if(kind==='loose') beep(420,.09,'sine',.03);
    if(kind==='dye') beep(180,.25,'sine',.04,120);
    if(kind==='wash') beep(300,.2,'triangle',.03,500);
    if(kind==='cut'){ beep(160,.12,'square',.04,80); }
    if(kind==='knot'){ beep(240,.2,'triangle',.04,300); }
    if(kind==='name'){ beep(520,.1,'sine',.04); beep(720,.18,'sine',.03); }
    if(kind==='end'){ beep(140,.8,'sine',.05,90); }
    if(kind==='no') beep(120,.12,'square',.03);
  }catch(e){}
}

/* ---------- 对外：直接进入结局卡（神话演绎版，不再经过织境机关玩法） ----------
   ensure(): 绑定 DOM 并初始化一份最小 W，供结局卡/翻面使用，不启动织境绘图循环。
   showEnding(k): 直接展示某结局卡，k 见 ENDS（killed/bird/refuse/symbol/obscure/blank）。 */
function ensure(){
  if(!root) root = document.getElementById('weave');
  if(!cv) cv = document.getElementById('wcanvas');
  if(cv && !ctx) ctx = cv.getContext('2d');
  if(!stage) stage = document.getElementById('wstage');
  if(!noteEl) noteEl = document.getElementById('wnote');
  if(!topEl) topEl = document.getElementById('wtop');
  if(!W){
    var s = load();
    W = { step:'ending', seen:true, pulled:{}, tight:s.tight, dye:[],
          lastDye:s.lastDye||null, verdict:null, accepted:true, names:[],
          heart:null, heddleSeen:{}, waited:0, save:s };
  }
}
function showEnding(k){
  ensure();
  if(!stage) return false;
  document.getElementById('weave').classList.add('on');
  document.getElementById('map').classList.remove('on');
  ending(k);
  return true;
}
function closeWeave(){
  var w=document.getElementById('weave'); if(w) w.classList.remove('on');
  var m=document.getElementById('map'); if(m) m.classList.add('on');
  if(draw) draw.skip=true;
}
/* v7.0：把结局文本与锦面纹样开放给 ending.js（结局动画层），
   织境机关玩法本身不再被调用，但锦面 SVG 仍是唯一权威来源，避免两份纹样走形。 */
return {
  init:init, start:start, showEnding:showEnding, closeWeave:closeWeave, ensure:ensure,
  ends:ENDS, patterns:PATTERNS, endOrder:END_ORDER,
  patternURI:brocadeURI,
  endText:function(k){ return ENDS[k] || ENDS.refuse; },
  patternText:function(k){ return PATTERNS[k] || PATTERNS.blank; },
  recordHTML:record
};
})();
