const $=s=>document.querySelector(s);
const tabs=[...document.querySelectorAll('[role="tab"]')];
function setPlatform(platform,focus=false){
 tabs.forEach(tab=>{const selected=tab.id==='tab-'+platform;tab.setAttribute('aria-selected',String(selected));tab.tabIndex=selected?0:-1;$('#'+tab.getAttribute('aria-controls')).hidden=!selected;if(selected&&focus)tab.focus()});
}
tabs.forEach((tab,index)=>{
 tab.addEventListener('click',()=>setPlatform(tab.id.replace('tab-','')));
 tab.addEventListener('keydown',e=>{const index=tabs.indexOf(tab);if(['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){e.preventDefault();let next=e.key==='Home'?0:e.key==='End'?tabs.length-1:(index+(e.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length;setPlatform(tabs[next].id.replace('tab-',''),true)}});
});
document.querySelectorAll('[data-install]').forEach(b=>b.addEventListener('click',()=>{setPlatform(b.dataset.install);$('#cai-dat').scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});history.replaceState(null,'','#cai-dat')}));
const ua=navigator.userAgent;
const detectedOS=navigator.userAgentData?.platform||navigator.platform||'';
const mobile=/Android|iPhone|iPad|iPod/i.test(ua)||(/Mac/i.test(detectedOS+' '+ua)&&navigator.maxTouchPoints>1);
const platform=mobile?null:/Win/i.test(detectedOS+' '+ua)?'windows':/Mac/i.test(detectedOS+' '+ua)?'macos':null;
if(platform){
 const preferredCard=$('#card-'+platform);
 preferredCard.parentElement.prepend(preferredCard);
 const preferredTab=$('#tab-'+platform);
 preferredTab.parentElement.prepend(preferredTab);
 tabs.splice(0,tabs.length,...document.querySelectorAll('[role="tab"]'));
 $('#quick-download').href=preferredCard.querySelector('.download-link').href;$('#quick-download').classList.add('download-link');$('#quick-download').dataset.platform=platform==='windows'?'Windows':'macOS';
 $('#quick-download span').textContent=platform==='windows'?'Tải TiFa cho Windows':'Tải TiFa cho Mac';
 $('#os-hint').textContent=preferredCard.querySelector('.os-type').textContent+' · '+preferredCard.querySelector('.file-info div span').textContent;
 $('#recommended-'+platform).hidden=false;$('#card-'+platform).classList.add('is-recommended');setPlatform(platform);
}else if(mobile){$('#os-hint').textContent='Dùng máy tính Windows hoặc Mac để cài TiFa.';$('#mobile-notice').hidden=false;}
let timer;
function toast(text){clearTimeout(timer);$('#toast').textContent=text;$('#toast').hidden=false;timer=setTimeout(()=>{$('#toast').hidden=true},6500);}
document.querySelectorAll('.download-link').forEach(a=>a.addEventListener('click',()=>{toast('Đang mở tệp tải từ GitHub. Nếu chưa tải được, dùng liên kết “trang phát hành GitHub” bên dưới.')}));
const menu=$('#menu-toggle');menu.addEventListener('click',()=>{let expanded=menu.getAttribute('aria-expanded')==='true';menu.setAttribute('aria-expanded',String(!expanded));$('#main-nav').classList.toggle('is-open',!expanded)});
$('#main-nav').querySelectorAll('a').forEach(a=>a.addEventListener('click',()=>{menu.setAttribute('aria-expanded','false');$('#main-nav').classList.remove('is-open')}));
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&menu.getAttribute('aria-expanded')==='true'){menu.setAttribute('aria-expanded','false');$('#main-nav').classList.remove('is-open');menu.focus()}});

const errorSearch=$('#error-search'),errorItems=[...document.querySelectorAll('[data-error-group]')];
let errorGroup='all';
const normalizeText=t=>t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d');
function filterErrors(){
 const query=normalizeText(errorSearch.value).trim();let visible=0;
 errorItems.forEach(item=>{const match=(errorGroup==='all'||item.dataset.errorGroup===errorGroup)&&normalizeText(item.textContent).includes(query);item.hidden=!match;if(match)visible++;});
 $('#error-count').textContent=`${visible} / ${errorItems.length} tình huống phù hợp`;$('#error-empty').hidden=visible>0;
}
errorSearch.addEventListener('input',filterErrors);
document.querySelectorAll('[data-error-filter]').forEach(button=>button.addEventListener('click',()=>{errorGroup=button.dataset.errorFilter;document.querySelectorAll('[data-error-filter]').forEach(b=>b.setAttribute('aria-pressed',String(b===button)));filterErrors()}));
filterErrors();

// Links shared with a team should reveal the right guide, even on a fresh page.
function revealGuide(hash){
 const guide=document.getElementById(hash.slice(1));
 if(guide?.matches('details.match-guide')) guide.open=true;
}
document.querySelectorAll('a[href^="#"]').forEach(link=>{
 link.addEventListener('click',()=>revealGuide(link.hash));
});
window.addEventListener('hashchange',()=>revealGuide(location.hash));
revealGuide(location.hash);
