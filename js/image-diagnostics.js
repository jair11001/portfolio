/* 自检：网址后加 ?imgcheck，会立即加载全部图片，并在右下角列出加载成功数与失败的路径 */
(function(){if(!/[?&]imgcheck/.test(location.search))return;
setTimeout(function(){var r=window.__img||{ok:0,fail:[]},d=document.createElement('div');
d.style.cssText='position:fixed;right:12px;bottom:12px;z-index:9999;max-width:min(92vw,520px);max-height:60vh;overflow:auto;background:#1D1B18;color:#ECE5D8;font:12px/1.7 monospace;padding:12px 14px;white-space:pre-wrap;word-break:break-all';
d.textContent='页面地址：'+location.href+'\n成功：'+r.ok+' 张　失败/缺失：'+r.fail.length+' 张\n'+(r.ok===0?'\n⚠ 一张都没成功：请确认 images 文件夹与 index.html 在同一目录，且文件名与对照表一致。\n':'')+'\n失败的路径（缺哪张就补哪张）：\n'+r.fail.join('\n');
document.body.appendChild(d)},4000)})();
