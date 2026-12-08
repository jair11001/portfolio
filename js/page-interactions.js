(function(){
'use strict';
var $=function(s,r){return (r||document).querySelector(s)},$$=function(s,r){return Array.prototype.slice.call((r||document).querySelectorAll(s))};
var RM=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
var CFG=window.SITE_IMAGES||{};
document.documentElement.classList.add('js');
var CHECK=/[?&]imgcheck/.test(location.search);window.__img={ok:0,fail:[]};
/* 文件扩展名容错：配置写 .webp，实际放了 .jpg / .jpeg / .png / .webp / .JPG 也能显示 */
function cands(u){var m=u.match(/^(.*)\.(jpe?g|png|webp)$/i);if(!m)return[u];var o=[u];['jpeg','png','webp','JPG'].forEach(function(e){var c=m[1]+'.'+e;if(o.indexOf(c)<0)o.push(c)});return o}
function norm(v){if(!v)return null;if(typeof v==='string')return v.trim()?{src:v.trim()}:null;return v.src?v:null}
/* ---------- build image groups from arrays ---------- */
$$('[data-group]').forEach(function(g){
  var list=CFG[g.dataset.group];if(!Array.isArray(list))return;
  var chunk=+g.dataset.chunk||0,host=g;
  var items=list.map(norm).filter(Boolean);g.dataset.n=items.length;
  items.forEach(function(it,i){
    if(chunk&&i%chunk===0){host=document.createElement('div');host.className='orow';g.appendChild(host)}
    var f=document.createElement('figure');f.setAttribute('data-item','');
    var m=document.createElement('div');m.className='media';m.dataset.slot=g.dataset.group+'-'+(i+1);m._img=it;
    f.appendChild(m);
    if(it.caption){var c=document.createElement('div');c.className='cap';c.textContent=it.caption;f.appendChild(c)}
    host.appendChild(f);
  });
});
/* 等高行排版：每张照片保持原始宽高比，同一排高度一致，宽度铺满；行高尽量贴近目标值，绝不裁切 */
function justify(g){
  var W=Math.floor(g.getBoundingClientRect().width)-1;if(W<=0)return;
  var gap=parseFloat(getComputedStyle(g).columnGap)||10;
  var its=$$('[data-item]',g).filter(function(f){return !f.classList.contains('is-empty')});
  var T=W>=900?300:(W>=600?250:180),MAX=T*1.5,n=its.length;if(!n)return;
  var ars=its.map(function(f){return parseFloat(f.style.getPropertyValue('--ar'))||1.5});
  function rh(j,i){var s=0,k;for(k=j;k<i;k++)s+=ars[k];return (W-gap*(i-j-1))/s}
  /* 动态规划：在所有分行方案里，选“各排行高与目标行高总偏差最小”的一种（避免末排只剩一张孤图） */
  var best=[0],from=[0],i,j;
  for(i=1;i<=n;i++){best[i]=Infinity;for(j=0;j<i;j++){var h=rh(j,i),c=best[j]+(h-T)*(h-T)+(h>MAX?(h-MAX)*(h-MAX)*4:0);if(c<best[i]){best[i]=c;from[i]=j}}}
  var cuts=[];for(i=n;i>0;i=from[i])cuts.unshift([from[i],i]);
  cuts.forEach(function(c){var h=Math.min(rh(c[0],c[1]),MAX);
    for(var k=c[0];k<c[1];k++)its[k].style.width=Math.floor(ars[k]*h)+'px'});
}
var _jt=0;function justifyAll(){clearTimeout(_jt);_jt=setTimeout(function(){$$('.eph').forEach(justify)},50)}
if('ResizeObserver' in window){var jw=new WeakMap(),jro=new ResizeObserver(function(es){es.forEach(function(e){var w=Math.floor(e.target.getBoundingClientRect().width);if(jw.get(e.target)!==w){jw.set(e.target,w);justify(e.target)}})});$$('.eph').forEach(function(g){jro.observe(g)})}
else addEventListener('resize',justifyAll);
/* ---------- load single slots ---------- */
var io=('IntersectionObserver' in window)?new IntersectionObserver(function(es){es.forEach(function(e){if(e.isIntersecting){e.target.classList.add('inview');io.unobserve(e.target)}})},{rootMargin:'0px 0px -8% 0px',threshold:.08}):null;
/* load each photo shortly before it scrolls into view */
var lio=('IntersectionObserver' in window)?new IntersectionObserver(function(es){es.forEach(function(e){if(e.isIntersecting){var m=e.target;m.querySelector('img').src=m._src;lio.unobserve(m)}})},{rootMargin:'800px 0px'}):null;
$$('.media[data-slot]').forEach(function(m){
  var it=m._img||norm(CFG[m.dataset.slot]);if(!it)return;
  m.classList.add('has-src');
  var item=m.closest('[data-item]');
  if(it.ar&&item)item.style.setProperty('--ar',it.ar);
  var img=new Image();img.referrerPolicy='no-referrer';
  var cap=item&&item.querySelector('figcaption b');
  img.alt=it.caption||(cap&&cap.textContent)||m.dataset.label||'';
  img.onload=function(){
    window.__img.ok++;
    var r=(img.naturalWidth/img.naturalHeight).toFixed(4);m.style.setProperty('--ar',r);if(item)item.style.setProperty('--ar',r);
    m.classList.add('has-image');justifyAll();
    if(RM||!io)m.classList.add('inview');else io.observe(m);
  };
  img.onerror=function(){m._n=(m._n||0)+1;if(m._n<m._c.length){img.src=m._c[m._n];return}
    console.warn('图片加载失败：',m.dataset.slot,it.src);window.__img.fail.push(it.src);m.classList.remove('has-src');img.remove();refresh();justifyAll()};
  m.appendChild(img);m._c=cands(it.src);m._src=m._c[0];
  if(lio&&!CHECK)lio.observe(m);else img.src=m._src;
});
/* stagger photos that sit in the same row */
$$('[data-group]').forEach(function(g){$$('.media',g).forEach(function(m,i){m.style.setProperty('--d',(Math.min(i,6)*0.09)+'s')})});
function refresh(){
  $$('.media[data-slot]').forEach(function(m){
    var item=m.closest('[data-item]');if(!item)return;var ok=m.classList.contains('has-src');
    if(item.hasAttribute('data-keep'))item.classList.toggle('noimg',!ok);else item.classList.toggle('is-empty',!ok);
  });
  $$('[data-group]').forEach(function(g){var e=!g.querySelector('.has-src');g.classList.toggle('is-empty',e);var p=g.previousElementSibling;if(p&&p.classList.contains('k2'))p.classList.toggle('is-empty',e)});
  /* 最后一个可见章节收短底部留白，避免与联络板块之间出现大片空白 */
  var vis=$$('main>.s').filter(function(x){return x.offsetHeight>0});
  $$('main>.s.tail').forEach(function(x){x.classList.remove('tail')});
  if(vis.length)vis[vis.length-1].classList.add('tail');
}
refresh();
/* ---------- hero load ---------- */
function heroGo(){requestAnimationFrame(function(){requestAnimationFrame(function(){document.body.classList.add('loaded')})})}
/* 首页内容显隐不依赖开场动画计时变量；开场遮罩独立播放，正文始终按时解锁 */
heroGo();
/* ---------- heading reveals ---------- */
if(RM||!io){$$('.rv').forEach(function(e){e.classList.add('in')})}
else{var rio=new IntersectionObserver(function(es){es.forEach(function(e){if(e.isIntersecting){e.target.classList.add('in');rio.unobserve(e.target)}})},{rootMargin:'0px 0px -12% 0px'});$$('.rv').forEach(function(e){rio.observe(e)})}
/* ---------- counters ---------- */
function countUp(el,txt){var m=txt.match(/^(\d+)(.*)$/);if(!m)return;var to=+m[1],rest=m[2],t0=null,dur=1600;
  if(RM){el.textContent=txt;return}
  function step(t){if(!t0)t0=t;var p=Math.min((t-t0)/dur,1),e=1-Math.pow(1-p,4);el.textContent=Math.round(to*e)+rest;if(p<1)requestAnimationFrame(step)}
  el.textContent='0'+rest;requestAnimationFrame(step)}
var counters=$$('[data-count]');
if(io){var cio=new IntersectionObserver(function(es){es.forEach(function(e){if(e.isIntersecting){countUp(e.target,e.target.dataset.final);cio.unobserve(e.target)}})},{threshold:.6});
  counters.forEach(function(c){c.dataset.final=c.textContent.trim();if(!RM)c.textContent=c.dataset.final.replace(/^\d+/,'0');cio.observe(c)})}
/* ---------- nav, progress, active section, reel ---------- */
var nav=$('.nav'),prog=$('.prog'),links=$$('.links a'),secs=$$('[data-sec]'),tcS=$('.tc-sc'),lastY=0,cur=null;
var NAMES={about:'About'};links.forEach(function(a){NAMES[a.getAttribute('href').slice(1)]=a.textContent});NAMES.contact='Contact';
var sheet=$('#sheet');
sheet.innerHTML=links.map(function(a,i){var id=a.getAttribute('href').slice(1);return '<a href="#'+id+'" style="--i:'+i+'">'+a.textContent+'</a>'}).join('')+'<a href="#contact" style="--i:'+links.length+'">联系</a>';
var ticking=false;
function onScroll(){ticking=false;var y=window.scrollY,H=document.documentElement.scrollHeight-innerHeight;
  prog.style.setProperty('--p',H>0?(y/H).toFixed(4):0);
  nav.classList.toggle('solid',y>40);
  if(!document.body.classList.contains('menu-open'))nav.classList.toggle('away',y>lastY&&y>innerHeight*.8);
  lastY=y;
  var idx=0,mark=innerHeight*.4,dark=false;
  secs.forEach(function(s,i){if(!s.offsetHeight)return;var r=s.getBoundingClientRect();if(r.top<=mark)idx=i;if(r.top<=31&&r.bottom>31)dark=s.classList.contains('dk')||s.classList.contains('contact')});
  nav.classList.toggle('dark',dark);
  var id=secs[idx]&&secs[idx].id;if(id&&id!==cur){cur=id;links.forEach(function(a){a.classList.toggle('on',a.getAttribute('href')==='#'+id)});tcS.textContent=NAMES[id]||'';$('.tc').classList.toggle('off',id==='about'||id==='contact')}
}
addEventListener('scroll',function(){if(!ticking){ticking=true;requestAnimationFrame(onScroll)}},{passive:true});
addEventListener('resize',onScroll);onScroll();
/* ---------- mobile menu ---------- */
var mb=$('.menu-btn');
function setMenu(o){document.body.classList.toggle('menu-open',o);mb.setAttribute('aria-expanded',o);sheet.setAttribute('aria-hidden',!o);mb.querySelector('span').textContent=o?'关闭':'目录';if(o)nav.classList.remove('away')}
mb.addEventListener('click',function(){setMenu(!document.body.classList.contains('menu-open'))});
sheet.addEventListener('click',function(e){if(e.target.closest('a'))setMenu(false)});
/* ---------- lightbox ---------- */
var lb=$('#lb'),lbImg=$('#lb img'),lbCap=$('#lb figcaption'),lbN=$('#lb .lb-n'),set=[],pos=0,lastFocus=null;
function capOf(img){var it=img.closest('[data-item],figure');var c=it&&(it.querySelector('figcaption b')||it.querySelector('.cap'));if(c)return c.textContent;var m=img.closest('.media');return (m&&m.dataset.label)||''}
function show(i){pos=(i+set.length)%set.length;var src=set[pos];lbImg.classList.remove('ok');
  lbImg.onload=function(){lb.classList.toggle('tall',lbImg.naturalHeight/lbImg.naturalWidth>1.7);lbImg.classList.add('ok');lb.querySelector('figure').scrollTop=0};lbImg.src=src.src;lbImg.alt=src.alt;lbCap.textContent=capOf(src);
  lbN.textContent=set.length>1?(pos+1)+' / '+set.length:'';lb.classList.toggle('single',set.length<2)}
document.addEventListener('click',function(e){var img=e.target.closest&&e.target.closest('.media.has-image img');if(!img)return;
  var sec=img.closest('[data-sec]');set=$$('.media.has-image img',sec).filter(function(x){return x.offsetParent!==null});
  lastFocus=document.activeElement;show(set.indexOf(img));lb.classList.add('on');document.body.style.overflow='hidden';$('.lb-x',lb).focus()});
function close(){lb.classList.remove('on');document.body.style.overflow='';if(lastFocus)lastFocus.focus()}
$('.lb-x',lb).onclick=close;$('.lb-p',lb).onclick=function(){show(pos-1)};$('.lb-nx',lb).onclick=function(){show(pos+1)};
lb.addEventListener('click',function(e){if(e.target===lb||e.target.tagName==='FIGURE')close()});
document.addEventListener('keydown',function(e){if(!lb.classList.contains('on')){if(e.key==='Escape'&&document.body.classList.contains('menu-open'))setMenu(false);return}
  if(e.key==='Escape')close();else if(e.key==='ArrowLeft')show(pos-1);else if(e.key==='ArrowRight')show(pos+1)});
var tx=null;lb.addEventListener('touchstart',function(e){tx=e.touches[0].clientX},{passive:true});
lb.addEventListener('touchend',function(e){if(tx===null)return;var d=e.changedTouches[0].clientX-tx;if(Math.abs(d)>50)show(pos+(d<0?1:-1));tx=null});

})();
