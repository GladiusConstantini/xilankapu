/* ===========================================================
   audio.js — 程序化环境音（无外部音频文件，纯 Web Audio 合成）
   v10.5
     · 背景音乐：五声音阶（宫商角徵羽）的舒缓拨弦/笛音，缓慢循环
     · 环境声：酉阳细雨（滤波白噪声 + 缓慢起伏）
     · 故事讲完后 clearSky()：雨渐停、天放晴，音乐转明亮
   对外：AUDIO.start() / AUDIO.setRain(on) / AUDIO.clearSky() / AUDIO.stop()
   浏览器要求音频须由用户手势触发：start() 在点击「进村」时调用。
   =========================================================== */
(function(global){
  'use strict';
  var AC = global.AudioContext || global.webkitAudioContext;
  var ctx=null, master=null, rainGain=null, rainSrc=null, rainFilter=null;
  var musicGain=null, started=false, cleared=false, noiseBuf=null;
  var schedTimer=null, nextNoteAt=0, noteIdx=0;

  /* 五声音阶（D 宫），两个八度，频率 Hz —— 明亮与含蓄两套音色 */
  var SCALE_DIM  = [146.83,164.81,196.00,220.00,246.94,293.66,329.63,392.00,440.00,493.88];
  var SCALE_BRIGHT=[174.61,196.00,233.08,261.63,293.66,349.23,392.00,466.16,523.25,587.33];
  /* 一段舒展的旋律（索引数组，慢速，留白多）。故事中偏暗，放晴后升调。 */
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

  function buildRain(){
    rainSrc = ctx.createBufferSource();
    rainSrc.buffer = makeNoise();
    rainSrc.loop = true;
    rainFilter = ctx.createBiquadFilter();
    rainFilter.type='lowpass';
    rainFilter.frequency.value=900;      // 雨声偏闷、柔
    rainFilter.Q.value=0.3;
    rainGain = ctx.createGain();
    rainGain.gain.value=0.0001;
    rainSrc.connect(rainFilter); rainFilter.connect(rainGain); rainGain.connect(master);
    rainSrc.start();
    /* 缓慢起伏：模拟雨一阵一阵 */
    var lfo = ctx.createOscillator(), lfoG = ctx.createGain();
    lfo.frequency.value=0.07; lfoG.gain.value=0.018;
    lfo.connect(lfoG); lfoG.connect(rainGain.gain); lfo.start();
  }

  /* 单音：柔和的三角波 + 轻微泛音，带 ADSR 包络 */
  function pluck(freq, when, dur, vol){
    if(!ctx || !musicGain) return;
    var o=ctx.createOscillator(), o2=ctx.createOscillator(), g=ctx.createGain();
    o.type='triangle'; o.frequency.value=freq;
    o2.type='sine'; o2.frequency.value=freq*2.01;
    var g2=ctx.createGain(); g2.gain.value=0.18;
    o.connect(g); o2.connect(g2); g2.connect(g); g.connect(musicGain);
    var a=0.03, r=0.5;
    g.gain.setValueAtTime(0.0001, when);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002,vol), when+a);
    g.gain.exponentialRampToValueAtTime(0.0001, when+dur+r);
    o.start(when); o2.start(when);
    o.stop(when+dur+r+0.05); o2.stop(when+dur+r+0.05);
  }

  function schedule(){
    if(!ctx || !started) return;
    var scale = cleared ? SCALE_BRIGHT : SCALE_DIM;
    var beat = cleared ? 0.62 : 0.78;    // 放晴后节奏略快、明亮
    var now = ctx.currentTime;
    if(nextNoteAt < now) nextNoteAt = now + 0.1;
    /* 前瞻 1.5 秒排音符 */
    while(nextNoteAt < now + 1.5){
      var idx = PHRASE[noteIdx % PHRASE.length];
      if(idx !== null){
        var f = scale[idx % scale.length];
        var vol = (cleared?0.055:0.045) * (0.75 + Math.random()*0.25);
        pluck(f, nextNoteAt, beat*0.9, vol);
      }
      noteIdx++;
      nextNoteAt += beat;
    }
  }

  function start(){
    if(started){ if(ctx && ctx.state==='suspended') ctx.resume(); return; }
    if(!AC) return;
    try{
      ctx = new AC();
      if(ctx.state==='suspended') ctx.resume();
      master = ctx.createGain(); master.gain.value=0.5; master.connect(ctx.destination);
      musicGain = ctx.createGain(); musicGain.gain.value=0.0001; musicGain.connect(master);
      musicGain.gain.exponentialRampToValueAtTime(0.9, ctx.currentTime+3);
      buildRain();
      rainGain.gain.exponentialRampToValueAtTime(0.05, ctx.currentTime+2.5);
      started=true; nextNoteAt=ctx.currentTime+0.2; noteIdx=0;
      schedule();
      schedTimer=setInterval(schedule, 600);
    }catch(e){ /* 音频不可用则静默降级，绝不影响游戏 */ }
  }

  function setRain(on){
    if(!started || !rainGain || !ctx) return;
    try{
      rainGain.gain.cancelScheduledValues(ctx.currentTime);
      rainGain.gain.setTargetAtTime(on?0.05:0.0001, ctx.currentTime, 0.8);
    }catch(e){}
  }

  /* 故事讲完：雨渐停，天空放晴，音乐转明亮 */
  function clearSky(){
    if(!started || !ctx){ cleared=true; return; }
    cleared=true;
    try{
      if(rainFilter) rainFilter.frequency.setTargetAtTime(1600, ctx.currentTime, 1.2);
      if(rainGain){ rainGain.gain.cancelScheduledValues(ctx.currentTime); rainGain.gain.setTargetAtTime(0.0001, ctx.currentTime, 1.6); }
      if(musicGain) musicGain.gain.setTargetAtTime(1.05, ctx.currentTime, 2.0);
    }catch(e){}
  }

  function stop(){
    if(schedTimer){ clearInterval(schedTimer); schedTimer=null; }
    if(ctx){ try{ ctx.close(); }catch(e){} }
    ctx=null; started=false;
  }

  global.AUDIO = {
    start:start, setRain:setRain, clearSky:clearSky, stop:stop,
    get started(){ return started; }, get cleared(){ return cleared; }
  };
})(window);
