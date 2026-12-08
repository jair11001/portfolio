(function(){
var T=window.SITE_TEXT||{};
var SEL='h2,h3,h4,p,.gl,.lab,.ro,.d,dd,.st b,.st span,.creds i,.creds b,.creds span,figcaption b,figcaption span,.rl,.pgh b,.pgh i';
var L=[],cnt={};
[].forEach.call(document.querySelectorAll(SEL),function(e){
  if(e.closest('.nav,.sheet,#lb')||e.querySelector(SEL))return;
  var s=e.closest('[data-sec]'),id=s?s.id:'x';cnt[id]=(cnt[id]||0)+1;L.push({el:e,key:id+':'+cnt[id],orig:e.innerHTML});
});
function apply(m){L.forEach(function(o){if(m[o.key]!=null)o.el.innerHTML=m[o.key]})}
function diff(){var d={};L.forEach(function(o){if(o.el.innerHTML!==o.orig)d[o.key]=o.el.innerHTML});return d}
apply(T);
})();
