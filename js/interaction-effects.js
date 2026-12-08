(function(){
var RM=matchMedia('(prefers-reduced-motion: reduce)').matches,fine=matchMedia('(hover:hover) and (pointer:fine)').matches;
if(RM)return;
var root=document.documentElement,lb=document.getElementById('lb');
/* 已升级为浏览器原生顺滑滚动，避免接管 wheel 导致触控板与手势冲突 */
/* 首屏退场：向下滚动时标题像镜头推远，渐虚、渐隐 */
var hg=document.querySelector('.hg');
if(hg)addEventListener('scroll',function(){var p=Math.min(scrollY/(innerHeight*.9),1);hg.style.opacity=(1-p*.9).toFixed(3);hg.style.transform='translateY('+(-p*34).toFixed(1)+'px)'},{passive:true});
})();
