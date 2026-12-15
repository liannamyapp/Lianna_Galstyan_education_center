import { botByKey } from "@/lib/agent/core";
import { PLANS, botWorks, isPlan } from "@/lib/agent/plans";
import { siteUrl } from "@/lib/seo";

export const dynamic = "force-dynamic";

const js = (v: unknown) => JSON.stringify(v).replace(/</g, "\\u003c");
const esc = (v: string) => v.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));

/** Chat window shown inside the iframe that widget.js opens on the client's website (and in the owner's test tab). */
export async function GET(req: Request, { params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const bot = await botByKey(key);
  if (!bot) return new Response("Not found", { status: 404 });

  // only the client's own sites (and our dashboard) may show the chat
  const own = new URL(siteUrl()).origin;
  const hosts = bot.domains.split(/[\s,]+/).map((h) => h.trim().replace(/^https?:\/\//, "").replace(/\/.*$/, "")).filter((h) => /^[a-z0-9.*-]+(:\d+)?$/i.test(h));
  const ancestors = hosts.length ? [`'self'`, own, ...hosts.flatMap((h) => [`https://${h}`, `http://${h}`])].join(" ") : "*";

  const color = /^#[0-9a-f]{6}$/i.test(bot.color) ? bot.color : "#0f2440";
  const branding = !bot.internal && PLANS[isPlan(bot.plan) ? bot.plan : "start"].branding;
  const cfg = { key: bot.publicKey, name: bot.name, business: bot.businessName, welcome: bot.welcome, works: botWorks(bot), branding, site: own };

  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(bot.name)}</title>
<style>
*{box-sizing:border-box}html,body{margin:0;height:100%;font:15px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,"Noto Sans Armenian",sans-serif;color:#1b2330;background:#fff}
#app{display:flex;flex-direction:column;height:100%}
header{display:flex;align-items:center;gap:10px;padding:14px 16px;background:${color};color:#fff}
.av{width:38px;height:38px;border-radius:50%;background:rgba(255,255,255,.18);display:flex;align-items:center;justify-content:center;font-weight:700}
header b{display:block;font-size:15.5px}header small{opacity:.8;font-size:12.5px}
header button{margin-left:auto;background:none;border:0;color:#fff;font-size:22px;cursor:pointer;width:36px;height:36px;border-radius:50%}
#log{flex:1;overflow-y:auto;padding:16px;display:flex;flex-direction:column;gap:10px;background:#f6f5f2}
.m{max-width:84%;padding:10px 13px;border-radius:16px;white-space:pre-wrap;word-wrap:break-word}
.bot{align-self:flex-start;background:#fff;border:1px solid #e7e2d6;border-bottom-left-radius:5px}
.user{align-self:flex-end;background:${color};color:#fff;border-bottom-right-radius:5px}
.typing{align-self:flex-start;color:#7a8190;font-size:13px;padding:4px 6px}
form{display:flex;gap:8px;padding:12px;border-top:1px solid #ece7dc;background:#fff}
textarea{flex:1;resize:none;border:1px solid #d9d0bd;border-radius:12px;padding:10px 12px;font:inherit;min-height:44px;max-height:120px;outline:none}
textarea:focus{border-color:${color}}
form button{border:0;border-radius:12px;background:${color};color:#fff;font-weight:600;padding:0 16px;cursor:pointer;min-width:48px}
form button:disabled{opacity:.5}
.off{padding:22px;text-align:center;color:#6b7280}
.brand{text-align:center;font-size:11.5px;color:#8a8f99;padding:0 0 8px;background:#fff}.brand a{color:#8a8f99}
</style></head><body><div id="app">
<header><div class="av">${esc(bot.name.slice(0, 1).toUpperCase())}</div><div><b>${esc(bot.name)}</b><small>${esc(bot.businessName)}</small></div><button type="button" id="x" aria-label="Close">×</button></header>
<div id="log" aria-live="polite"></div>
<form id="f"><textarea id="q" rows="1" maxlength="1500"></textarea><button id="b" type="submit" aria-label="Send">➤</button></form>
${branding ? `<div class="brand">⚡ <a href="${own}/hy/services/alta-agent" target="_blank" rel="noopener">ALTA Agent</a></div>` : ""}
</div><script>
(function(){
var C=${js(cfg)};
var L=(new URLSearchParams(location.search).get('lang')||navigator.language||'hy').slice(0,2);L=L==='ru'||L==='en'?L:'hy';
var T={hy:{hi:'Բարև Ձեզ 👋 Ինչո՞վ կարող եմ օգնել։',ph:'Գրեք հաղորդագրություն…',typing:'Գրում է…',off:'Չատը ժամանակավորապես հասանելի չէ։',err:'Չհաջողվեց ուղարկել, փորձեք նորից։'},
ru:{hi:'Здравствуйте 👋 Чем могу помочь?',ph:'Напишите сообщение…',typing:'Печатает…',off:'Чат временно недоступен.',err:'Не удалось отправить, попробуйте ещё раз.'},
en:{hi:'Hello 👋 How can I help you?',ph:'Type a message…',typing:'Typing…',off:'The chat is temporarily unavailable.',err:'Could not send, please try again.'}}[L];
var log=document.getElementById('log'),q=document.getElementById('q'),f=document.getElementById('f'),b=document.getElementById('b');
q.placeholder=T.ph;
document.getElementById('x').onclick=function(){parent.postMessage('alta-agent-close','*')};
if(window.parent===window)document.getElementById('x').style.display='none';
var tk,K='alta_agent_'+C.key;
try{tk=localStorage.getItem(K)}catch(e){}
if(!tk||!/^[A-Za-z0-9_-]{20,64}$/.test(tk)){var a=new Uint8Array(24);crypto.getRandomValues(a);tk=btoa(String.fromCharCode.apply(null,a)).replace(/\\+/g,'-').replace(/\\//g,'_').replace(/=+$/,'');try{localStorage.setItem(K,tk)}catch(e){}}
var seen={},last=null,pend=[];
function add(role,text,id,at){if(id){if(seen[id])return;seen[id]=1;if(at)last=at;for(var i=0;i<pend.length;i++){if(pend[i]===role+'|'+text){pend.splice(i,1);return}}}else if(role==='user'||C.local)pend.push(role+'|'+text);var d=document.createElement('div');d.className='m '+role;d.textContent=text;log.appendChild(d);log.scrollTop=log.scrollHeight}
if(!C.works){log.innerHTML='<div class="off">'+T.off+'</div>';f.style.display='none';return}
add('bot',C.welcome||T.hi);
function poll(){fetch(C.site+'/api/agent/chat?k='+encodeURIComponent(C.key)+'&t='+tk+(last?'&after='+encodeURIComponent(last):'')).then(function(r){return r.json()}).then(function(j){(j.messages||[]).forEach(function(m){add(m.role,m.body,m.id,m.at)})}).catch(function(){})}
poll();setInterval(function(){if(!document.hidden)poll()},6000);
q.addEventListener('keydown',function(e){if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();f.requestSubmit()}});
f.onsubmit=function(e){e.preventDefault();var t=q.value.trim();if(!t||b.disabled)return;q.value='';add('user',t);b.disabled=true;
var ty=document.createElement('div');ty.className='typing';ty.textContent=T.typing;log.appendChild(ty);log.scrollTop=log.scrollHeight;
fetch(C.site+'/api/agent/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({k:C.key,t:tk,message:t})})
.then(function(r){return r.json().then(function(j){return{ok:r.ok,j:j}})}).then(function(x){ty.remove();if(x.ok){if(x.j.reply){pend.push('bot|'+x.j.reply);var d=document.createElement('div');d.className='m bot';d.textContent=x.j.reply;log.appendChild(d);log.scrollTop=log.scrollHeight}setTimeout(poll,300)}else add('bot',T.err)})
.catch(function(){ty.remove();add('bot',T.err)}).finally(function(){b.disabled=false;q.focus()})};
})();
</script></body></html>`;
  return new Response(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Content-Security-Policy": `frame-ancestors ${ancestors}`,
      "Referrer-Policy": "no-referrer",
    },
  });
}
