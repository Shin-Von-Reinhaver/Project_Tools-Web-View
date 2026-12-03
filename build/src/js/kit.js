/* ===== KIT: tema, bahasa, penerjemah DOM, sinkron antar-frame, deep-link, PWA ===== */
(function(){'use strict';
if(window.KIT)return;
var SK=/*@SKINS*/{};
var OPT=window.KIT_OPT||{};
var ls={get:function(k,d){try{return localStorage.getItem(k)||d}catch(e){return d}},set:function(k,v){try{localStorage.setItem(k,v)}catch(e){}}};
var inFrame=false;try{inFrame=window.parent!==window}catch(e){inFrame=true}
var nav=((navigator.language||'id')+'').slice(0,2);
var P={theme:ls.get('sv-theme','auto'),skin:ls.get('sv-skin','default'),lang:ls.get('sv-lang',nav==='id'?'id':'en')};
if(!SK[P.skin])P.skin='default'; var THEMES=['auto','light','dark']; if(THEMES.indexOf(P.theme)<0)P.theme='auto'; if(P.lang!=='id'&&P.lang!=='en')P.lang=nav==='id'?'id':'en';
var LANGS=[['id','Bahasa Indonesia'],['en','English']];
var DICT={en:{}},RDICT={en:{}},PK={},dirty={};
function regLang(code,name,map){if(!DICT[code]){DICT[code]={};RDICT[code]={};if(name&&!LANGS.some(function(l){return l[0]===code}))LANGS.push([code,name])}reg(map,code)}
function reg(map,code){code=code||'en';var D=DICT[code]||(DICT[code]={}),R=RDICT[code]||(RDICT[code]={});for(var k in map){D[k]=map[k];if(!(map[k] in R))R[map[k]]=k}dirty[code]=1}
/* _(id,en): teks sesuai bahasa aktif dan sekaligus didaftarkan agar bisa diterjemahkan saat bahasa diganti */
function _(id,en){if(en===undefined)return id;var D=DICT.en;if(!(id in D)){D[id]=en;if(!(en in RDICT.en))RDICT.en[en]=id;dirty.en=1}return P.lang==='id'?id:(P.lang==='en'?en:(DICT[P.lang]&&DICT[P.lang][id])||en)}
function maps(){var L=P.lang;if(L==='id')return{M:RDICT.en,tid:1};return{M:(DICT[L]||{}),en:L==='en',M2:DICT.en}}
function prefixes(code,rev){var key=code+(rev?'r':'f');if(PK[key]&&!dirty[code])return PK[key];var M=rev?RDICT[code]:DICT[code],a=[];for(var k in M){if(k.length>=3&&/[\s:]$/.test(k))a.push(k)}a.sort(function(x,y){return y.length-x.length});PK[key]=a;dirty[code]=0;return a}
function look(t){var L=P.lang;if(L==='id'){var r=RDICT.en;return Object.prototype.hasOwnProperty.call(r,t)?r[t]:null}
 var D=DICT[L]||{};if(Object.prototype.hasOwnProperty.call(D,t))return D[t];if(L!=='en'){var e=DICT.en;if(Object.prototype.hasOwnProperty.call(e,t))return e[t]}return null}
function conv(t,d){d=d||0;if(d>4||!t)return null;var r=look(t);if(r!=null)return r;var m;
 if((m=t.match(/^([\d.,]+\s*(?:[x×%\/:]\s*[\d.,]+\s*)?)(\D.*)$/))){r=conv(m[2].trim(),d+1);if(r!=null)return m[1]+r}
 if((m=t.match(/^(.*\D)(\s*[\d.,]+\s*(?:%|px|mm|MB|KB|dpi|DPI|s|x|detik|menit)?)$/))){r=conv(m[1].trim(),d+1);if(r!=null)return r+' '+m[2].trim()}
 var seps=[' · ',' — ',' • ',', ',' / ',': ',' - '];
 for(var i=0;i<seps.length;i++){var s=seps[i];if(t.indexOf(s)>0){var parts=t.split(s),hit=0,out=parts.map(function(p){var q=conv(p.trim(),d+1);if(q!=null){hit=1;return q}return p});if(hit)return out.join(s)}}
 var code=P.lang==='id'?'en':P.lang,rev=P.lang==='id',pk=prefixes(code,rev),M=rev?RDICT[code]:DICT[code];
 for(var j=0;j<pk.length;j++){var k=pk[j];if(t.indexOf(k)===0&&t.length>k.length){var rest=conv(t.slice(k.length),d+1);return M[k]+(rest!=null?rest:t.slice(k.length))}}
 return null}
function trStr(s){var t=s.trim();if(!t||t.length>400)return s;var i=s.indexOf(t),r=conv(t);return r==null||r===t?s:s.slice(0,i)+r+s.slice(i+t.length)}
var ATTR=['title','placeholder','aria-label','alt'];
var SKIP={SCRIPT:1,STYLE:1,TEXTAREA:1,NOSCRIPT:1,CANVAS:1};
function ok(n){return!(n.closest&&n.closest('[data-notr],[contenteditable="true"],pre.kit-raw'))}
function walk(n){if(!n)return;if(n.nodeType===3){var p=n.parentNode;if(p&&(SKIP[p.nodeName]||!ok(p)))return;var v=n.nodeValue,r=trStr(v);if(r!==v)n.nodeValue=r;return}
 if(n.nodeType!==1||SKIP[n.nodeName]||!ok(n))return;
 for(var i=0;i<ATTR.length;i++){var a=n.getAttribute(ATTR[i]);if(a){var r2=trStr(a);if(r2!==a)n.setAttribute(ATTR[i],r2)}}
 if(n.nodeName==='INPUT'&&/^(button|submit)$/.test(n.type)){var vv=trStr(n.value);if(vv!==n.value)n.value=vv}
 for(var c=n.firstChild;c;c=c.nextSibling)walk(c)}
var obs=null,queued=[],raf=0;
function flush(){raf=0;var q=queued;queued=[];q.forEach(function(r){if(r.type==='childList'){r.addedNodes.forEach(walk)}else if(r.type==='characterData'){walk(r.target)}else if(r.type==='attributes'){var a=r.target.getAttribute(r.attributeName);if(a){var x=trStr(a);if(x!==a)r.target.setAttribute(r.attributeName,x)}}});if(obs)obs.takeRecords()}
function startObs(){if(obs||OPT.noTranslate||!window.MutationObserver)return;obs=new MutationObserver(function(recs){if(P.lang==='id'&&!OPT.reverse&&!hasEn())return;queued=queued.concat(recs);if(!raf)raf=requestAnimationFrame(flush)});obs.observe(document.documentElement,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:ATTR})}
function hasEn(){return OPT.reverse}
function translateAll(){if(OPT.noTranslate)return;walk(document.body);document.title=trStr(document.title);if(obs)obs.takeRecords()}
/* ---- tema ---- */
function metaColor(){try{var m=document.querySelector('meta[name=theme-color]');if(!m)return;var c=getComputedStyle(document.body).backgroundColor;if(c&&c!=='rgba(0, 0, 0, 0)')m.setAttribute('content',c)}catch(e){}}
var hooks=[];
function apply(){var r=document.documentElement;
 if(P.skin==='default')r.removeAttribute('data-skin');else r.setAttribute('data-skin',P.skin);
 if(OPT.index)r.setAttribute('data-theme',P.theme);else if(P.theme==='auto')r.removeAttribute('data-theme');else r.setAttribute('data-theme',P.theme);
 r.setAttribute('lang',P.lang);if(document.body){translateAll()}
 setTimeout(metaColor,30);hooks.forEach(function(f){try{f(P)}catch(e){}})}
function persist(){ls.set('sv-theme',P.theme);ls.set('sv-skin',P.skin);ls.set('sv-lang',P.lang)}
function broadcast(){var msg={kit:'prefs',p:P};try{if(inFrame)window.parent.postMessage(msg,'*')}catch(e){}
 try{[].forEach.call(document.querySelectorAll('iframe'),function(f){try{f.contentWindow.postMessage(msg,'*')}catch(e){}})}catch(e){}}
function okPref(k,v){return typeof v==='string'&&(k==='theme'?THEMES.indexOf(v)>=0:k==='skin'?Object.prototype.hasOwnProperty.call(SK,v):k==='lang'?(v==='id'||Object.prototype.hasOwnProperty.call(DICT,v)):false)}
function set(o,from){var ch=0;['theme','skin','lang'].forEach(function(k){if(o[k]!==undefined&&okPref(k,o[k])&&o[k]!==P[k]){P[k]=o[k];ch=1}});if(!ch)return;persist();apply();if(from!=='msg')broadcast();if(sheet&&sheet.classList.contains('on'))buildSheet()}
function trusted(e){try{if(window.parent!==window&&e.source===window.parent)return true;var f=document.querySelectorAll('iframe');for(var i=0;i<f.length;i++)if(f[i].contentWindow===e.source)return true}catch(x){}return false}
addEventListener('message',function(e){var d=e.data;if(!d||typeof d!=='object'||!trusted(e))return;
 if(d.kit==='prefs'&&d.p)set(d.p,'msg');
 else if(d.kit==='hello'){try{e.source.postMessage({kit:'prefs',p:P},'*')}catch(x){}}
 else if(d.kit==='open')openCard(d.key)});
addEventListener('storage',function(e){if(e.key&&e.key.indexOf('sv-')===0){set({theme:ls.get('sv-theme',P.theme),skin:ls.get('sv-skin',P.skin),lang:ls.get('sv-lang',P.lang)},'msg')}});
/* ---- deep-link: buka kartu alat berdasarkan nama ---- */
function nrm(s){return String(s||'').toLowerCase().replace(/\s+/g,' ').trim()}
function openCard(key,tries){tries=tries||0;var names={};names[nrm(key)]=1;var en=DICT.en[key];if(en)names[nrm(en)]=1;var rv=RDICT.en[key];if(rv)names[nrm(rv)]=1;
 var cards=[].slice.call(document.querySelectorAll('.tc'));
 for(var i=0;i<cards.length;i++){var b=cards[i].querySelector('b')||cards[i];if(names[nrm(b.textContent)]){cards[i].scrollIntoView({block:'center'});cards[i].click();return true}}
 if(tries<30)setTimeout(function(){openCard(key,tries+1)},150);return false}
/* ---- panel tampilan & bahasa ---- */
var sheet=null;
var PAL='<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 3v18a9 9 0 0 0 0-18z" fill="currentColor"/></svg>';
var deferred=null;
addEventListener('beforeinstallprompt',function(e){e.preventDefault();deferred=e;if(sheet&&sheet.classList.contains('on'))buildSheet()});
addEventListener('appinstalled',function(){deferred=null});
function standalone(){return matchMedia('(display-mode: standalone)').matches||navigator.standalone}
function buildSheet(){if(!sheet){sheet=document.createElement('div');sheet.className='kit-ov';sheet.setAttribute('data-notr','');document.body.appendChild(sheet);sheet.addEventListener('click',function(e){if(e.target===sheet)closeSheet()})}
 var h='<div class="kit-sheet" role="dialog" aria-modal="true"><div class="kit-h"><b>'+_('Tampilan & Bahasa','Appearance & Language')+'</b><button class="kit-x" data-k="x" aria-label="'+_('Tutup','Close')+'">×</button></div>';
 h+='<div class="kit-sec">'+_('Mode','Mode')+'</div><div class="kit-seg">'+[['auto',_('Otomatis','Auto')],['light',_('Terang','Light')],['dark',_('Gelap','Dark')]].map(function(m){return'<button data-k="theme" data-v="'+m[0]+'" class="'+(P.theme===m[0]?'on':'')+'">'+m[1]+'</button>'}).join('')+'</div>';
 h+='<div class="kit-sec">'+_('Tema','Theme')+'</div><div class="kit-sw">'+Object.keys(SK).map(function(k){var s=SK[k];return'<button data-k="skin" data-v="'+k+'" class="'+(P.skin===k?'on':'')+'"><span class="kit-dots">'+s.sw.map(function(c){return'<i style="background:'+c+'"></i>'}).join('')+'</span>'+(P.lang==='id'?s.id:s.en)+'</button>'}).join('')+'</div>';
 h+='<div class="kit-sec">'+_('Bahasa','Language')+'</div><div class="kit-seg">'+LANGS.map(function(l){return'<button data-k="lang" data-v="'+l[0]+'" class="'+(P.lang===l[0]?'on':'')+'">'+l[1]+'</button>'}).join('')+'</div>';
 h+='<div class="kit-sec">'+_('Lainnya','More')+'</div><button class="kit-b" data-k="search">'+_('Cari semua alat','Search all tools')+'</button>';
 if(!standalone()){if(deferred)h+='<button class="kit-b" data-k="install">'+_('Pasang sebagai aplikasi','Install as an app')+'</button>';else if(/iphone|ipad|ipod/i.test(navigator.userAgent))h+='<p class="kit-note">'+_('Untuk memasang: ketuk Bagikan lalu "Tambahkan ke Layar Utama".','To install: tap Share, then "Add to Home Screen".')+'</p>'}
 h+='</div>';sheet.innerHTML=h;
 sheet.onclick=function(e){if(e.target===sheet)return closeSheet();var b=e.target.closest('[data-k]');if(!b)return;var k=b.dataset.k;
  if(k==='x')closeSheet();else if(k==='theme')set({theme:b.dataset.v});else if(k==='skin')set({skin:b.dataset.v});else if(k==='lang')set({lang:b.dataset.v});
  else if(k==='search'){closeSheet();if(KIT.onsearch)KIT.onsearch();else try{window.parent.postMessage({kit:'search'},'*')}catch(x){}}
  else if(k==='install'&&deferred){deferred.prompt();deferred=null;closeSheet()}};
 translateAll()}
function openSheet(){buildSheet();sheet.classList.add('on')}
function closeSheet(){if(sheet)sheet.classList.remove('on')}
addEventListener('keydown',function(e){if(e.key==='Escape')closeSheet()});
function mountButton(host,before){var b=document.createElement('button');b.type='button';b.className='kit-btn';b.id='kitBtn';b.innerHTML=PAL;b.setAttribute('title',_('Tampilan & Bahasa','Appearance & Language'));b.setAttribute('aria-label',_('Tampilan & Bahasa','Appearance & Language'));b.onclick=openSheet;if(before)host.insertBefore(b,before);else host.appendChild(b);return b}
function autoMount(){if(document.getElementById('kitBtn')||OPT.index)return;var th=document.getElementById('themeBtn')||document.getElementById('th');
 if(th){th.classList.add('kit-hide');mountButton(th.parentNode,th.nextSibling)}else{var hd=document.querySelector('header');if(hd)mountButton(hd)}}
/* ---- PWA ---- */
function registerSW(url){if(inFrame||!('serviceWorker' in navigator)||!/^https?:$/.test(location.protocol))return;try{navigator.serviceWorker.register(url).catch(function(){})}catch(e){}}
/* ---- ilustrasi contoh masukan → hasil untuk dialog bantuan (?) di semua halaman ---- */
var GL={text:'M4 7V4h16v3M9 20h6M12 4v16',file:'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6',num:'M4 9h16M4 15h16M10 3L8 21M16 3l-2 18',image:'M3 3h18v18H3zM8.5 10a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM21 15l-5-5L5 21',audio:'M9 18V5l12-2v13M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM18 19a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',video:'M2 5h14v14H2zM16 10l6-4v12l-6-4z',code:'M16 18l6-6-6-6M8 6l-6 6 6 6',key:'M15 7a4 4 0 1 1-3.5 6L3 21v-3l2-2h2v-2l4.5-4.5A4 4 0 0 1 15 7z',qr:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h3v3h-3zM20 14v7h-3M14 20h3',table:'M3 3h18v18H3zM3 9h18M3 15h18M9 3v18M15 3v18',clock:'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zM12 6v6l4 2',check:'M20 6L9 17l-5-5',list:'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',wave:'M2 12h3l3-8 4 16 3-12 2 4h5',cam:'M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',money:'M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6',link:'M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7',lock:'M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4',globe:'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zM2 12h20M12 2a15 15 0 0 1 0 20M12 2a15 15 0 0 0 0 20',palette:'M12 2a10 10 0 1 0 0 20c1.1 0 2-.9 2-2 0-.5-.2-1-.5-1.3-.3-.4-.5-.8-.5-1.3 0-1.1.9-2 2-2h2.4A4.6 4.6 0 0 0 22 11c0-5-4.5-9-10-9z',user:'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',mic:'M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3zM19 10v2a7 7 0 0 1-14 0v-2M12 19v3',scissors:'M6 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM20 4L8.1 15.9M14.5 14.5L20 20M8.1 8.1L12 12',layers:'M12 2l10 5-10 5L2 7zM2 17l10 5 10-5M2 12l10 5 10-5',zip:'M21 8l-9-5-9 5v8l9 5 9-5zM3 8l9 5 9-5M12 13v8',gauge:'M12 14l4-4M3.3 17a10 10 0 1 1 17.4 0',compass:'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zM16 8l-2 6-6 2 2-6z',dice:'M3 3h18v18H3zM8 8h.01M16 8h.01M12 12h.01M8 16h.01M16 16h.01',heart:'M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8z'};
function xh(s){return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;')}
function aside(k,lab,txt,g){return'<div class="has has-'+k+'"><svg class="hag" viewBox="0 0 24 24" aria-hidden="true"><path d="'+(GL[g]||GL.file)+'"/></svg><small>'+xh(lab)+'</small><code data-notr>'+xh(txt)+'</code></div>'}
/* art(masukan, hasil, ikonMasukan, ikonHasil): masukan/hasil = [teks ID, teks EN]; mengembalikan HTML <figure> yang sudah mengikuti bahasa aktif */
function art(i,o,gi,go){var a=_(i[0],i[1]),b=_(o[0],o[1]);return'<figure class="hart" role="img" aria-label="'+xh(_('Contoh: ','Example: ')+a.replace(/\n/g,' ')+' → '+b.replace(/\n/g,' '))+'">'+aside('i',_('Masukan','Input'),a,gi)+'<svg class="haw" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>'+aside('o',_('Hasil','Result'),b,go)+'</figure>'}
var KIT=window.KIT={P:P,_:_,art:art,reg:reg,regLang:regLang,LANGS:LANGS,set:set,apply:apply,openSheet:openSheet,closeSheet:closeSheet,mountButton:mountButton,openCard:openCard,onchange:function(f){hooks.push(f)},translate:translateAll,registerSW:registerSW,onsearch:null,tr:function(s){return trStr(s)},inFrame:inFrame};
function boot(){/*@DICT*/apply();startObs();autoMount();if(inFrame){try{window.parent.postMessage({kit:'hello'},'*')}catch(e){}}
 var m=/[#&]t=([^&]+)/.exec(location.hash);if(m)openCard(decodeURIComponent(m[1]));if(OPT.sw)registerSW(OPT.sw)}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot);else boot();
})();

