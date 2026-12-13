/* ===========================================================
   VW — 武陵源·西兰卡普文化村（体素地图）
   =========================================================== */
var VW = (function(){
'use strict';

var W, S; // shortcuts

/* ---------- 通用构件 ---------- */
function ground(w, size, topMat){
  for(var x=0;x<size;x++) for(var z=0;z<size;z++){
    w.set(x,0,z,topMat||1);
    w.set(x,-1,z,2);
    w.set(x,-2,z,3);
  }
}
function path(w, x0,z0,x1,z1,mat){
  for(var x=Math.min(x0,x1);x<=Math.max(x0,x1);x++)
    for(var z=Math.min(z0,z1);z<=Math.max(z0,z1);z++)
      if(w.get(x,0,z)===1) w.set(x,0,z,mat||11);
}
function steps(w, x0,z0,wid,dep,h,mat){
  for(var i=0;i<h;i++) for(var x=x0;x<x0+wid;x++) for(var z=z0+i*dep;z<z0+(i+1)*dep;z++)
    w.set(x,1+i,z,mat||3);
}

/* 吊脚楼：石基 + 木板墙 + 窗 + 挑檐瓦顶 */
function stiltHouse(w, x0,z0,wd,dp,hgt,opt){
  opt = opt || {};
  var wall = opt.wall==null?4:opt.wall;
  var roof = opt.roof==null?6:opt.roof;
  var base = opt.base==null?3:opt.base;

  // 基座（高出地面 1 格）
  w.box(x0,1,z0,x0+wd-1,1,z0+dp-1,base);
  // 墙
  w.shell(x0,2,z0,x0+wd-1,1+hgt,z0+dp-1,wall,false,false);
  // 门（正面 z0+dp-1）
  var dx = x0 + Math.floor(wd/2);
  w.set(dx,2,z0+dp-1,0); w.set(dx,3,z0+dp-1,0);
  if(opt.doubleDoor){ w.set(dx-1,2,z0+dp-1,0); w.set(dx-1,3,z0+dp-1,0); }
  // 窗
  [[x0+1,z0+dp-1],[x0+wd-2,z0+dp-1],[x0,z0+1],[x0+wd-1,z0+1]].forEach(function(p){
    w.set(p[0],4,p[1],8);
  });
  // 角柱
  [[x0,z0],[x0+wd-1,z0],[x0,z0+dp-1],[x0+wd-1,z0+dp-1]].forEach(function(p){
    w.set(p[0],2,p[1],5); w.set(p[0],3,p[1],5); w.set(p[0],4,p[1],5);
  });
  // 挑檐 + 屋顶
  w.gable(x0,z0,x0+wd-1,z0+dp-1,1+hgt,roof,1,2);
  // 檐下暗影（一排暗木）
  for(var x=x0-1;x<=x0+wd;x++){ w.set(x,1+hgt,z0-1,20); w.set(x,1+hgt,z0+dp,20); }
  return {x:x0+wd/2, z:z0+dp/2, door:[dx,z0+dp-1]};
}

/* 展馆：白墙 + 大玻璃 + 缓坡瓦顶 */
function hallBuilding(w, x0,z0,wd,dp,hgt){
  w.box(x0,1,z0,x0+wd-1,1,z0+dp-1,3);
  w.shell(x0,2,z0,x0+wd-1,1+hgt,z0+dp-1,17,false,false);
  // 正面大玻璃
  for(var x=x0+2;x<x0+wd-2;x++){
    for(var y=3;y<=1+hgt-1;y++) w.set(x,y,z0+dp-1,8);
  }
  // 门
  w.set(x0+Math.floor(wd/2),2,z0+dp-1,0);
  w.set(x0+Math.floor(wd/2),3,z0+dp-1,0);
  // 白墙顶带
  for(var x2=x0;x2<=x0+wd-1;x2++){ w.set(x2,1+hgt,z0,7); w.set(x2,1+hgt,z0+dp-1,7); }
  // 平缓屋顶
  w.gable(x0,z0,x0+wd-1,z0+dp-1,1+hgt,6,1,2);
  return {door:[x0+Math.floor(wd/2), z0+dp-1]};
}

/* 大树（白果树） */
function ginkgo(w, cx,cz, scale){
  var h = 7*scale|0;
  for(var y=1;y<=h;y++){ w.set(cx,y,cz,14); if(scale>1){w.set(cx+1,y,cz,14);w.set(cx,y,cz+1,14);} }
  // 枝
  for(var a=0;a<6;a++){
    var ang = a/6*Math.PI*2;
    var bx = cx + Math.round(Math.cos(ang)*(2*scale));
    var bz = cz + Math.round(Math.sin(ang)*(2*scale));
    for(var y2=h-2;y2<h;y2++) w.set(bx,y2,bz,14);
  }
  // 冠：多层
  var layers = [
    {y:h+1, r:4.2*scale}, {y:h+2, r:4.6*scale}, {y:h+3, r:4.0*scale},
    {y:h+4, r:3.0*scale}, {y:h+5, r:1.8*scale}
  ];
  layers.forEach(function(L){
    var R = Math.ceil(L.r);
    for(var dx=-R;dx<=R;dx++) for(var dz=-R;dz<=R;dz++){
      var d = Math.sqrt(dx*dx+dz*dz);
      if(d <= L.r && (d < L.r-0.8 || (dx+dz)%2===0)) w.set(cx+dx, Math.round(L.y), cz+dz, 12);
    }
  });
}

/* 竹/灌木丛 */
function bush(w, cx,cz, r, mat){
  for(var dx=-r;dx<=r;dx++) for(var dz=-r;dz<=r;dz++) for(var y=1;y<=r;y++){
    var d = Math.sqrt(dx*dx+dz*dz+(y-r)*(y-r)*1.6);
    if(d < r-0.2) w.set(cx+dx,y,cz+dz,mat||13);
  }
}
/* 蓝草丛 */
function herbPatch(w, cx,cz, mat, seed){
  var r = 3;
  for(var dx=-r;dx<=r;dx++) for(var dz=-r;dz<=r;dz++){
    var h = (Math.sin((cx+dx)*1.7+(cz+dz)*2.3+seed)*0.5+0.5);
    if(h > 0.55 && Math.abs(dx)+Math.abs(dz) < 5){
      w.set(cx+dx,1,cz+dz,mat);
      if(h>0.82) w.set(cx+dx,2,cz+dz,mat);
    }
  }
}
/* 栅栏 */
function fence(w, x0,z0,x1,z1){
  if(x0===x1){ for(var z=z0;z<=z1;z++){ w.set(x0,2,z,5); if(z%2===0) w.set(x0,3,z,5); } }
  else { for(var x=x0;x<=x1;x++){ w.set(x,2,z0,5); if(x%2===0) w.set(x,3,z0,5); } }
}
/* 晾布架 */
function clothRack(w, x0,z0,len,dir){
  for(var i=0;i<len;i++){
    var x = dir==='x' ? x0+i : x0;
    var z = dir==='x' ? z0 : z0+i;
    w.set(x,2,z,5); w.set(x,3,z,20); w.set(x,4,z,20);
    if(i%3===1){ w.set(x,3,z+1,9); w.set(x,2,z+1,9); }
  }
}
/* 水塘 */
function pond(w, x0,z0,wd,dp){
  for(var x=x0;x<x0+wd;x++) for(var z=z0;z<z0+dp;z++){
    var d = Math.min(Math.min(x-x0,x0+wd-1-x), Math.min(z-z0,z0+dp-1-z));
    if(d===0) w.set(x,0,z,3);
    else { w.set(x,0,z,16); w.set(x,-1,z,3); }
  }
}

/* ---------- 村庄 ---------- */
function buildVillage(){
  var SIZE = 64;
  var w = new VOX.World(SIZE, 22, SIZE);
  ground(w, SIZE, 1);

  // 主路（南北）
  path(w, 30,20, 34,60, 11);
  // 广场
  path(w, 25,26, 39,40, 11);
  // 支路
  path(w, 18,16, 30,20, 11);   // 通展馆
  path(w, 34,16, 46,20, 11);   // 通传习所
  path(w, 34,40, 46,44, 11);   // 通老屋
  path(w, 18,40, 30,44, 11);   // 通蓝草坡
  path(w, 16,14, 20,18, 11);
  path(w, 44,14, 48,18, 11);

  // ---------- 村口牌坊 ----------
  (function(){
    var cz = 56;
    for(var x=28;x<=36;x++){ w.set(x,1,cz,3); }
    [28,35].forEach(function(x){
      for(var y=2;y<=7;y++){ w.set(x,y,cz,15); }
    });
    for(var x=27;x<=36;x++){ w.set(x,7,cz,15); w.set(x,8,cz,15); }
    w.set(31,7,cz,18); w.set(32,7,cz,18); w.set(31,8,cz,18); w.set(32,8,cz,18);
    // 匾额下方灯
    w.set(29,6,cz,10); w.set(34,6,cz,10);
    // 石狮子
    w.set(27,1,cz,3); w.set(36,1,cz,3);
  })();

  // ---------- 白果树 ----------
  ginkgo(w, 32,32, 1.35);
  // 树池
  for(var a=0;a<12;a++){
    var ang=a/12*Math.PI*2;
    w.set(32+Math.round(Math.cos(ang)*5),1,32+Math.round(Math.sin(ang)*5),3);
  }
  // 树下石凳
  [[27,32],[37,32],[32,27],[32,37]].forEach(function(p){ w.set(p[0],1,p[1],3); });

  // ---------- 展览馆（西北） ----------
  var HALL = {x0:6, z0:6, w:14, d:12};
  hallBuilding(w, HALL.x0, HALL.z0, HALL.w, HALL.d, 5);
  // 馆前台阶
  steps(w, 11,18, 4,1,1,3);
  // 馆前立牌
  w.set(8,1,19,3); w.set(8,2,19,18); w.set(8,3,19,18);

  // ---------- 传习所（东北） ----------
  var STUDIO = {x0:44, z0:6, w:14, d:12};
  stiltHouse(w, STUDIO.x0, STUDIO.z0, STUDIO.w, STUDIO.d, 4, {doubleDoor:true});
  // 晒线架
  clothRack(w, 45,20, 8, 'x');
  clothRack(w, 54,15, 4, 'z');
  // 染缸（户外）
  w.set(47,1,21,3); w.set(48,1,21,3); w.set(47,2,21,16); w.set(48,2,21,16);

  // ---------- 老屋（东南） ----------
  var OLD = {x0:44, z0:44, w:13, d:10};
  stiltHouse(w, OLD.x0, OLD.z0, OLD.w, OLD.d, 4, {});
  // 柴堆
  for(var x=44;x<=48;x++){ for(var y=1;y<=2;y++){ w.set(x,y,55,20); } }
  w.set(45,2,56,20); w.set(46,2,56,20); w.set(47,2,56,20); w.set(48,2,56,20);
  // 院墙
  fence(w, 43,54, 50,54);
  // 门前的石臼
  w.set(51,1,55,3); w.set(51,2,55,3);

  // ---------- 蓝草坡（西南） ----------
  pond(w, 8,50, 9,8);
  herbPatch(w, 12,42, 13, 1);
  herbPatch(w, 18,48, 13, 2);
  herbPatch(w, 20,40, 14, 3);
  // 染草标识桩
  w.set(11,1,39,5); w.set(11,2,39,5); w.set(11,3,39,18);
  w.set(19,1,39,5); w.set(19,2,39,5); w.set(19,3,39,18);

  // ---------- 路灯 ----------
  [[26,44],[26,36],[26,24],[38,24],[38,36],[38,44],[20,20],[44,20]].forEach(function(p){
    w.set(p[0],2,p[1],5); w.set(p[0],3,p[1],5); w.set(p[0],4,p[1],10);
  });

  // ---------- 边界：树林与山体 ----------
  for(var i=0;i<SIZE;i++){
    for(var t=0;t<3;t++){
      var edge = [[i,t],[i,SIZE-1-t],[t,i],[SIZE-1-t,i]];
      edge.forEach(function(p){
        if(w.get(p[0],1,p[1])===0 && Math.random()<0.55){
          var hh = 2+Math.floor(Math.random()*4);
          for(var y=1;y<=hh;y++) w.set(p[0],y,p[1],14);
          for(var dx=-2;dx<=2;dx++) for(var dz=-2;dz<=2;dz++){
            if(Math.sqrt(dx*dx+dz*dz)<2.1) w.set(p[0]+dx,hh+1,p[1]+dz,13);
          }
        }
      });
    }
  }
  // 外围土坡（挡住地面边缘）
  for(var x=0;x<SIZE;x++){ for(var z=0;z<SIZE;z++){
    if(x<3||z<3||x>SIZE-4||z>SIZE-4){ w.set(x,1,z,1); }
  }}

  return {
    world:w, size:SIZE, spawn:{x:31.5, z:52.5},
    hallDoor:{x:13, z:18}, studioDoor:{x:51, z:18}, oldDoor:{x:50, z:54}
  };
}

/* ---------- 室内：展览馆 ---------- */
function buildExpo(){
  var w = new VOX.World(24,10,18);
  // 地面与墙
  for(var x=1;x<23;x++) for(var z=1;z<17;z++) w.set(x,1,z,3);
  w.shell(1,2,1,22,7,16,17,true,false);
  // 天花灯带
  for(var x=4;x<20;x+=5){ w.set(x,7,8,10); }
  // 地面拼纹（西兰卡普菱形）
  for(var x=4;x<20;x++) for(var z=4;z<14;z++){
    if((x+z)%6===0) w.set(x,1,z,18);
  }
  // 展墙
  w.box(3,2,2,4,4,2,7);
  w.box(11,2,2,18,4,2,7);
  // 展柜 A（织锦）
  w.box(5,2,15,9,2,15,5); w.box(5,3,15,9,5,15,8); w.set(7,4,15,18);
  // 展柜 B（纹样）
  w.box(13,2,15,18,2,15,5); w.box(13,3,15,18,5,15,8);
  w.set(14,4,15,18); w.set(15,4,15,18); w.set(16,4,15,18);
  // 前言板
  w.box(5,3,2,9,5,2,7);
  // 长凳
  w.set(16,2,9,5); w.set(17,2,9,5);
  // 出口门
  w.set(11,2,16,0); w.set(11,3,16,0); w.set(12,2,16,0); w.set(12,3,16,0);
  return {world:w, spawn:{x:11.5,z:15.2}};
}

/* ---------- 室内：传习所（织房） ---------- */
function buildStudio(){
  var w = new VOX.World(24,10,18);
  for(var x=1;x<23;x++) for(var z=1;z<17;z++) w.set(x,1,z,20);
  w.shell(1,2,1,22,6,16,4,true,false);
  // 窗
  for(var x=4;x<21;x+=5){ w.set(x,4,1,8); w.set(x,4,16,8); }
  // 织机（腰机）
  w.box(9,2,7,9,4,7,5); w.box(13,2,7,13,4,7,5);      // 机架
  w.box(9,5,7,13,5,7,6);                               // 横梁
  for(var z=7;z<=12;z++){ w.set(10,3,z,19); w.set(12,3,z,19); } // 经线面
  // 踏板
  for(var x2=9;x2<=13;x2+=2) w.set(x2,2,13,6);
  // 线轴架
  w.box(3,2,4,3,5,4,20);
  w.set(3,5,5,9); w.set(3,6,5,9); w.set(4,4,4,9);
  // 染缸
  w.box(17,2,12,19,3,14,3); w.set(18,4,13,16);
  // 竹篮
  w.set(6,2,13,20); w.set(7,2,13,20); w.set(6,3,13,20);
  // 神龛（祖师）
  w.box(18,2,2,21,3,3,20); w.set(19,4,2,15); w.set(20,4,2,10);
  // 出口
  w.set(11,2,16,0); w.set(12,2,16,0); w.set(11,3,16,0); w.set(12,3,16,0);
  return {world:w, spawn:{x:11.5,z:15.2}};
}

/* ---------- 室内：老屋堂屋 ---------- */
function buildHouse(){
  var w = new VOX.World(20,10,16);
  for(var x=1;x<19;x++) for(var z=1;z<15;z++) w.set(x,1,z,20);
  w.shell(1,2,1,18,6,14,4,true,false);
  // 窗
  w.set(4,4,1,8); w.set(15,4,1,8); w.set(1,4,7,8);
  // 神龛
  w.box(8,2,1,11,3,1,20);
  w.set(9,4,1,15); w.set(10,4,1,15);
  w.set(9,5,1,10); w.set(10,5,1,10);
  // 供桌
  w.box(8,2,3,11,2,3,5); w.set(9,3,3,15);
  // 柜子
  w.box(14,2,10,17,4,11,5);
  // 竹篮
  w.set(3,2,12,20); w.set(4,2,12,20);
  // 梯子（通阁楼）
  for(var y=2;y<=6;y++){ w.set(2,y,4,5); w.set(3,y,4,5); }
  // 木匣（桌上）
  w.set(9,3,5,20); w.set(10,3,5,20);
  // 门
  w.set(9,2,14,0); w.set(10,2,14,0); w.set(9,3,14,0); w.set(10,3,14,0);
  return {world:w, spawn:{x:9.5,z:12.8}};
}

/* ---------- 室内：阁楼 ---------- */
function buildAttic(){
  var w = new VOX.World(18,9,14);
  for(var x=1;x<17;x++) for(var z=1;z<13;z++) w.set(x,1,z,20);
  w.shell(1,2,1,16,6,12,20,true,false);
  // 斜屋顶（瓦）
  for(var i=0;i<4;i++){
    for(var x=1;x<17;x++){ w.set(x,6+i,1+i,6); w.set(x,6+i,12-i,6); }
  }
  // 杂物：旧机件
  w.box(3,2,3,5,3,4,20);
  w.set(4,4,3,6);
  // 木箱
  w.box(11,2,3,14,3,5,5);
  w.set(12,4,4,18);
  // 织锦卷
  w.set(7,2,9,18); w.set(8,2,9,18);
  // 天窗（光柱）
  w.set(9,8,6,0); w.set(10,8,6,0);
  // 楼梯口
  w.set(8,1,12,0); w.set(9,1,12,0);
  return {world:w, spawn:{x:9,z:10.5}};
}

return {
  buildVillage:buildVillage,
  buildExpo:buildExpo, buildStudio:buildStudio,
  buildHouse:buildHouse, buildAttic:buildAttic,
  path:path, fence:fence
};
})();
