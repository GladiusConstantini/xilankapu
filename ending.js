/* ===========================================================
   ending.js — 结局动画层（v7.0）
   职责：
   ① 结局解锁表：五个显性结局各自需要一块纹样；隐藏结局「空白」需集齐全部纹样后，
      再回展馆织机处互动解锁。
   ② 结局动画：入场一律复用「白果花织锦」那套织造动画——经线底 → 纬线逐行织出
      → 金梭走完 → 锦面收进画框 → 标题与正文逐段浮现，配一层按结局调性的粒子氛围。
   ③ 锦面纹样仍取 WEAVE.patternURI()，与织境系统同源，不另画一套。

   对外：
   ENDING.table()        六个结局的解锁状态（给展柜选项用）
   ENDING.hiddenReady()  是否集齐全部纹样（隐藏结局前置）
   ENDING.play(k, cb)    播某结局动画；cb 在关闭后回调
   ENDING.isPlaying()    是否在演出
   ENDING.played(k)      某结局是否已看过
   =========================================================== */
(function(global){
  'use strict';

  var ORDER = ['killed','bird','symbol','obscure','refuse','blank'];

  /* 结局 ← 纹样 的对应关系：这块纹样就是这版结局「翻到背面」能看到的花。
     选法依据叙事，不硬凑：白虎纹是族徽与守护（阿爹以为自己在护着这个家）；
     阳雀纹是那只鸟；四十八勾是最经典的符号；椅子花是集市上的日用锦；
     万字流水是村口石头上的碎片，一圈接一圈，下一游客重来。
     台台花、老鼠嫁女不单独开门，只计入隐藏结局的「集齐」。 */
  var NEED = {
    killed : '白虎纹',
    bird   : '阳雀纹',
    symbol : '四十八勾',
    obscure: '椅子花',
    refuse : '万字流水纹',
    blank  : null            /* 隐藏：集齐全部纹样 + 织机互动 */
  };

  /* 结局出处标签：与「锁」的规则对齐——现在没有靠机关博弈才出的结局，
     所以原稿里「玩家自选，隐藏」这种注脚要改，免得和纹样解锁打架 */
  var SOURCE = {
    killed:'神话给的', bird:'神话给的', symbol:'玩家自选',
    obscure:'玩家自选', refuse:'玩家拒答', blank:'隐藏 · 收齐全部纹样'
  };

  var STORE = 'xlkp_endfilm_v1';
  var playedSet = {};
  try{
    var raw = localStorage.getItem(STORE);
    if(raw){ var arr = JSON.parse(raw); if(arr && arr.length) arr.forEach(function(k){ playedSet[k]=true; }); }
  }catch(e){}

  function savePlayed(){
    try{ localStorage.setItem(STORE, JSON.stringify(Object.keys(playedSet))); }catch(e){}
  }

  /* ---------- 纹样查询：优先用 index.html 暴露的钩子 ---------- */
  function hasPattern(n){
    if(!n) return false;
    if(typeof global.__hasPattern === 'function') return !!global.__hasPattern(n);
    var a = (global.__gotPatterns && global.__gotPatterns()) || [];
    var b = (global.__gotShards && global.__gotShards()) || [];
    return a.indexOf(n) >= 0 || b.indexOf(n) >= 0;
  }
  function patternTotal(){
    if(typeof global.__patternTotal === 'function') return global.__patternTotal();
    return 7;
  }
  function patternGot(){
    if(typeof global.__patternGot === 'function') return global.__patternGot();
    var a = (global.__gotPatterns && global.__gotPatterns()) || [];
    var b = (global.__gotShards && global.__gotShards()) || [];
    var o = {}; a.concat(b).forEach(function(n){ o[n] = 1; });
    return Object.keys(o).length;
  }

  function hiddenReady(){ return patternGot() >= patternTotal(); }

  function canPlay(k){
    if(k === 'blank') return hiddenReady();
    return hasPattern(NEED[k]);
  }

  /* 展柜选项用：t 给 MYTH.choose 显示，locked 时仍显示结局名但挂一把锁，玩家知道去补哪块纹样 */
  function table(){
    return ORDER.map(function(k, i){
      var e = text(k), need = NEED[k];
      return {
        k:k,
        no:('0' + (i+1)).slice(-2),
        title:e.t,
        source:e.s,
        need:need,
        ok:canPlay(k),
        hidden:k === 'blank',
        played:!!playedSet[k]
      };
    });
  }

  function text(k){
    var e = (global.WEAVE && WEAVE.endText) ? WEAVE.endText(k) : {t:'结局', s:'', b:['']};
    if(SOURCE[k]) e = {t:e.t, s:SOURCE[k], b:e.b};
    return e;
  }

  /* ---------- 结局调性：底色 + 粒子 ---------- */
  var MOOD = {
    killed : {bg:'#140a09', glow:'rgba(168,58,44,.30)', part:'rgba(178,64,50,', n:38, vy:9,  vx:7,  s:[2,5], rise:false},
    bird   : {bg:'#0a1216', glow:'rgba(120,175,195,.24)', part:'rgba(228,238,242,', n:32, vy:-11, vx:16, s:[2,6], rise:true},
    symbol : {bg:'#140f06', glow:'rgba(194,151,62,.34)', part:'rgba(226,199,124,', n:34, vy:-6, vx:5, s:[2,4], rise:true},
    obscure: {bg:'#120e0a', glow:'rgba(150,120,80,.22)', part:'rgba(190,165,130,', n:26, vy:8,  vx:9,  s:[2,4], rise:false},
    refuse : {bg:'#0b0f12', glow:'rgba(110,135,150,.20)', part:'rgba(196,210,216,', n:30, vy:22, vx:2,  s:[1,3], rise:false},
    blank  : {bg:'#0a0a0a', glow:'rgba(160,160,160,.14)', part:'rgba(210,206,196,', n:16, vy:-4, vx:3,  s:[1,3], rise:true}
  };

  var root=null, clothEl=null, capEl=null, cardEl=null, slotEl=null, flipEl=null,
      frontEl=null, backEl=null, eyebrowEl=null, titleEl=null, bodyEl=null,
      footEl=null, btnsEl=null, cv=null, cctx=null, dpr=1,
      playing=false, onDone=null, kCurrent=null, timer=[], raf=0, parts=[],
      flipped=false, skipped=false, closed=false;

  function clearTimers(){ for(var i=0;i<timer.length;i++) clearTimeout(timer[i]); timer.length=0; }
  function later(fn, ms){ var t=setTimeout(fn, ms); timer.push(t); return t; }

  /* ---------- 样式 ---------- */
  function css(){
    if(document.getElementById('endCss')) return;
    var s = document.createElement('style'); s.id='endCss';
    s.textContent = ''
    + '#endfilm{position:fixed;inset:0;z-index:9200;background:#080808;overflow:hidden;'
    + 'opacity:0;visibility:hidden;transition:opacity .5s ease;'
    + 'font-family:"Songti SC","Source Han Serif SC","Noto Serif SC",serif;color:#ece7db}'
    + '#endfilm.on{opacity:1;visibility:visible}'
    + '#endfx{position:absolute;inset:0;z-index:2;pointer-events:none}'
    /* 经线底 */
    + '#endfilm .ef-warp{position:absolute;inset:0;z-index:1;'
    + 'background:repeating-linear-gradient(90deg,rgba(196,190,172,.10) 0 1px,transparent 1px 8px),'
    + 'radial-gradient(ellipse at 50% 45%,#1b1a18 0%,#0b0b0a 68%,#050505 100%);'
    + 'opacity:0;transition:opacity .5s}'
    + '#endfilm.weaving .ef-warp{opacity:1}'
    /* 织出来的锦面（先满屏，织完后收进画框） */
    + '#endfilm .ef-cloth{position:absolute;z-index:3;overflow:hidden;'
    + 'top:0;left:0;width:100%;height:100%;'
    + 'clip-path:inset(0 0 100% 0);'
    + 'transition:top .95s cubic-bezier(.5,0,.2,1),left .95s cubic-bezier(.5,0,.2,1),'
    + 'width .95s cubic-bezier(.5,0,.2,1),height .95s cubic-bezier(.5,0,.2,1),'
    + 'clip-path .6s ease,opacity .5s ease,box-shadow .8s}' 
    + '#endfilm .ef-clothimg{position:absolute;inset:0;background-position:center;background-size:cover;'
    + 'filter:saturate(.96) contrast(1.02)}'
    + '#endfilm.framed .ef-cloth{box-shadow:0 26px 90px rgba(0,0,0,.85),0 0 0 1px rgba(194,151,62,.55),'
    + '0 0 0 7px rgba(14,12,10,.92),0 0 0 8px rgba(226,199,124,.26)}'
    /* 金梭 */
    + '#endfilm .ef-shuttle{position:absolute;left:0;right:0;top:0;height:2px;z-index:4;opacity:0;'
    + 'background:linear-gradient(90deg,rgba(216,170,96,.12),#e8c27a 42%,#fff2cc 50%,#e8c27a 58%,rgba(216,170,96,.12));'
    + 'box-shadow:0 0 18px 4px rgba(232,194,118,.45)}'
    + '#endfilm .ef-cap{position:absolute;left:0;right:0;bottom:9vh;z-index:5;text-align:center;opacity:0;'
    + 'transition:opacity .6s;pointer-events:none}'
    + '#endfilm .ef-cap b{display:block;font-family:inherit;font-weight:400;font-size:clamp(17px,2.2vw,24px);'
    + 'letter-spacing:.42em;color:#f2e2bd;text-shadow:0 3px 22px #000}'
    + '#endfilm .ef-cap span{display:block;margin-top:12px;font-size:11px;letter-spacing:.34em;color:#c2a53e;opacity:.85}'
    /* 结局卡 */
    + '#endfilm .ef-card{position:absolute;inset:0;z-index:6;display:flex;flex-direction:column;'
    + 'align-items:center;padding:5.5vh 5vw 3vh;opacity:0;transition:opacity .7s ease;pointer-events:none}'
    + '#endfilm.card .ef-card{opacity:1;pointer-events:auto}'
    + '#endfilm .ef-slot{position:relative;flex:0 0 auto;width:min(600px,54vw);aspect-ratio:600/380;'
    + 'perspective:1400px}'
    + '#endfilm .ef-3d{position:absolute;inset:0;transform-style:preserve-3d;'
    + 'transition:transform 1.05s cubic-bezier(.4,.02,.2,1)}'
    + '#endfilm.flip .ef-3d{transform:rotateY(180deg)}'
    + '#endfilm .ef-face{position:absolute;inset:0;backface-visibility:hidden;background-position:center;'
    + 'background-size:cover;box-shadow:0 20px 70px rgba(0,0,0,.8),0 0 0 1px rgba(194,151,62,.5),'
    + '0 0 0 6px rgba(12,11,9,.9),0 0 0 7px rgba(226,199,124,.22)}'
    + '#endfilm .ef-back{transform:rotateY(180deg);background:linear-gradient(160deg,#151310,#0b0a08);'
    + 'display:flex;align-items:center;justify-content:center;padding:8% 10%;text-align:center}'
    + '#endfilm .ef-back p{margin:0;font-size:clamp(12px,1.5vw,15px);line-height:2.1;letter-spacing:.06em;'
    + 'color:#ddd5c4}'
    + '#endfilm .ef-back small{display:block;margin-bottom:14px;font-size:10px;letter-spacing:.34em;color:#c2a53e}'
    + '#endfilm .ef-info{margin-top:clamp(18px,3vh,34px);width:min(660px,88vw);text-align:center}'
    + '#endfilm .ef-eyebrow{font-size:10.5px;letter-spacing:.36em;color:#c2a53e;opacity:.92;'
    + 'transform:translateY(6px);opacity:0;transition:opacity .6s,transform .6s}'
    + '#endfilm .ef-title{font-weight:400;font-size:clamp(21px,3.1vw,33px);letter-spacing:.2em;'
    + 'margin:14px 0 0;color:#f4efe4;transform:translateY(8px);opacity:0;transition:opacity .7s .1s,transform .7s .1s}'
    + '#endfilm .ef-rule{width:46px;height:1px;margin:16px auto 0;'
    + 'background:linear-gradient(90deg,transparent,#c2a53e,transparent);opacity:0;transition:opacity .8s .2s}'
    + '#endfilm .ef-body{margin-top:16px;font-size:clamp(12.5px,1.55vw,15px);line-height:2.2;'
    + 'letter-spacing:.04em;color:#ddd7c9;max-height:26vh;overflow-y:auto;overscroll-behavior:contain}'
    + '#endfilm .ef-body p{margin:0 0 10px;opacity:0;transform:translateY(10px);transition:opacity .7s,transform .7s}'
    + '#endfilm .ef-body p.on{opacity:1;transform:none}'
    + '#endfilm .ef-body p:last-child{margin-bottom:0}'
    + '#endfilm .ef-foot{margin-top:18px;display:flex;align-items:center;justify-content:center;gap:14px;font-size:10px;'
    + 'letter-spacing:.22em;color:#8c8579;opacity:0;transition:opacity .8s}'
    + '#endfilm .ef-foot.on{opacity:1}'
    + '#endfilm .ef-dots{display:flex;gap:7px}'
    + '#endfilm .ef-dots i{width:15px;height:2px;background:rgba(237,233,223,.16)}'
    + '#endfilm .ef-dots i.got{background:#c2a53e;box-shadow:0 0 8px rgba(194,165,62,.55)}'
    + '#endfilm .ef-dots i.now{background:#f0d98a;box-shadow:0 0 10px rgba(240,217,138,.8)}'
    + '#endfilm .ef-btns{margin-top:20px;display:flex;justify-content:center;gap:12px;opacity:0;transform:translateY(6px);'
    + 'transition:opacity .7s,transform .7s}'
    + '#endfilm .ef-btns.on{opacity:1;transform:none}'
    + '#endfilm .ef-btn{background:transparent;border:1px solid rgba(194,151,62,.45);color:#cdb573;'
    + 'font-family:inherit;font-size:11.5px;letter-spacing:.2em;padding:10px 20px;cursor:pointer;transition:.24s}'
    + '#endfilm .ef-btn:hover{background:rgba(194,151,62,.14);border-color:#c2a53e;color:#f4dfa2}'
    + '#endfilm .ef-btn.pri{border-color:rgba(226,199,124,.6);color:#e8d59f}'
    + '#endfilm .ef-skip{position:absolute;top:clamp(16px,3.4vh,38px);right:clamp(16px,3.6vw,44px);z-index:8;'
    + 'background:transparent;border:1px solid rgba(194,151,62,.32);color:#a99b74;font-family:inherit;'
    + 'font-size:10.5px;letter-spacing:.18em;padding:7px 14px;cursor:pointer;transition:.24s;opacity:.85}'
    + '#endfilm .ef-skip:hover{color:#e8d59f;border-color:#c2a53e}'
    + '#endfilm.card .ef-skip{opacity:0;pointer-events:none}'
    + '#endfilm.card .ef-eyebrow,#endfilm.card .ef-title,#endfilm.card .ef-rule{opacity:1;transform:none}'
    + '#endfilm .ef-new{display:inline-block;margin-left:10px;padding:2px 7px;border:1px solid rgba(226,199,124,.5);'
    + 'color:#f0d98a;font-size:9px;letter-spacing:.22em}'
    + '@media(max-width:760px){'
    + '#endfilm .ef-slot{width:min(88vw,460px)}'
    + '#endfilm .ef-card{padding:4vh 4vw 2.5vh}'
    + '#endfilm .ef-body{max-height:23vh}'
    + '#endfilm .ef-cap{bottom:6vh}'
    + '}';
    document.head.appendChild(s);
  }

  /* ---------- DOM ---------- */
  function build(){
    if(root && document.body.contains(root)) return;
    root = null;
    root = document.createElement('div'); root.id='endfilm';
    root.innerHTML = ''
      + '<div class="ef-warp"></div>'
      + '<canvas id="endfx"></canvas>'
      + '<div class="ef-cloth"><div class="ef-clothimg"></div></div>'
      + '<div class="ef-shuttle"></div>'
      + '<div class="ef-cap"><b></b><span></span></div>'
      + '<button class="ef-skip" type="button">跳过 ›</button>'
      + '<div class="ef-card">'
      +   '<div class="ef-slot"><div class="ef-3d">'
      +     '<div class="ef-face ef-front"></div>'
      +     '<div class="ef-face ef-back"><div><small class="ef-backk">锦 背</small><p></p></div></div>'
      +   '</div></div>'
      +   '<div class="ef-info">'
      +     '<div class="ef-eyebrow"></div>'
      +     '<h2 class="ef-title"></h2>'
      +     '<div class="ef-rule"></div>'
      +     '<div class="ef-body"></div>'
      +     '<div class="ef-foot"><span class="ef-dots"></span><span class="ef-count"></span></div>'
      +     '<div class="ef-btns">'
      +       '<button class="ef-btn pri" type="button" data-a="flip">翻面 · 看锦背</button>'
      +       '<button class="ef-btn" type="button" data-a="close">回到展厅</button>'
      +     '</div>'
      +   '</div>'
      + '</div>';
    document.body.appendChild(root);

    clothEl = root.querySelector('.ef-cloth');
    capEl   = root.querySelector('.ef-cap');
    cardEl  = root.querySelector('.ef-card');
    slotEl  = root.querySelector('.ef-slot');
    flipEl  = root.querySelector('.ef-3d');
    frontEl = root.querySelector('.ef-front');
    backEl  = root.querySelector('.ef-back');
    eyebrowEl = root.querySelector('.ef-eyebrow');
    titleEl   = root.querySelector('.ef-title');
    bodyEl    = root.querySelector('.ef-body');
    footEl    = root.querySelector('.ef-foot');
    btnsEl    = root.querySelector('.ef-btns');
    cv        = root.querySelector('#endfx');
    cctx      = cv.getContext('2d');

    root.querySelector('.ef-skip').addEventListener('click', function(e){ e.stopPropagation(); skip(); });
    btnsEl.addEventListener('click', function(e){
      var b = e.target.closest('[data-a]'); if(!b) return;
      var a = b.getAttribute('data-a');
      if(a === 'flip') doFlip();
      else close();
    });
  }

  /* ---------- 粒子氛围 ---------- */
  function initParticles(mood){
    dpr = Math.min(2, global.devicePixelRatio || 1);
    cv.width  = Math.floor(root.clientWidth  * dpr);
    cv.height = Math.floor(root.clientHeight * dpr);
    cv.style.width = '100%'; cv.style.height = '100%';
    parts = [];
    var cfg = mood;
    for(var i=0;i<cfg.n;i++){
      parts.push({
        x: Math.random()*cv.width,
        y: Math.random()*cv.height,
        vx: (Math.random()-.5) * cfg.vx * dpr,
        vy: (cfg.vy>0 ? (.4+Math.random()*.9) : -(.4+Math.random()*.9)) * Math.abs(cfg.vy) * dpr,
        s: (cfg.s[0] + Math.random()*(cfg.s[1]-cfg.s[0])) * dpr,
        a: .10 + Math.random()*.38,
        rot: Math.random()*Math.PI,
        vr: (Math.random()-.5)*.012
      });
    }
  }
  function tickFx(){
    if(!playing || !cctx) return;
    var w = cv.width, h = cv.height, cfg = MOOD[kCurrent] || MOOD.blank;
    cctx.clearRect(0,0,w,h);
    for(var i=0;i<parts.length;i++){
      var p = parts[i];
      p.x += p.vx; p.y += p.vy; p.rot += p.vr;
      if(p.y < -20) { p.y = h + 16; p.x = Math.random()*w; }
      if(p.y > h + 20) { p.y = -16; p.x = Math.random()*w; }
      if(p.x < -20) p.x = w + 16;
      if(p.x > w + 20) p.x = -16;
      cctx.save();
      cctx.translate(p.x, p.y);
      cctx.rotate(p.rot);
      cctx.fillStyle = cfg.part + p.a.toFixed(3) + ')';
      cctx.beginPath();
      cctx.ellipse(0, 0, p.s, p.s*.62, 0, 0, Math.PI*2);
      cctx.fill();
      cctx.restore();
    }
    raf = requestAnimationFrame(tickFx);
  }
  function stopFx(){ cancelAnimationFrame(raf); raf = 0; }

  /* ---------- 播放 ---------- */
  function play(k, cb){
    if(playing) return false;
    if(ORDER.indexOf(k) < 0) k = 'refuse';
    css(); build();

    kCurrent = k; onDone = cb || null; playing = true;
    flipped = false; skipped = false; closed = false;
    var e = text(k), p = (global.WEAVE && WEAVE.patternText) ? WEAVE.patternText(k) : {name:'', kind:'', flip:''};
    var mood = MOOD[k] || MOOD.blank;
    var isNew = !playedSet[k];

    root.className = '';
    root.style.background = mood.bg;
    root.setAttribute('aria-hidden','false');
    document.body.style.overflow = 'hidden';

    /* 复位 */
    clothEl.style.transition = 'none';
    clothEl.style.clipPath = 'inset(0 0 100% 0)';
    clothEl.style.top = '0'; clothEl.style.left = '0';
    clothEl.style.width = '100%'; clothEl.style.height = '100%';
    clothEl.style.opacity = '1';
    clothEl.querySelector('.ef-clothimg').style.backgroundImage =
      'url("' + (WEAVE.patternURI ? WEAVE.patternURI(k) : '') + '")';
    root.querySelector('.ef-shuttle').style.opacity = '0';
    capEl.style.opacity = '0';
    capEl.querySelector('b').textContent = p.name;
    capEl.querySelector('span').textContent = p.kind;

    frontEl.style.backgroundImage = 'url("' + (WEAVE.patternURI ? WEAVE.patternURI(k) : '') + '")';
    backEl.querySelector('p').textContent = p.flip || '';
    flipEl.style.transform = '';   /* 清掉行内值，别把 .flip 的 180° 盖掉 */

    eyebrowEl.innerHTML = e.s + '　·　结局 ' + ('0'+ (ORDER.indexOf(k)+1)).slice(-2) + ' / ' + ('0'+ORDER.length).slice(-2);
    titleEl.textContent = e.t;
    bodyEl.innerHTML = (e.b||[]).map(function(t){ return '<p>'+t+'</p>'; }).join('');
    btnsEl.classList.remove('on');
    footEl.classList.remove('on');
    paintProgress(k, isNew);

    initParticles(mood);
    document.body.appendChild(root);   /* 确保在最上层 */
    void root.offsetWidth;             /* 触发一次布局，让 .on 的淡入真的过渡 */
    root.classList.add('on');

    later(function(){ weave(); }, 120);
    later(function(){ stopFx(); tickFx(); }, 120);
    return true;
  }

  /* 进度：六面锦，已解锁几面 */
  function paintProgress(k, isNew){
    var now = ORDER.filter(function(x){ return playedSet[x]; }).length;
    var mine = playedSet[k] ? now : now + 1;
    var html = ORDER.map(function(x){
      var cls = playedSet[x] ? 'got' : '';
      if(x === k) cls = 'got now';
      return '<i class="'+cls+'"></i>';
    }).join('');
    var d = root.querySelector('.ef-dots');
    if(d) d.innerHTML = html;
    var c = root.querySelector('.ef-count');
    if(c) c.textContent = '已解锁 ' + mine + ' / ' + ('0'+ORDER.length).slice(-2) + (isNew ? '　·　新' : '');
  }

  /* 织造：经线底 → 纬线逐行织出 → 金梭走到头 → 锦面入框 */
  function weave(){
    root.classList.add('weaving');
    /* 逐帧写 clip-path 时不要过渡，否则金梭和布面会拖影 */
    clothEl.style.transition = 'none';
    clothEl.style.clipPath = 'inset(0 0 0 0)';
    var sh = root.querySelector('.ef-shuttle');
    sh.style.transition = 'none';
    sh.style.top = '0%';
    sh.style.opacity = '1';

    var DUR = 1520, t0 = 0;
    function frame(now){
      if(!t0) t0 = now;
      var t = Math.min(1, (now - t0) / DUR);
      var p = t < .5 ? 2*t*t : 1 - Math.pow(-2*t+2, 2)/2;
      /* 用 clip-path 反向遮罩造出「自上而下织出」：整体可见，底部还差多少就遮多少 */
      clothEl.style.clipPath = 'inset(0 0 ' + (100 - p*100).toFixed(2) + '% 0)';
      sh.style.top = (p*100).toFixed(2) + '%';
      if(t < 1){ setTimeout(function(){ frame(performance.now()); }, 16); return; }
      sh.style.opacity = '0';
      later(function(){
        capEl.style.opacity = '1';
        later(frameIn, 520);
      }, 180);
    }
    later(function(){ frame(performance.now()); }, 260);
  }

  /* 锦面收进画框 */
  function frameIn(){
    if(closed) return;
    var r = slotEl.getBoundingClientRect();
    /* 恢复过渡再改尺寸，锦面才会「缩」进画框，而不是跳过去 */
    clothEl.style.transition = '';
    void clothEl.offsetWidth;
    clothEl.style.top    = r.top + 'px';
    clothEl.style.left   = r.left + 'px';
    clothEl.style.width  = r.width + 'px';
    clothEl.style.height = r.height + 'px';
    root.classList.add('framed');
    capEl.style.opacity = '0';

    /* 等锦面真正缩到位，再淡出、再把画框交给面板——顺序错了会看见两块锦叠在一起 */
    later(function(){
      clothEl.style.opacity = '0';
      capEl.style.opacity = '0';
      later(function(){
        root.classList.add('card');
        later(revealCard, 340);
      }, 440);
    }, 1000);
  }

  function revealCard(){
    if(closed) return;
    bodyEl.querySelectorAll('p').forEach(function(p, i){
      later(function(){ p.classList.add('on'); }, 180 * i);
    });
    later(function(){
      footEl.classList.add('on');
      btnsEl.classList.add('on');
    }, 180 * bodyEl.children.length + 260);
    later(function(){
      if(!playedSet[kCurrent]){ playedSet[kCurrent] = true; savePlayed(); }
    }, 120);
  }

  function doFlip(){
    if(closed || flipped) return;
    flipped = true;
    root.classList.add('flip');
  }

  function skip(){
    if(!playing || closed) return;
    skipped = true;
    /* 直接进结局卡：锦面立刻落到画框位置 */
    root.classList.add('weaving');
    clothEl.style.clipPath = 'inset(0 0 0 0)';
    root.querySelector('.ef-shuttle').style.opacity = '0';
    capEl.style.opacity = '0';
    frameIn();
  }

  function close(){
    if(!playing || closed) return;
    closed = true; playing = false;
    clearTimers(); stopFx();
    parts = [];
    if(cctx) cctx.clearRect(0,0,cv.width,cv.height);
    root.classList.remove('on');
    root.setAttribute('aria-hidden','true');
    document.body.style.overflow = '';
    if(!playedSet[kCurrent]){ playedSet[kCurrent] = true; savePlayed(); }
    var cb = onDone; onDone = null;
    setTimeout(function(){ if(cb) cb(kCurrent); }, 420);
  }

  /* ---------- 对外 ---------- */
  global.ENDING = {
    table: table,
    play: play,
    close: close,
    isPlaying: function(){ return playing; },
    played: function(k){ return !!playedSet[k]; },
    hiddenReady: hiddenReady,
    canPlay: canPlay,
    need: function(k){ return NEED[k]; },
    progress: function(){ return {got: patternGot(), total: patternTotal()}; },
    order: ORDER
  };
})(window);
