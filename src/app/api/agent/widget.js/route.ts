import { siteUrl } from "@/lib/seo";

export const dynamic = "force-static";
export const revalidate = 3600;

/**
 * The one-line installer for clients' websites:
 *   <script src="https://altaacademy.am/api/agent/widget.js" data-key="…" async></script>
 * It only draws a round button and opens our chat page in an iframe, so the client's site styles never clash with it.
 */
export function GET() {
  const origin = siteUrl();
  const js = `(function(){
  if (window.__altaAgent) return; window.__altaAgent = 1;
  var s = document.currentScript || document.querySelector('script[data-key][src*="/api/agent/widget.js"]');
  if (!s) return;
  var key = s.getAttribute('data-key'); if (!key) return;
  var color = s.getAttribute('data-color') || '#0f2440';
  var side = s.getAttribute('data-position') === 'left' ? 'left' : 'right';
  var base = ${JSON.stringify(origin)};
  var open = false, frame = null;
  var btn = document.createElement('button');
  btn.type = 'button'; btn.setAttribute('aria-label', 'Chat');
  btn.style.cssText = 'position:fixed;bottom:20px;' + side + ':20px;z-index:2147483646;width:60px;height:60px;border-radius:50%;border:0;cursor:pointer;box-shadow:0 8px 28px rgba(0,0,0,.25);display:flex;align-items:center;justify-content:center;background:' + color + ';transition:transform .2s';
  var chatIcon = '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>';
  var closeIcon = '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>';
  btn.innerHTML = chatIcon;
  btn.onmouseenter = function(){ btn.style.transform = 'scale(1.06)'; };
  btn.onmouseleave = function(){ btn.style.transform = ''; };
  function size(){
    if (!frame) return;
    var small = window.innerWidth < 520;
    frame.style.cssText = 'position:fixed;z-index:2147483647;border:0;background:#fff;box-shadow:0 18px 50px rgba(0,0,0,.28);' +
      (small ? 'left:0;right:0;bottom:0;width:100%;height:calc(100% - 70px);border-radius:16px 16px 0 0;' : 'bottom:92px;' + side + ':20px;width:380px;height:min(620px,calc(100vh - 120px));border-radius:18px;') +
      (open ? '' : 'display:none;');
  }
  btn.onclick = function(){
    open = !open;
    if (!frame) {
      frame = document.createElement('iframe');
      frame.title = 'Chat'; frame.allow = 'clipboard-write';
      frame.src = base + '/api/agent/embed/' + encodeURIComponent(key) + '?host=' + encodeURIComponent(location.hostname) + '&lang=' + encodeURIComponent((s.getAttribute('data-lang') || document.documentElement.lang || '').slice(0,2));
      document.body.appendChild(frame);
    }
    size();
    btn.innerHTML = open ? closeIcon : chatIcon;
  };
  window.addEventListener('resize', size);
  window.addEventListener('message', function(e){ if (e.origin === base && e.data === 'alta-agent-close' && open) btn.onclick(); });
  (document.body ? Promise.resolve() : new Promise(function(r){ document.addEventListener('DOMContentLoaded', r); })).then(function(){ document.body.appendChild(btn); if (/[?&]chat=1(&|$)/.test(location.search)) btn.onclick(); });
})();`;
  return new Response(js, { headers: { "Content-Type": "application/javascript; charset=utf-8", "Cache-Control": "public, max-age=3600", "Access-Control-Allow-Origin": "*" } });
}
