// Spot window chrome. The desktop program adds this to every page it
// shows, so the window has a title bar and can be moved and resized even
// though the operating system's own frame is switched off.
(() => {
  if (window.top !== window || window.__maChrome || !window.ipc) return;
  window.__maChrome = true;
  const send = (m) => window.ipc.postMessage('win:' + m);
  const H = 34;

  const build = () => {
    // Make room for the bar. Pages read --titlebar to place floating things.
    const page = new CSSStyleSheet();
    page.replaceSync(`html { box-sizing: border-box !important; height: 100% !important; padding-top: ${H}px !important; --titlebar: ${H}px; }`);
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
      button { width: 12px; height: 12px; padding: 0; border: 0; border-radius: 50%; display: grid; place-items: center; cursor: default;
        box-shadow: inset 0 0 0 .5px rgb(0 0 0 / .25); }
      button svg { width: 12px; height: 12px; opacity: 0; fill: none; stroke-width: 1.25; stroke-linecap: round; }
      .c svg { stroke: #4d0000; } .m svg { stroke: #995700; } .z svg { fill: #006500; stroke: none; }
      .lights:hover svg { opacity: 1; }
      button:active { filter: brightness(.8); }
      .c { background: #ff5f57; } .m { background: #febc2e; } .z { background: #28c840; }
      .away button { background: #3a3a3f; }
      .away .bar { color: #6f6f76; }
      .edge { position: absolute; pointer-events: auto; }
      .n { top: 0; left: 8px; right: 8px; height: 4px; cursor: ns-resize; } .s { bottom: 0; left: 8px; right: 8px; height: 4px; cursor: ns-resize; }
      .w { left: 0; top: 8px; bottom: 8px; width: 4px; cursor: ew-resize; } .e { right: 0; top: 8px; bottom: 8px; width: 4px; cursor: ew-resize; }
      .nw { left: 0; top: 0; width: 8px; height: 8px; cursor: nwse-resize; } .se { right: 0; bottom: 0; width: 10px; height: 10px; cursor: nwse-resize; }
      .ne { right: 0; top: 0; width: 8px; height: 8px; cursor: nesw-resize; } .sw { left: 0; bottom: 0; width: 8px; height: 8px; cursor: nesw-resize; }
      .full .edge { display: none; }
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
    root.append(wrap);
    document.documentElement.append(host);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build); else build();
})();
