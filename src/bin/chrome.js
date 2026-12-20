// Spot window chrome. The desktop program adds this to every page it
// shows, so the window has a title bar and can be moved and resized even
// though the operating system's own frame is switched off. Under the title
// bar it also shows a slim bar when an update for Spot is available.
(() => {
  if (window.top !== window || window.__maChrome || !window.ipc) return;
  window.__maChrome = true;
  const send = (m) => window.ipc.postMessage('win:' + m);
  const app = (m) => window.ipc.postMessage('app:' + m);
  const H = 34;
  // Height of the update bar, which is only there while it has something to say.
  const UH = 30;

  const build = () => {
    // Make room for the bar. Pages read --titlebar to place floating things.
    const page = new CSSStyleSheet();
    const reserve = (px) => page.replaceSync(`html:root { box-sizing: border-box !important; height: 100% !important; padding-top: ${px}px !important; --titlebar: ${px}px !important; }`);
    reserve(H);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, page];

    const host = document.createElement('div');
    host.style.cssText = 'position:fixed;inset:0;z-index:2147483647;pointer-events:none';
    const root = host.attachShadow({ mode: 'closed' });
    const css = new CSSStyleSheet();
    css.replaceSync(`
      * { box-sizing: border-box; }
      .bar { position: absolute; top: 0; left: 0; right: 0; height: ${H}px; pointer-events: auto; display: flex; align-items: center;
        background: #0a0a0c; border-bottom: 1px solid rgb(255 255 255 / .07);
        font: 600 13px -apple-system, "SF Pro Text", "Inter", "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif; color: #d9d9de; user-select: none; }
      .title { position: absolute; left: 90px; right: 90px; text-align: center; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; pointer-events: none; }
      .lights { display: flex; gap: 8px; padding: 0 12px; height: 100%; align-items: center; }
      .lights button { width: 12px; height: 12px; padding: 0; border: 0; border-radius: 50%; display: grid; place-items: center; cursor: default;
        box-shadow: inset 0 0 0 .5px rgb(0 0 0 / .25); }
      button svg { width: 12px; height: 12px; opacity: 0; fill: none; stroke-width: 1.25; stroke-linecap: round; }
      .c svg { stroke: #4d0000; } .m svg { stroke: #995700; } .z svg { fill: #006500; stroke: none; }
      .lights:hover svg { opacity: 1; }
      .lights button:active { filter: brightness(.8); }
      .c { background: #ff5f57; } .m { background: #febc2e; } .z { background: #28c840; }
      .away .lights button { background: #3a3a3f; }
      .away .bar { color: #6f6f76; }
      .edge { position: absolute; pointer-events: auto; }
      .n { top: 0; left: 8px; right: 8px; height: 4px; cursor: ns-resize; } .s { bottom: 0; left: 8px; right: 8px; height: 4px; cursor: ns-resize; }
      .w { left: 0; top: 8px; bottom: 8px; width: 4px; cursor: ew-resize; } .e { right: 0; top: 8px; bottom: 8px; width: 4px; cursor: ew-resize; }
      .nw { left: 0; top: 0; width: 8px; height: 8px; cursor: nwse-resize; } .se { right: 0; bottom: 0; width: 10px; height: 10px; cursor: nwse-resize; }
      .ne { right: 0; top: 0; width: 8px; height: 8px; cursor: nesw-resize; } .sw { left: 0; bottom: 0; width: 8px; height: 8px; cursor: nesw-resize; }
      .full .edge { display: none; }
      .upd { position: absolute; top: ${H}px; left: 0; right: 0; height: ${UH}px; pointer-events: auto; display: none; align-items: center; gap: 8px; padding: 0 10px 0 14px;
        background: #1c1e33; border-bottom: 1px solid rgb(88 101 242 / .4);
        font: 500 12.5px -apple-system, "SF Pro Text", "Inter", "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif; color: #e6e7f5; user-select: none; }
      .upd.on { display: flex; }
      .upd.bad { background: #2e1614; border-bottom-color: rgb(255 69 58 / .4); color: #ffc9c4; }
      .upd .msg { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .upd button { flex: none; height: 21px; padding: 0 10px; border: 0; border-radius: 6px; font: inherit; color: #fff; background: rgb(255 255 255 / .12); cursor: pointer; }
      .upd button:hover { background: rgb(255 255 255 / .2); }
      .upd button.go { background: #5865f2; }
      .upd button.go:hover { filter: brightness(1.1); }
      .upd button:focus-visible { outline: 2px solid rgb(88 101 242 / .7); outline-offset: 1px; }
      .upd .line { position: absolute; left: 0; bottom: -1px; height: 2px; width: 0; background: #5865f2; transition: width .2s; }
    `);
    root.adoptedStyleSheets = [css];

    const wrap = document.createElement('div');
    const el = (tag, cls, parent) => { const e = document.createElement(tag); e.className = cls; parent.append(e); return e; };
    const bar = el('div', 'bar', wrap);
    const lights = el('div', 'lights', bar);
    // The symbols macOS shows on hover. The green one is two triangles that
    // point out to the top-right and bottom-left corners, or back in when the
    // window is maximised.
    const ZOOM_OUT = 'M4.3 2.9H9.1V7.7ZM2.9 4.3V9.1H7.7Z', ZOOM_IN = 'M6.4 2.4V5.6H9.6ZM5.6 9.6V6.4H2.4Z';
    const glyphs = { c: 'M3.9 3.9l4.2 4.2M8.1 3.9l-4.2 4.2', m: 'M3.1 6h5.8', z: ZOOM_OUT };
    const paths = {};
    const light = (cls, label, cmd) => {
      const b = el('button', cls, lights);
      b.title = label; b.setAttribute('aria-label', label);
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', '0 0 12 12');
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', glyphs[cls]);
      svg.append(path); b.append(svg); paths[cls] = { b, path };
      b.addEventListener('mousedown', (e) => e.stopPropagation());
      b.addEventListener('click', () => send(cmd));
    };
    light('c', 'Close', 'close');
    light('m', 'Minimise', 'min');
    light('z', 'Maximise', 'max');
    const title = el('div', 'title', bar);
    const setTitle = () => { title.textContent = document.title || 'Spot'; };
    setTitle();
    const t = document.querySelector('title');
    if (t) new MutationObserver(setTitle).observe(t, { childList: true, characterData: true, subtree: true });

    bar.addEventListener('mousedown', (e) => { if (e.button === 0 && e.detail === 1) send('drag'); });
    bar.addEventListener('dblclick', () => send('max'));
    const dirs = { n: 'North', s: 'South', e: 'East', w: 'West', ne: 'NorthEast', nw: 'NorthWest', se: 'SouthEast', sw: 'SouthWest' };
    for (const [cls, dir] of Object.entries(dirs)) {
      el('div', 'edge ' + cls, wrap).addEventListener('mousedown', (e) => { if (e.button === 0) { e.preventDefault(); send('resize:' + dir); } });
    }
    const state = () => {
      const full = window.outerWidth >= screen.availWidth && window.outerHeight >= screen.availHeight;
      wrap.classList.toggle('full', full);
      paths.z.path.setAttribute('d', full ? ZOOM_IN : ZOOM_OUT);
      paths.z.b.title = full ? 'Restore' : 'Maximise'; paths.z.b.setAttribute('aria-label', paths.z.b.title);
      wrap.classList.toggle('away', !document.hasFocus());
    };
    window.addEventListener('resize', state); window.addEventListener('focus', state); window.addEventListener('blur', state);
    state();

    // The update bar. The program puts what it knows in window.__spotUpdate
    // and then sends a "spot-update" event.
    const upd = el('div', 'upd', wrap);
    upd.setAttribute('role', 'status');
    const msg = el('div', 'msg', upd);
    const acts = el('span', '', upd);
    acts.style.cssText = 'display:flex;gap:6px;flex:none';
    const line = el('div', 'line', upd);
    let shown = '';
    const update = () => {
      const u = window.__spotUpdate;
      // A check in between keeps what is shown, so the bar does not blink.
      if (u && u.state === 'checking') return;
      let text = '', buttons = [], bad = false, pct = 0;
      if (u && typeof u === 'object' && !u.later) {
        const latest = typeof u.latest === 'string' ? u.latest.slice(0, 20) : '';
        if (u.state === 'available' && latest) {
          text = 'Spot ' + latest + ' is available';
          // On someone else's server (canSet is false) the program only
          // downloads: a page it does not trust cannot make it restart.
          buttons = [[!u.installed ? 'Get it' : u.canSet ? 'Update now' : 'Download', 'install', true], ['Later', 'later']];
        } else if (u.state === 'downloading') {
          pct = Math.max(0, Math.min(100, Number(u.progress) || 0));
          text = 'Downloading update… ' + pct + '%';
        } else if (u.state === 'ready' && (u.canSet || u.canAskRestart)) {
          text = 'Update ready';
          buttons = [['Restart now', 'install', true], ['Later', 'later']];
        } else if (u.state === 'ready') {
          text = u.auto ? 'Update ready. It installs when you quit Spot.' : 'Update ready. Finish it on Spot’s start screen.';
          buttons = [['Later', 'later']];
        } else if (u.state === 'error') {
          text = (typeof u.error === 'string' && u.error.slice(0, 200)) || 'The update did not work.';
          buttons = [['Try again', u.installed && latest ? 'install' : 'check', true], ['Later', 'later']];
          bad = true;
        }
      }
      // Draw again only when something changed, so a button is not
      // replaced under the mouse while the download counts up.
      const key = text + '|' + bad + '|' + buttons.map((b) => b[0] + b[1]).join(',');
      line.style.width = pct + '%';
      if (key === shown) return;
      shown = key;
      msg.textContent = text;
      upd.classList.toggle('on', !!text);
      upd.classList.toggle('bad', bad);
      acts.replaceChildren();
      for (const [label, cmd, main] of buttons) {
        const b = el('button', main ? 'go' : '', acts);
        b.type = 'button';
        b.textContent = label;
        b.addEventListener('click', () => app('update:' + cmd));
      }
      reserve(text ? H + UH : H);
    };
    window.addEventListener('spot-update', update);
    update();
    app('update:state');
    root.append(wrap);
    document.documentElement.append(host);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build); else build();
})();
