/* ===========================================================
   myth.js — 神话演绎层（v7.0 · RPG Maker 式对话演出）
   形式参照 RPG Maker / 视觉小说的对话演出：
     · 立绘站在舞台左侧，说话人亮、旁人暗，换人时做交叠淡入淡出
     · 底部对话框：左上角名牌（名字签）压住框线，框内逐字打字机
     · 右下角 ▼ 提示继续；支持空格 / 回车 / → / 点击 推进
     · 章节标题与地点标在顶部，右下角一排进度小格
     · 选项窗独立成框（↑↓ 移动 · Enter 确认 · 数字键直选），供结局抉择复用
   八节线性叙事文本沿用第一幕原文，只改演出形式，不改口吻。

   对外：MYTH.play(onDone) / isPlaying() / skip()
         MYTH.choose(cfg, onCancel)   —— 带锁选项的抉择窗（结局解锁用）
   =========================================================== */
(function(global){
  'use strict';

  var P = 'assets/portraits/';
  var CAST = {
    xilai:      {img:P+'xilai.png',       name:'西兰',       big:true},
    laozhiniang:{img:P+'laozhiniang.png', name:'老织娘',     big:true},
    saosao:     {img:P+'saosao.png',      name:'嫂嫂',       big:true},
    ade:        {img:P+'ade.png',         name:'阿爹',       big:true},
    kapuge:     {img:P+'kapuge.png',      name:'卡普哥',     big:true},
    guide:      {img:P+'xiaozhou.png',    name:'讲解员 小周',big:false}
  };
  var NAME2KEY = {
    '西兰':'xilai', '老织娘':'laozhiniang', '嫂嫂':'saosao', '阿爹':'ade',
    '卡普哥':'kapuge', '小周':'guide', '讲解员':'guide'
  };

  /* 九幕（序 + 八节）。title=章节名，place=地点脚注，face=本节主立绘，
     motif=舞台意象，air=时辰/声/气味的空气条，tone=当幕光色，
     lines=原文 + 场景行：'#' 开头的是「景象」，用独立排版并点亮舞台意象。
     原有台词与旁白一字未改，新增文字只补原文之间的空白：光、声、气味、器物、动作。 */
  var SCENES = [
    { title:'序 · 展签', place:'西兰卡普展馆 · 玻璃柜前', face:'guide',
      motif:'case', air:'展灯微温 · 玻璃上有你的影子', tone:'#c2a53e', lines:[
      '#玻璃柜里只亮着一盏窄灯。锦面斜铺在绒布上，经纬的纹路被光挑出来，像水面上一层细浪。',
      '小周：「站近一点看。别用手碰玻璃，会留印子。」',
      '展柜里这块锦，土家话叫西兰卡普——「西兰」是花，「卡普」是铺盖，合起来就是「花铺盖」。',
      '#四十八勾起头，两道档头收边。中间的花一朵压着一朵，数不清。',
      '可你多半听过另一个说法：从前有个姑娘叫西兰，她织的花最好看，后来死在自家的柴刀下。',
      '小周：「展签上只写了这四个字，没写西兰是谁。名字留在话里，话留在寨子里。」',
      '我们今天先讲后一个说法。讲完，你再看看这块布，看它还像不像一个人的名字。'
    ]},
    { title:'一 · 学织', place:'堂屋 · 火塘边', face:'laozhiniang',
      motif:'hearth', air:'松柴味 · 踏板一声一声', tone:'#c98a4b', lines:[
      '#堂屋没窗，光从门槛进来一条。火塘里的松柴烧到半截，灰堆边搁着一双没纳完的鞋底。',
      '堂屋火塘边。西兰蹲在织机旁，老织娘坐在自家织机前，手指头一上一下，没抬头。',
      '#织机靠东墙。腰后一根皮带绷着，脚一踩踏板，经线就分开一道缝，梭子从缝里过去。',
      '西兰：「婆婆，您织了一辈子，手腕不酸吗？」',
      '#梭子过去，她拿筘一压，「咔」。整幅布就紧一分。这声音在堂屋里一天响到晚。',
      '老织娘：「酸。天亮织到天黑，哪有不酸的。可手一停，心里空。」',
      '西兰：「那您教教我嘛。」',
      '#西兰往前挪了半步，蹲到织机侧面，眼睛跟着梭子来回。火光在她脸上晃。',
      '老织娘：「我教什么。你眼睛生来是看什么的？看经线、看纬线、看它们怎么咬在一起。看久了就会。」',
      '西兰：「那要是织错了呢？」',
      '#老织娘没停手，只把筘往回一推，抽出那根错线，绕在指头上，一圈一圈。',
      '老织娘：「拆了重织。织锦哪有不错的一梭。」',
      '没有师徒，只有一个老人日复一日过她的日子，和一个姑娘在旁边看。'
    ]},
    { title:'二 · 白果花', place:'后园 · 白果树下', face:'xilai',
      motif:'tree', air:'露水 · 虫声 · 寅时之前', tone:'#93a9bd', lines:[
      '#后园那棵白果树，比堂屋还高。树皮裂成一条条，树根把地面顶起一小块。',
      '西兰：「婆婆，院子里那棵白果，夜里开花吗？」',
      '#老织娘这回抬了头，往门外看了一眼，手上仍没停。',
      '老织娘：「老辈人说，寅时开，开一炷香就没了。谁真看过？没人看过。」',
      '西兰：「我想看。」',
      '#门外天已经黑透。院墙根有虫叫，露水下来，石板边洇出一圈凉。',
      '老织娘：「想看就去。夜里的露水凉，穿件厚的。」',
      '#她从灶边摸了件旧褂子夹在腋下，把小凳倒提着，往后园走。',
      '她搬了张小凳，坐在白果树下。第一晚，寅时过去了，没有花。第二晚，她爬上树，寅时过去了，还是没有花。',
      '#第三晚她没带凳子，也没点灯。寅时前后，风从树顶过去，叶子翻了一层白背，仍旧不是花。'
    ]},
    { title:'三 · 夜窥', place:'堂屋 · 灯灭之后', face:'saosao',
      motif:'window', air:'灯灭之后 · 门闩轻响', tone:'#7b8694', lines:[
      '嫂嫂在屋里看见了：西兰屋里的灯灭了，一个人影往后园去，爬上了树。她没出声，把门闩插回去，回到火塘边坐下。',
      '#火塘剩一层暗红的灰。屋里没点灯，窗纸外头倒比屋里亮一点。',
      '嫂嫂：「她夜夜往外跑。我问她去哪，她说看花。三更半夜看什么花？」',
      '#说话时她手里在纳鞋底，针在头发上蹭一下，又扎下去。',
      '卡普哥：「我听见了。院子里有动静，我趴在窗口看了一眼——她一个人坐在树底下。我想喊，又觉得那是她家的事。都听见了，没出去。」',
      '#窗口那道缝正对着后园的树。趴着能看见树顶，看不见树底下的人。',
      '#那三晚，寨子里没有一个人出门。狗叫过两声，也停了。',
      '#后来问到西兰，她只说了一句：夜里静，树底下能听见叶子落。',
      '西兰：「我什么都没想。就是想看一眼花长什么样，回来把它织进锦里。」'
    ]},
    { title:'四 · 进谗', place:'院子 · 门口那双鞋', face:'ade',
      motif:'shoes', air:'三更 · 鞋尖朝着后园', tone:'#8c7c66', lines:[
      '#白天院子照常：晒布架上搭着染好的蓝布，滴水在石板上洇出一小片。',
      '嫂嫂：「爹，我不是要害她。我是为她好。一个姑娘家，夜夜不归，传出去是什么话？」',
      '#阿爹蹲在门槛上卷烟，烟丝搓了三回，没点。',
      '阿爹：「我信了你婶子的话。那几晚我睡不着，拿着柴刀在院里转。我也是为她好——伤风败俗的事，得查清楚。」',
      '阿爹先是听见院子里的脚步，然后是门闩轻轻响了一声。他摸黑到门口，看见一双鞋摆得整整齐齐，鞋尖朝着后园的方向。',
      '#灯没点。他顺着墙根走，脚底踩到一片落叶，自己先停了一下。',
      '#门口那双鞋，鞋帮上还沾着白天的灰。两只并齐，鞋尖都朝着后园。',
      '那是西兰的鞋。她怕回来晚了吵醒家里，脱在门口，赤脚走的。',
      '#他站在门口听了很久。园子里没有声音，只有树。'
    ]},
    { title:'五 · 花开', place:'后园 · 寅时', face:'xilai',
      motif:'bloom', air:'寅时 · 一炷香 · 花没有香气', tone:'#e2d7bd', lines:[
      '#寅时前后，露水最重。树底下的石板凉得透手，她把褂子裹紧，抬头等。',
      '那一夜，白果花开了。先是树枝上起了一层白，像落了霜；然后一簇一簇，从叶腋里冒出来，细碎、发亮，在月光底下几乎要透明。',
      '#花没有香气。只是白，一层一层往枝上铺，月光落上去，反倒看不出哪是花哪是光。',
      '开了就落，落了又开，前后不过一炷香。她在树上待了三夜，就为了这一炷香。',
      '#她坐在树杈上，两只手扶着枝，不敢动。围裙铺在膝盖上，摊平了。',
      '西兰：「原来是这样。一片叶子，中间裂一道口。我记住了。」',
      '#叶腋里那几朵，边上微微卷。她数了三遍：一片叶子，中间裂一道口。',
      '她伸手够了一枝，摘下几朵，放进围裙里包好，想：回去就织，趁记得清楚。',
      '#就在她低头包花的时候，树底下的草地被踩了一下，声音很轻。',
      '她还不知道，树下有人。'
    ]},
    { title:'六 · 柴刀', place:'后园 · 树下', face:'ade',
      motif:'knife', air:'纸灯 · 松脂味 · 露水', tone:'#9b4b3a', lines:[
      '#灯从院门那边过来，一晃一晃。灯罩是纸的，光只照到脚边一圈。',
      '阿爹提着灯走过来，柴刀攥在手里。他抬头看见女儿，看见她怀里鼓鼓的围裙，看见她脸上那点高兴。',
      '#柴刀是白天劈柴用的，刃口还沾着松脂。他顺手拎出来，没想别的。',
      '他喊了一声。西兰低头，看见是他，愣了一下——她想说：「阿爸，你看，花开了。」',
      '#西兰在树上回过头。围裙里的花被枝一碰，落了两朵下去，正落在灯影边上。',
      '可阿爹在火塘边坐了三晚，想的是另一件事。他以为自己看见了最坏的事。他以为自己在护着这个家。',
      '#他把灯举高，想看清树上。灯往上，影子就往下，满地都是晃的枝影。',
      '柴刀落下去的时候，树身晃了一下。',
      '西兰从树上掉下来。围裙散开，白果花撒了一地，被血染红了。',
      '#灯摔在地上，纸罩烧了一角，很快被露水洇灭。',
      '她只来得及说一句：「阿爸，我是看花……」'
    ]},
    { title:'七 · 天亮', place:'后园 · 天亮', face:'guide',
      motif:'dawn', air:'天亮 · 湿土味 · 灯笼一盏一盏', tone:'#b9a58a', lines:[
      '叫声惊醒了寨子。姑娘们提着灯跑来，看见树下的血，看见地上那一小片红白相间的花。',
      '#灯笼从寨口一盏一盏过来，光在石板上一跳一跳。有人还披着没系好的褂子。',
      '有人捡起一朵，认出来了：白果花。她们这才明白，西兰夜夜跑出来，是来看花。不是为别的。',
      '#那朵花沾了血，白的地方成了淡红。她拿袖子擦了一下，越擦越花。',
      '阿爹跪在旁边，柴刀还扔在地上。他伸手去合女儿的眼睛，手抖得合不上。',
      '#柴刀躺在草里，刃口朝上，露水在上头结了一层。没人去动它。',
      '天亮了。白果树上的花已经谢干净，像什么都没开过。',
      '#树上干干净净，连落花都没剩。风一过，只有叶子响。',
      '阿爹把西兰织的锦盖在她身上。那是她织了半年的一块，百花都有，就差最后一朵。',
      '#那半年的锦，几百朵花，边上留着一小块空地。经纬还在，就等最后一梭。'
    ]},
    { title:'八 · 阳雀', place:'村寨 · 每年清明之后', face:'guide',
      motif:'bird', air:'清明之后 · 鸟叫 · 该下地了', tone:'#9db58d', lines:[
      '第三天，天刚亮，一只鸟飞到白果树上，冲着屋子叫。叫声又尖又急，像在喊什么。',
      '#鸟不大，灰褐，站在白果树最高的那根枝上。叫一声，尾巴往下一压。',
      '寨里人听不懂鸟话，可阿爹听懂了——「阿爸苦，阿爸苦，是我错杀。」',
      '#阿爹坐在门槛上，头没抬。那声音一遍一遍，像有人在屋里喊他。',
      '那只鸟在堂前屋后飞了三天，不肯走。后来阿爹把那块锦铺在树下，鸟才慢慢飞远了。',
      '#锦铺在树下，最后一小格空着。风把边角掀起来，又放下。',
      '西兰：「我不怨。我只是没来得及把那朵花织完。」',
      '#这句话没人听见，是后来姑娘们织锦时，你一句我一句说出来的。',
      '每年清明过后，这只鸟都会回来。它一叫，土家人就知道该下地了。大家叫它阳雀。',
      '姑娘们把百花都织进锦里，最后那一朵——白果花——谁也没织。为了记住她，她们把花铺盖叫作「西兰卡普」。',
      '#往后每块花铺盖，档头两道，中间百花，留白的地方不补。看得懂的人一看，就知道少哪一朵。',
      '白果树还在。每年寅时，花还是会开。看不看得到，就看有没有人肯在树底下坐三夜。'
    ]}
  ];

  /* ---------- 行解析：把「名字：「台词」」拆成 说话人 + 台词 ---------- */
  function parse(line){
    if(line.charAt(0)==='#') return {who:'', text:line.slice(1), scene:true};
    var m = line.match(/^([^：:「」。，\s]{1,8})：「([\s\S]*?)」?\s*$/);
    if(m) return {who:m[1], text:m[2]};
    if(line.charAt(0)==='「'){
      return {who:'', text:line.replace(/^「/,'').replace(/」\s*$/,'')};
    }
    return {who:'', text:line};
  }

  var root=null, charLayer=null, boxEl=null, nameEl=null, nameBoxEl=null, avatarEl=null,
      textEl=null, advEl=null, hintEl=null, chapEl=null, titleEl2=null, placeEl=null,
      dotsEl=null, barEl=null, sceneEl=null, airEl=null, choiceWrap=null, onDone=null,
      scene=0, line=0, playing=false, auto=false, timer=null, typeTimer=null,
      typing=false, fullText='', shown=0, curKey=null, sceneChars={}, choiceEl=null, choiceCb=null,
      choiceIdx=0, choiceItems=null;

  /* 舞台意象：九幕各一幅极简线描，纯内联 SVG，不依赖任何外部资源。
     由 root[data-motif] 决定显哪一幅；场景行时整幅提亮上浮。 */
  var MOTIFS = ''
    + '<svg class="motif" data-m="case" viewBox="0 0 200 200">'
    +   '<rect x="24" y="52" width="152" height="96" rx="2" class="soft"/>'
    +   '<path d="M24 52h152M24 148h152M52 148v14M148 148v14"/>'
    +   '<path d="M100 74 130 100 100 126 70 100Z"/><path d="M100 86 118 100 100 114 82 100Z" class="soft"/>'
    +   '<path d="M46 74 60 88 46 102 32 88ZM154 74 168 88 154 102 140 88Z" class="soft"/>'
    + '</svg>'
    + '<svg class="motif" data-m="hearth" viewBox="0 0 200 200">'
    +   '<rect x="52" y="120" width="96" height="8" rx="3"/>'
    +   '<path d="M72 120c-6-12 4-18 0-30 14 8 18 18 12 30M100 120c-8-14 6-22 2-36 16 10 22 24 14 36M128 120c-5-10 3-16 0-26 11 7 15 16 10 26"/>'
    +   '<path d="M36 60h128M44 60v58M156 60v58M44 88h112" class="soft"/>'
    +   '<path d="M60 60v58M76 60v58M92 60v58M108 60v58M124 60v58M140 60v58" class="soft"/>'
    + '</svg>'
    + '<svg class="motif" data-m="tree" viewBox="0 0 200 200">'
    +   '<circle cx="150" cy="46" r="16" class="soft"/>'
    +   '<path d="M100 172V86M100 118 68 92M100 104l38-30M100 140 62 122M100 128l46-16"/>'
    +   '<path d="M44 92c8-34 34-52 60-52s48 22 52 52c-22-14-40-6-56 6-16-14-34-20-56-6Z" class="soft"/>'
    +   '<path d="M64 172h72" class="soft"/>'
    + '</svg>'
    + '<svg class="motif" data-m="window" viewBox="0 0 200 200">'
    +   '<rect x="46" y="40" width="108" height="120" rx="2"/>'
    +   '<path d="M100 40v120M46 100h108M46 70h108M46 130h108M73 40v120M127 40v120" class="soft"/>'
    +   '<path d="M154 106h22M158 100v12"/><circle cx="100" cy="100" r="4" class="soft"/>'
    + '</svg>'
    + '<svg class="motif" data-m="shoes" viewBox="0 0 200 200">'
    +   '<path d="M38 118h56c12 0 18 8 18 16v6H38c-8 0-10-8-4-12 4-3 6-6 4-10Z"/>'
    +   '<path d="M38 140h74M56 118V98c0-8 8-12 14-8l10 28" class="soft"/>'
    +   '<path d="M100 150h56c12 0 18 8 18 16v6h-74c-8 0-10-8-4-12 4-3 6-6 4-10Z"/>'
    +   '<path d="M100 172h74M118 150v-20c0-8 8-12 14-8l10 28" class="soft"/>'
    + '</svg>'
    + '<svg class="motif" data-m="bloom" viewBox="0 0 200 200">'
    +   '<path d="M100 168V96"/>'
    +   '<path d="M100 118c-30-6-46-30-44-56 26-2 44 14 44 40 0-26 18-42 44-40 2 26-14 50-44 56Z" class="soft"/>'
    +   '<path d="M100 118V78" class="soft"/>'
    +   '<circle cx="60" cy="140" r="4"/><circle cx="140" cy="140" r="4"/>'
    +   '<circle cx="76" cy="160" r="3" class="soft"/><circle cx="128" cy="160" r="3" class="soft"/>'
    + '</svg>'
    + '<svg class="motif" data-m="knife" viewBox="0 0 200 200">'
    +   '<path d="M44 60h74l18 18-58 58-34-34Z" class="soft"/><path d="M44 102l34 34M118 60l18 18"/>'
    +   '<path d="M78 136l-30 30"/><path d="M148 44l16 16-8 8-16-16Z"/>'
    +   '<path d="M156 68v22" class="soft"/><circle cx="156" cy="52" r="3"/>'
    + '</svg>'
    + '<svg class="motif" data-m="dawn" viewBox="0 0 200 200">'
    +   '<path d="M20 140h160M100 140V76"/>'
    +   '<path d="M60 140c8-22 22-38 40-38s32 16 40 38" class="soft"/>'
    +   '<path d="M40 56l10 10M160 56l-10 10M100 40v12" class="soft"/>'
    +   '<circle cx="100" cy="58" r="14" class="soft"/>'
    + '</svg>'
    + '<svg class="motif" data-m="bird" viewBox="0 0 200 200">'
    +   '<path d="M40 140h140" class="soft"/><path d="M62 140c0-24 14-40 34-46"/>'
    +   '<path d="M96 94c14-10 30-12 44-4-8 10-16 16-28 18"/>'
    +   '<path d="M140 90c8-6 18-6 24 2l-20 6"/>'
    +   '<path d="M96 94c-8 6-12 16-10 26 10-4 18-12 22-20" class="soft"/>'
    +   '<circle cx="132" cy="94" r="2.5"/><path d="M96 112l-8 28M110 112l6 24" class="soft"/>'
    + '</svg>';

  /* ---------- 样式 ---------- */
  function css(){
    if(document.getElementById('mythCss')) return;
    var s=document.createElement('style'); s.id='mythCss';
    s.textContent=''
    + '#myth{position:fixed;inset:0;z-index:9000;overflow:hidden;'
    + 'background:radial-gradient(ellipse at 42% 40%,#1d1b18 0%,#0d0c0b 60%,#040404 100%);'
    + 'font-family:"Songti SC","Source Han Serif SC","Noto Serif SC","SimSun",serif;color:#ece7db;'
    + 'opacity:0;visibility:hidden;transition:opacity .75s ease}'
    + '#myth.on{opacity:1;visibility:visible}'
    + '#myth .mtex{position:absolute;inset:0;pointer-events:none;opacity:.045;'
    + 'background-image:repeating-linear-gradient(45deg,#c2a53e 0 1px,transparent 1px 10px),'
    + 'repeating-linear-gradient(-45deg,#c2a53e 0 1px,transparent 1px 10px)}'
    + '#myth .mvig{position:absolute;inset:0;pointer-events:none;'
    + 'background:radial-gradient(ellipse at 40% 46%,transparent 34%,rgba(0,0,0,.55) 82%,rgba(0,0,0,.86) 100%)}'
    /* 舞台空气：一束随章节变色的柔光，把右半边空白压出层次 */
    + '#myth{--mtone:#c2a53e}'
    + '#myth .mhalo{position:absolute;right:2vw;top:8vh;width:min(560px,50vw);height:70vh;z-index:0;'
    + 'background:radial-gradient(ellipse at 58% 44%,var(--mtone) 0%,transparent 68%);'
    + 'opacity:.085;transition:background 1.1s ease,opacity 1.1s ease;pointer-events:none}'
    + '#myth .mscene{position:absolute;right:clamp(20px,7vw,110px);top:clamp(80px,16vh,150px);z-index:1;'
    + 'width:min(330px,30vw);height:min(330px,30vw);color:var(--mtone);opacity:.28;'
    + 'transition:opacity .9s ease,color 1.1s ease,transform 1.1s ease;pointer-events:none;'
    + 'filter:drop-shadow(0 0 22px rgba(0,0,0,.5))}'
    + '#myth .mscene.on{opacity:.5}'
    + '#myth.scenerow .mscene{opacity:.9;transform:translateY(-6px)}'
    + '#myth .motif{position:absolute;inset:0;width:100%;height:100%;opacity:0;'
    + 'transition:opacity .8s ease;stroke:currentColor;fill:none;'
    + 'stroke-width:1.15;stroke-linecap:round;stroke-linejoin:round}'
    + '#myth .motif .soft{opacity:.45}'
    + '#myth[data-motif="case"] .motif[data-m="case"],'
    + '#myth[data-motif="hearth"] .motif[data-m="hearth"],'
    + '#myth[data-motif="tree"] .motif[data-m="tree"],'
    + '#myth[data-motif="window"] .motif[data-m="window"],'
    + '#myth[data-motif="shoes"] .motif[data-m="shoes"],'
    + '#myth[data-motif="bloom"] .motif[data-m="bloom"],'
    + '#myth[data-motif="knife"] .motif[data-m="knife"],'
    + '#myth[data-motif="dawn"] .motif[data-m="dawn"],'
    + '#myth[data-motif="bird"] .motif[data-m="bird"]{opacity:1}'
    /* 顶部空气条：时辰 / 声音 / 气味 */
    + '#myth .mair{margin-top:7px;font-size:10px;letter-spacing:.24em;color:var(--mtone);opacity:.75;'
    + 'display:flex;align-items:center;gap:9px;transition:color 1.1s ease}'
    + '#myth .mair::before{content:"";width:14px;height:1px;background:currentColor}'
    /* 场景行：独立排版，与普通旁白、台词区分 */
    + '#myth .mtext.scene{color:#cfc9bb;font-size:clamp(13.5px,1.48vw,15.5px);line-height:2.15;'
    + 'letter-spacing:.13em;padding-left:16px;border-left:1px solid var(--mtone)}'
    + '#myth.scenerow .mhalo{opacity:.14}'
    /* 立绘舞台 */
    + '#myth .mchars{position:absolute;inset:0;z-index:1}'
    + '#myth .mchar{position:absolute;bottom:0;left:1vw;height:68vh;max-height:780px;'
    + 'opacity:0;transform:translateY(14px) scale(.99);transform-origin:bottom center;'
    + 'transition:opacity .55s ease,transform .7s cubic-bezier(.2,.7,.2,1),filter .55s ease;'
    + 'filter:brightness(.55) saturate(.8) blur(.6px) drop-shadow(0 18px 34px rgba(0,0,0,.55));'
    + '-webkit-mask-image:radial-gradient(ellipse 76% 88% at 48% 54%,#000 52%,rgba(0,0,0,.86) 72%,transparent 91%);'
    + 'mask-image:radial-gradient(ellipse 76% 88% at 48% 54%,#000 52%,rgba(0,0,0,.86) 72%,transparent 91%);'
    + 'pointer-events:none;object-fit:contain;object-position:bottom center}'
    + '#myth .mchar.on{opacity:1;transform:none}'
    + '#myth .mchar.speak{filter:brightness(1) saturate(.96) blur(0);z-index:3}'
    + '#myth .mchar.on:not(.speak){opacity:.62}'
    + '#myth .mchar.speak{transform:translateY(-2px) scale(1.012)}'
    /* 顶部章节 */
    + '#myth .mtop{position:absolute;top:clamp(16px,3.4vh,40px);left:clamp(18px,4vw,54px);z-index:6}'
    + '#myth .mk{font-size:9.5px;letter-spacing:.56em;color:#c2a53e;opacity:.72}'
    + '#myth .mchap{margin-top:11px;font-size:clamp(17px,2.1vw,23px);letter-spacing:.26em;color:#f1ece0;font-weight:400}'
    + '#myth .mplace{margin-top:9px;font-size:10.5px;letter-spacing:.2em;color:#8f8a7e}'
    /* 对话框 */
    + '#myth .mbox{position:absolute;right:clamp(14px,4vw,60px);bottom:clamp(16px,4vh,44px);z-index:7;'
    + 'width:min(720px,64vw);min-height:clamp(132px,17.5vh,172px);box-sizing:border-box;'
    + 'background:linear-gradient(180deg,rgba(15,14,12,.965),rgba(8,8,7,.985));'
    + 'border:1px solid rgba(194,151,62,.46);border-radius:2px;'
    + 'box-shadow:0 22px 60px rgba(0,0,0,.72),inset 0 0 0 4px rgba(0,0,0,.5),inset 0 0 40px rgba(194,151,62,.045);'
    + 'padding:26px 26px 18px;opacity:0;transform:translateY(12px);'
    + 'transition:opacity .5s ease,transform .5s cubic-bezier(.2,.7,.2,1)}'
    + '#myth .mbox.on{opacity:1;transform:none}'
    + '#myth .mbox::before,#myth .mbox::after{content:"";position:absolute;width:10px;height:10px;'
    + 'border:1px solid rgba(226,199,124,.55)}'
    + '#myth .mbox::before{left:5px;top:5px;border-right:0;border-bottom:0}'
    + '#myth .mbox::after{right:5px;bottom:5px;border-left:0;border-top:0}'
    /* 名牌：压在框线上，左对齐 */
    + '#myth .mname{position:absolute;left:20px;top:-15px;display:flex;align-items:center;gap:9px;'
    + 'background:linear-gradient(180deg,#1a1710,#0d0c0a);border:1px solid rgba(194,151,62,.6);'
    + 'padding:5px 15px 5px 11px;font-size:12.5px;letter-spacing:.2em;color:#e7d59f;'
    + 'box-shadow:0 6px 18px rgba(0,0,0,.6);opacity:0;transform:translateY(6px);transition:opacity .4s,transform .4s}'
    + '#myth .mname.on{opacity:1;transform:none}'
    + '#myth .mname .fav{width:22px;height:22px;border-radius:50%;object-fit:cover;'
    + 'border:1px solid rgba(226,199,124,.5);display:none}'
    + '#myth .mname.ava .fav{display:block}'
    /* 台词 */
    + '#myth .mtext{font-size:clamp(14.5px,1.62vw,17px);line-height:2.05;letter-spacing:.055em;color:#e7e1d4;'
    + 'white-space:pre-wrap;word-break:break-word;min-height:calc(2.05em * 2)}'
    + '#myth .mtext.nar{color:#c9c3b6;letter-spacing:.09em;padding-left:2px}'
    + '#myth .mtext .cur{opacity:.45}'
    + '#myth .madv{position:absolute;right:16px;bottom:10px;font-size:12px;color:#d8bd7c;opacity:0;'
    + 'transition:opacity .3s}'
    + '#myth .madv.on{opacity:1;animation:madv 1.5s ease-in-out infinite}'
    + '@keyframes madv{0%,100%{opacity:.28;transform:translateY(0)}50%{opacity:.95;transform:translateY(3px)}}'
    + '#myth .mfoot{position:absolute;left:26px;bottom:10px;font-size:9.5px;letter-spacing:.18em;color:#6e6a60}'
    /* 进度格 */
    + '#myth .mdots{position:absolute;right:44px;bottom:11px;z-index:8;display:flex;gap:6px;align-items:center}'
    + '#myth .mdots i{width:14px;height:2px;background:rgba(237,233,223,.16);transition:background .5s,box-shadow .5s}'
    + '#myth .mdots i.on{background:#c2a53e;box-shadow:0 0 8px rgba(194,165,62,.6)}'
    + '#myth .mno{margin-left:10px;font-size:9.5px;letter-spacing:.22em;color:#7c776c}'
    /* 控制 */
    + '#myth .mctrl{position:absolute;top:clamp(16px,3.4vh,40px);right:clamp(16px,4vw,54px);z-index:8;display:flex;gap:9px}'
    + '#myth .mbtn{background:transparent;border:1px solid rgba(194,151,62,.38);color:#c9b26a;'
    + 'font-family:inherit;font-size:10.5px;letter-spacing:.16em;padding:7px 14px;cursor:pointer;transition:.24s}'
    + '#myth .mbtn:hover{background:rgba(194,165,62,.12);border-color:#c2a53e;color:#f0d98a}'
    + '#myth .mbar{position:absolute;left:0;bottom:0;height:2px;z-index:9;'
    + 'background:linear-gradient(90deg,#8a6d24,#c2a53e,#e8cf7a);width:0;transition:width .5s ease}'
    /* 换章：黑场闪一下 */
    + '#myth .mflash{position:absolute;inset:0;z-index:9;background:#000;opacity:0;pointer-events:none;'
    + 'transition:opacity .28s ease}'
    + '#myth .mflash.on{opacity:.82}'
    /* 选项窗 */
    + '#myth .mchoice{position:absolute;inset:0;z-index:12;display:flex;align-items:center;justify-content:center;'
    + 'background:rgba(4,4,4,.72);opacity:0;visibility:hidden;transition:opacity .35s}'
    + '#myth .mchoice.on{opacity:1;visibility:visible}'
    + '#myth .mcbox{width:min(660px,90vw);max-height:86vh;overflow-y:auto;box-sizing:border-box;'
    + 'background:linear-gradient(180deg,rgba(16,15,13,.985),rgba(8,8,7,.99));'
    + 'border:1px solid rgba(194,151,62,.5);box-shadow:0 30px 80px rgba(0,0,0,.8),inset 0 0 0 4px rgba(0,0,0,.5);'
    + 'padding:26px 24px 18px;position:relative}'
    + '#myth .mcbox::before,#myth .mcbox::after{content:"";position:absolute;width:11px;height:11px;'
    + 'border:1px solid rgba(226,199,124,.5)}'
    + '#myth .mcbox::before{left:6px;top:6px;border-right:0;border-bottom:0}'
    + '#myth .mcbox::after{right:6px;bottom:6px;border-left:0;border-top:0}'
    + '#myth .mch{display:flex;align-items:center;gap:10px;font-size:10px;letter-spacing:.4em;color:#c2a53e}'
    + '#myth .mch b{font-weight:400;font-size:13px;letter-spacing:.22em;color:#f0e9da}'
    + '#myth .mcl{width:26px;height:1px;background:linear-gradient(90deg,#c2a53e,transparent)}'
    + '#myth .mcd{margin:14px 0 0;font-size:13.5px;line-height:2.05;letter-spacing:.05em;color:#cdc6b7}'
    + '#myth .mlist{margin:18px 0 0;display:flex;flex-direction:column;gap:7px}'
    + '#myth .mitem{display:flex;align-items:center;gap:12px;width:100%;box-sizing:border-box;text-align:left;'
    + 'background:rgba(255,255,255,.018);border:1px solid rgba(237,233,223,.12);color:#ded8c9;'
    + 'font-family:inherit;font-size:13px;letter-spacing:.06em;padding:11px 14px;cursor:pointer;'
    + 'transition:.2s;position:relative}'
    + '#myth .mitem .cur2{color:#c2a53e;opacity:0;transition:opacity .18s;font-size:11px;width:11px;flex:0 0 auto}'
    + '#myth .mitem.focus{border-color:rgba(194,151,62,.62);background:rgba(194,151,62,.10);color:#f2ecdd}'
    + '#myth .mitem.focus .cur2{opacity:1}'
    + '#myth .mitem .num{flex:0 0 auto;width:16px;font-size:9.5px;letter-spacing:.1em;color:#8a8275}'
    + '#myth .mitem .lbl{flex:1 1 auto;line-height:1.6}'
    + '#myth .mitem .lbl em{font-style:normal;display:block;font-size:9.5px;letter-spacing:.18em;color:#7f7a6e;margin-top:3px}'
    + '#myth .mitem .tag{flex:0 0 auto;font-size:9.5px;letter-spacing:.14em;color:#c2a53e;'
    + 'border:1px solid rgba(194,151,62,.35);padding:3px 7px}'
    + '#myth .mitem.lock{cursor:not-allowed;color:#6f6a60;border-style:dashed;background:transparent}'
    + '#myth .mitem.lock .lbl{color:#6f6a60}'
    + '#myth .mitem.lock .tag{color:#8a7550;border-color:rgba(194,151,62,.22)}'
    + '#myth .mitem.done .tag{color:#9ec6a6;border-color:rgba(158,198,166,.35)}'
    + '#myth .mcfoot{margin-top:16px;display:flex;justify-content:space-between;align-items:center;'
    + 'font-size:9.5px;letter-spacing:.18em;color:#6e6a60;border-top:1px solid rgba(237,233,223,.09);padding-top:12px}'
    + '#myth .mccancel{background:transparent;border:1px solid rgba(237,233,223,.18);color:#9a9488;'
    + 'font-family:inherit;font-size:10.5px;letter-spacing:.16em;padding:7px 14px;cursor:pointer;transition:.22s}'
    + '#myth .mccancel:hover{border-color:rgba(194,151,62,.55);color:#d8c48a}'
    + '@media(max-width:820px){'
    + '#myth .mchar{left:-6vw;height:56vh}'
    + '#myth .mbox{width:calc(100vw - 20px);right:10px;bottom:10px;padding:22px 18px 16px}'
    + '#myth .mtext{min-height:calc(2.05em * 3)}'
    + '#myth .mdots{left:14px;bottom:calc(10px + 100%)}'
    + '#myth .mdots{display:none}'
    + '#myth .mtop{left:14px;top:12px}'
    + '}';
    document.head.appendChild(s);
  }

  /* ---------- DOM ---------- */
  function build(){
    /* 之前的壳若已从文档里摘掉（演出结束 / 抉择窗收起），必须重建，否则新内容会挂到游离节点上 */
    if(root && document.body.contains(root)) return;
    root=null;
    root=document.createElement('div'); root.id='myth';
    root.innerHTML=''
      + '<div class="mtex"></div>'
      + '<div class="mhalo"></div>'
      + '<div class="mscene" id="mythScene">'+MOTIFS+'</div>'
      + '<div class="mchars" id="mythChars"></div>'
      + '<div class="mvig"></div>'
      + '<div class="mtop"><div class="mk">土家织锦 · 神话演绎</div>'
      +   '<div class="mchap" id="mythChap"></div><div class="mplace" id="mythPlace"></div>'
+   '<div class="mair" id="mythAir"></div></div>'
      + '<div class="mctrl"><button class="mbtn" id="mythAuto" type="button">自动 · 关</button>'
      +   '<button class="mbtn" id="mythSkip" type="button">跳过 ›</button></div>'
      + '<div class="mflash" id="mythFlash"></div>'
      + '<div class="mbox" id="mythBox">'
      +   '<div class="mname" id="mythName"><img class="fav" alt=""><span id="mythNameTxt"></span></div>'
      +   '<div class="mtext" id="mythText"></div>'
      +   '<div class="madv" id="mythAdv">▼</div>'
      +   '<div class="mfoot" id="mythHint">点击 / 空格 继续</div>'
      +   '<div class="mdots" id="mythDots"></div>'
      + '</div>'
      + '<div class="mbar" id="mythBar"></div>';
    document.body.appendChild(root);

    charLayer=document.getElementById('mythChars');
    boxEl=document.getElementById('mythBox');
    nameEl=document.getElementById('mythName');
    nameBoxEl=document.getElementById('mythNameTxt');
    avatarEl=nameEl.querySelector('.fav');
    textEl=document.getElementById('mythText');
    advEl=document.getElementById('mythAdv');
    hintEl=document.getElementById('mythHint');
    chapEl=document.getElementById('mythChap');
    placeEl=document.getElementById('mythPlace');
    dotsEl=document.getElementById('mythDots');
    barEl=document.getElementById('mythBar');
    sceneEl=document.getElementById('mythScene');
    airEl=document.getElementById('mythAir');
    root.dataset.motif='';

    var n=SCENES.length;
    var h=''; for(var i=0;i<n;i++) h+='<i></i>';
    dotsEl.innerHTML=h+'<span class="mno" id="mythNo"></span>';

    document.getElementById('mythSkip').addEventListener('click',function(e){ e.stopPropagation(); finish(); });
    var ab=document.getElementById('mythAuto');
    ab.addEventListener('click',function(e){
      e.stopPropagation();
      auto=!auto; ab.textContent='自动 · '+(auto?'开':'关');
      clearTimeout(timer); if(auto) schedule();
    });

    root.addEventListener('click', function(e){
      if(choiceWrap && choiceWrap.classList.contains('on')) return;
      if(e.target.closest('.mctrl')) return;
      advance();
    });

    document.addEventListener('keydown', function(e){
      if(choiceWrap && choiceWrap.classList.contains('on')) return keyChoice(e);
      if(!playing) return;
      if(e.key===' '||e.key==='Enter'||e.key==='ArrowRight'){ e.preventDefault(); advance(); }
      else if(e.key==='Escape'){ e.preventDefault(); finish(); }
    });
  }

  /* ---------- 打字机 ---------- */
  function typeOut(txt){
    clearInterval(typeTimer);
    fullText=txt; shown=0; typing=true;
    textEl.textContent='';
    advEl.classList.remove('on');
    var step = Math.max(1, Math.round(txt.length/90));
    typeTimer=setInterval(function(){
      shown+=step;
      if(shown>=fullText.length){
        shown=fullText.length; typing=false;
        clearInterval(typeTimer);
        textEl.textContent=fullText;
        advEl.classList.add('on');
        schedule();
        return;
      }
      textEl.textContent=fullText.slice(0,shown);
    }, 26);
  }
  function finishType(){
    if(!typing) return false;
    clearInterval(typeTimer); typing=false;
    textEl.textContent=fullText; shown=fullText.length;
    advEl.classList.add('on'); schedule();
    return true;
  }

  function schedule(){ clearTimeout(timer); if(auto&&playing&&!typing) timer=setTimeout(advance, 3600); }

  /* ---------- 立绘 ---------- */
  function showChar(key, speaking){
    if(!CAST[key]) return;
    var c=CAST[key];
    if(!c.big) return;                 /* 小周只有头像，不占舞台 */
    var img=sceneChars[key];
    if(!img){
      img=document.createElement('img');
      img.className='mchar';
      img.alt='';
      img.src=c.img;
      img.dataset.key=key;
      charLayer.appendChild(img);
      sceneChars[key]=img;
    }
    void img.offsetWidth;
    img.classList.add('on');
    markSpeak(key, speaking);
  }
  function markSpeak(key, speaking){
    Object.keys(sceneChars).forEach(function(k){
      var el=sceneChars[k];
      el.classList.toggle('speak', !!(speaking && k===key));
    });
    curKey=key||null;
  }
  function clearChars(){
    Object.keys(sceneChars).forEach(function(k){
      var el=sceneChars[k]; if(el && el.parentNode) el.parentNode.removeChild(el);
    });
    sceneChars={};
  }

  /* ---------- 渲染一行 ---------- */
  function render(){
    var sc=SCENES[scene];
    var raw=sc.lines[line];
    var pr=parse(raw);

    /* 幕的空气：光色、意象、时辰提示；场景行到来时整幅提亮上浮 */
    if(root.dataset.motif!==(sc.motif||'')){
      root.dataset.motif=sc.motif||'';
      root.style.setProperty('--mtone', sc.tone||'#c2a53e');
    }
    if(airEl) airEl.textContent=sc.air||'';
    if(sceneEl) sceneEl.classList.add('on');
    root.classList.toggle('scenerow', !!pr.scene);

    /* 章节标题 */
    if(chapEl.textContent!==sc.title) chapEl.textContent=sc.title;
    placeEl.textContent=sc.place||'';

    /* 进度 */
    var dots=dotsEl.querySelectorAll('i');
    for(var i=0;i<dots.length;i++) dots[i].className=(i<=scene?'on':'');
    var noEl=document.getElementById('mythNo');
    if(noEl) noEl.textContent=('0'+(scene+1)).slice(-2)+' / '+('0'+SCENES.length).slice(-2);
    barEl.style.width=((scene+1)/SCENES.length*100)+'%';

    /* 说话人 */
    var key = pr.who ? (NAME2KEY[pr.who]||null) : null;
    /* 旁白沿用本节主立绘，但压暗 */
    var mainKey = sc.face && CAST[sc.face] ? sc.face : null;
    if(key && CAST[key] && CAST[key].big){
      showChar(key, true);
      nameBoxEl.textContent=CAST[key].name;
      nameEl.classList.remove('ava');
      nameEl.classList.add('on');
      textEl.classList.remove('nar','scene');
    } else if(key && CAST[key] && !CAST[key].big){
      /* 只有头像的角色（小周） */
      showChar(mainKey, false);
      avatarEl.src=CAST[key].img;
      nameBoxEl.textContent=CAST[key].name;
      nameEl.classList.add('ava','on');
      textEl.classList.remove('nar','scene');
    } else {
      /* 旁白 */
      if(mainKey){ showChar(mainKey, false); markSpeak(null,false); }
      if(sceneChars[mainKey]) sceneChars[mainKey].classList.add('on');
      nameEl.classList.remove('on');
      textEl.classList.toggle('nar', !pr.scene);
      textEl.classList.toggle('scene', !!pr.scene);
    }

    boxEl.classList.add('on');
    hintEl.textContent = (('ontouchstart' in window) ? '轻点继续' : '点击 / 空格 继续') + ' · 全篇约 7 分钟';

    typeOut(pr.text);
  }

  function advance(){
    if(!playing) return;
    if(finishType()) return;
    var sc=SCENES[scene];
    if(line<sc.lines.length-1){ line++; render(); return; }
    if(scene<SCENES.length-1){
      /* 换章：黑场闪一下，再上新一节 */
      var f=document.getElementById('mythFlash');
      f.classList.add('on');
      setTimeout(function(){
        scene++; line=0;
        clearChars();
        render();
        f.classList.remove('on');
      }, 300);
      return;
    }
    finish();
  }

  function finish(){
    if(!playing) return;
    playing=false; clearTimeout(timer); clearInterval(typeTimer); typing=false;
    if(root){ root.classList.remove('on'); var r=root; setTimeout(function(){ try{r.remove();}catch(e){} },800); root=null; }
    document.body.style.overflow='';
    sceneChars={};
    var cb=onDone; onDone=null;
    if(cb) setTimeout(cb, 260);
  }

  function play(cb){
    onDone=cb||null; scene=0; line=0; playing=true; auto=false;
    document.body.style.overflow='hidden';
    css(); build();
    sceneChars={};
    void root.offsetWidth;
    root.classList.add('on');
    render();
  }

  /* ---------- 抉择窗（带锁选项） ---------- */
  function choose(cfg, onCancel){
    css(); build();
    /* 演出已结束时 root 可能已被移除，build() 会重建，这里补上显形与滚动锁 */
    root.classList.add('on');
    document.body.style.overflow='hidden';
    if(choiceWrap && choiceWrap.parentNode) choiceWrap.parentNode.removeChild(choiceWrap);
    choiceItems = cfg.items||[];
    choiceCb = onCancel||null;
    /* 光标先落在第一个可选项上，别停在锁着的行上 */
    choiceIdx = 0;
    for(var ci=0; ci<choiceItems.length; ci++){
      if(choiceItems[ci].ok !== false){ choiceIdx = ci; break; }
    }

    choiceWrap=document.createElement('div'); choiceWrap.className='mchoice';
    var list='';
    choiceItems.forEach(function(it,i){
      var lock = it.ok===false;
      var cls = 'mitem' + (lock?' lock':'') + (it.done?' done':'');
      list += '<button type="button" class="'+cls+'" data-i="'+i+'"'+(lock?' disabled':'')+'>'
        + '<span class="cur2">▸</span><span class="num">'+(i+1)+'</span>'
        + '<span class="lbl">'+it.t+(it.sub?'<em>'+it.sub+'</em>':'')+'</span>'
        + (it.tag?'<span class="tag">'+it.tag+'</span>':'')
        + '</button>';
    });
    choiceWrap.innerHTML='<div class="mcbox">'
      + '<div class="mch"><span class="mcl"></span>'+ (cfg.kicker||'落 梭') +'<b>'+(cfg.title||'')+'</b></div>'
      + (cfg.text?'<p class="mcd">'+cfg.text+'</p>':'')
      + '<div class="mlist">'+list+'</div>'
      + '<div class="mcfoot"><span>'+(cfg.hint||'↑↓ 选择 · Enter 落梭 · 数字键直选')+'</span>'
      + '<button class="mccancel" type="button">'+(cfg.cancel||'（收回手）')+'</button></div>'
      + '</div>';
    root.appendChild(choiceWrap);
    void choiceWrap.offsetWidth;
    choiceWrap.classList.add('on');

    function paint(){
      var btns=choiceWrap.querySelectorAll('.mitem');
      for(var i=0;i<btns.length;i++) btns[i].classList.toggle('focus', i===choiceIdx);
    }
    paint();

    choiceWrap.addEventListener('click', function(e){
      var c=e.target.closest('.mccancel');
      if(c){ e.stopPropagation(); dismissChoice(null); return; }
      var b=e.target.closest('.mitem');
      if(!b || b.disabled) return;
      e.stopPropagation();
      dismissChoice(+b.dataset.i);
    });
    choiceWrap.addEventListener('mousemove', function(e){
      var b=e.target.closest('.mitem');
      if(b && !b.disabled){ choiceIdx=+b.dataset.i; paint(); }
    });
  }

  function keyChoice(e){
    if(!choiceWrap) return;
    var n=choiceItems.length;
    if(e.key==='ArrowDown'||e.key==='s'||e.key==='S'){
      e.preventDefault();
      var i=choiceIdx;
      for(var k=0;k<n;k++){
        i=(i+1)%n;
        if(choiceItems[i].ok!==false){ choiceIdx=i; break; }
      }
      refreshFocus(); return;
    }
    if(e.key==='ArrowUp'||e.key==='w'||e.key==='W'){
      e.preventDefault();
      var j=choiceIdx;
      for(var q=0;q<n;q++){
        j=(j-1+n)%n;
        if(choiceItems[j].ok!==false){ choiceIdx=j; break; }
      }
      refreshFocus(); return;
    }
    if(e.key==='Enter'||e.key===' '){
      e.preventDefault();
      if(choiceItems[choiceIdx] && choiceItems[choiceIdx].ok!==false) dismissChoice(choiceIdx);
      return;
    }
    if(e.key==='Escape'){ e.preventDefault(); dismissChoice(null); return; }
    if(/^[1-9]$/.test(e.key)){
      var idx=+e.key-1;
      if(choiceItems[idx] && choiceItems[idx].ok!==false){ e.preventDefault(); dismissChoice(idx); }
    }
  }
  function refreshFocus(){
    if(!choiceWrap) return;
    var btns=choiceWrap.querySelectorAll('.mitem');
    for(var i=0;i<btns.length;i++) btns[i].classList.toggle('focus', i===choiceIdx);
  }

  function dismissChoice(idx){
    if(!choiceWrap) return;
    var items=choiceItems, cb=choiceCb;
    var w=choiceWrap;
    w.classList.remove('on');
    setTimeout(function(){
      if(w.parentNode) w.parentNode.removeChild(w);
      /* 抉择窗是借演出层的壳，演出没在跑就把壳一起收掉 */
      if(!playing && root){
        root.classList.remove('on');
        if(!(global.ENDING && global.ENDING.isPlaying())) document.body.style.overflow='';
        var r=root; root=null;
        setTimeout(function(){ try{ r.remove(); }catch(e){} }, 700);
        /* render 会重建，故清掉引用，下次 play/choose 重新 build */
        charLayer=null; boxEl=null; nameEl=null; nameBoxEl=null; avatarEl=null;
        textEl=null; advEl=null; hintEl=null; chapEl=null; placeEl=null;
        dotsEl=null; barEl=null; sceneEl=null; airEl=null; sceneChars={};
      }
    }, 360);
    choiceWrap=null; choiceItems=null; choiceCb=null;
    if(idx===null || idx===undefined || !items || !items[idx]){
      if(cb) setTimeout(cb, 200);
      return;
    }
    var it=items[idx];
    if(it.fn) setTimeout(it.fn, 200);
  }

  global.MYTH = {
    play:play,
    isPlaying:function(){ return playing; },
    skip:finish,
    choose:choose
  };
})(window);
