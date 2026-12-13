/* ===========================================================
   audio.js — 程序化纯音乐环境音（无外部音频文件，纯 Web Audio 合成）
   v10.8
     · 雨中：酉阳细雨的「沙沙」声——带通白噪声 + 细密颗粒，柔和不闷雷
     · 音乐：五声音阶（宫商角徵羽）的舒缓纯器乐，拨弦 + 笛音，缓慢循环、无人声
     · 故事讲完后 clearSky()：雨渐停，纯音乐转明亮舒缓并渐入
     · 修正：雨声起伏 LFO 原先直接挂在 rainGain.gain 上，clearSky 后仍以 ±0.01
       持续调制音量，导致「雨停了仍有沙沙声」；现在 LFO 深度会一并归零。
   对外：AUDIO.start() / AUDIO.setRain(on) / AUDIO.clearSky() / AUDIO.stop()
   浏览器要求音频须由用户手势触发：start() 在点击「进村」时调用。
   =========================================================== */
(function(global){
  'use strict';
  var AC = global.AudioContext || global.webkitAudioContext;
  var ctx=null, master=null, rainGain=null, rainSrc=null, rainFilter=null, rainHP=null;
  var rainLfo=null, rainLfoGain=null;
  var musicGain=null, started=false, cleared=false, noiseBuf=null;
  var schedTimer=null, nextNoteAt=0, noteIdx=0, fluteN=0;

  /* 五声音阶（D 宫），两个八度。暗色用于雨中，明亮色用于放晴后。 */
  var SCALE_DIM   = [146.83,164.81,196.00,220.00,246.94,293.66,329.63,392.00,440.00,493.88];
  var SCALE_BRIGHT= [174.61,196.00,233.08,261.63,293.66,349.23,392.00,466.16,523.25,587.33];
  /* 一段舒展的旋律（索引数组，慢速，留白多）。纯器乐，无人声。 */
  var PHRASE = [0,null,2,4,null,3,2,null,5,null,4,3,2,null,1,null,0,null,
                2,null,4,6,null,5,4,null,3,null,2,1,null,0,null,null,null];

  function makeNoise(){
    if(noiseBuf) return noiseBuf;
    var len = Math.floor(ctx.sampleRate*2);
    noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    var d = noiseBuf.getChannelData(0);
    for(var i=0;i<len;i++) d[i] = Math.random()*2-1;
    return noiseBuf;
  }

  /* 小雨：带通白噪声（去掉低频轰鸣和高频嘶声）→ 细密「沙沙」。
     双层起伏：一层慢阵雨、一层更慢的整体强弱，避免死板。 */
  function buildRain(){
    rainSrc = ctx.createBufferSource();
    rainSrc.buffer = makeNoise();
    rainSrc.loop = true;
    rainFilter = ctx.createBiquadFilter();
    rainFilter.type='bandpass';
    rainFilter.frequency.value=2600;   // 雨打瓦片的沙沙在中高频
    rainFilter.Q.value=0.55;
    rainHP = ctx.createBiquadFilter();
    rainHP.type='highpass';
    rainHP.frequency.value=750;        // 切掉闷响，只留细密颗粒
    rainGain = ctx.createGain();
    rainGain.gain.value=0.0001;
    rainSrc.connect(rainFilter); rainFilter.connect(rainHP);
    rainHP.connect(rainGain); rainGain.connect(master);
    rainSrc.start();
    /* 起伏深度单独保存：clearSky/setRain(false) 时既要压低 rainGain，
       也要把这个 LFO 深度降到 0，否则它会继续把增益推回可听范围。 */
    rainLfo = ctx.createOscillator(); rainLfoGain = ctx.createGain();
    rainLfo.frequency.value=0.11; rainLfoGain.gain.value=0.010;
    rainLfo.connect(rainLfoGain); rainLfoGain.connect(rainGain.gain); rainLfo.start();
  }

  /* 单音：三角波主音 + 轻八度泛音，ADSR 包络，柔和拨弦质感（纯器乐） */
  function pluck(freq, when, dur, vol){
    if(!ctx || !musicGain) return;
    var o=ctx.createOscillator(), o2=ctx.createOscillator(), g=ctx.createGain();
    o.type='triangle'; o.frequency.value=freq;
    o2.type='sine'; o2.frequency.value=freq*2.01;
    var g2=ctx.createGain(); g2.gain.value=0.16;
    o.connect(g); o2.connect(g2); g2.connect(g); g.connect(musicGain);
    var a=0.035, r=0.55;
    g.gain.setValueAtTime(0.0001, when);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002,vol), when+a);
    g.gain.exponentialRampToValueAtTime(0.0001, when+dur+r);
    o.start(when); o2.start(when);
    o.stop(when+dur+r+0.05); o2.stop(when+dur+r+0.05);
  }

  /* 笛音：正弦 + 极轻颤音，长音铺底，只在放晴后偶尔出现，纯器乐 */
  function breath(freq, when, dur, vol){
    if(!ctx || !musicGain) return;
    var o=ctx.createOscillator(), g=ctx.createGain();
    o.type='sine'; o.frequency.value=freq;
    var vib=ctx.createOscillator(), vg=ctx.createGain();
    vib.frequency.value=5.2; vg.gain.value=freq*0.008;
    vib.connect(vg); vg.connect(o.frequency);
    o.connect(g); g.connect(musicGain);
    g.gain.setValueAtTime(0.0001, when);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002,vol), when+0.35);
    g.gain.setValueAtTime(Math.max(0.0002,vol), when+dur*0.6);
    g.gain.exponentialRampToValueAtTime(0.0001, when+dur);
    o.start(when); vib.start(when);
    o.stop(when+dur+0.05); vib.stop(when+dur+0.05);
  }

  function schedule(){
    if(!ctx || !started) return;
    var scale = cleared ? SCALE_BRIGHT : SCALE_DIM;
    var beat = cleared ? 0.66 : 0.82;
    var now = ctx.currentTime;
    if(nextNoteAt < now) nextNoteAt = now + 0.1;
    while(nextNoteAt < now + 1.6){
      var idx = PHRASE[noteIdx % PHRASE.length];
      if(idx !== null){
        var f = scale[idx % scale.length];
        var vol = (cleared?0.058:0.042) * (0.75 + Math.random()*0.25);
        pluck(f, nextNoteAt, beat*0.9, vol);
      }
      noteIdx++;
      nextNoteAt += beat;
    }
    /* 放晴后每隔几拍铺一声长笛 */
    if(cleared && (noteIdx % 16 === 0)){
      var nf = SCALE_BRIGHT[2 + (fluteN++ % 5)];
      breath(nf, now+0.15, 2.6, 0.018);
    }
  }

  /* 雨声本体与起伏深度一起推；否则只压 rainGain 时 LFO 仍会把音量顶回来。 */
  function fadeRain(on){
    if(!ctx) return;
    var t = ctx.currentTime;
    try{
      if(rainGain){
        rainGain.gain.cancelScheduledValues(t);
        rainGain.gain.setTargetAtTime(on?0.075:0.0001, t, on?0.8:1.6);
      }
      if(rainLfoGain){
        rainLfoGain.gain.cancelScheduledValues(t);
        rainLfoGain.gain.setTargetAtTime(on?0.010:0.0001, t, on?0.5:1.1);
      }
    }catch(e){}
  }

  function start(){
    if(started){ if(ctx && ctx.state==='suspended') ctx.resume(); return; }
    if(!AC) return;
    try{
      ctx = new AC();
      if(ctx.state==='suspended') ctx.resume();
      master = ctx.createGain(); master.gain.value=0.5; master.connect(ctx.destination);
      musicGain = ctx.createGain(); musicGain.gain.value=0.0001; musicGain.connect(master);
      /* 若玩家在音频启动前已讲完故事，start() 不再补下一场雨，直接明亮纯音乐。 */
      if(cleared){
        musicGain.gain.exponentialRampToValueAtTime(0.85, ctx.currentTime+2.4);
      }else{
        /* 雨中：音乐压得很低（几乎只听到雨），放晴后 clearSky 才渐入 */
        musicGain.gain.exponentialRampToValueAtTime(0.22, ctx.currentTime+3);
        buildRain();
        rainGain.gain.exponentialRampToValueAtTime(0.075, ctx.currentTime+2.5);
      }
      started=true; nextNoteAt=ctx.currentTime+0.2; noteIdx=0; fluteN=0;
      schedule();
      schedTimer=setInterval(schedule, 600);
    }catch(e){ /* 音频不可用则静默降级，绝不影响游戏 */ }
  }

  function setRain(on){
    if(!started || !ctx) return;
    if(cleared && on) return;          // 放晴后不再倒回雨天
    fadeRain(!!on);
  }

  /* 故事讲完：小雨渐停，纯音乐转明亮舒缓并渐入（无外部音源、无人声） */
  function clearSky(){
    if(!started || !ctx){ cleared=true; return; }
    cleared=true;
    fadeRain(false);
    try{
      if(rainSrc) rainSrc.stop(ctx.currentTime+6);
      if(rainLfo) rainLfo.stop(ctx.currentTime+6);
      if(musicGain){
        musicGain.gain.cancelScheduledValues(ctx.currentTime);
        musicGain.gain.setTargetAtTime(0.85, ctx.currentTime, 2.2);
      }
    }catch(e){}
  }

  function stop(){
    if(schedTimer){ clearInterval(schedTimer); schedTimer=null; }
    if(ctx){ try{ ctx.close(); }catch(e){} }
    ctx=null; started=false;
    rainGain=rainSrc=rainFilter=rainHP=rainLfo=rainLfoGain=musicGain=null;
  }

  global.AUDIO = {
    start:start, setRain:setRain, clearSky:clearSky, stop:stop,
    get started(){ return started; }, get cleared(){ return cleared; },
    get status(){
      return {started:started, cleared:cleared, context:ctx?ctx.state:'none',
              rain:rainGain?rainGain.gain.value:0, rainLfo:rainLfoGain?rainLfoGain.gain.value:0,
              music:musicGain?musicGain.gain.value:0};
    }
  };
})(window);
