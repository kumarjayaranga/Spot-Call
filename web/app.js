'use strict';
// Spot client. Plain JavaScript, no build step, no dependencies.
// Anything typed by a user is put on the page with text nodes only, never
// as HTML, so a message can not inject markup or scripts.
(() => {

// ---- small helpers --------------------------------------------------------
const $ = (s, r = document) => r.querySelector(s);
const NS = 'http://www.w3.org/2000/svg';

function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  if (props) for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k === 'style') el.style.cssText = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el) el[k] = v;
    else el.setAttribute(k, v);
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

const ICONS = {
  pip: 'M10 20H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v4M13 13h9v7h-9zM6 8l4 4m-4 0h4V8',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7zM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0z',
  keyboard: 'M2 5h20v14H2zM6 9h.1M10 9h.1M14 9h.1M18 9h.1M6 12h.1M10 12h.1M14 12h.1M18 12h.1M8 15h8',
  signal: 'M4 20v-3h1v3zM9 20v-7h1v7zM14 20V9h1v11zM19 20V4h1v16z',
  hash: 'M4 9h16M4 15h16M10 3 8 21M16 3l-2 18',
  lock: 'M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4',
  clock: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zM12 6v6l4 2',
  timer: 'M10 2h4M12 14l3-3M12 6a8 8 0 1 0 0 16 8 8 0 0 0 0-16z',
  volume: 'M11 5 6 9H2v6h4l5 4V5zM15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14',
  mic: 'M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3zM19 10v2a7 7 0 0 1-14 0v-2M12 19v3',
  micOff: 'M2 2l20 20M9 9v3a3 3 0 0 0 5.1 2.1M15 9.3V5a3 3 0 0 0-5.7-1.3M19 10v2a7 7 0 0 1-.6 2.8M5 10v2a7 7 0 0 0 11 5.7M12 19v3',
  head: 'M3 14v-2a9 9 0 0 1 18 0v2M3 14h3a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1H5a2 2 0 0 1-2-2v-4zM21 14h-3a1 1 0 0 0-1 1v4a1 1 0 0 0 1 1h1a2 2 0 0 0 2-2v-4z',
  headOff: 'M2 2l20 20M3 14v-2a9 9 0 0 1 2-5.6M8 4a9 9 0 0 1 13 8v2M3 14h3a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1H5a2 2 0 0 1-2-2v-4zM21 14h-3M21 14v4',
  sliders: 'M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M16 4v4M10 10v4M18 16v4',
  plus: 'M12 5v14M5 12h14',
  send: 'M22 2 11 13M22 2l-7 20-4-9-9-4 20-7z',
  clip: 'M21 11.5l-8.6 8.6a5.5 5.5 0 0 1-7.8-7.8l8.6-8.6a3.7 3.7 0 0 1 5.2 5.2l-8.6 8.6a1.8 1.8 0 0 1-2.6-2.6l7.9-7.9',
  reply: 'M9 14 4 9l5-5M4 9h10a6 6 0 0 1 6 6v4',
  edit: 'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5z',
  trash: 'M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 11v5M14 11v5',
  x: 'M18 6 6 18M6 6l12 12',
  play: 'M8 5.5v13l11-6.5z',
  check: 'M20 6 9 17l-5-5',
  users: 'M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM23 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8',
  menu: 'M3 6h18M3 12h18M3 18h18',
  leave: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  file: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6',
  shield: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z',
  crown: 'M2 19h20M3 7l4.5 5L12 5l4.5 7L21 7l-2 9H5L3 7z',
  link: 'M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1',
  home: 'M3 12 12 3l9 9M5 10v10h14V10',
  camera: 'M23 7l-7 5 7 5V7zM3 5h11a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z',
  cameraOff: 'M16 16v1a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h2M10.7 5H14a2 2 0 0 1 2 2v3.3l1 1L23 7v10M1 1l22 22',
  screen: 'M3 4h18a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM8 21h8M12 17v4M12 14V8M9 11l3-3 3 3',
  screenOff: 'M3 4h18a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM8 21h8M12 17v4M9.5 8l5 5M14.5 8l-5 5',
  fullscreen: 'M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3',
  shrink: 'M8 3v3a2 2 0 0 1-2 2H3M21 8h-3a2 2 0 0 1-2-2V3M3 16h3a2 2 0 0 1 2 2v3M16 21v-3a2 2 0 0 1 2-2h3',
  rotate: 'M21 3v6h-6M20.5 13.5A8.5 8.5 0 1 1 18.4 6L21 9',
  flip: 'M20 7h-3l-2-3H9L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2zM8.6 12.6a3.5 3.5 0 0 1 6.2-1.3M15.4 13.9a3.5 3.5 0 0 1-6.2 1.3M15.2 9.2v2.3h-2.3M8.8 17.3V15h2.3',
  more: 'M5 11a1 1 0 1 0 0 2 1 1 0 0 0 0-2zM12 11a1 1 0 1 0 0 2 1 1 0 0 0 0-2zM19 11a1 1 0 1 0 0 2 1 1 0 0 0 0-2z',
  ban: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zM4.9 4.9l14.2 14.2',
  volumeX: 'M11 5 6 9H2v6h4l5 4V5zM22 9l-6 6M16 9l6 6',
  download: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3',
  user: 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  bell: 'M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0',
  sun: 'M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z',
  refresh: 'M21 12a9 9 0 1 1-3-6.7M21 3v6h-6',
  info: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zM12 16v-4M12 8h.01',
};
function icon(name, size = 18) {
  const svg = document.createElementNS(NS, 'svg');
  const set = (k, v) => svg.setAttribute(k, v);
  set('viewBox', '0 0 24 24'); set('width', size); set('height', size);
  set('fill', 'none'); set('stroke', 'currentColor'); set('stroke-width', '2');
  set('stroke-linecap', 'round'); set('stroke-linejoin', 'round'); set('class', 'ic');
  const p = document.createElementNS(NS, 'path');
  p.setAttribute('d', ICONS[name] || '');
  svg.append(p);
  return svg;
}

const LS = {
  get(k, d) { try { const v = localStorage.getItem('ma.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('ma.' + k, JSON.stringify(v)); } catch { /* storage full or blocked */ } },
  del(k) { try { localStorage.removeItem('ma.' + k); } catch { /* ignore */ } },
};

const desktop = !!(window.ipc && typeof window.ipc.postMessage === 'function');
const ipc = (msg) => { try { window.ipc.postMessage(msg); } catch { /* not in the desktop program */ } };

// ---- state ----------------------------------------------------------------
const savedPrefs = LS.get('prefs', {}) || {};
const prefs = Object.assign({
  calm: false, notify: false, mic: '', members: true,
  voiceQ: 'standard', nc: 'strong', enhance: true, ec: true, agc: true, callVolume: 100,
  cam: '', camRes: '720', camFps: 30, stats: false, hearSelf: true,
  screenRes: '1080', screenFps: 30, screenAudio: true, onlyVideo: false, hideIp: false, late: 10,
}, savedPrefs);
// Settings saved by earlier versions: one "quality" choice held both size and speed.
(() => {
  // Before 0.5.3 Strong did not work and Standard was the default: move
  // everyone who had not turned noise cancellation off to RNNoise once.
  if ((savedPrefs.ncv || 0) < 2) { if (prefs.nc === 'standard') prefs.nc = 'strong'; prefs.ncv = 2; }
  if (savedPrefs.nc == null && typeof savedPrefs.ns === 'boolean') prefs.nc = savedPrefs.ns ? 'standard' : 'off';
  if (savedPrefs.camRes == null && savedPrefs.camQ != null) {
    const old = { 360: ['360', 15], 480: ['480', 30], 720: ['720', 30], 1080: ['1080', 30] }[savedPrefs.camQ];
    if (old) { prefs.camRes = old[0]; prefs.camFps = old[1]; }
  }
  if (savedPrefs.screenRes == null && savedPrefs.screenQ != null) {
    const m = /^(\d+)p(\d+)$/.exec(String(savedPrefs.screenQ));
    if (m) { prefs.screenRes = m[1]; prefs.screenFps = Number(m[2]); }
  }
  delete prefs.ns; delete prefs.camQ; delete prefs.screenQ;
})();

const VOICE_Q = { low: ['Low (24 kbps)', 24000], standard: ['Standard (64 kbps)', 64000], high: ['High (128 kbps)', 128000], best: ['Best (256 kbps)', 256000] };
const NC_MODES = [['off', 'Off'], ['standard', 'Standard'], ['strong', 'Strong (AI, RNNoise)']];
// Size and frame rate are kept on any connection; there is no bit rate to
// choose, because every picture gets as many bits as it needs (see LATE).
const CAM_RES = {
  360: { label: '360p', w: 640, h: 360 },
  480: { label: '480p', w: 854, h: 480 },
  720: { label: '720p (HD)', w: 1280, h: 720 },
  1080: { label: '1080p (Full HD)', w: 1920, h: 1080 },
  1440: { label: '1440p (2K)', w: 2560, h: 1440 },
  2160: { label: '4K', w: 3840, h: 2160 },
};
const SCREEN_RES = {
  720: { label: '720p', w: 1280, h: 720 },
  1080: { label: '1080p (Full HD)', w: 1920, h: 1080 },
  1440: { label: '1440p (2K)', w: 2560, h: 1440 },
  2160: { label: '4K', w: 3840, h: 2160 },
  source: { label: 'Source quality' },
};
const CAM_FPS = [15, 30, 60];
// An iPhone or iPad: only there does a touch screen come without a direct way
// to the camera's pictures. Each one is then a copy, and Safari ends a page
// that takes too much memory, so size times speed has a limit.
const SMALL = !window.MediaStreamTrackProcessor && (matchMedia('(pointer: coarse)').matches || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform)));
const SMALL_MAX = 1920 * 1080 * 30;
const SMALL_NOTE = 'In Safari on an iPhone or iPad the limit is 1080p at 30 FPS, or 720p at 60. More can use up the memory and close the page.';
const camCost = (res, fps) => CAM_RES[res].w * CAM_RES[res].h * fps;
const camSizes = () => Object.entries(CAM_RES).filter(([k]) => !SMALL || camCost(k, 30) <= SMALL_MAX).map(([k, v]) => [k, v.label]);
const camRates = () => CAM_FPS.filter((f) => !SMALL || camCost(prefs.camRes, f) <= SMALL_MAX).map((f) => [f, f + ' FPS']);
// Brings the saved choice within the limit.
function camFit() {
  if (!SMALL) return;
  if (!CAM_RES[prefs.camRes]) prefs.camRes = '720';
  if (!camSizes().some(([k]) => k === String(prefs.camRes))) prefs.camRes = '1080';
  if (!camRates().some(([f]) => f === Number(prefs.camFps))) prefs.camFps = 30;
}
camFit();
// After another size was chosen, the speeds that go with it.
function camRateList(row) {
  if (!SMALL) return;
  camFit();
  const s = row.querySelector('select');
  s.replaceChildren(...camRates().map(([v, t]) => h('option', { value: v }, t)));
  s.value = String(prefs.camFps);
}
// A page that Safari ended says nothing. So while the camera runs, a mark is
// kept; one that is still there when the page loads means it ended that way.
const CAM_MARK = 'spot.cam';
function camMark() {
  if (!SMALL) return;
  try {
    if ((V.cam || V.camWant) && !document.hidden) sessionStorage.setItem(CAM_MARK, '1'); else sessionStorage.removeItem(CAM_MARK);
  } catch { /* no storage here */ }
}
function camAfterCrash() {
  if (!SMALL) return;
  try { if (!sessionStorage.getItem(CAM_MARK)) return; sessionStorage.removeItem(CAM_MARK); } catch { return; }
  const was = camCost(prefs.camRes, prefs.camFps), next = [['720', 30], ['480', 30], ['360', 15]].find(([r, f]) => camCost(r, f) < was);
  if (next) { [prefs.camRes, prefs.camFps] = next; applyPrefs(); }
  toast('The page closed while your camera was on, probably because the phone ran out of memory.'
    + (next ? ' Your camera is now set to ' + next[0] + 'p at ' + next[1] + ' FPS.' : ''), true, { ms: 12000 });
}
// What happens to your camera and screen when a connection is too slow for
// them: they arrive later, at most this many seconds, or (0) stay live and
// get less sharp.
const LATE = [[0, 'No delay'], [10, 'Up to 10 seconds'], [30, 'Up to 30 seconds']];
const lateMs = () => (LATE.some(([v]) => v === Number(prefs.late)) ? Number(prefs.late) : 10) * 1000;
const lateNote = () => (lateMs()
  ? 'On a slow connection your picture arrives up to ' + lateMs() / 1000 + ' seconds late, and every picture stays sharp.'
  : 'Your picture stays live. On a slow connection it gets less sharp, or moves less smoothly, for everyone watching.');
function applyLate() { if (hub.w) hub.w.postMessage({ t: 'late', ms: lateMs() }); }
// A phone or tablet: no mouse.
const touchy = () => matchMedia('(pointer: coarse)').matches;
const SCREEN_FPS = [15, 30, 60, 120];
// An ideal, never a minimum or maximum. The picker runs before we can query
// the selected monitor. Some browsers echo the ideal as the track setting.
const SOURCE_FPS_HINT = 480;
const pickFps = (list, v, d) => (list.includes(Number(v)) ? Number(v) : d);
function camQ() {
  const r = CAM_RES[prefs.camRes] || CAM_RES[720], fps = pickFps(CAM_FPS, prefs.camFps, 30);
  return { w: r.w, h: r.h, fps };
}
function sourceRate(track) {
  // After applyConstraints(), settings can still show the previous preset.
  // Capabilities describe what the original capture can supply.
  const rate = track?.getCapabilities?.()?.frameRate?.max;
  return rate > 0 ? rate : SOURCE_FPS_HINT;
}
function screenQ() {
  // Keep the user's last fixed FPS for when they switch back to a preset.
  if (prefs.screenRes === 'source') return { source: true, w: 0, h: 0, fps: null };
  const r = SCREEN_RES[prefs.screenRes] || SCREEN_RES[1080];
  const fps = pickFps(SCREEN_FPS, prefs.screenFps, 30);
  return { w: r.w, h: r.h, fps };
}
// A running screen share keeps the size and frame rate it was started with:
// the browser can only make the picture smaller or drop frames afterwards.
// True when Settings now ask for more than that.
function screenNeedsRestart() {
  const cap = V.screen && V.screenCap;
  if (!cap || cap.source) return false;
  if (prefs.screenRes === 'source') return true;
  const { w, fps } = screenQ();
  // cap.small: the shared screen was smaller than the limit anyway, so a higher one changes nothing.
  const bigger = !cap.small && w > cap.w;
  return fps > cap.fps || bigger;
}
const SHARE_AGAIN = 'Stop sharing and share again to lift the original capture limits.';
const SOURCE_NOTE = 'Playback depends on capture, encoding and the viewer’s device. Check Connection diagnostics for live rates.';
function paintScreenQuality(fpsRow, now, again) {
  const select = fpsRow.querySelector('select');
  const source = prefs.screenRes === 'source';
  if (select.disabled !== source) {
    select.disabled = source;
    if (source) select.append(h('option', { value: 'source', selected: true }, 'Source FPS'));
    else {
      select.querySelector('[value="source"]').remove();
      select.value = String(prefs.screenFps);
    }
  }
  const st = V.screen?.getSettings?.();
  now.hidden = !(st && st.width);
  if (!now.hidden) {
    const q = screenQ(), out = hub.stats?.sending[2];
    const capture = 'Capture ' + st.width + ' × ' + st.height + (out ? ' · ' + fpsText(out.fresh) : '');
    const upload = out?.idle ? 'Waiting for viewers' : out?.w && out.h ? 'Sending ' + pictureText(out) : '';
    now.textContent = capture + (q.w && st.width < q.w && st.height < q.h ? '. That is the full size of what you share.' : '')
      + (upload ? ' · ' + upload : '');
  }
  again.hidden = !screenNeedsRestart();
}
// Volume (0 to 300) and "muted for me" for each person, kept on this
// device: their voice (vol, mute) and their screen share's sound (svol, smute).
const heard = LS.get('heard', {}) || {};
const vol300 = (v) => (Number.isFinite(v) ? Math.max(0, Math.min(300, v)) : 100);
function heardOf(uid) {
  const x = heard[uid] || {};
  return { vol: vol300(x.vol), mute: !!x.mute, svol: vol300(x.svol), smute: !!x.smute };
}
function setHeard(uid, patch) {
  const next = Object.assign(heardOf(uid), patch);
  if (next.vol === 100 && !next.mute && next.svol === 100 && !next.smute) delete heard[uid]; else heard[uid] = next;
  LS.set('heard', heard);
}

const S = {
  token: LS.get('token', null), ws: null, retry: 500, retryTimer: 0, pingTimer: 0,
  me: 0, server: { name: 'Spot' }, users: new Map(), online: new Set(),
  channels: [], last: {}, read: {}, mentions: {}, cur: null, msgs: new Map(),
  voice: [], ice: [], turn: null, maxUpload: 25, httpsPort: null, port: 7777, lanIp: null,
  pending: [], replyTo: null, draft: null, typing: new Map(), rid: 1, waiting: new Map(), ready: false,
};
const V = {
  resume: null, callId: null, reconnects: 0,
  channel: null, stream: null, peers: new Map(), muted: false, deaf: false, joining: false, ctx: null, meters: new Map(), timer: 0, speaking: new Set(),
  // Microphone: `stream` is the microphone as opened, `chain` Spot's own
  // processing (see buildMic) and `sent` the track the others receive.
  chain: null, sent: null, micBusy: false, micAgain: false, micReopen: false,
  bus: null,           // where everything heard is mixed, in the sound engine `ctx`
  pop: null,           // the open per-person volume popover
  // Camera and screen share (local tracks and preview streams).
  cam: null, camStream: null, camBusy: false, screen: null, screenAudio: null, screenStream: null, screenBusy: false,
  camWant: false,      // the user wants the camera on (also while it is still opening)
  camGen: 0,           // bumped on every camera start/stop, so a late camera answer can tell it is stale
  camAgain: false,     // a camera start was asked for while one was opening; run it after
  facing: '', flip: false, // phones: which side's camera was asked for
  full: null, turns: new Map(), // the tile filling the window without real full screen; how tiles were turned by hand
  onDevices: null,     // refills the device lists while Settings is open
  gen: 0,              // bumped on every teardown, so a late camera/screen answer can tell the call is gone
  stage: false,        // the call view is showing instead of the chat
  watching: { cam: new Set(), screen: new Set() }, // only for the current call and share
  viewQuality: new Map(), pip: null, panel: null,
  focus: null,         // key of the tile shown large, or null for the grid
  tiles: new Map(),    // key ('u<id>' person, 's<id>' screen) -> { el, video, av, label, ... }
};
const CTRL = {};       // call buttons, made once in wire() and updated in place

const me = () => S.users.get(S.me);
const rank = (u) => ({ owner: 3, admin: 2, member: 1 }[u && u.role] || 0);
const staff = () => rank(me()) >= 2;
const uname = (id) => (S.users.get(id) || {}).name || 'Unknown';
const hue = (id) => (Number(id) * 137.508) % 360;
const channel = (id) => S.channels.find((c) => c.id === id);
// The server's voice list has no fixed order; sort it so rows and tiles stay put.
const byUser = (a, b) => a.user - b.user;

function applyPrefs() {
  document.documentElement.classList.toggle('calm', !!prefs.calm);
  $('#app').classList.toggle('no-members', !prefs.members);
  LS.set('prefs', prefs);
}

// ---- toasts, banner, dialogs ------------------------------------------------
// opts: { ms, action: { label, run }, replace: an earlier toast to take the place of }.
function toast(text, bad, opts) {
  opts = opts || {};
  const t = h('div', { class: 'toast' + (bad ? ' bad' : '') + (opts.action ? ' act' : '') }, h('span', null, text),
    opts.action && h('button', { class: 'btn small', type: 'button', onclick: () => { t.remove(); opts.action.run(); } }, opts.action.label));
  if (opts.replace && opts.replace.isConnected) opts.replace.replaceWith(t); else $('#toasts').append(t);
  setTimeout(() => t.remove(), opts.ms || (bad ? 6000 : 3500));
  return t;
}
function banner(text) {
  const b = $('#banner');
  b.hidden = !text;
  b.textContent = text || '';
}

function dialog(title, build, opts = {}) {
  if (typeof closeQuality === 'function') closeQuality();
  const close = () => { veil.remove(); document.removeEventListener('keydown', onKey); if (opts.onClose) opts.onClose(); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  const body = h('div', { class: 'stack' });
  const box = h('section', { class: 'glass dialog' + (opts.wide ? ' wide' : ''), role: 'dialog', 'aria-modal': 'true' },
    title && h('header', null, h('h3', null, title), h('button', { class: 'ibtn', type: 'button', title: 'Close', onclick: close }, icon('x'))),
    body);
  const veil = h('div', { class: 'veil', onmousedown: (e) => { if (e.target === veil) close(); } }, box);
  build(body, close);
  $('#layer').append(veil);
  document.addEventListener('keydown', onKey);
  const first = box.querySelector('input:not([type=checkbox]), textarea, select');
  if (first) first.focus();
  return close;
}

function confirmBox(title, text, okLabel, onOk) {
  dialog(title, (body, close) => {
    body.append(
      h('p', null, text),
      h('div', { class: 'end' },
        h('button', { class: 'btn', type: 'button', onclick: close }, 'Cancel'),
        h('button', { class: 'btn danger', type: 'button', onclick: () => { close(); onOk(); } }, okLabel)));
  });
}

async function copyText(text, label) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const t = h('textarea', { value: text, style: 'position:fixed;opacity:0' });
    document.body.append(t); t.select();
    try { document.execCommand('copy'); } catch { /* nothing more to try */ }
    t.remove();
  }
  toast((label || 'Text') + ' copied');
}

// ---- new passwords ----
// Four groups of four, without characters that look alike: about 79 bits,
// and still easy to type on a phone.
const PASS_CHARS = 'abcdefghjkmnpqrstuvwxyz23456789';
function newPassword() {
  const out = [], n = PASS_CHARS.length, top = 256 - 256 % n;
  // Bytes past the last full round would make some characters more likely.
  while (out.length < 16) for (const b of crypto.getRandomValues(new Uint8Array(32))) if (b < top && out.length < 16) out.push(PASS_CHARS[b % n]);
  return out.join('').replace(/(.{4})(?!$)/g, '$1-');
}
// A field for choosing a password, with a button that makes one up. What it
// made is shown, and can be copied: nobody could sign in again with a password
// they never saw. Hidden again with input.mask().
function passMaker(input) {
  const note = h('small', { class: 'pass-note', role: 'status', hidden: true }, 'Save this password before you go on. Spot cannot show it again.');
  const copy = h('button', { class: 'btn small', type: 'button', hidden: true, onclick: () => copyText(input.value, 'Password') }, 'Copy');
  const make = h('button', { class: 'btn small', type: 'button', title: 'Make up a strong password', onclick: () => {
    input.value = newPassword(); input.type = 'text';
    copy.hidden = note.hidden = false;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    copy.focus();
  } }, 'Generate');
  const secret = input.type;
  input.mask = () => { input.type = secret; copy.hidden = note.hidden = true; };
  // Typing over it makes it the person's own again.
  input.addEventListener('input', () => { if (!copy.hidden) input.mask(); });
  return { make, copy, note };
}

// ---- avatars ----------------------------------------------------------------
function avatar(u, withStatus) {
  const name = u ? u.name : '?';
  const letters = name.trim().split(/\s+/).slice(0, 2).map((w) => [...w][0] || '').join('').toUpperCase();
  const el = h('span', { class: 'av', style: `--hue:${hue(u ? u.id : 0)}`, 'aria-hidden': 'true' }, letters);
  if (u && u.avatar) {
    // Shown over the letters; if it cannot load, the letters stay.
    const img = h('img', { src: '/avatars/' + encodeURIComponent(u.avatar), alt: '' });
    img.addEventListener('error', () => img.remove());
    el.append(img);
  }
  if (withStatus && u) el.append(h('i', { class: 'status' + (S.online.has(u.id) ? ' on' : '') }));
  return el;
}

// ---- HTTP -------------------------------------------------------------------
async function api(path, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (S.token) headers.Authorization = 'Bearer ' + S.token;
  let res;
  try {
    res = await fetch(path, { method: body ? 'POST' : 'GET', headers, body: body ? JSON.stringify(body) : undefined });
  } catch {
    throw new Error('Could not reach the server.');
  }
  let data = {};
  try { data = await res.json(); } catch { /* empty body */ }
  if (!res.ok) throw new Error(data.error || 'Something went wrong (' + res.status + ').');
  return data;
}

// A picture cut to a 256 × 256 square from its middle, small enough to send.
async function squarePicture(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, no) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => no(new Error('Spot cannot read that picture. Use a PNG, JPEG, WebP or GIF file.'));
      i.src = url;
    });
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    if (!side) throw new Error('That picture is empty.');
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, 256, 256);
    for (const [type, q] of [['image/webp', 0.9], ['image/png'], ['image/jpeg', 0.85]]) {
      const b = await new Promise((r) => c.toBlob(r, type, q));
      if (b && b.type === type && b.size <= 500 * 1024) return b;
    }
    throw new Error('Could not use that picture.');
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Sends your profile picture (or removes it with no picture).
async function savePicture(blob) {
  let res;
  try {
    res = await fetch('/api/avatar', { method: 'POST', headers: { Authorization: 'Bearer ' + S.token, 'Content-Type': blob ? blob.type : 'application/octet-stream' }, body: blob || '' });
  } catch {
    throw new Error('Could not reach the server.');
  }
  let data = {};
  try { data = await res.json(); } catch { /* empty body */ }
  if (!res.ok) throw new Error(data.error || (res.status === 413 ? 'That picture is too large.' : 'Something went wrong (' + res.status + ').'));
  return data;
}

// Where calls look for a way through. The host's call relay is used when two
// PCs cannot reach each other directly; a member who joined with the invite
// code reaches it at this page's own address (the invite tunnel).
function iceServers() {
  const list = [];
  if (S.ice.length) list.push({ urls: S.ice });
  if (S.turn) list.push({ urls: S.turn.urls.replace('{page}', location.host), username: S.turn.username, credential: S.turn.credential });
  return list;
}
// With "Hide my IP in calls" on, only the host's relay is used. No other path
// is even looked for, so there is no address to send, and no falling back to a
// direct connection: without a relay the call does not connect.
function rtcConfig() {
  const c = { iceServers: iceServers(), bundlePolicy: 'max-bundle' };
  if (prefs.hideIp) { c.iceTransportPolicy = 'relay'; c.iceServers = c.iceServers.filter((s) => s.credential); }
  return c;
}

// ---- sign in ----------------------------------------------------------------
let authMode = 'login', authLocked = false, authMaker = null;
// The changeable part of an invite link: this server may ask new people for it.
let authLinked = false, linkKey = '';
const keyIn = (text) => (/[-=]([0-9a-f]{24})(?![0-9a-z])/i.exec(text) || ['', ''])[1].toLowerCase();
const readHash = () => { if (location.hash.startsWith('#join')) linkKey = keyIn(location.hash) || linkKey; };
function setAuthMode(mode) {
  if (mode !== authMode) {
    // A made-up password belongs to a new account, and must not stay unseen.
    if (!authMaker.copy.hidden) $('#authPass').value = '';
    $('#authPass').mask();
  }
  authMode = mode;
  $('#tabLogin').classList.toggle('on', mode === 'login');
  $('#tabRegister').classList.toggle('on', mode === 'register');
  $('#authInviteRow').hidden = !(authLocked && mode === 'register');
  $('#authLinkRow').hidden = !(authLinked && !linkKey && mode === 'register');
  $('#authPass').autocomplete = mode === 'register' ? 'new-password' : 'current-password';
  authMaker.make.hidden = mode !== 'register';
  $('#authGo').textContent = mode === 'register' ? 'Create account' : 'Sign in';
  $('#authError').hidden = true;
}

async function showAuth() {
  S.ready = false;
  $('#app').hidden = true;
  $('#auth').hidden = false;
  banner('');
  $('#authSwitch').hidden = !desktop;
  let setup = false;
  try {
    const info = await api('/api/info');
    $('#authServer').textContent = info.name === 'Spot' ? '' : info.name;
    $('#authServer').hidden = info.name === 'Spot';
    setup = info.setup;
    authLocked = !!info.locked; authLinked = !!info.link;
  } catch { /* the form still works; errors show on submit */ }
  const hint = $('#authHint');
  hint.hidden = !setup;
  if (setup) hint.textContent = 'This server is new. The first account has to be made on the host PC, and it becomes the owner.';
  readHash();
  setAuthMode(setup || location.hash.startsWith('#join') ? 'register' : 'login');
  $('#authName').focus();
}

async function submitAuth(e) {
  e.preventDefault();
  const btn = $('#authGo'), err = $('#authError');
  err.hidden = true; btn.disabled = true;
  $('#authPass').type = 'password'; // browsers only offer to save a password from such a field
  try {
    const body = { name: $('#authName').value, password: $('#authPass').value };
    if (authMode === 'register') {
      // It may have been set after this page was opened.
      const info = await api('/api/info');
      authLocked = !!info.locked; authLinked = !!info.link;
      if (authLinked) {
        if (!$('#authLinkRow').hidden) linkKey = keyIn($('#authLink').value);
        if (!linkKey) { setAuthMode('register'); $('#authLink').focus(); throw new Error('Paste the current invite link first.'); }
        body.link = linkKey;
      }
      if (authLocked && $('#authInviteRow').hidden) { setAuthMode('register'); $('#authInvite').focus(); throw new Error('This server now asks for an invite password.'); }
      $('#authInviteRow').hidden = !authLocked;
      if (authLocked) body.invite = $('#authInvite').value;
    }
    const r = await api(authMode === 'register' ? '/api/register' : '/api/login', body);
    S.token = r.token; LS.set('token', r.token);
    $('#authPass').value = $('#authInvite').value = '';
    $('#authPass').mask();
    if (location.hash) history.replaceState(null, '', location.pathname);
    connect();
  } catch (ex) {
    // Replaced since: ask for the new one here.
    if (/invite link no longer/.test(ex.message)) { linkKey = ''; $('#authLink').value = ''; setAuthMode('register'); $('#authLink').focus(); }
    err.textContent = ex.message; err.hidden = false;
  }
  btn.disabled = false;
}

function signOut(tellServer) {
  if (tellServer && S.token) api('/api/logout', {}).catch(() => {});
  dropAllPending(); // stops uploads that are still running; first, while the connection can still say so
  S.token = null; LS.del('token');
  voiceTeardown();
  const ws = S.ws; S.ws = null;
  if (ws) ws.close();
  clearTimeout(S.retryTimer); clearInterval(S.pingTimer);
  if (settingsClose) settingsClose(); // stops its microphone test and listeners
  closePop();
  $('#layer').replaceChildren();
  showAuth();
}

// ---- socket -----------------------------------------------------------------
function send(obj) {
  if (S.ws && S.ws.readyState === 1) { S.ws.send(JSON.stringify(obj)); return true; }
  return false;
}

function request(obj) {
  return new Promise((resolve, reject) => {
    const rid = S.rid++;
    if (!send(Object.assign({ rid }, obj))) return reject(new Error('offline'));
    S.waiting.set(rid, resolve);
    setTimeout(() => { if (S.waiting.delete(rid)) reject(new Error('timeout')); }, 15000);
  });
}

function connect() {
  clearTimeout(S.retryTimer);
  const ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws');
  S.ws = ws;
  ws.onopen = () => { if (S.ws === ws) ws.send(JSON.stringify({ t: 'auth', token: S.token })); };
  let missed = 0;
  ws.onmessage = (e) => {
    if (S.ws !== ws) return;
    missed = 0;
    let m;
    try { m = JSON.parse(e.data); } catch { return; }
    const fn = ON[m.t];
    if (fn) fn(m);
  };
  ws.onclose = () => {
    if (S.ws !== ws) return;
    S.ws = null;
    clearInterval(S.pingTimer);
    if (V.channel && S.token) rememberCall();
    if (V.channel || V.joining) voiceTeardown(!!V.resume);
    if (!S.token) return;
    reconnectBanner();
    S.retry = Math.min(S.retry * 2, 15000);
    S.retryTimer = setTimeout(connect, S.retry);
  };
  // Count unanswered checks, not elapsed time in a suspended browser tab.
  // close() itself can wait indefinitely for a dead network.
  clearInterval(S.pingTimer);
  S.pingTimer = setInterval(() => {
    if (S.ws !== ws) return;
    if (++missed > 3) { ws.onclose(); ws.close(); return; }
    send({ t: 'ping' });
  }, 5000);
}

const ON = {
  auth_failed() { signOut(false); },
  pong() {},
  error(m) {
    if (V.joining) voiceTeardown();
    restoreDraft();
    syncPop(); // a refused "Mute for everyone" goes back to what the server says
    toast(m.message, true);
  },

  ready(m) {
    S.retry = 500; S.ready = true;
    S.me = m.me; S.server = m.server;
    S.users = new Map(m.users.map((u) => [u.id, u]));
    S.online = new Set(m.online);
    S.channels = m.channels; S.last = {};
    for (const [k, v] of Object.entries(m.last)) S.last[k] = v;
    S.voice = m.voice; S.ice = m.ice || []; S.turn = m.turn || null; S.media = m.media;
    S.maxUpload = m.max_upload_mb; S.httpsPort = m.https_port; S.port = m.port; S.lanIp = m.lan_ip; S.invite = m.invite; S.inviteKey = m.invite_key || '';
    if (location.hash.startsWith('#join')) history.replaceState(null, '', location.pathname);
    S.read = LS.get('read.' + S.me, {});
    S.msgs.clear(); S.mentionRe = null;
    banner('');
    $('#auth').hidden = true; $('#app').hidden = false;
    renderServer(); renderMe(); renderMembers(); renderVoiceDock();
    const saved = LS.get('chan', 0);
    const start = S.channels.find((c) => c.id === saved && c.kind === 'text') || S.channels.find((c) => c.kind === 'text');
    openChannel(start ? start.id : null);
    if (V.resume) resumeCall();
  },

  msg({ m, nonce }) {
    if (S.draft && nonce && nonce === S.draft.nonce) echoed(S.draft);
    S.last[m.channel] = m.id;
    const cache = S.msgs.get(m.channel);
    if (cache && cache.loaded) cache.list.push(m);
    const here = m.channel === S.cur;
    const box = $('#messages');
    const pinned = nearBottom();
    if (here && cache && cache.loaded) {
      const prev = cache.list[cache.list.length - 2];
      box.append(...messageNodes(m, prev));
      if (pinned || m.author === S.me) scrollBottom();
    }
    S.typing.delete(m.channel + ':' + m.author); renderTyping();
    const seen = here && !V.stage && document.hasFocus() && (pinned || m.author === S.me);
    if (seen || m.author === S.me) markRead(m.channel);
    else {
      if (mentionsMe(m)) S.mentions[m.channel] = (S.mentions[m.channel] || 0) + 1;
      notify(m);
    }
    renderChannels();
  },
  msg_edit({ m }) {
    const cache = S.msgs.get(m.channel);
    if (!cache) return;
    const i = cache.list.findIndex((x) => x.id === m.id);
    if (i < 0) return;
    cache.list[i] = m;
    if (m.channel === S.cur) renderMessages(true);
  },
  msg_delete(m) {
    const cache = S.msgs.get(m.channel);
    if (!cache) return;
    const gone = new Set(m.ids || [m.id]);
    cache.list = cache.list.filter((x) => !gone.has(x.id));
    if (m.channel === S.cur) renderMessages(true);
  },
  history(m) {
    const done = S.waiting.get(m.rid);
    if (done) { S.waiting.delete(m.rid); done(m); }
  },
  typing(m) {
    if (m.user === S.me) return;
    S.typing.set(m.channel + ':' + m.user, Date.now() + 6000);
    renderTyping();
  },
  presence(m) {
    if (m.online) S.online.add(m.user); else S.online.delete(m.user);
    renderMembers(); renderServer();
  },
  user({ user }) {
    S.users.set(user.id, user); S.mentionRe = null;
    renderMembers(); renderMe(); renderChannels(); renderStage();
    if (S.cur) renderMessages(true);
  },
  channel({ channel: c, last }) {
    // Given again after losing it: what was cached may be out of date.
    if (last != null) { S.last[c.id] = Math.max(last, S.last[c.id] || 0); S.msgs.delete(c.id); }
    const i = S.channels.findIndex((x) => x.id === c.id);
    if (i >= 0) S.channels[i] = c; else S.channels.push(c);
    renderChannels();
    if (c.id === S.cur) renderHead();
    if (c.id === V.channel) { renderVoiceDock(); renderStage(); } // renamed call
  },
  channel_delete(m) {
    if (V.resume?.channel === m.id) cancelResume();
    S.channels = S.channels.filter((c) => c.id !== m.id);
    S.msgs.delete(m.id);
    if (S.cur !== m.id) return renderChannels();
    const next = S.channels.find((c) => c.kind === 'text');
    if (!V.stage) return openChannel(next ? next.id : null);
    // The call view is showing: only swap the chat behind it, and stay in the call view.
    S.cur = next ? next.id : null;
    cancelReply();
    renderHead(); renderMessages(false); renderTyping(); renderChannels();
    if (!S.cur) return;
    LS.set('chan', S.cur);
    const cache = S.msgs.get(S.cur);
    if (!cache || !cache.loaded) loadHistory(S.cur, false);
  },
  server(m) { S.server.name = m.name; S.server.locked = m.locked; S.invite = m.invite; S.inviteKey = m.invite_key || ''; renderServer(); },

  voice(m) {
    const before = new Map(S.voice.filter((v) => v.channel === V.channel).map((v) => [v.user, v]));
    const mineWas = vstate(S.me);
    S.voice = m.list;
    // Only while you stay in the call: an entry that goes away (channel deleted) is not an unmute.
    const mineIs = vstate(S.me);
    if (V.channel && mineWas && mineIs && !!mineWas.smuted !== !!mineIs.smuted) toast(mineWas.smuted ? 'An admin unmuted you.' : 'An admin muted you for everyone.', !mineWas.smuted);
    // Local only: sending our state from here would make the server answer in a loop.
    if (V.channel) applyLocal();
    syncPop();
    if (V.channel) {
      const now = new Set(S.voice.filter((v) => v.channel === V.channel).map((v) => v.user));
      if (!now.has(S.me)) voiceTeardown();
      else {
        for (const [uid, p] of V.peers) if (!now.has(uid)) { closePeer(uid, p); beep(false); }
        for (const uid of now) if (!before.has(uid) && uid !== S.me) beep(true);
      }
    }
    hubTidy(before);
    renderChannels(); renderVoiceDock(); renderStage();
  },
  voice_joined(m) {
    // An unrelated error toast may have cancelled the join meanwhile; the
    // microphone is gone, so leave again instead of half joining.
    if (!V.stream || V.joining !== m.channel) { send({ t: 'voice_leave' }); return; }
    const resume = V.resume;
    if (resume && Date.now() >= resume.until) return cancelResume();
    forgetCall();
    V.callId = m.call_id;
    V.reconnects = resume ? V.reconnects + 1 : 0;
    V.joining = false; V.channel = m.channel;
    // The authoritative mute must apply *before* the first peer gets a track.
    if (m.smuted != null) {
      const mine = vstate(S.me);
      if (mine) mine.smuted = m.smuted;
      else S.voice.push({ user: S.me, channel: m.channel, smuted: m.smuted });
    }
    hubOpen();
    if (resume && hub.w) for (const [uid, what, id, quality] of resume.watch) {
      const v = vstate(uid);
      if (v?.channel === V.channel && id && id === v[what + '_id']) {
        V.watching[what].add(uid);
        if (quality) V.viewQuality.set(uid + '|' + what, quality);
      }
    }
    applyVoiceState();
    selfMeter();
    // The sound engine started only after the microphone chain was skipped
    // (slow sound device): build Spot's own processing now.
    if (ctxLive(V.ctx) && V.chain && !V.chain.an && (prefs.nc === 'strong' || prefs.enhance)) micRefresh(false);
    V.timer = setInterval(sampleMeters, 120);
    for (const uid of m.peers) peer(uid, true);
    beep(true);
    renderVoiceDock(); renderMe();
    showStage(resume ? resume.stage : true);
    if (resume) {
      toast(resume.sharing ? 'Voice reconnected. Turn your camera or screen share back on when ready.' : 'Voice reconnected.');
      const ctx = V.ctx;
      if (ctx && !ctxLive(ctx)) toast('Your browser paused call audio.', true, {
        ms: 20000, action: { label: 'Resume audio', run: () => { if (V.ctx === ctx) wake(ctx).then(applyHearing); } },
      });
    }
  },
  voice_moved() { voiceTeardown(); toast('Voice moved to your other window.'); },
  voice_kicked() { voiceTeardown(); toast('An admin disconnected you from voice.', true); },
  signal(m) { onSignal(m); },
};

// ---- rendering: sidebar -------------------------------------------------------
function renderServer() {
  $('#serverName').textContent = S.server.name;
  const n = S.online.size;
  $('#serverSub').textContent = n + ' online';
  document.title = titleText();
}
function titleText() {
  const unread = S.channels.filter((c) => c.kind === 'text' && isUnread(c.id)).length;
  return (unread ? '(' + unread + ') ' : '') + (S.server.name === 'Spot' ? '' : S.server.name + ' · ') + 'Spot';
}

function renderMe() {
  renderCallControls();
  const u = me();
  if (!u) return;
  $('#meCard').replaceChildren(avatar(u, true), h('div', { class: 'grow' }, h('b', null, u.name), h('span', null, u.role)));
  const mic = $('#micBtn'), deaf = $('#deafBtn');
  const gagged = !!V.channel && smuted(S.me);
  const muted = V.muted || V.deaf || gagged;
  mic.replaceChildren(icon(muted ? 'micOff' : 'mic')); mic.classList.toggle('on', muted);
  mic.classList.toggle('locked', gagged);
  mic.title = micLabel(muted, gagged);
  mic.setAttribute('aria-label', mic.title);
  deaf.replaceChildren(icon(V.deaf ? 'headOff' : 'head')); deaf.classList.toggle('on', V.deaf);
  deaf.title = V.deaf ? 'Turn sound back on' : 'Mute sound';
}

// The microphone buttons' tooltip. Muted by an admin wins: you cannot undo that yourself.
const micLabel = (muted, gagged) => (gagged ? 'Muted by an admin' : muted ? 'Unmute microphone' : 'Mute microphone');
// A small state icon with a tooltip, for the voice list and the call tiles.
function mark(name, title, cls) {
  const s = h('span', { class: 'mark' + (cls ? ' ' + cls : ''), title, role: 'img', 'aria-label': title }, icon(name, 14));
  return s;
}
// The icons that say how someone in a voice channel can be heard.
function voiceMarks(v) {
  const out = [];
  if (v.smuted) out.push(mark('ban', 'Muted by an admin', 'warn'));
  else if (v.deaf) out.push(mark('micOff', 'Muted', 'bad'), mark('headOff', 'Sound off', 'bad'));
  else if (v.muted) out.push(mark('micOff', 'Muted', 'bad'));
  if (v.user !== S.me && heardOf(v.user).mute) out.push(mark('volumeX', 'Muted for you', 'dim'));
  return out;
}

const isUnread = (id) => (S.last[id] || 0) > (S.read[id] || 0);
function markRead(id) {
  if (!id || !S.last[id]) return;
  S.mentions[id] = 0;
  if (S.read[id] === S.last[id]) return;
  S.read[id] = S.last[id];
  LS.set('read.' + S.me, S.read);
}

// ---- private, temporary and disappearing ----
const TTL_CHOICES = [[0, 'Never'], [3600, '1 hour'], [6 * 3600, '6 hours'], [86400, '1 day'], [7 * 86400, '7 days'], [30 * 86400, '30 days']];
const VANISH_CHOICES = [[0, 'Off'], [300, '5 minutes'], [3600, '1 hour'], [86400, '1 day'], [7 * 86400, '7 days']];
function spanText(sec) {
  if (sec < 3600) return Math.max(1, Math.round(sec / 60)) + ' min';
  if (sec < 86400) return Math.round(sec / 3600) + ' h';
  return Math.round(sec / 86400) + ' d';
}
// "in 3 h" until a time in milliseconds.
const until = (ms) => spanText(Math.max(60, (ms - Date.now()) / 1000));
function vanishText(sec) {
  const hit = VANISH_CHOICES.find(([v]) => v === sec);
  return hit ? hit[1] : spanText(sec);
}
// Small marks after a channel's name: temporary, disappearing messages.
function chanMarks(c) {
  const marks = [];
  if (c.expires) marks.push(h('span', { class: 'ch-mark', title: 'Temporary: deleted in ' + until(c.expires) }, icon('clock', 13)));
  if (c.vanish) marks.push(h('span', { class: 'ch-mark', title: 'Messages disappear after ' + vanishText(c.vanish) }, icon('timer', 13)));
  return marks;
}
// A message that will disappear, and when.
function vanishesAt(m) {
  const c = channel(m.channel);
  if (!c || !c.vanish || m.id < (c.vanish_from || 0)) return 0;
  return m.ts + c.vanish * 1000;
}

function renderChannels() {
  const nav = $('#channels');
  const kids = [];
  const section = (label, kind) => h('div', { class: 'sec' }, h('span', null, label),
    staff() && h('button', { class: 'ibtn small', type: 'button', title: 'New ' + kind + ' channel', onclick: () => channelDialog(null, kind) }, icon('plus', 15)));
  const editBtn = (c) => staff() && h('button', { class: 'ibtn small', type: 'button', title: 'Edit channel', onclick: (e) => { e.stopPropagation(); channelDialog(c); } }, icon('edit', 14));
  // Keys pressed on the Edit button inside a row bubble up here; only the row itself counts.
  const activate = (fn) => ({ onclick: fn, onkeydown: (e) => { if (e.target !== e.currentTarget) return; if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(); } } });

  kids.push(section('Text', 'text'));
  for (const c of S.channels.filter((c) => c.kind === 'text')) {
    // While the call view shows, the current channel is not being read.
    const showing = c.id === S.cur && !V.stage;
    const unread = !showing && isUnread(c.id);
    const count = S.mentions[c.id] || 0;
    kids.push(h('div', Object.assign({ class: 'ch' + (showing ? ' active' : '') + (unread ? ' unread' : ''), tabIndex: 0, role: 'button' }, activate(() => openChannel(c.id))),
      icon(c.private ? 'lock' : 'hash', 17), h('span', { class: 'label' }, c.name), chanMarks(c),
      count ? h('span', { class: 'count' }, count) : unread && h('i', { class: 'dot' }),
      editBtn(c)));
  }
  kids.push(section('Voice', 'voice'));
  for (const c of S.channels.filter((c) => c.kind === 'voice')) {
    const inside = S.voice.filter((v) => v.channel === c.id).sort(byUser);
    const here = V.channel === c.id;
    kids.push(h('div', Object.assign({ class: 'ch' + (here ? ' live' : '') + (here && V.stage ? ' active' : ''), tabIndex: 0, role: 'button', title: here ? 'Open call' : 'Join voice' }, activate(() => (here ? showStage(true) : voiceJoin(c.id)))),
      icon('volume', 17), h('span', { class: 'label' }, c.name), chanMarks(c), editBtn(c)));
    if (inside.length) {
      kids.push(h('div', { class: 'vusers' }, inside.map((v) => {
        // Anyone but yourself opens the volume popover.
        const other = v.user !== S.me;
        const row = h('div', Object.assign({ class: 'vu' + (V.speaking.has(v.user) ? ' speaking' : '') + (other ? ' can' : ''), dataset: { vu: v.user } },
          other ? Object.assign({ tabIndex: 0, role: 'button', title: 'Volume and mute' }, activate(() => openPop(v.user, row))) : {}),
          avatar(S.users.get(v.user)), h('span', { class: 'label' }, uname(v.user)),
          h('span', { class: 'vu-ic' },
            v.video && icon('camera', 14), v.screen && icon('screen', 14), voiceMarks(v)));
        return row;
      })));
    }
  }
  nav.replaceChildren(...kids);
  document.title = titleText();
}

function renderVoiceDock() {
  const dock = $('#voiceDock');
  dock.hidden = !V.channel;
  if (!V.channel) return;
  const c = channel(V.channel);
  CTRL.dockName.textContent = c ? c.name : '';
  renderCallControls();
}

// Sets a call button's icon, label and state without rebuilding it, so
// keyboard focus stays on it.
function setBtn(btn, ic, label, cls) {
  if (btn.dataset.ic !== ic) { btn.dataset.ic = ic; btn.replaceChildren(icon(ic, btn.dataset.size ? Number(btn.dataset.size) : 18)); }
  const shortcut = btn.getAttribute('aria-keyshortcuts');
  btn.title = shortcut ? label + ' (' + shortcut + ')' : label;
  btn.setAttribute('aria-label', label);
  for (const [k, on] of Object.entries(cls || {})) btn.classList.toggle(k, !!on);
}

function renderCallControls() {
  if (!CTRL.mic) return;
  const gagged = !!V.channel && smuted(S.me);
  const muted = V.muted || V.deaf || gagged;
  // The camera button follows what the user asked for, so a click while it opens cancels it.
  const camOn = !!(V.cam || V.camWant);
  const cam = camOn ? 'Turn off camera' : 'Turn on camera';
  const scr = V.screen ? 'Stop sharing' : 'Share screen';
  // Deafened counts as muted here; clicking then turns both off (see toggleMute).
  setBtn(CTRL.mic, muted ? 'micOff' : 'mic', micLabel(muted, gagged), { off: muted, locked: gagged });
  const silent = V.deaf || !callVolume();
  setBtn(CTRL.audio, silent ? 'headOff' : 'head', 'Call audio' + (V.deaf ? ' · Deafened' : ' · ' + callVolume() + '%'), { off: silent });
  setBtn(CTRL.cam, camOn ? 'camera' : 'cameraOff', cam, { active: camOn });
  setBtn(CTRL.screen, V.screen ? 'screenOff' : 'screen', scr, { active: !!V.screen });
  setBtn(CTRL.dockCam, camOn ? 'camera' : 'cameraOff', cam, { act: camOn });
  setBtn(CTRL.dockScreen, V.screen ? 'screenOff' : 'screen', scr, { act: !!V.screen });
  CTRL.flip.hidden = !(camOn && touchy());
  CTRL.flip.disabled = !V.cam || !!V.camBusy;
  CTRL.mic.setAttribute('aria-pressed', String(muted));
  for (const [b, on] of [[CTRL.cam, camOn], [CTRL.dockCam, camOn], [CTRL.screen, V.screen], [CTRL.dockScreen, V.screen]]) b.setAttribute('aria-pressed', String(!!on));
}

function renderMembers() {
  const list = $('#memberList');
  const all = [...S.users.values()].sort((a, b) => rank(b) - rank(a) || a.name.localeCompare(b.name));
  const groups = [
    ['Online', all.filter((u) => !u.banned && S.online.has(u.id))],
    ['Offline', all.filter((u) => !u.banned && !S.online.has(u.id))],
  ];
  if (staff()) groups.push(['Banned', all.filter((u) => u.banned)]);
  const kids = [];
  for (const [label, users] of groups) {
    if (!users.length) continue;
    kids.push(h('div', { class: 'sec' }, h('span', null, label + ' · ' + users.length)));
    for (const u of users) {
      kids.push(h('button', { class: 'member' + (S.online.has(u.id) ? '' : ' off'), type: 'button', onclick: () => memberDialog(u.id) },
        avatar(u, true), h('span', { class: 'label' }, u.name),
        u.role === 'owner' ? icon('crown', 15) : u.role === 'admin' && icon('shield', 15)));
    }
  }
  list.replaceChildren(...kids);
  renderServer();
}

// ---- rendering: messages ------------------------------------------------------
const dayKey = (ts) => new Date(ts).toDateString();
const hhmm = (ts) => new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
function dayLabel(ts) {
  const d = new Date(ts), now = new Date();
  const days = Math.round((new Date(now.toDateString()) - new Date(d.toDateString())) / 864e5);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return d.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
}
function sizeLabel(n) {
  if (n < 1024) return n + ' B';
  if (n < 1048576) return (n / 1024).toFixed(0) + ' KB';
  return (n / 1048576).toFixed(1) + ' MB';
}

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function mentionSource() {
  if (!S.mentionRe) {
    const names = [...S.users.values()].map((u) => u.name).sort((a, b) => b.length - a.length).map(esc);
    S.mentionRe = '@(?:everyone' + (names.length ? '|' + names.join('|') : '') + ')';
  }
  return S.mentionRe;
}
function mentionsMe(m) {
  const u = me();
  if (!u || m.author === S.me || !m.content.includes('@')) return false;
  return new RegExp('@(?:everyone|' + esc(u.name) + ')(?![\\p{L}\\p{N}])', 'iu').test(m.content);
}

// Turns message text into safe DOM nodes: code, bold, italic, strike,
// links and @mentions. Nothing here ever parses HTML.
function rich(text) {
  const frag = document.createDocumentFragment();
  text.split(/```(?:[a-zA-Z0-9]*\n)?([\s\S]*?)```/g).forEach((part, i) => {
    if (i % 2) frag.append(h('pre', null, h('code', null, part.replace(/\n$/, ''))));
    else if (part) inline(part, frag);
  });
  return frag;
}
function inline(text, out) {
  const re = new RegExp('(`[^`\\n]+`)|(\\*\\*[^*\\n]+?\\*\\*)|(\\*[^*\\s][^*\\n]*?\\*)|(~~[^~\\n]+?~~)|(https?:\\/\\/[^\\s<>"\'`]+)|(' + mentionSource() + ')(?![\\p{L}\\p{N}])', 'giu');
  let last = 0, m;
  while ((m = re.exec(text))) {
    if (m.index > last) out.append(text.slice(last, m.index));
    last = re.lastIndex;
    const wrap = (tag, cut) => { const el = h(tag); inline(m[0].slice(cut, -cut), el); out.append(el); };
    if (m[1]) out.append(h('code', null, m[1].slice(1, -1)));
    else if (m[2]) wrap('strong', 2);
    else if (m[3]) wrap('em', 1);
    else if (m[4]) wrap('s', 2);
    else if (m[5]) {
      let url = m[5], tail = '';
      const t = url.match(/[.,!?;:)\]]+$/);
      if (t) { tail = t[0]; url = url.slice(0, -tail.length); }
      let ok = false;
      try { ok = /^https?:$/.test(new URL(url).protocol); } catch { /* not a link */ }
      out.append(ok ? h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, url) : url, tail);
    } else out.append(h('span', { class: 'at' }, m[0]));
  }
  if (last < text.length) out.append(text.slice(last));
}

const fileUrl = (f) => '/files/' + f.id + '/' + encodeURIComponent(f.name);
// The desktop program reports downloads itself (see the 'spot-download'
// listener in wire); a browser shows its own download bar.
const downloadNote = (f) => { if (!desktop) toast('Downloading ' + f.name + '…'); };
const fileChip = (f) => h('a', { class: 'file', href: fileUrl(f), download: f.name, title: 'Download ' + f.name, onclick: () => downloadNote(f) }, icon('file', 26),
  h('div', null, h('b', null, f.name), h('small', null, sizeLabel(f.size))), icon('download', 18));
function filesEl(files) {
  return h('div', { class: 'files' }, files.map((f) => {
    const url = fileUrl(f);
    if (/^image\/(png|jpeg|gif|webp)$/.test(f.mime)) {
      const img = h('img', { src: url, alt: f.name, loading: 'lazy' });
      const stick = nearBottom();
      img.addEventListener('load', () => { if (stick) scrollBottom(); });
      const link = h('a', { class: 'img', href: url, title: 'Open ' + f.name, onclick: (e) => { e.preventDefault(); lightbox(f); } }, img);
      // A file named .png that is not really a picture shows as a plain download.
      img.addEventListener('error', () => link.replaceWith(fileChip(f)));
      return link;
    }
    if (isVideo(f)) {
      // First frame as a preview; it plays in the viewer.
      const v = h('video', { src: url + '#t=0.1', preload: 'metadata', muted: true, playsInline: true });
      const link = h('a', { class: 'img vid', href: url, title: 'Play ' + f.name, onclick: (e) => { e.preventDefault(); lightbox(f); } },
        v, h('span', { class: 'vid-play' }, icon('play', 26)));
      v.addEventListener('error', () => link.replaceWith(fileChip(f)));
      return link;
    }
    return fileChip(f);
  }));
}
const isVideo = (f) => /^video\/(mp4|webm|ogg)$/.test(f.mime);
// Full-window viewer for a picture or video: fits the window at any size,
// closes with Escape, the close button or a click outside the picture.
function lightbox(f) {
  const old = document.querySelector('.viewer');
  if (old) old.remove();
  const url = fileUrl(f);
  const close = () => { if (media.pause) media.pause(); veil.remove(); document.removeEventListener('keydown', onKey, true); if (back && back.focus) back.focus(); };
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  const back = document.activeElement;
  const media = isVideo(f)
    ? h('video', { src: url, controls: true, autoplay: true, playsInline: true })
    : h('img', { src: url, alt: f.name });
  const stage = h('div', { class: 'viewer-stage', onclick: (e) => { if (e.target === stage) close(); } }, media);
  const veil = h('div', { class: 'viewer', role: 'dialog', 'aria-modal': 'true', 'aria-label': f.name },
    h('header', { class: 'viewer-bar' },
      h('b', { title: f.name }, f.name), h('small', null, sizeLabel(f.size)), h('span', { class: 'grow' }),
      h('a', { class: 'btn small', href: url, download: f.name, onclick: () => downloadNote(f) }, icon('download', 15), 'Download'),
      h('button', { class: 'ibtn', type: 'button', title: 'Close', 'aria-label': 'Close', onclick: close }, icon('x'))),
    stage);
  $('#layer').append(veil);
  document.addEventListener('keydown', onKey, true);
  veil.querySelector('.viewer-bar button').focus();
}

const isHead = (m, prev) => !prev || prev.author !== m.author || !!m.reply || m.ts - prev.ts > 5 * 60000 || dayKey(prev.ts) !== dayKey(m.ts);
function messageNodes(m, prev) {
  const out = [];
  if (!prev || dayKey(prev.ts) !== dayKey(m.ts)) out.push(h('div', { class: 'day' }, dayLabel(m.ts)));
  out.push(messageEl(m, isHead(m, prev)));
  return out;
}

function messageEl(m, head) {
  const u = S.users.get(m.author);
  const mine = m.author === S.me;
  const el = h('article', { class: 'msg' + (head ? ' head' : '') + (mentionsMe(m) ? ' mention' : ''), dataset: { id: m.id } });
  if (m.reply) {
    el.append(h('div', { class: 'reply-ref', title: 'Go to message', onclick: () => jumpTo(m.reply.id) },
      icon('reply', 13), h('b', null, uname(m.reply.author)), h('span', null, m.reply.text)));
  }
  if (head) {
    const av = avatar(u);
    av.addEventListener('click', () => memberDialog(m.author));
    el.append(av);
  } else {
    el.append(h('time', { class: 'gutter' }, hhmm(m.ts)));
  }
  const body = h('div', { class: 'body' });
  if (head) {
    body.append(h('header', null,
      h('b', { class: 'name', style: `--h:${hue(m.author)}`, onclick: () => memberDialog(m.author) }, u ? u.name : 'Unknown'),
      u && u.role !== 'member' && h('span', { class: 'badge' }, u.role),
      h('time', { title: new Date(m.ts).toLocaleString() }, hhmm(m.ts)),
      vanishesAt(m) > 0 && h('span', { class: 'vanish', title: 'Disappears ' + new Date(vanishesAt(m)).toLocaleString() }, icon('timer', 12))));
  }
  if (m.content) {
    const t = h('div', { class: 'text' }, rich(m.content));
    if (m.edited) t.append(h('span', { class: 'edited', title: new Date(m.edited).toLocaleString() }, ' (edited)'));
    body.append(t);
  }
  if (m.files && m.files.length) body.append(filesEl(m.files));
  const acts = h('div', { class: 'actions' },
    h('button', { class: 'ibtn', type: 'button', title: 'Reply', onclick: () => setReply(m) }, icon('reply', 16)),
    m.content && h('button', { class: 'ibtn', type: 'button', title: 'Copy text', onclick: () => copyText(m.content, 'Message') }, icon('copy', 16)),
    mine && h('button', { class: 'ibtn', type: 'button', title: 'Edit', onclick: () => startEdit(m, el) }, icon('edit', 16)),
    (mine || staff()) && h('button', { class: 'ibtn', type: 'button', title: 'Delete', onclick: () => confirmBox('Delete message', 'This message will be removed for everyone. This cannot be undone.', 'Delete', () => send({ t: 'delete', channel: m.channel, id: m.id })) }, icon('trash', 16)));
  el.append(body, acts);
  return el;
}

function renderMessages(keepScroll) {
  const box = $('#messages');
  const top = box.scrollTop, pinned = nearBottom();
  const cache = S.msgs.get(S.cur);
  if (!S.cur) { box.replaceChildren(h('div', { class: 'empty' }, 'There are no text channels yet.')); return; }
  if (!cache || !cache.loaded) { box.replaceChildren(h('div', { class: 'empty' }, 'Loading messages…')); return; }
  // Rebuilding would throw away an edit in progress, so note it and reopen it below.
  const open = box.querySelector('.msg.editing textarea');
  const keep = open && { id: open.dataset.id, ch: open.dataset.ch, text: open.value, at: open.selectionStart, focus: document.activeElement === open };
  const kids = [];
  if (cache.more) kids.push(h('div', { class: 'empty' }, 'Scroll up for older messages'));
  else {
    const c = channel(S.cur);
    kids.push(h('div', { class: 'intro' }, h('div', { class: 'big' }, icon(c && c.private ? 'lock' : 'hash', 22)),
      h('h3', null, 'Welcome to ' + (c && c.private ? '' : '#') + (c ? c.name : '')),
      h('p', null, c && c.private ? 'This is the very beginning of this private channel. Only its members and the staff can see it.' : 'This is the very beginning of this channel.')));
    if (S.invite) kids.push(h('div', { class: 'invite-row' }, h('span', null, 'Send friends the invite link. It works on any network, with or without Spot installed.'),
      h('button', { class: 'btn small primary', type: 'button', onclick: () => copyText(invitePage(S.invite), 'Invite link') }, 'Copy invite link')));
  }
  let prev = null;
  for (const m of cache.list) { kids.push(...messageNodes(m, prev)); prev = m; }
  box.replaceChildren(...kids);
  // Message ids may repeat across channels, so the channel must match too.
  const em = keep && String(S.cur) === keep.ch && cache.list.find((x) => String(x.id) === keep.id);
  const el = em && box.querySelector('[data-id="' + em.id + '"]');
  if (el) startEdit(em, el, keep);
  if (keepScroll && !pinned) box.scrollTop = top; else scrollBottom();
}

const nearBottom = () => { const b = $('#messages'); return b.scrollHeight - b.scrollTop - b.clientHeight < 90; };
const scrollBottom = () => { const b = $('#messages'); b.scrollTop = b.scrollHeight; };

function jumpTo(id) {
  const el = $('#messages').querySelector('[data-id="' + id + '"]');
  if (!el) return toast('That message is further back. Scroll up to load it.');
  el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
}

function renderHead() {
  const c = channel(S.cur);
  $('#chMark').replaceChildren(icon(c && c.private ? 'lock' : 'hash', 20));
  $('#chName').textContent = c ? c.name : 'No channel';
  const notes = [];
  if (c && c.private) notes.push('Private');
  if (c && c.expires) notes.push('Deleted in ' + until(c.expires));
  if (c && c.vanish) notes.push('Messages disappear after ' + vanishText(c.vanish));
  $('#chTopic').textContent = c ? [notes.join(' · '), c.topic].filter(Boolean).join(' — ') : '';
  $('#input').placeholder = c ? 'Message #' + c.name : 'Message';
  $('#composer').hidden = !c;
}

async function loadHistory(id, older) {
  let cache = S.msgs.get(id);
  if (!cache) { cache = { list: [], more: true, loaded: false, loading: false }; S.msgs.set(id, cache); }
  if (cache.loading || (older && !cache.more)) return;
  cache.loading = true;
  try {
    const before = older && cache.list.length ? cache.list[0].id : undefined;
    const r = await request({ t: 'history', channel: id, before });
    cache.more = r.more;
    cache.list = older ? r.messages.concat(cache.list) : r.messages;
    cache.loaded = true;
    if (id === S.cur) {
      const box = $('#messages');
      const fromBottom = box.scrollHeight - box.scrollTop;
      renderMessages(false);
      if (older) box.scrollTop = box.scrollHeight - fromBottom;
    }
  } catch { /* reconnect will reload */ }
  cache.loading = false;
}

function openChannel(id) {
  // Keep memory small: only the newest page of the channel we leave is kept.
  const old = S.msgs.get(S.cur);
  if (old && S.cur !== id && old.list.length > 50) { old.list = old.list.slice(-50); old.more = true; }
  S.cur = id;
  if (id) LS.set('chan', id);
  setStage(false); // back to the chat; a running call carries on
  cancelReply();
  $('#app').classList.remove('show-side');
  renderHead(); renderChannels(); renderMessages(false); renderTyping();
  if (!id) return;
  const cache = S.msgs.get(id);
  if (!cache || !cache.loaded) loadHistory(id, false);
  markRead(id); renderChannels();
  if (matchMedia('(min-width: 701px)').matches) $('#input').focus();
}

function renderTyping() {
  const now = Date.now(), names = [];
  for (const [k, until] of S.typing) {
    if (until < now) { S.typing.delete(k); continue; }
    const [ch, uid] = k.split(':').map(Number);
    if (ch === S.cur) names.push(uname(uid));
  }
  $('#typing').textContent = !names.length ? '' :
    names.length === 1 ? names[0] + ' is typing…' :
    names.length < 4 ? names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1] + ' are typing…' : 'Several people are typing…';
}
setInterval(renderTyping, 2000);

function notify(m) {
  if (!prefs.notify || !('Notification' in window) || Notification.permission !== 'granted') return;
  // Only when the window is not in front, as the setting promises.
  if (document.hasFocus()) return;
  const c = channel(m.channel);
  try {
    const n = new Notification(uname(m.author) + (c ? ' · #' + c.name : ''), { body: m.content || 'Sent an attachment', tag: 'ma-' + m.channel, icon: '/icon.png' });
    n.onclick = () => { window.focus(); openChannel(m.channel); n.close(); };
  } catch { /* notifications unavailable here */ }
}

// ---- composer -----------------------------------------------------------------
function autoGrow() {
  const t = $('#input');
  t.style.height = 'auto';
  t.style.height = Math.min(t.scrollHeight, innerHeight * 0.38) + 'px';
}

function setReply(m) {
  S.replyTo = m;
  const bar = $('#replyBar');
  bar.hidden = false;
  bar.replaceChildren(icon('reply', 14), h('span', null, 'Replying to ', h('b', null, uname(m.author)), ': ' + (m.content || 'attachment')),
    h('button', { class: 'ibtn small', type: 'button', title: 'Cancel reply', onclick: cancelReply }, icon('x', 14)));
  $('#input').focus();
}
function cancelReply() { S.replyTo = null; $('#replyBar').hidden = true; }

// ---- attachments ----
// Each file is uploaded as soon as it is added, one at a time, and waits as
// a chip above the message box. A chip is { name, size, file, state, pct, id,
// xhr, ui }: state 'wait' (queued), 'up' (uploading) or 'ok' (ready to send).
function chipText(p) {
  if (p.state === 'wait') return p.name + ' · waiting';
  if (p.state === 'up') return p.name + (p.pct >= 100 ? ' · finishing…' : ' · ' + p.pct + '%');
  return p.name;
}
// Updates a chip in place, so its cancel button is never replaced mid-click.
function paintChip(p) {
  if (!p.ui) return;
  p.ui.label.textContent = chipText(p);
  p.ui.bar.style.width = (p.state === 'up' ? p.pct : 0) + '%';
}
function renderPending() {
  $('#pending').replaceChildren(...S.pending.map((p) => {
    const label = h('span'), bar = h('i', { class: 'bar' });
    p.ui = { label, bar };
    const what = p.state === 'ok' ? 'Remove ' + p.name : 'Cancel upload of ' + p.name;
    const el = h('div', { class: 'chip ' + p.state, title: p.name }, icon('file', 14), label,
      h('button', { class: 'ibtn small', type: 'button', title: what, 'aria-label': what, onclick: () => dropPending(p) }, icon('x', 13)), bar);
    paintChip(p);
    return el;
  }));
}
// Tells the server that uploaded files will not be sent after all, so they
// stop counting against this person's unsent uploads. The server only
// removes files that are still unsent, so asking twice or too late is harmless.
function discardUploads(ids) {
  ids = ids.filter(Boolean);
  // The server takes at most 10 in one go.
  for (let i = 0; i < ids.length; i += 10) send({ t: 'upload_drop', files: ids.slice(i, i + 10) });
}
// Removes a chip; an upload that is still running is stopped.
function dropPending(p) {
  p.gone = true;
  if (p.xhr) p.xhr.abort();
  discardUploads([p.id]);
  S.pending = S.pending.filter((x) => x !== p);
  renderPending();
}
function dropAllPending() {
  for (const p of S.pending) { p.gone = true; if (p.xhr) p.xhr.abort(); }
  // Also the files of a message that was never confirmed (see S.draft).
  const lost = S.draft && !S.draft.restored ? S.draft.pending : [];
  discardUploads([...S.pending, ...lost].map((p) => p.id));
  S.pending = []; S.uploading = false;
  renderPending();
}

function addFiles(files) {
  for (const f of files) {
    if (S.pending.length >= 10) { toast('A message can have at most 10 attachments.', true); break; }
    const name = f.name || 'file';
    if (f.size > S.maxUpload * 1048576) { toast(name + ' is larger than ' + S.maxUpload + ' MB, the most this server takes.', true); continue; }
    S.pending.push({ name, size: f.size, file: f, state: 'wait', pct: 0, id: null, xhr: null, ui: null, gone: false });
  }
  renderPending();
  pumpUploads();
}

async function pumpUploads() {
  if (S.uploading) return;
  S.uploading = true;
  try {
    for (;;) {
      const p = S.pending.find((x) => x.state === 'wait');
      if (!p) break;
      await uploadOne(p);
    }
  } finally { S.uploading = false; }
}

// Sends one file. Answers when it is done, failed or cancelled; never rejects.
function uploadOne(p) {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    let last = Date.now(), sentAll = false, stalled = false, over = false;
    const finish = () => {
      if (over) return false;
      over = true;
      clearInterval(watch);
      p.xhr = null; p.file = null;
      resolve();
      return true;
    };
    const fail = (text) => {
      if (!finish() || p.gone) return;
      S.pending = S.pending.filter((x) => x !== p);
      renderPending();
      toast(text, true);
    };
    // No fixed time limit: a slow connection may need many minutes. The upload
    // is only given up when nothing at all has moved for a long while. Once
    // every byte has left this PC the server can still be receiving them
    // through a slow relay, so the wait for its answer grows with the size.
    const watch = setInterval(() => {
      const quiet = Date.now() - last;
      const limit = sentAll ? 120000 + (p.size / 1048576) * 40000 : 120000;
      if (quiet > limit) { stalled = true; xhr.abort(); }
    }, 5000);
    xhr.upload.onprogress = (e) => {
      last = Date.now();
      if (e.lengthComputable && e.total) p.pct = Math.min(100, Math.floor((e.loaded / e.total) * 100));
      paintChip(p);
    };
    xhr.upload.onload = () => { last = Date.now(); sentAll = true; p.pct = 100; paintChip(p); };
    xhr.onload = () => {
      let data = {};
      try { data = JSON.parse(xhr.responseText) || {}; } catch { /* no body */ }
      if (xhr.status >= 200 && xhr.status < 300 && data.id) {
        if (!finish()) return;
        p.id = data.id; p.name = data.name || p.name; p.state = 'ok';
        // Removed while the answer was on its way: the stored file is not wanted.
        if (p.gone) discardUploads([p.id]); else renderPending();
        return;
      }
      fail(data.error ? p.name + ': ' + data.error
        : xhr.status === 413 ? p.name + ' is too large for this server.'
        : xhr.status === 401 ? 'Sign in again to send files.'
        : xhr.status === 429 ? p.name + ': Send or remove your other uploads first.'
        : 'Could not upload ' + p.name + ' (error ' + xhr.status + ').');
    };
    xhr.onerror = () => fail('Could not upload ' + p.name + '. Check your connection and try again.');
    xhr.onabort = () => { if (stalled) fail('The upload of ' + p.name + ' stopped. Try again.'); else finish(); };
    p.xhr = xhr; p.state = 'up'; p.pct = 0;
    renderPending();
    try {
      const fd = new FormData();
      fd.append('file', p.file, p.name);
      xhr.open('POST', '/api/upload');
      xhr.setRequestHeader('Authorization', 'Bearer ' + S.token);
      xhr.send(fd);
    } catch { fail('Could not upload ' + p.name + '.'); }
  });
}

// Files from a drop. Folders can not be uploaded, so they are left out with a note.
function droppedFiles(dt) {
  const items = dt.items ? [...dt.items].filter((it) => it.kind === 'file') : [];
  if (!items.length) return [...dt.files];
  const out = [];
  let folders = 0;
  for (const it of items) {
    let entry = null;
    try { entry = it.webkitGetAsEntry ? it.webkitGetAsEntry() : null; } catch { /* not supported */ }
    if (entry && entry.isDirectory) { folders++; continue; }
    const f = it.getAsFile();
    if (f) out.push(f);
  }
  if (folders) toast('Folders cannot be attached. Add the files inside instead.', true);
  return out;
}

function sendMessage() {
  const input = $('#input');
  const content = input.value.trim();
  if (S.pending.some((p) => p.state !== 'ok')) return toast('Wait for the upload to finish.');
  const files = S.pending.map((p) => p.id);
  if (!content && !files.length) return;
  if (!S.cur) return;
  // The server echoes the nonce back with the message, which tells us it went through.
  const nonce = Math.random().toString(36).slice(2, 12);
  if (!send({ t: 'send', channel: S.cur, content, files, reply: S.replyTo ? S.replyTo.id : undefined, nonce })) {
    return toast('Not connected. Your message was not sent.', true);
  }
  // An earlier message that was never confirmed and not put back: if it was
  // refused, its files are still unsent, so give them up.
  if (S.draft && !S.draft.restored) discardUploads(S.draft.pending.map((p) => p.id));
  // Kept until the echo arrives, so a rejected message is not lost.
  S.draft = { nonce, channel: S.cur, content: input.value, pending: S.pending, reply: S.replyTo, at: Date.now(), restored: false };
  input.value = ''; autoGrow();
  S.pending = []; renderPending(); cancelReply(); hideSuggest();
  S.lastTyping = 0;
}

// An error soon after a send most likely rejected it: put the draft back,
// unless the user has already started something new.
function restoreDraft() {
  const d = S.draft;
  if (!d || d.restored || Date.now() - d.at > 3000 || d.channel !== S.cur) return;
  const input = $('#input');
  // Picking a new reply target also counts as starting something new.
  if (input.value || S.pending.length || S.replyTo) return;
  d.restored = true; d.count = d.pending.length;
  input.value = d.content;
  S.pending = d.pending; renderPending();
  if (d.reply) setReply(d.reply);
  autoGrow();
}

// The error may have belonged to an earlier frame (a typing notice, say)
// and the message went through after all; then undo an untouched restore.
function echoed(d) {
  S.draft = null;
  if (!d.restored || d.channel !== S.cur) return;
  const input = $('#input');
  // A file added since (pushed onto the same array) also counts as a change.
  if (input.value !== d.content || S.pending !== d.pending || S.pending.length !== d.count) return;
  input.value = ''; autoGrow();
  S.pending = []; renderPending();
  if (S.replyTo === d.reply) cancelReply();
}

// keep: an edit in progress carried over a re-render ({ text, at, focus }).
function startEdit(m, el, keep) {
  const textEl = el.querySelector('.text');
  if (el.classList.contains('editing')) return;
  el.classList.add('editing');
  const value = keep ? keep.text : m.content;
  const ta = h('textarea', { value, rows: Math.min(8, value.split('\n').length + 1), maxLength: 4000, dataset: { id: m.id, ch: m.channel } });
  const done = () => { el.classList.remove('editing'); box.remove(); if (textEl) textEl.hidden = false; $('#input').focus(); };
  const save = () => {
    const v = ta.value.trim();
    if (v !== m.content) send({ t: 'edit', channel: m.channel, id: m.id, content: v });
    done();
  };
  ta.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(); }
    else if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); save(); }
  });
  const box = h('div', { class: 'edit-box' }, ta, h('small', null, 'Enter to save · Esc to cancel'));
  if (textEl) { textEl.hidden = true; textEl.after(box); } else el.querySelector('.body').prepend(box);
  const at = keep ? keep.at : ta.value.length;
  ta.setSelectionRange(at, at);
  // A re-render must not steal focus or jump the scroll position.
  if (!keep) ta.focus();
  else if (keep.focus) ta.focus({ preventScroll: true });
}

// @mention suggestions
let sug = { items: [], sel: 0, start: 0 };
function hideSuggest() { $('#suggest').hidden = true; sug.items = []; }
function updateSuggest() {
  const input = $('#input');
  const upto = input.value.slice(0, input.selectionStart);
  const m = upto.match(/(?:^|\s)@([^\s@]{0,24})$/u);
  if (!m) return hideSuggest();
  const q = m[1].toLowerCase();
  sug.start = upto.length - m[1].length;
  sug.items = [...S.users.values()].filter((u) => !u.banned && u.id !== S.me && u.name.toLowerCase().includes(q))
    .sort((a, b) => a.name.toLowerCase().indexOf(q) - b.name.toLowerCase().indexOf(q) || a.name.localeCompare(b.name)).slice(0, 6);
  if (!sug.items.length) return hideSuggest();
  sug.sel = Math.min(sug.sel, sug.items.length - 1);
  const box = $('#suggest');
  box.hidden = false;
  box.replaceChildren(...sug.items.map((u, i) => h('div', { class: 'row' + (i === sug.sel ? ' sel' : ''), onmousedown: (e) => { e.preventDefault(); pickSuggest(i); } }, avatar(u), u.name)));
}
function pickSuggest(i) {
  const u = sug.items[i];
  if (!u) return;
  const input = $('#input');
  const after = input.value.slice(input.selectionStart);
  input.value = input.value.slice(0, sug.start) + u.name + ' ' + after;
  const pos = sug.start + u.name.length + 1;
  input.setSelectionRange(pos, pos);
  hideSuggest(); input.focus();
}

// ---- dialogs: server, channels, members, settings -------------------------------
// The invite link: a page that opens Spot and joins, or offers to download
// it or to join in the browser. The code goes after "#", so it is never
// sent to the web server.
const invitePage = (code) => 'https://kumarjayaranga.github.io/Spot-Call/join/#' + code;
// This server's address on its own network.
const lanLink = () => (S.lanIp ? 'http://' + S.lanIp + ':' + S.port : location.origin) + '/#join' + (S.inviteKey && '=' + S.inviteKey);

function serverDialog() {
  dialog(S.server.name, (body, close) => {
    const isOwner = rank(me()) === 3;
    const copyRow = (value, what, main) => {
      const box = h('input', { class: 'copy', readOnly: true, value, 'aria-label': what, onfocus: () => { box.select(); requestAnimationFrame(() => { box.scrollLeft = 0; }); } });
      return h('div', { class: 'row' }, box, h('button', { class: 'btn small' + (main ? ' primary' : ''), type: 'button', onclick: () => copyText(value, what) }, 'Copy'));
    };
    body.append(h('h4', null, 'Invite people'),
      copyRow(S.invite ? invitePage(S.invite) : lanLink(), 'Invite link', true),
      h('p', null, S.invite ? 'Send this link to a friend. It works on any network, with or without Spot installed.'
        : 'Send this link to someone on the same Wi-Fi. Joining over the internet is off.'));
    if (isOwner) {
      body.append(h('div', { class: 'row' }, h('button', { class: 'btn small', type: 'button', onclick: () => confirmBox('Make a new invite link?',
        'Nobody can create an account with the old link any more. Members stay, and sign in as before. Every member can see the new link, so ban unwanted people first.',
        'Make new link', async () => {
          try { const d = await api('/api/invite-link', {}); S.invite = d.invite; S.inviteKey = d.invite_key; } catch (ex) { return toast(ex.message, true); }
          close(); serverDialog();
          toast('New invite link made. The old one no longer works for new people.');
        }) }, icon('refresh', 14), 'New link')));
      body.append(inviteLock(S.server.locked));
    }
    else if (S.server.locked) body.append(h('p', null, 'New people also need the invite password. Ask the owner for it.'));
    const more = h('details', { class: 'more' }, h('summary', null, 'Advanced'));
    if (S.invite) {
      // Spot 0.7.1 and older cannot read a code with the changeable part; they can read the link.
      if (!S.inviteKey) more.append(h('p', null, 'Invite code, to paste into Join in Spot:'), copyRow(S.invite, 'Invite code'));
      more.append(h('p', null, 'Address on the same Wi-Fi, for Spot or a web browser:'), copyRow(lanLink(), 'Address'));
    }
    if (S.httpsPort && S.lanIp) {
      more.append(h('p', null, 'Address for voice in a web browser on the same Wi-Fi. It shows a certificate warning once, because this PC makes the certificate:'),
        copyRow('https://' + S.lanIp + ':' + S.httpsPort + (S.inviteKey && '/#join=' + S.inviteKey), 'Address'));
    }
    if (more.children.length > 1) body.append(more);
    if (isOwner) {
      const name = h('input', { value: S.server.name, maxLength: 40 });
      body.append(h('h4', null, 'Server'),
        h('label', null, 'Server name', h('div', { class: 'row' }, name,
          h('button', { class: 'btn small primary', type: 'button', onclick: () => { send({ t: 'server_update', name: name.value }); close(); } }, 'Save'))));
    }
    body.append(h('p', null, 'Spot ' + (S.server.version || '') + ' · open source, hosted on the owner’s own PC.'));
    if (desktop) body.append(h('div', { class: 'end' }, h('button', { class: 'btn', type: 'button', onclick: () => ipc('home') }, icon('home', 16), 'Switch server')));
  }, { wide: true });
}

// The password for the invite link. Only a fingerprint of it is stored, so
// it can be changed or taken away here, but not shown again.
function inviteLock(locked) {
  const box = h('div', { class: 'lock-box' });
  // fresh: the password just set, which can be seen this one time.
  const paint = (on, edit, fresh) => {
    const err = h('p', { class: 'error', role: 'alert', hidden: true });
    const go = async (password, done) => {
      try { await api('/api/invite-password', { password }); } catch (ex) { err.textContent = ex.message; err.hidden = false; return; }
      toast(done);
      paint(password !== '', false, password);
    };
    if (on && !edit) {
      box.replaceChildren(...[h('p', null, 'The link has a password. New people need it to create an account, so send it to them too.'),
        fresh && h('div', { class: 'row' }, h('input', { class: 'copy', readOnly: true, value: fresh, 'aria-label': 'Invite password' }),
          h('button', { class: 'btn small primary', type: 'button', onclick: () => copyText(fresh, 'Invite password') }, 'Copy')),
        fresh && h('p', null, 'It is shown only now.'),
        h('div', { class: 'row' }, h('button', { class: 'btn small', type: 'button', onclick: () => { paint(true, true); box.querySelector('input').focus(); } }, 'Change password'),
          h('button', { class: 'btn small', type: 'button', onclick: () => go('', 'Invite password removed.') }, 'Remove password')), err].filter(Boolean));
      return;
    }
    const pass = h('input', { type: 'text', maxLength: 128, autocomplete: 'off', spellcheck: false, placeholder: 'At least 8 characters' });
    const maker = passMaker(pass);
    const save = () => (pass.value ? go(pass.value, 'Invite password saved.') : pass.focus());
    pass.addEventListener('keydown', (e) => { if (e.key === 'Enter') save(); });
    pass.setAttribute('aria-label', 'Password for the link');
    box.replaceChildren(h('p', null, on ? 'New password for the link' : 'Password for the link (optional)'),
      h('div', { class: 'row' }, pass, maker.make, maker.copy,
        h('button', { class: 'btn small primary', type: 'button', onclick: save }, on ? 'Save' : 'Set password')), maker.note, err);
  };
  paint(!!locked, false);
  return box;
}

function channelDialog(c, kind) {
  kind = c ? c.kind : kind;
  dialog(c ? 'Edit channel' : 'New ' + kind + ' channel', (body, close) => {
    const name = h('input', { value: c ? c.name : '', maxLength: 32, placeholder: kind === 'voice' ? 'Hangout' : 'announcements' });
    const topic = h('input', { value: c ? c.topic : '', maxLength: 200, placeholder: 'What is this channel for?' });
    // Private: who is in it. Admins and the owner always are.
    const priv = h('input', { type: 'checkbox', class: 'switch', role: 'switch', checked: !!(c && c.private), onchange: () => { who.hidden = !priv.checked; } });
    const picked = new Set(c ? c.members || [] : [S.me]);
    const people = [...S.users.values()].filter((u) => !u.banned && rank(u) < 2).sort((a, b) => a.name.localeCompare(b.name));
    const who = h('div', { class: 'ch-who', hidden: !priv.checked },
      h('small', null, 'Admins and the owner can always see private channels. Pick the members who can too:'),
      people.length ? people.map((u) => {
        const box = h('input', { type: 'checkbox', checked: picked.has(u.id), onchange: () => { if (box.checked) picked.add(u.id); else picked.delete(u.id); } });
        return h('label', { class: 'ch-person' }, box, avatar(u), h('span', null, u.name));
      }) : h('small', null, 'No members yet: only staff will see it.'));
    // Temporary: deleted after a while. Editing keeps the current time unless changed.
    const ttl = h('select', null,
      c && c.expires ? h('option', { value: '' }, 'Keep (deleted in ' + until(c.expires) + ')') : null,
      TTL_CHOICES.map(([v, t]) => h('option', { value: v, selected: !(c && c.expires) && v === 0 }, v ? 'After ' + t : t)));
    const curVanish = c ? c.vanish || 0 : 0;
    const vChoices = VANISH_CHOICES.some(([v]) => v === curVanish) ? VANISH_CHOICES : VANISH_CHOICES.concat([[curVanish, vanishText(curVanish)]]);
    const vanish = h('select', null, vChoices.map(([v, t]) => h('option', { value: v, selected: curVanish === v }, t)));
    const save = () => {
      if (!name.value.trim()) return name.focus();
      // Only what was changed here, so a save does not undo another
      // admin's change made while this window was open.
      const opts = {};
      const wasPriv = !!(c && c.private);
      const before = new Set(c ? c.members || [] : []);
      const sameWho = picked.size === before.size && [...picked].every((u) => before.has(u));
      if (!c || priv.checked !== wasPriv) opts.private = priv.checked;
      if (priv.checked && (!c || !sameWho || priv.checked !== wasPriv)) opts.members = [...picked];
      if (ttl.value !== '' && (!c || Number(ttl.value) !== 0 || c.expires)) opts.ttl = Number(ttl.value);
      if (kind === 'text' && (!c || Number(vanish.value) !== curVanish)) opts.vanish = Number(vanish.value);
      if (c) send(Object.assign({ t: 'channel_update', id: c.id, name: name.value, topic: topic.value }, opts));
      else send(Object.assign({ t: 'channel_create', name: name.value, kind }, opts));
      close();
    };
    name.addEventListener('keydown', (e) => { if (e.key === 'Enter') save(); });
    body.append(h('label', null, 'Name', name));
    if (c && kind === 'text') body.append(h('label', null, 'Topic', topic));
    body.append(
      h('label', { class: 'set-row' }, h('span', { class: 'set-text' }, h('b', null, 'Private channel'), h('small', null, 'Only the people you pick can see it.')), priv),
      who,
      h('label', { class: 'set-row' }, h('span', { class: 'set-text' }, h('b', null, 'Delete channel automatically'), h('small', null, 'For a temporary channel. Its messages go with it.')), ttl));
    if (kind === 'text') {
      body.append(h('label', { class: 'set-row' }, h('span', { class: 'set-text' }, h('b', null, 'Disappearing messages'),
        h('small', null, c && !c.vanish ? 'Applies to messages sent from now on.' : 'Messages are deleted for everyone after this time.')), vanish));
    }
    body.append(h('div', { class: 'end' },
      c && h('button', { class: 'btn danger', type: 'button', onclick: () => { close(); confirmBox('Delete ' + c.name, kind === 'text' ? 'The channel and every message in it will be deleted for everyone. This cannot be undone.' : 'This voice channel will be removed.', 'Delete channel', () => send({ t: 'channel_delete', id: c.id })); } }, 'Delete'),
      h('span', { class: 'grow' }),
      h('button', { class: 'btn', type: 'button', onclick: close }, 'Cancel'),
      h('button', { class: 'btn primary', type: 'button', onclick: save }, c ? 'Save' : 'Create')));
  });
}

function memberDialog(id) {
  const u = S.users.get(id);
  if (!u) return;
  dialog('', (body, close) => {
    const my = me();
    body.append(h('div', { class: 'profile' }, avatar(u, true),
      h('div', null, h('b', null, u.name),
        h('span', null, u.role + (u.banned ? ' · banned' : S.online.has(u.id) ? ' · online' : ' · offline') + ' · joined ' + new Date(u.created).toLocaleDateString()))));
    const acts = h('div', { class: 'end' });
    if (u.id !== S.me) {
      acts.append(h('button', { class: 'btn small', type: 'button', onclick: () => { close(); const i = $('#input'); i.value += '@' + u.name + ' '; i.focus(); } }, 'Mention'));
    }
    if (rank(my) === 3 && u.role !== 'owner') {
      const make = u.role === 'admin' ? 'member' : 'admin';
      acts.append(h('button', { class: 'btn small', type: 'button', onclick: () => { send({ t: 'set_role', user: u.id, role: make }); close(); } }, make === 'admin' ? 'Make admin' : 'Remove admin'));
    }
    if (rank(my) >= 2 && rank(my) > rank(u)) {
      acts.append(u.banned
        ? h('button', { class: 'btn small', type: 'button', onclick: () => { send({ t: 'set_banned', user: u.id, banned: false }); close(); } }, 'Unban')
        : h('button', { class: 'btn small danger', type: 'button', onclick: () => { close(); confirmBox('Ban ' + u.name, u.name + ' will be signed out and can not sign in again until you unban them.', 'Ban', () => send({ t: 'set_banned', user: u.id, banned: true })); } }, 'Ban'));
    }
    if (acts.children.length) body.append(acts);
  });
}

// ---- settings window ----------------------------------------------------------
// A panel with the sections on the left and the chosen one on the right.
// Every section is built once and only shown or hidden, so device lists and
// the microphone test keep their state while you look around.
const SOURCE_URL = 'github.com/kumarjayaranga/Spot-Call';
let lastSection = 'account';   // remembered until the page is closed
let settingsClose = null;      // closes the open settings window, if any

function settingsDialog(section) {
  if (settingsClose) return;
  closeQuality(); closePop();
  const md = navigator.mediaDevices;
  const stops = [];            // clean-up, run once on close
  const leave = {};            // section id -> run when the section is left
  const opener = document.activeElement;
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true; settingsClose = null;
    document.removeEventListener('keydown', onKey);
    for (const f of stops) { try { f(); } catch { /* keep closing */ } }
    veil.remove();
    if (opener && opener.isConnected && opener.focus) opener.focus();
  };
  // Escape closes the window, unless something else is open on top of it.
  const onKey = (e) => { if (e.key === 'Escape' && $('#layer').lastElementChild === veil) close(); };

  // ---- building blocks ----
  const card = (title, ...kids) => h('section', { class: 'set-card' }, title && h('h4', null, title), kids);
  const words = (label, note) => h('span', { class: 'set-text' }, h('b', null, label), note && h('small', null, note));
  const row = (label, note, control) => h('div', { class: 'set-row' }, words(label, note), control);
  // A switch bound to prefs[key].
  const switchRow = (label, note, key, after) => {
    const box = h('input', { type: 'checkbox', class: 'switch', role: 'switch', checked: !!prefs[key],
      onchange: () => { prefs[key] = box.checked; applyPrefs(); if (after) after(box); } });
    return h('label', { class: 'set-row' }, words(label, note), box);
  };
  // A select bound to prefs[key]; options are [value, text] pairs.
  const pickRow = (label, note, key, options, after, numeric) => {
    const s = h('select', { onchange: () => { const old = prefs[key]; prefs[key] = numeric ? Number(s.value) : s.value; applyPrefs(); if (after) after(old); } },
      options.map(([v, t]) => h('option', { value: v, selected: String(prefs[key]) === String(v) }, t)));
    return h('label', { class: 'set-row' }, words(label, note), s);
  };
  const note = (text) => h('p', { class: 'set-note' }, text);

  // ---- My account ----
  function account(pane) {
    const u = me();
    // The profile card is drawn again after a change; the forms below keep
    // what was typed in them.
    const top = h('div', { class: 'set-stack' });
    let picBusy = false;
    const picIn = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif', hidden: true });
    const pickPicture = () => { if (!picBusy) picIn.click(); };
    const drawProfile = () => {
      const cur = me();
      if (!cur) return top.replaceChildren();
      const btns = [h('button', { class: 'btn', type: 'button', disabled: picBusy, onclick: pickPicture }, cur.avatar ? 'Change picture' : 'Add picture')];
      if (cur.avatar) btns.push(h('button', { class: 'btn', type: 'button', disabled: picBusy, onclick: () => picture(null) }, 'Remove'));
      top.replaceChildren(card(null, h('div', { class: 'profile' },
        h('button', { class: 'profile-pic', type: 'button', title: 'Change profile picture', 'aria-label': 'Change profile picture', disabled: picBusy, onclick: pickPicture }, avatar(cur, true)),
        h('div', { class: 'grow' }, h('b', null, cur.name), h('span', null, cur.role + ' on ' + S.server.name)),
        h('div', { class: 'profile-acts' }, btns), picIn)));
    };
    const saved = (user) => {
      if (user && user.id) S.users.set(user.id, user);
      renderMe(); renderMembers();
      if (S.cur) renderMessages(true);
    };
    const picture = async (file) => {
      if (picBusy) return;
      picBusy = true; drawProfile();
      try { saved(await savePicture(file && await squarePicture(file))); toast(file ? 'Profile picture changed.' : 'Profile picture removed.'); }
      catch (ex) { toast(ex.message, true); }
      picBusy = false;
      if (top.isConnected) drawProfile();
    };
    picIn.addEventListener('change', () => { const f = picIn.files[0]; picIn.value = ''; if (f) picture(f); });
    drawProfile();
    const nameIn = h('input', { type: 'text', value: u ? u.name : '', maxlength: 24, autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Your name' });
    const nameSave = h('button', { class: 'btn primary', type: 'submit' }, 'Save name');
    const nameForm = h('form', { class: 'set-form', onsubmit: async (e) => {
      e.preventDefault();
      const cur = me();
      if (cur && nameIn.value.trim() === cur.name) return;
      nameSave.disabled = true;
      try { const d = await api('/api/name', { name: nameIn.value }); toast('Name changed. Sign in as ' + d.name + ' from now on.'); saved(d); nameIn.value = d.name; drawProfile(); }
      catch (ex) { toast(ex.message, true); }
      nameSave.disabled = false;
    } }, nameIn, note('Everyone on this server sees the new name right away. It is also the name you sign in with.'), h('div', { class: 'end' }, nameSave));
    const oldP = h('input', { type: 'password', autocomplete: 'current-password', placeholder: 'Current password', 'aria-label': 'Current password' });
    const newP = h('input', { type: 'password', autocomplete: 'new-password', placeholder: 'New password (8 or more characters)', 'aria-label': 'New password' });
    const maker = passMaker(newP);
    const save = h('button', { class: 'btn primary', type: 'submit' }, 'Change password');
    const form = h('form', { class: 'set-form', onsubmit: async (e) => {
      e.preventDefault();
      save.disabled = true;
      try { await api('/api/password', { old: oldP.value, new: newP.value }); oldP.value = newP.value = ''; newP.mask(); toast('Password changed. Other devices were signed out.'); }
      catch (ex) { toast(ex.message, true); }
      save.disabled = false;
    } }, oldP, h('div', { class: 'pass-row' }, newP, maker.make, maker.copy), maker.note, h('div', { class: 'end' }, save));
    pane.append(
      top,
      u && card('Name', nameForm),
      card('Password', note('Changing your password signs you out on every other device.'), form),
      card('This device',
        desktop && row('Switch server', 'Go back to the start screen to host or join another server.',
          h('button', { class: 'btn', type: 'button', onclick: () => { close(); ipc('home'); } }, 'Switch server')),
        row('Sign out', 'You will need your name and password to come back.',
          h('button', { class: 'btn danger', type: 'button', onclick: () => { close(); signOut(true); } }, 'Sign out'))));
  }

  // ---- device lists (Voice and Video) ----
  const micSel = h('select', { onchange: () => { prefs.mic = micSel.value; applyPrefs(); micChanged(true); } }, h('option', { value: '' }, 'System default'));
  const camSel = h('select', { onchange: () => { prefs.cam = camSel.value; V.facing = ''; applyPrefs(); if (V.camWant) camStart(); } }, h('option', { value: '' }, 'System default'));
  const camNote = h('p', { class: 'set-note', hidden: true }, 'Turn the camera on once to choose a camera.');
  // Browsers only name cameras (and microphones) once their use was allowed, so
  // the lists are filled again when that happens or a device is plugged in.
  const fillSelect = (sel, devs, saved, word, savedText) => {
    const opts = [h('option', { value: '' }, 'System default')];
    devs.forEach((d, i) => opts.push(h('option', { value: d.deviceId }, d.label || word + ' ' + (i + 1))));
    if (saved && !devs.some((d) => d.deviceId === saved)) opts.push(h('option', { value: saved }, savedText));
    sel.replaceChildren(...opts);
    sel.value = saved || '';
  };
  const fillDevices = () => {
    if (!md || !md.enumerateDevices) return;
    md.enumerateDevices().then((list) => {
      if (closed || !veil.isConnected) return;
      fillSelect(micSel, list.filter((d) => d.kind === 'audioinput' && d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications'), prefs.mic, 'Microphone', 'Saved microphone');
      const cams = list.filter((d) => d.kind === 'videoinput');
      const named = cams.filter((d) => d.deviceId);
      fillSelect(camSel, named, prefs.cam, 'Camera', 'Saved camera');
      camNote.hidden = !(cams.length && !named.length);
    }).catch(() => {});
  };
  V.onDevices = fillDevices;
  if (md && md.addEventListener) md.addEventListener('devicechange', fillDevices);
  stops.push(() => {
    if (V.onDevices === fillDevices) V.onDevices = null;
    if (md && md.removeEventListener) md.removeEventListener('devicechange', fillDevices);
  });

  // ---- microphone test ----
  // Always shows what the microphone itself picks up, with Spot's processing,
  // even while you are muted in a call. "Hear myself" plays it back.
  let test = null;
  const testFill = h('i');
  const testBar = h('div', { class: 'level', role: 'meter', 'aria-label': 'Microphone level', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': 0 }, testFill);
  const testBtn = h('button', { class: 'btn', type: 'button', onclick: () => (test ? testStop() : testStart()) }, 'Test microphone');
  const IDLE = 'Speak and watch the bar move.';
  const testNote = h('small', null, IDLE);
  const testPaint = (pct) => { testFill.style.width = pct + '%'; testBar.setAttribute('aria-valuenow', String(Math.round(pct))); };
  const hearBox = h('input', { type: 'checkbox', class: 'switch', role: 'switch', checked: !!prefs.hearSelf,
    onchange: () => { prefs.hearSelf = hearBox.checked; applyPrefs(); if (test && test.out) test.out.muted = !prefs.hearSelf; } });
  const hearRow = h('label', { class: 'set-row' }, words('Hear myself during the test', 'Plays your voice back. Use headphones, or you may hear an echo.'), hearBox);
  const say = (text, bad) => { if (testNote.textContent !== text) testNote.textContent = text; testNote.classList.toggle('bad', !!bad); };
  const MIC_ERRORS = {
    NotAllowedError: 'Spot is not allowed to use the microphone. Allow it in Windows Settings > Privacy & security > Microphone, then try again.',
    SecurityError: 'Spot is not allowed to use the microphone on this page.',
    NotFoundError: 'No microphone found. Plug one in, then try again.',
    NotReadableError: 'The microphone is busy or not working. Close other programs that use it, then try again.',
    AbortError: 'The microphone could not be started. Try again, or pick another one above.',
  };
  function testStop() {
    const t = test;
    test = null;
    testBtn.textContent = 'Test microphone';
    say(IDLE);
    testPaint(0);
    if (!t) return;
    clearInterval(t.timer); clearTimeout(t.slow);
    if (t.out) { t.out.pause(); t.out.srcObject = null; }
    if (t.chain) t.chain.stop();
    if (t.src) { try { t.src.disconnect(); } catch { /* already gone */ } }
    stopStream(t.stream);
    if (t.ctx) t.ctx.close().catch(() => {});
  }
  async function testStart() {
    testStop();
    const t = test = { live: !!V.channel, call: V.stream, shown: 0, peak: -100, since: Date.now() };
    testBtn.textContent = 'Stop test';
    say('Opening the microphone…');
    const AC = window.AudioContext || window.webkitAudioContext;
    // Windows or the page may be asking for permission first.
    t.slow = setTimeout(() => { if (test === t && !t.stream) say('Waiting for the microphone. If Spot asks to use it, choose Allow.'); }, 1500);
    try {
      if (!md || !md.getUserMedia || !AC) throw Object.assign(new Error('no mic'), { name: 'NotFoundError' });
      t.ctx = new AC();
      const woke = wake(t.ctx);
      const callTrack = t.live && V.stream && V.stream.getAudioTracks().find((k) => k.readyState === 'live');
      if (callTrack) {
        // The microphone the call uses, unmuted for the test only.
        const copy = callTrack.clone();
        copy.enabled = true;
        t.stream = new MediaStream([copy]);
      } else {
        try { t.stream = await openMic(); }
        catch (e) {
          // A saved microphone that is gone: try the default one.
          if (!prefs.mic || !/NotFound|Overconstrained/.test(e && e.name)) throw e;
          t.stream = await md.getUserMedia({ audio: true });
        }
      }
      await woke;
      if (test === t) t.chain = await buildMic(t.ctx, t.stream);
    } catch (e) {
      if (test === t) { const msg = MIC_ERRORS[e && e.name] || 'The microphone could not be opened. Try again, or pick another one above.'; testStop(); say(msg, true); }
      else { stopStream(t.stream); if (t.ctx) t.ctx.close().catch(() => {}); }
      return;
    }
    // Stopped, or started again, while the microphone was opening.
    if (test !== t) { if (t.chain) t.chain.stop(); stopStream(t.stream); t.ctx.close().catch(() => {}); return; }
    clearTimeout(t.slow);
    t.an = t.chain.an;
    if (!t.an) {
      try {
        t.src = t.ctx.createMediaStreamSource(t.stream);
        t.an = t.ctx.createAnalyser(); t.an.fftSize = 512;
        t.src.connect(t.an);
      } catch { testStop(); say('The microphone test is not available here.', true); return; }
    }
    t.buf = new Uint8Array(t.an.fftSize);
    // Played back through an <audio> element, so the call's sound engine is not involved.
    t.out = h('audio', { autoplay: true });
    t.out.srcObject = new MediaStream([t.chain.track || t.stream.getAudioTracks()[0]]);
    t.out.muted = !prefs.hearSelf;
    t.out.play().catch(() => {});
    const ok = () => {
      const text = t.live && (V.muted || V.deaf || smuted(S.me))
        ? 'You are muted in the call: only you see this test.'
        : t.live ? 'You are in a call: the others hear this too.' : 'Speak and watch the bar move. Nobody else hears this test.';
      if (testNote.textContent !== text) say(text);
    };
    ok();
    fillDevices(); // microphone names are readable now
    t.timer = setInterval(() => {
      if (test !== t) return clearInterval(t.timer);
      // The window is gone: stop. A call started or ended: start again with its microphone.
      if (!veil.isConnected) return testStop();
      // The call's microphone was opened again (another device or setting).
      if (t.live !== !!V.channel || (t.live && V.stream && V.stream !== t.call)) return testStart();
      // -60 dB .. 0 dB shown as 0 .. 100%; falls back smoothly.
      const db = 20 * Math.log10(Math.max(level(t.an, t.buf), 1e-5));
      t.peak = Math.max(t.peak, db);
      t.shown = Math.max(Math.min(100, Math.max(0, (db + 60) / 60 * 100)), t.shown - 5);
      testPaint(t.shown);
      // Pure silence for a few seconds: the microphone sends nothing. The
      // warning stays until sound arrives.
      const track = t.stream.getAudioTracks()[0];
      if (!track || track.readyState !== 'live') t.dead = true;
      else if (db > -75) { t.dead = false; t.peak = -100; t.since = Date.now(); }
      else if (Date.now() - t.since > 3500 && t.peak < -75) t.dead = true;
      if (t.dead) say('No sound is reaching Spot from this microphone. Check that it is not muted in Windows, or pick another one above.', true);
      else ok();
    }, 50);
  }
  stops.push(testStop);
  leave.voice = testStop;
  // A microphone setting changed: apply it to the call, and to a running test.
  // In a call with a reopened microphone, the test follows the call's new one by itself.
  const micChanged = (reopen) => { micRefresh(reopen); if (test && !(test.live && reopen)) setTimeout(() => { if (test) testStart(); }, 300); };

  // ---- Voice ----
  function voice(pane) {
    const level = h('output');
    const volume = h('input', { type: 'range', class: 'vol', min: 0, max: 300, step: 5, value: callVolume(), 'aria-label': 'Call volume' });
    const reset = h('button', { class: 'link', type: 'button', onclick: () => { volume.value = 100; volume.oninput(); volume.focus(); } }, 'Reset');
    const showVolume = () => {
      level.textContent = volume.value + '%';
      volume.setAttribute('aria-valuetext', level.textContent);
      volume.style.setProperty('--p', (Number(volume.value) / 3) + '%');
      reset.hidden = Number(volume.value) === 100;
    };
    volume.oninput = () => { setCallVolume(Number(volume.value)); showVolume(); };
    showVolume();
    const hideRow = switchRow('Hide my IP in calls', 'Other people in a call cannot see your IP address: your voice goes through the host instead of straight to them, as camera and screen always do. Changing this during a call reconnects you and stops your camera and screen share.', 'hideIp', () => {
      // Open connections already gave the address away or use the old path: start over.
      const id = V.channel;
      if (id) { voiceLeave(); voiceJoin(id); }
    });
    pane.append(
      card('Playback',
        h('div', { class: 'pop-vol' }, h('span', null, 'Call volume'), reset, level), volume,
        note('Adjusts voices and shared audio for you.' + (/Android/i.test(navigator.userAgent) ? ' On Android, press the volume keys while someone is speaking.' : ''))),
      card('Microphone',
        h('label', { class: 'set-row' }, words('Microphone', 'The device your voice is recorded with.'), micSel),
        h('div', { class: 'set-row' }, h('span', { class: 'set-text' }, h('b', null, 'Check your microphone'), testNote), testBtn),
        testBar, hearRow),
      card('Clear sound',
        pickRow('Noise cancellation', 'Standard removes steady noise such as a fan\'s hum. Strong uses RNNoise, an AI noise filter that also takes out keyboard clicks, traffic, music and voices in the background.', 'nc', NC_MODES,
          (old) => micChanged(browserNs(old) !== browserNs(prefs.nc))),
        switchRow('Voice enhance', 'Removes rumble, adds clarity and evens out loud and quiet speech.', 'enhance', () => micChanged(false)),
        switchRow('Echo cancellation', 'Stops the others hearing themselves through your speakers.', 'ec', () => micChanged(true)),
        switchRow('Automatic volume', 'Keeps your microphone at a steady level.', 'agc', () => micChanged(true))),
      card('Quality',
        pickRow('Voice quality', 'Higher quality needs more upload for each person in the call.', 'voiceQ', Object.entries(VOICE_Q).map(([k, v]) => [k, v[0]]), tuneAll)),
      card('Privacy',
        hideRow,
        note('This setting is for this server only. The host can still see your IP address, and the host\'s own address is not hidden from people who join. Voice can lag more, and uses more of the host\'s upload.')));
  }

  // ---- Video ----
  const delayCard = () => {
    const n = note(lateNote());
    return card('Slow connection',
      pickRow('Delay', 'How late your camera and screen share may arrive. No delay suits talking and games, a longer delay suits showing something in full quality.', 'late', LATE, () => { applyLate(); n.textContent = lateNote(); }, true), n);
  };
  function video(pane) {
    const camRate = pickRow('Frame rate', 'How smooth your picture moves.', 'camFps', camRates(), applyCamQuality, true);
    pane.append(
      card('Camera',
        h('label', { class: 'set-row' }, words('Camera', 'The camera used in video calls.'), camSel), camNote),
      card('Quality',
        pickRow('Resolution', 'How sharp your picture is.', 'camRes', camSizes(), () => { camRateList(camRate); applyPrefs(); applyCamQuality(); }),
        camRate,
        SMALL && note(SMALL_NOTE),
        note('Everyone gets exactly this size and frame rate. You send it once, and the host passes it on to each person, so the host needs the fastest upload. A camera that cannot reach the chosen setting sends its best.')),
      delayCard(),
      card('Call stats',
        switchRow('Show call stats', 'Shows picture quality, delay and voice connection stats. For voice through the host, RTT measures the round trip to the host and gaps count missing audio frames.', 'stats', statsLoop)));
  }

  // ---- Screen share ----
  function screen(pane) {
    const now = h('p', { class: 'set-note', hidden: true });
    const again = h('p', { class: 'set-note warn', role: 'status', hidden: true }, SHARE_AGAIN);
    const paintNow = () => paintScreenQuality(fpsRow, now, again);
    const changed = () => { applyScreenQuality(); paintNow(); };
    const fpsRow = pickRow('Frame rate', 'Automatic for Source quality.', 'screenFps', SCREEN_FPS.map((f) => [f, f + ' FPS']), changed, true);
    paintNow();
    const timer = setInterval(() => { if (!veil.isConnected) clearInterval(timer); else paintNow(); }, 1500);
    stops.push(() => clearInterval(timer));
    pane.append(
      card('Quality',
        pickRow('Resolution', 'Choose Source quality to capture the full screen or window at its own frame rate.', 'screenRes', Object.entries(SCREEN_RES).map(([k, v]) => [k, v.label]), changed),
        fpsRow,
        now, again,
        note('Everyone gets exactly this size and frame rate. You send it once, and the host passes it on to each viewer, so the host needs the fastest upload.')),
      delayCard(),
      card('Sound',
        switchRow('Share computer sound', 'Lets the others hear what your PC plays. Used the next time you start sharing.', 'screenAudio')));
  }

  // ---- Notifications ----
  // Asks the desktop program (it shows a Yes/No box), then checks again.
  function askDesktopNotify() {
    // Spot 0.3.1 and older cannot ask: they would never answer.
    const v = String((window.__spotUpdate && window.__spotUpdate.current) || '0').split('.').map(Number);
    if ((v[0] || 0) * 1e6 + (v[1] || 0) * 1e3 + (v[2] || 0) < 3002) {
      toast('Update Spot on this PC to turn on notifications for this server.', true);
      return Promise.resolve('denied');
    }
    return new Promise((done) => {
      const timer = setTimeout(() => finish(false), 120000);
      const onAnswer = (e) => finish(!!(e && e.detail && e.detail.ok));
      async function finish(ok) {
        clearTimeout(timer);
        window.removeEventListener('spot-notify', onAnswer);
        if (!ok) return done('denied');
        // Saving the answer takes a moment.
        for (let i = 0; i < 10; i++) {
          let p = 'denied';
          try { p = await Notification.requestPermission(); } catch { /* unsupported */ }
          if (p === 'granted') return done(p);
          await new Promise((r) => setTimeout(r, 300));
        }
        done('denied');
      }
      window.addEventListener('spot-notify', onAnswer);
      ipc('app:notify:allow');
    });
  }
  function notifications(pane) {
    pane.append(card(null,
      switchRow('Desktop notifications', 'Shows new messages when this window is not in front.', 'notify', async (box) => {
        if (!box.checked) return;
        let p = 'denied';
        try { p = await Notification.requestPermission(); } catch { /* unsupported */ }
        // The desktop program asks you itself for a server you joined.
        if (p !== 'granted' && desktop) p = await askDesktopNotify();
        if (p !== 'granted') { prefs.notify = false; box.checked = false; applyPrefs(); toast('Notifications are off for this server.', true); }
      })));
  }

  // ---- Appearance ----
  function appearance(pane) {
    pane.append(card(null,
      switchRow('Lighter effects', 'Turns off all blur and motion. Use this on a slow PC.', 'calm'),
      switchRow('Member list', 'Shows the list of members beside the chat on wide windows.', 'members')));
  }

  // ---- Updates (desktop program only) ----
  function updates(pane) {
    const cur = h('b', null, 'Spot');
    const state = h('small', { 'aria-live': 'polite' }, '');
    const fill = h('i');
    const bar = h('div', { class: 'level', hidden: true }, fill);
    // Older desktops can only restart from a trusted page. Newer Windows
    // builds can also ask the user for native confirmation on a joined server.
    const needsHome = (u) => u?.state === 'ready' && !u.canSet && !u.canAskRestart;
    const act = h('button', { class: 'btn primary', type: 'button', hidden: true, onclick: () => {
      if (!needsHome(window.__spotUpdate)) return ipc('app:update:install');
      const home = () => { close(); ipc('home'); };
      if (V.channel || V.joining) confirmBox('Leave the call?', 'Going to the start screen disconnects this call. Choose “Restart now” there to finish updating.', 'Leave call', home);
      else home();
    } }, 'Update now');
    // The program may answer a check at once with the same state (it asks at
    // most every few seconds), so the click itself shows "Checking" briefly.
    let asking = 0;
    const check = h('button', { class: 'btn', type: 'button', onclick: () => {
      clearTimeout(asking);
      asking = setTimeout(() => { asking = 0; paint(); }, 900);
      paint();
      ipc('app:update:check');
    } }, 'Check now');
    stops.push(() => clearTimeout(asking));
    const auto = h('input', { type: 'checkbox', class: 'switch', role: 'switch', onchange: () => ipc(auto.checked ? 'app:update:auto:on' : 'app:update:auto:off') });
    const autoNote = h('small', null, '');
    const install = h('p', { class: 'set-note', hidden: true }, 'Updates need the installed program. Open Spot.exe and click Install first.');
    const paint = () => {
      const u = window.__spotUpdate;
      const ok = !!u && typeof u === 'object';
      const st = ok ? String(u.state) : '';
      const latest = ok && u.latest ? 'Spot ' + String(u.latest).slice(0, 24) : 'the new version';
      const pct = ok ? Math.max(0, Math.min(100, Math.round(Number(u.progress) || 0))) : 0;
      cur.textContent = ok && u.current ? 'Spot ' + String(u.current).slice(0, 24) : 'Spot';
      const loose = ok && u.installed === false; // run from a download, not installed
      state.textContent = !ok ? 'Update information is not available in this version of the program.'
        : st === 'checking' || (asking && (st === 'idle' || st === 'error')) ? 'Checking for updates…'
        : st === 'available' ? latest + ' is available.'
        : st === 'downloading' ? 'Downloading ' + latest + '… ' + pct + '%'
        : needsHome(u) ? latest + ' is downloaded. Choose “Restart now” on Spot’s start screen.'
        : st === 'ready' ? latest + ' is downloaded. Restart to finish.'
        : st === 'error' ? 'Could not update.' + (u.error ? ' ' + String(u.error).slice(0, 200) : '')
        // "checked" is only sent once a check has worked since the program started.
        : u.checked === false ? 'Not checked yet.'
        : 'You have the latest version.';
      bar.hidden = st !== 'downloading';
      fill.style.width = pct + '%';
      act.hidden = !(st === 'available' || st === 'ready');
      // A copy that is not installed cannot replace itself: the program opens the download page instead.
      act.textContent = needsHome(u) ? 'Open start screen' : st === 'ready' ? 'Restart to finish'
        : loose ? 'Get it' : u?.canSet ? 'Update now' : 'Download';
      check.disabled = !ok || !!asking || st === 'checking' || st === 'downloading' || st === 'ready';
      auto.checked = ok && !!u.auto && !loose;
      auto.disabled = !ok || !u.canSet || loose;
      autoNote.textContent = loose ? 'Needs the installed program.'
        : ok && !u.canSet ? 'Can be changed on Spot’s start screen or on your own server.' : 'Downloads and installs new versions by itself.';
      install.hidden = !ok || u.installed !== false;
    };
    window.addEventListener('spot-update', paint);
    stops.push(() => window.removeEventListener('spot-update', paint));
    paint();
    ipc('app:update:state');
    pane.append(
      card(null,
        h('div', { class: 'set-row' }, h('span', { class: 'set-text' }, cur, state), h('span', { class: 'set-acts' }, act, check)),
        bar, install),
      card(null,
        h('label', { class: 'set-row' }, h('span', { class: 'set-text' }, h('b', null, 'Update automatically'), autoNote), auto)));
  }

  // ---- About ----
  function about(pane) {
    const u = window.__spotUpdate;
    const app = desktop && u && u.current ? String(u.current).slice(0, 24) : '';
    pane.append(
      card(null, h('div', { class: 'about-head' }, h('img', { src: '/icon.png', alt: '', width: 52, height: 52 }),
        h('div', null, h('b', null, 'Spot'), h('span', null, 'A private community chat, hosted on a member’s own PC.')))),
      card(null,
        app && row('This program', null, h('span', { class: 'set-value' }, 'Version ' + app)),
        row('This server', S.server.name, h('span', { class: 'set-value' }, S.server.version ? 'Version ' + S.server.version : 'Version unknown')),
        row('Licence', 'Free and open source. You may use, copy and change it.', h('span', { class: 'set-value' }, 'MIT')),
        row('Source code', SOURCE_URL, h('button', { class: 'btn', type: 'button', onclick: () => copyText('https://' + SOURCE_URL, 'Address') }, 'Copy address'))));
  }

  // ---- window ----
  const SECTIONS = [
    ['account', 'My account', 'user', account],
    ['voice', 'Voice', 'mic', voice],
    ['video', 'Video', 'camera', video],
    ['screen', 'Screen share', 'screen', screen],
    ['notifications', 'Notifications', 'bell', notifications],
    ['appearance', 'Appearance', 'sun', appearance],
    desktop && ['updates', 'Updates', 'refresh', updates],
    ['about', 'About', 'info', about],
  ].filter(Boolean);
  const title = h('h3', { id: 'setTitle' });
  const tabs = new Map(), panes = new Map();
  let current = null;
  const show = (id, focus) => {
    if (!panes.has(id)) id = SECTIONS[0][0];
    if (current && current !== id && leave[current]) leave[current]();
    current = lastSection = id;
    for (const [k, tab] of tabs) {
      const on = k === id;
      tab.classList.toggle('on', on);
      tab.setAttribute('aria-selected', String(on));
      tab.tabIndex = on ? 0 : -1;
      panes.get(k).hidden = !on;
      if (on) { title.textContent = tab.textContent; if (focus) tab.focus(); tab.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
    }
    body.scrollTop = 0;
  };
  const nav = h('nav', { class: 'set-nav scroll', role: 'tablist', 'aria-label': 'Settings', 'aria-orientation': 'vertical',
    onkeydown: (e) => {
      const ids = SECTIONS.map((s) => s[0]), i = ids.indexOf(current);
      const to = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? ids[(i + 1) % ids.length]
        : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? ids[(i - 1 + ids.length) % ids.length]
        : e.key === 'Home' ? ids[0] : e.key === 'End' ? ids[ids.length - 1] : null;
      if (to) { e.preventDefault(); show(to, true); }
    } }, h('div', { class: 'set-nav-title' }, 'Settings'));
  const body = h('div', { class: 'set-body scroll' });
  for (const [id, label, ic, build] of SECTIONS) {
    const tab = h('button', { class: 'set-tab', type: 'button', role: 'tab', id: 'setTab-' + id, 'aria-controls': 'setPane-' + id, onclick: () => show(id) }, icon(ic, 17), h('span', null, label));
    const pane = h('div', { class: 'set-pane', role: 'tabpanel', id: 'setPane-' + id, 'aria-labelledby': 'setTab-' + id, hidden: true });
    build(pane);
    tabs.set(id, tab); panes.set(id, pane);
    nav.append(tab); body.append(pane);
  }
  const box = h('section', { class: 'glass settings', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'setTitle' },
    nav,
    h('div', { class: 'set-main' },
      h('header', null, title, h('button', { class: 'ibtn', type: 'button', title: 'Close', 'aria-label': 'Close settings', onclick: close }, icon('x'))),
      body));
  const veil = h('div', { class: 'veil set-veil', onmousedown: (e) => { if (e.target === veil) close(); } }, box);
  // Tab stays inside the window while it is open.
  box.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab') return;
    const items = [...box.querySelectorAll('button, input, select, textarea, [tabindex]')].filter((el) => !el.disabled && el.tabIndex >= 0 && el.offsetParent !== null);
    if (!items.length) return;
    const first = items[0], last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });
  $('#layer').append(veil);
  document.addEventListener('keydown', onKey);
  settingsClose = close;
  fillDevices();
  show(section || lastSection, true);
}

// ---- per-person volume popover ------------------------------------------------
// Opens beside a person in a voice channel: their volume here (0 to 300%),
// "Mute for me", and for staff who outrank them "Mute for everyone".
function closePop() {
  const p = V.pop;
  if (!p) return;
  V.pop = null;
  const hadFocus = p.el.contains(document.activeElement); // asked before the popover is gone
  p.el.remove();
  document.removeEventListener('mousedown', p.away, true);
  document.removeEventListener('keydown', p.key, true);
  window.removeEventListener('resize', closePop);
  if (!hadFocus) return;
  // The channel list is drawn again often, so the row that opened this may be a new one by now.
  const back = p.anchor && p.anchor.isConnected ? p.anchor : document.querySelector('#channels .vu[data-vu="' + p.uid + '"]');
  if (back && back.focus) back.focus();
}
// Brings the open popover in line with the server's voice list.
function syncPop() {
  const p = V.pop;
  if (!p) return;
  if (!vstate(p.uid) || !S.users.get(p.uid)) return closePop();
  if (p.all) p.all.checked = smuted(p.uid);
}
// Shared by the voice popover and the in-call playback sheets.
function volumeControl(label, initial, apply, aria = label) {
  const num = h('output', null, initial + '%');
  const reset = h('button', { class: 'link', type: 'button', hidden: initial === 100, onclick: () => { slider.value = 100; slider.oninput(); } }, 'Reset');
  const slider = h('input', { type: 'range', class: 'vol', min: 0, max: 300, step: 5, value: initial, 'aria-label': aria });
  slider.oninput = () => {
    const v = Number(slider.value);
    num.textContent = v + '%';
    reset.hidden = v === 100;
    slider.style.setProperty('--p', (v / 3) + '%');
    apply(v);
  };
  slider.style.setProperty('--p', (initial / 3) + '%');
  return [h('div', { class: 'pop-vol' }, h('span', null, label), reset, num), slider];
}
function openPop(uid, anchor) {
  const again = V.pop && V.pop.uid === uid;
  closePop(); closeQuality();
  const u = S.users.get(uid);
  if (again || !u || uid === S.me) return;
  const mine = heardOf(uid);
  const volume = (label, key, aria) => volumeControl(label, mine[key], (v) => { setHeard(uid, { [key]: v }); applyHearing(); }, aria);
  const forMe = h('input', { type: 'checkbox', class: 'switch', role: 'switch', checked: mine.mute,
    onchange: () => { setHeard(uid, { mute: forMe.checked }); applyHearing(); renderChannels(); renderStage(); } });
  const screenMute = h('input', { type: 'checkbox', class: 'switch', role: 'switch', checked: mine.smute,
    onchange: () => { setHeard(uid, { smute: screenMute.checked }); applyHearing(); } });
  const all = canServerMute(uid) ? h('input', { type: 'checkbox', class: 'switch', role: 'switch', checked: smuted(uid),
    onchange: () => serverMute(uid, all.checked) }) : null;
  const el = h('section', { class: 'glass pop', role: 'dialog', 'aria-label': 'Sound from ' + u.name },
    h('header', null, avatar(u), h('b', null, u.name)),
    volume('Voice volume', 'vol', 'Voice volume of ' + u.name),
    h('label', { class: 'set-row' }, h('span', { class: 'set-text' }, h('b', null, 'Mute for me'), h('small', null, 'Only you stop hearing them.')), forMe),
    h('div', { class: 'pop-sec' }, icon('screen', 14), 'Screen share sound'),
    volume('Volume', 'svol', 'Screen share volume of ' + u.name),
    h('label', { class: 'set-row' }, h('span', { class: 'set-text' }, h('b', null, 'Mute screen sound'), h('small', null, 'Only for you. Their voice stays on.')), screenMute),
    all && h('label', { class: 'set-row' }, h('span', { class: 'set-text' }, h('b', null, 'Mute for everyone'), h('small', null, 'Nobody hears them until an admin turns this off.')), all),
    all && h('div', { class: 'set-row' }, h('span', { class: 'set-text' }, h('b', null, 'Disconnect'), h('small', null, 'Takes them out of the voice channel. They can join again.')),
      h('button', { class: 'btn danger', type: 'button', onclick: () => { closePop(); voiceKick(uid); } }, 'Disconnect')));
  const layer = $('#layer');
  layer.append(el);
  // Beside the anchor where there is room, and always inside the window.
  const a = anchor.getBoundingClientRect(), L = layer.getBoundingClientRect();
  const w = el.offsetWidth, ht = el.offsetHeight;
  let x = a.right + 8, y = a.top;
  if (x + w > L.right - 8) x = a.left - w - 8;
  if (x < L.left + 8) { x = Math.min(Math.max(L.left + 8, a.left), L.right - w - 8); y = a.bottom + 6; }
  if (y + ht > L.bottom - 8) y = Math.max(L.top + 8, L.bottom - ht - 8);
  el.style.left = Math.max(8, x - L.left) + 'px';
  el.style.top = Math.max(8, y - L.top) + 'px';
  const pop = { uid, el, anchor, all,
    // A click on what opened this (or on the person's row, which may have been
    // drawn again since) is left to that control: it closes the popover itself.
    away: (e) => {
      const t = e.target;
      const row = t && t.closest ? t.closest('.vu[data-vu="' + uid + '"]') : null;
      if (!el.contains(t) && !anchor.contains(t) && !row) closePop();
    },
    key: (e) => { if (e.key === 'Escape') { e.stopPropagation(); closePop(); } } };
  V.pop = pop;
  document.addEventListener('mousedown', pop.away, true);
  document.addEventListener('keydown', pop.key, true);
  window.addEventListener('resize', closePop);
  const first = el.querySelector('input.vol');
  if (first) first.focus();
}

// ---- microphone -------------------------------------------------------------
// The browser does echo cancellation, automatic volume and "Standard" noise
// cancellation. "Strong" and "Voice enhance" are Spot's own, built from Web
// Audio nodes; the processed sound is what is sent to the others.
const micConstraints = () => {
  // Strong uses RNNoise instead of the browser's own filter; both at once
  // would muffle the voice. Where RNNoise cannot run, the browser's stays on.
  const ns = browserNs(prefs.nc);
  const c = { echoCancellation: !!prefs.ec, noiseSuppression: ns, autoGainControl: !!prefs.agc };
  if (prefs.mic) c.deviceId = { ideal: prefs.mic };
  return c;
};
const openMic = () => navigator.mediaDevices.getUserMedia({ audio: micConstraints() });
const stopStream = (s) => { if (s) s.getTracks().forEach((t) => t.stop()); };

// Playback gain is independent of the microphone and each person's volume.
// Keep the limiter after the gain, including for quiet Android calls.
function callVolume() {
  return vol300(prefs.callVolume);
}
function setCallVolume(value) {
  prefs.callVolume = vol300(Number(value));
  LS.set('prefs', prefs);
  if (V.bus) {
    if (prefs.callVolume === 0) V.bus.gain.setValueAtTime(0, V.ctx.currentTime);
    else V.bus.gain.setTargetAtTime(prefs.callVolume / 100, V.ctx.currentTime, 0.01);
  }
  applyHearing(); // the plain audio element fallback uses its own volume
  renderCallControls();
  if (V.ctx && !ctxLive(V.ctx)) wake(V.ctx).then(applyHearing);
}

// One sound engine per call.
function audioCtx() {
  if (V.ctx) return V.ctx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  try {
    // 48 kHz: RNNoise works at that rate only. The browser converts the
    // microphone and speakers to it if they use another.
    let ctx;
    try { ctx = new AC({ latencyHint: 'interactive', sampleRate: 48000 }); } catch { ctx = new AC({ latencyHint: 'interactive' }); }
    const bus = ctx.createGain();
    bus.gain.value = callVolume() / 100;
    const lim = ctx.createDynamicsCompressor();
    lim.threshold.value = -3; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.002; lim.release.value = 0.12;
    // The compressor node adds its own make-up gain (about 1.7 dB here); take it off again.
    const trim = ctx.createGain();
    trim.gain.value = 0.82;
    bus.connect(lim).connect(trim).connect(ctx.destination);
    V.ctx = ctx; V.bus = bus;
    // If the engine stops or starts (sound device lost, page not allowed to
    // play yet), switch between it and the plain fallbacks.
    ctx.onstatechange = () => { if (V.ctx === ctx && V.channel) { applyHearing(); micRefresh(false); } };
  } catch { V.ctx = null; V.bus = null; }
  return V.ctx;
}
// Starts a sound engine that the browser paused. Never waits long: a blocked
// engine must not hold up the call.
function wake(ctx) {
  if (!ctx || ctx.state === 'running') return Promise.resolve();
  return Promise.race([ctx.resume().catch(() => {}), new Promise((r) => setTimeout(r, 1200))]);
}
const ctxLive = (ctx) => !!ctx && ctx.state === 'running';

// The noise gate ("Strong"). This function runs inside an AudioWorklet, not
// in the page: it must not use anything from outside itself.
// It keeps an estimate of the background noise (the quietest level of the last
// few seconds) and turns the sound down, not off, while the level stays near
// it. It opens within a few milliseconds and waits before it closes again, so
// the start and the end of a word are kept.
// The numbers were tuned with a simulation (steady, humming and starting
// noise; loud, quiet and non-stop speech; mute and unmute). Changes should be
// run through one again: it is easy to trade let-through noise for cut words.
// ---- RNNoise ----
// Strong noise cancellation: RNNoise (xiph.org), a small neural network that
// takes keyboard, fans, traffic and voices in the background out of the
// microphone, run as WebAssembly in an AudioWorklet (from
// @sapphi-red/web-noise-suppressor and shiguredo/rnnoise-wasm; see
// THIRD_PARTY_NOTICES.md). About 1-2% of one processor core.
const RNN_ID = '@sapphi-red/web-noise-suppressor/rnnoise';
const rnnoiseCan = () => !!(window.AudioWorkletNode && window.WebAssembly && WebAssembly.validate);
// Whether the browser's own noise filter is asked for with this setting.
function browserNs(nc) { return nc === 'standard' || (nc === 'strong' && !rnnoiseCan()); }
let rnnWasm = null; // promise of the model and code, fetched once per page
const rnnLoads = new WeakMap(); // sound engine -> promise of the loaded worklet
function rnnoiseSimd() {
  // A tiny module that uses SIMD instructions: valid only where they exist.
  try { return WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11])); } catch { return false; }
}
// Answers an RNNoise node on `ctx`, or throws when it cannot run here.
async function rnnoiseNode(ctx) {
  if (!rnnoiseCan() || !ctx.audioWorklet) throw new Error('no worklet');
  if (ctx.sampleRate !== 48000) throw new Error('RNNoise needs 48 kHz');
  if (!rnnWasm) {
    rnnWasm = fetch(rnnoiseSimd() ? '/rnnoise-simd.wasm' : '/rnnoise.wasm').then((r) => {
      if (!r.ok) throw new Error('rnnoise ' + r.status);
      return r.arrayBuffer();
    });
    rnnWasm.catch(() => { rnnWasm = null; }); // try again next time
  }
  let p = rnnLoads.get(ctx);
  if (!p) { p = ctx.audioWorklet.addModule('/rnnoise-worklet.js'); rnnLoads.set(ctx, p); p.catch(() => rnnLoads.delete(ctx)); }
  const [bin] = await Promise.all([rnnWasm, p]);
  return new AudioWorkletNode(ctx, RNN_ID, {
    numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1], channelCount: 1, channelCountMode: 'explicit',
    processorOptions: { maxChannels: 1, wasmBinary: bin },
  });
}

const gateLoads = new WeakMap(); // sound engine -> promise of the loaded worklet
function gateReady(ctx) {
  if (!ctx.audioWorklet || !window.AudioWorkletNode) return Promise.reject(new Error('no worklet'));
  let p = gateLoads.get(ctx);
  if (!p) {
    // From a file on this server: the page's security policy does not allow blob: scripts.
    p = ctx.audioWorklet.addModule('/gate-worklet.js');
    gateLoads.set(ctx, p);
  }
  return p;
}

// Builds the microphone's processing chain on `ctx` and answers
// { track, an, stop }: the track to send, an analyser on the processed sound
// (null when the microphone is sent as it is) and a clean-up function.
//   microphone -> high-pass -> [RNNoise, or the noise gate] -> [presence, compressor, trim, limiter] -> out
async function buildMic(ctx, stream) {
  const raw = stream.getAudioTracks()[0] || null;
  const plain = { track: raw, an: null, stop() {} };
  const strong = prefs.nc === 'strong', enhance = !!prefs.enhance;
  // A paused engine would send silence, so then the microphone goes out as it is.
  if (raw && strong && !ctxLive(ctx)) {
    // No sound engine for RNNoise yet: let the browser filter meanwhile.
    raw.applyConstraints(Object.assign({}, raw.getConstraints(), { noiseSuppression: true })).catch(() => {});
  }
  if (!raw || !ctxLive(ctx) || (!strong && !enhance)) return plain;
  V.nc = null; // which noise filter runs, for the mic test and checks
  const nodes = [];
  const mk = (n) => { nodes.push(n); return n; };
  const drop = () => {
    // RNNoise frees its WebAssembly memory only when told to.
    if (nodes.rnn) { try { nodes.rnn.port.postMessage('destroy'); } catch { /* gone */ } }
    for (const n of nodes) { try { n.disconnect(); } catch { /* already gone */ } }
  };
  try {
    let tail = mk(ctx.createMediaStreamSource(stream));
    const hp = mk(ctx.createBiquadFilter());       // rumble, hum, desk knocks
    hp.type = 'highpass'; hp.frequency.value = 90; hp.Q.value = 0.7;
    tail = tail.connect(hp);
    if (strong) {
      try {
        const rnn = mk(await rnnoiseNode(ctx));
        nodes.rnn = rnn;
        tail = tail.connect(rnn);
        V.nc = 'rnnoise';
      } catch {
        // RNNoise cannot run here: the gate is next best.
        try {
          await gateReady(ctx);
          tail = tail.connect(mk(new AudioWorkletNode(ctx, 'spot-gate', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1], channelCount: 1, channelCountMode: 'explicit' })));
          V.nc = 'gate';
        } catch { V.nc = 'none'; /* no worklets here: carry on without */ }
        // The browser's own filter was left off for RNNoise: turn it back on.
        raw.applyConstraints(Object.assign({}, raw.getConstraints(), { noiseSuppression: true })).catch(() => {});
      }
    }
    if (enhance) {
      const pres = mk(ctx.createBiquadFilter());   // a little clarity around 3 kHz
      pres.type = 'peaking'; pres.frequency.value = 3200; pres.Q.value = 0.8; pres.gain.value = 3;
      // Evens out loud and quiet speech. The node adds make-up gain by itself
      // (about 5 dB with these values, and the limiter below about 2 dB more);
      // `trim` takes most of it off again, so quiet speech ends up roughly
      // 3 dB louder, loud speech a little quieter, and background noise is
      // not lifted much.
      const comp = mk(ctx.createDynamicsCompressor());
      comp.threshold.value = -18; comp.knee.value = 10; comp.ratio.value = 2.5; comp.attack.value = 0.006; comp.release.value = 0.2;
      const trim = mk(ctx.createGain());
      trim.gain.value = 0.6;
      // Catches peaks so the result never clips (its own make-up gain is under 2 dB).
      const lim = mk(ctx.createDynamicsCompressor());
      lim.threshold.value = -4; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.002; lim.release.value = 0.1;
      tail = tail.connect(pres).connect(comp).connect(trim).connect(lim);
    }
    const an = mk(ctx.createAnalyser());
    an.fftSize = 512;
    tail.connect(an);
    const dest = mk(ctx.createMediaStreamDestination());
    try { dest.channelCount = 1; } catch { /* stereo is fine too */ }
    tail.connect(dest);
    const track = dest.stream.getAudioTracks()[0];
    if (!track) throw new Error('no track');
    return { track, an, stop() { drop(); track.stop(); } };
  } catch {
    drop();
    return plain;
  }
}

// Applies microphone settings to a running call without rejoining.
// reopen: the microphone itself changed (device, echo cancellation, automatic
// volume, noise cancellation on or off), so it is opened again; otherwise only
// Spot's own processing is rebuilt. Runs one at a time; a change made
// meanwhile runs after.
function micRefresh(reopen) {
  if (!V.channel || !V.stream) return;
  if (reopen) V.micReopen = true;
  if (V.micBusy) { V.micAgain = true; return; }
  V.micBusy = true;
  const gen = V.gen, fresh = V.micReopen;
  V.micReopen = false;
  (async () => {
    let stream = V.stream, opened = null;
    if (fresh) {
      try { opened = await openMic(); stream = opened; } catch { toast('Could not reopen the microphone. The earlier setting stays on.', true); }
      if (gen !== V.gen) return stopStream(opened);
    }
    await wake(V.ctx);
    const chain = await buildMic(V.ctx, stream);
    if (gen !== V.gen) { chain.stop(); return stopStream(opened); }
    const old = V.chain, oldStream = V.stream;
    V.stream = stream; V.chain = chain; V.sent = chain.track;
    watchMic();
    sendMic(V.sent);
    selfMeter();
    applyLocal();
    if (old) old.stop();
    if (opened && oldStream !== opened) stopStream(oldStream);
    if (opened && V.onDevices) V.onDevices();
  })().catch(() => {}).then(() => {
    if (gen !== V.gen) return; // the call ended; teardown reset the flags
    V.micBusy = false;
    if (V.micAgain || V.micReopen) { V.micAgain = false; micRefresh(false); }
  });
}
// A microphone that is unplugged mid-call: try once to open the default one.
function watchMic() {
  const t = V.stream && V.stream.getAudioTracks()[0];
  if (!t) return;
  t.onended = () => {
    if (!V.stream || V.stream.getAudioTracks()[0] !== t || !V.channel) return;
    toast('Microphone disconnected.', true);
    micRefresh(true);
  };
}
// Your own speaking ring follows what the others get to hear.
function selfMeter() {
  if (V.chain && V.chain.an) { dropMeter(S.me); V.meters.set(S.me, { an: V.chain.an, off: null, buf: new Uint8Array(V.chain.an.fftSize) }); }
  else if (V.stream) meter(S.me, V.stream);
}

// ---- voice --------------------------------------------------------------------
// Audio goes straight between the people in the channel (WebRTC). The server
// only passes the connection details ("signals") between them.
function explainSecure() {
  dialog('Voice needs a secure page', (body, close) => {
    body.append(h('p', null, 'Browsers only allow the microphone on a secure (https) page or in the Spot desktop program.'));
    if (S.httpsPort) {
      const url = 'https://' + location.hostname + ':' + S.httpsPort + '/';
      body.append(h('p', null, 'Open the secure address below. Your browser will show a certificate warning once, because the certificate is made by the host’s own PC. Choose “Advanced”, then continue.'),
        h('div', { class: 'end' }, h('button', { class: 'btn', type: 'button', onclick: close }, 'Not now'), h('a', { class: 'btn primary', href: url }, 'Open secure address')));
    } else {
      body.append(h('p', null, 'Ask the host to turn HTTPS on, or join with the Spot desktop program.'));
    }
  });
}

// In memory only. A reload, explicit leave, rejection or account change
// ends the intent. Always release the old capture devices on disconnect.
const REJOIN_MS = 45000;
function rememberCall() {
  const watch = [];
  for (const what of ['cam', 'screen']) for (const uid of V.watching[what]) {
    watch.push([uid, what, vstate(uid)?.[what + '_id'], V.viewQuality.get(uid + '|' + what)]);
  }
  const r = V.resume = { channel: V.channel, callId: V.callId, me: S.me, token: S.token,
    watch, stage: V.stage, sharing: !!(V.cam || V.screen), until: Date.now() + REJOIN_MS };
  r.timer = setTimeout(() => {
    if (V.resume === r) { cancelResume(); toast('Could not reconnect to voice. Join the channel again when ready.', true); }
  }, REJOIN_MS);
}
function reconnectBanner() {
  if (!V.resume) return banner('Connection lost. Reconnecting…');
  banner('Reconnecting to ' + (channel(V.resume.channel)?.name || 'voice') + '… ');
  $('#banner').append(h('button', { class: 'btn small', type: 'button', onclick: cancelResume }, 'Cancel'));
}
function forgetCall() {
  if (!V.resume) return;
  clearTimeout(V.resume.timer);
  V.resume = null;
  banner(S.ws ? '' : 'Connection lost. Reconnecting…');
}
function cancelResume() {
  if (!V.resume) return;
  if (V.joining) voiceLeave();
  else forgetCall();
}
function resumeCall() {
  const r = V.resume;
  if (r.me !== S.me || r.token !== S.token || channel(r.channel)?.kind !== 'voice' ||
      Date.now() >= r.until || (!r.callId && vstate(S.me))) {
    cancelResume();
    return toast('Voice disconnected. Join a channel to start a new call.', true);
  }
  reconnectBanner();
  voiceJoin(r.channel, r);
}
async function voiceJoin(id, resume = null) {
  if (!resume) cancelResume();
  if (V.channel === id || V.joining) return;
  if (S.ws?.readyState !== 1) return toast('Waiting for the server. Try again shortly.', true);
  if (!window.isSecureContext || !navigator.mediaDevices || !window.RTCPeerConnection) { forgetCall(); return explainSecure(); }
  if (V.channel) voiceLeave();
  V.joining = id;
  const gen = V.gen;
  // Made now, while this still counts as a click: browsers only let sound start from one.
  const ctx = audioCtx();
  const woke = wake(ctx);
  let stream;
  try {
    stream = await openMic();
  } catch {
    if (gen !== V.gen) return;
    voiceTeardown();
    return toast('Microphone not available. Allow microphone access to join voice.', true);
  }
  // Cancelled while the microphone was opening (an error, or signed out).
  if (gen !== V.gen) return stopStream(stream);
  V.stream = stream;
  if (V.muted || V.deaf || resume) stream.getAudioTracks().forEach((t) => { t.enabled = false; });
  await woke;
  if (gen !== V.gen) return;
  const chain = await buildMic(ctx, stream);
  if (gen !== V.gen) return chain.stop();
  V.chain = chain; V.sent = chain.track;
  watchMic();
  if (resume && Date.now() >= resume.until) return cancelResume();
  if (!send({ t: 'voice_join', channel: id, resume: resume?.callId, muted: V.muted || V.deaf, deaf: V.deaf })) voiceTeardown(!!resume);
}

function voiceLeave() {
  if (!V.channel && !V.joining) return forgetCall();
  send({ t: 'voice_leave' });
  // Teardown first: it closes the call's sound engine, so the tone needs one of its own.
  voiceTeardown();
  beep(false);
}

// ---- hearing the others ----
// Each person's microphone and screen sound plays through the sound engine
// with a volume of its own (0 to 300%). The hidden <audio> element stays
// attached and muted, because Chromium only feeds a call's sound into the
// engine while an element is playing it. If the engine is not running, the
// element plays the sound itself (then at most 100%).
const vstate = (uid) => S.voice.find((v) => v.user === uid);
const smuted = (uid) => { const v = vstate(uid); return !!(v && v.smuted); };

function hear(uid, p, key, stream) {
  dropEar(uid, p, key);
  const el = h('audio', { autoplay: true });
  $('#audio').append(el);
  el.srcObject = stream;
  const ear = { el, src: null, gain: null, key };
  const ctx = audioCtx();
  if (ctx && V.bus) {
    try {
      ear.src = ctx.createMediaStreamSource(stream);
      ear.gain = ctx.createGain();
      ear.src.connect(ear.gain).connect(V.bus);
    } catch {
      if (ear.src) { try { ear.src.disconnect(); } catch { /* not connected */ } }
      ear.src = ear.gain = null;
    }
  }
  p[key] = ear;
  applyEar(uid, ear);
  el.play().catch(() => {});
  if (key === 'audio') { if (ear.src) meterNode(uid, ear.src); else meter(uid, stream); }
  wake(ctx).then(applyHearing);
}
function dropEar(uid, p, key) {
  const ear = p[key];
  if (!ear) return;
  if (key === 'audio') dropMeter(uid);
  for (const n of [ear.src, ear.gain]) if (n) { try { n.disconnect(); } catch { /* already gone */ } }
  if (ear.el) { ear.el.srcObject = null; ear.el.remove(); }
  p[key] = null;
}
function applyEar(uid, ear) {
  const mine = heardOf(uid);
  const screen = ear.key === 'sound';
  // Someone muted by an admin is silenced here too, whatever their program
  // sends. Their screen's sound has its own volume and mute.
  const silent = V.deaf || smuted(uid) || (screen ? mine.smute : mine.mute);
  const vol = silent ? 0 : (screen ? mine.svol : mine.vol) / 100;
  const web = !!ear.gain && ctxLive(V.ctx);
  if (ear.gain) ear.gain.gain.value = web ? vol : 0;
  if (!ear.el) return; // through the host, see hubSound and hearRelayed
  ear.el.muted = web || silent || callVolume() === 0;
  ear.el.volume = Math.min(1, vol * callVolume() / 100);
}
function applyHearing() {
  for (const [uid, p] of V.peers) if (p.audio) applyEar(uid, p.audio);
  for (const [uid, ear] of hub.ears) applyEar(uid, ear);
}

function closePeer(uid, p) {
  clearTimeout(p.timer);
  for (const key of ST.prev.keys()) if (key.startsWith(uid + '|')) ST.prev.delete(key);
  try { p.pc.close(); } catch { /* already closed */ }
  dropEar(uid, p, 'audio');
  hubDrop(uid + '|cam'); hubDrop(uid + '|screen');
  dropMeter(uid);
  V.peers.delete(uid); V.speaking.delete(uid);
  if (p.relay) relayTo();
  // Also when the call view is hidden, so no video keeps a stream alive.
  dropTile('u' + uid); dropTile('s' + uid);
}

function voiceTeardown(retrying = false) {
  if (!retrying) forgetCall();
  V.callId = null;
  if (ST.close) ST.close();
  V.gen++;
  closePop(); closeQuality();
  for (const [uid, p] of [...V.peers]) closePeer(uid, p);
  hubClose();
  for (const t of [V.cam, V.screen, V.screenAudio]) if (t) t.stop();
  if (V.chain) V.chain.stop();
  stopStream(V.stream);
  V.chain = V.sent = null;
  V.micBusy = V.micAgain = V.micReopen = false;
  V.cam = V.camStream = V.screen = V.screenAudio = V.screenStream = V.screenCap = null;
  V.camBusy = V.screenBusy = V.camWant = V.camAgain = false;
  camMark();
  for (const k of [...V.tiles.keys()]) dropTile(k);
  V.focus = null; V.turns.clear(); V.facing = ''; V.flip = false;
  clearInterval(V.timer);
  for (const uid of [...V.meters.keys()]) dropMeter(uid);
  if (V.ctx) { const ctx = V.ctx; V.ctx = V.bus = null; ctx.onstatechange = null; ctx.close().catch(() => {}); }
  V.meters.clear(); V.speaking.clear();
  V.stream = null; V.channel = null; V.joining = false;
  const wasStage = V.stage;
  setStage(false);
  // Back in the chat: show what arrived during the call, as openChannel would.
  if (wasStage && S.ready && S.cur) { renderMessages(false); markRead(S.cur); }
  if (S.ready) { renderVoiceDock(); renderChannels(); renderMe(); }
}

// Puts the mute, deafen and "muted by an admin" state into effect on this PC.
function applyLocal() {
  // Muted by an admin: nothing of yours is sent, neither microphone nor shared sound.
  const gagged = smuted(S.me);
  const live = !V.muted && !V.deaf && !gagged;
  if (V.stream) V.stream.getAudioTracks().forEach((t) => { t.enabled = live; });
  if (V.sent) V.sent.enabled = live;
  if (V.screenAudio) V.screenAudio.enabled = !gagged;
  // Deafen silences everything you hear, screen sound included. Mute leaves the camera alone.
  applyHearing();
  renderMe(); renderStage();
}
// The same, and tells the server so the others see it.
function applyVoiceState() {
  applyLocal();
  if (V.channel) send({ t: 'voice_state', muted: V.muted || V.deaf, deaf: V.deaf, video: !!V.cam, screen: !!V.screen });
}

// While deafened the mic counts as muted, so one click turns sound and mic back on.
function toggleMute() {
  if (V.channel && smuted(S.me) && !V.deaf) return toast('An admin muted you. Only an admin can unmute you.');
  if (V.deaf) { V.deaf = false; V.muted = false; } else V.muted = !V.muted;
  applyVoiceState();
}
function toggleDeaf() {
  V.deaf = !V.deaf;
  applyVoiceState();
}

// Staff: mute or unmute someone for the whole server (the server checks the rank again).
const canServerMute = (uid) => { const u = S.users.get(uid); return !!u && uid !== S.me && staff() && rank(me()) > rank(u); };
function voiceKick(uid) {
  if (!send({ t: 'voice_kick', user: uid })) toast('Not connected.', true);
}
function serverMute(uid, muted) {
  if (!send({ t: 'voice_mute', user: uid, muted: !!muted })) toast('Not connected.', true);
}

// ---- voice connections ----
// Every connection has one sound track each way: the processed microphone
// (see buildMic). It is swapped with replaceTrack, without a new offer.
function sendMic(track) {
  relayMic();
  for (const p of V.peers.values()) {
    if (p.relay) continue;
    const tr = p.pc.getTransceivers()[0];
    if (tr) tr.sender.replaceTrack(track).then(() => tunePeer(p), () => {}); // else the answer picks it up
  }
}
// Applies the voice quality to one connection. Calls are chained per
// connection, because overlapping setParameters calls reject each other.
function tunePeer(p) {
  p.tuning = (p.tuning || Promise.resolve()).then(() => tuneNow(p)).catch(() => {});
}
function tuneAll() { for (const p of V.peers.values()) tunePeer(p); relayMic(); }
async function tuneNow(p) {
  if (!p.pc.currentRemoteDescription || p.pc.signalingState === 'closed') return;
  const tr = p.pc.getTransceivers()[0];
  const prm = tr && tr.sender.getParameters();
  if (!prm || !prm.encodings || !prm.encodings.length) return;
  for (const e of prm.encodings) e.maxBitrate = (VOICE_Q[prefs.voiceQ] || VOICE_Q.standard)[1];
  await tr.sender.setParameters(prm);
}

// ---- camera and screen: the media connection ----
// Voice goes straight between the people in a call. Camera, screen and the
// screen's sound go through the host instead, over a connection that loses
// nothing, so that they keep their size, frame rate and sharpness on any
// network; a slow one adds delay (see media-worker.js and src/media.rs).
const HUB_OLD = 'This browser cannot show or send camera and screen sharing. Use the Spot program, Chrome or Edge.';
const hub = { w: null, v: null, shows: new Map(), ears: new Map(), stats: null, voiceStats: null, notes: new Map(),
  link: null, voiceLink: null, recovering: new Set(), audience: null };
const hubUrl = () => (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/media';
// Whether the worker can hand finished pictures straight to the player.
const hubDirect = () => !!window.MediaStreamTrackGenerator && 'rotation' in VideoFrame.prototype;
const hubWorks = () => !!(window.Worker && window.VideoEncoder && window.VideoDecoder);
function hubOpen() {
  hubClose();
  if (!hubWorks() || !S.media) return;
  hub.link = 'connecting';
  const w = hub.w = new Worker('media-worker.js');
  w.onmessage = (e) => { if (hub.w === w) hubMessage(e.data); else if (e.data.frame) e.data.frame.close(); };
  w.postMessage({ t: 'open', key: S.media, direct: hubDirect(), small: SMALL, url: hubUrl() });
  applyLate();
  hubSend(1, V.cam); hubSend(2, V.screen); hubSendSound(V.screenAudio);
  hubView();
}
function hubClose() {
  if (hub.w) hub.w.postMessage({ t: 'close' });
  for (const k of ['stop1', 'stop2']) if (hub[k]) { hub[k](); hub[k] = null; }
  if (hub.mic) { hub.mic(); hub.mic = null; }
  if (hub.v) hub.v.postMessage({ t: 'close' });
  hub.w = hub.v = hub.stats = hub.voiceStats = null;
  hub.link = hub.voiceLink = hub.audience = null;
  V.panel?.close();
  closePip();
  V.viewQuality.clear();
  hub.recovering.clear();
  V.watching.cam.clear(); V.watching.screen.clear();
  for (const k of [...hub.shows.keys()]) hubDrop(k);
  for (const uid of hub.ears.keys()) hubDrop(uid + '|screen');
  hub.notes.clear();
}
// Switching to chat pauses pictures but keeps the sound of chosen shares.
function hubView() {
  if (hub.w) hub.w.postMessage({ t: 'view', on: V.stage, visible: !document.hidden,
    quality: Object.fromEntries(V.viewQuality),
    pip: V.pip && (V.pip.native || !document.hidden) ? V.pip.key : null,
    watch: { cam: [...V.watching.cam], screen: [...V.watching.screen] } });
}
const VIEW_TIERS = ['Original', '720p', '360p'];
function setViewQuality(uid, what, quality) {
  if (!hub.w || !V.channel || !isWatching(uid, what) || ![0, 1, 2].includes(quality)) return;
  const key = uid + '|' + what;
  if (quality) V.viewQuality.set(key, quality); else V.viewQuality.delete(key);
  hubView();
  renderStage();
}
function isWatching(uid, what) { return V.watching[what].has(uid); }
function setWatching(uid, what, on) {
  if (uid === S.me || isWatching(uid, what) === on) return;
  const v = vstate(uid);
  if (on && (!V.channel || v?.channel !== V.channel || !(what === 'cam' ? v.video : v.screen))) return;
  if (on && !hub.w) return toast(HUB_OLD, true);
  if (on) V.watching[what].add(uid);
  else stopWatching(uid, what);
  hubView();
  renderStage();
}
function stopWatching(uid, what) {
  V.watching[what].delete(uid);
  const key = uid + '|' + what;
  V.viewQuality.delete(key);
  if (V.panel?.key === key) V.panel.close();
  if (V.pip?.key === key) closePip();
  hub.recovering.delete(key);
  hubDrop(key);
  const k = (what === 'cam' ? 'u' : 's') + uid, tile = V.tiles.get(k);
  if (tile) {
    clearTimeout(tile.single);
    if (isFull(tile)) leaveFull(tile);
    tile.stats.hidden = true;
    if (tile.quality) tile.quality.hidden = true;
  }
  if (V.focus === k) V.focus = null;
}
// A note that must not come back every few seconds.
function hubNote(key, text, bad) {
  const t = Date.now();
  if (t - (hub.notes.get(key) || 0) < 45000) return;
  hub.notes.set(key, t);
  toast(text, bad, { ms: 7000 });
}
const hubFps = (kind) => (kind === 1 ? camQ().fps : screenQ().fps || 0); // 0: every picture the source gives
function hubSend(kind, track) {
  hub['dead' + kind] = false;
  if (hub['stop' + kind]) { hub['stop' + kind](); hub['stop' + kind] = null; }
  if (!hub.w) return;
  if (!track) return hub.w.postMessage({ t: 'unsend', kind });
  const w = hub.w;
  // A phone's browser that cannot say how its pictures lie: always copy them.
  const copies = kind === 1 && (hub.flat || (touchy() && !('rotation' in VideoFrame.prototype)));
  if (window.MediaStreamTrackProcessor && !copies) {
    const { readable } = new MediaStreamTrackProcessor({ track, maxBufferSize: 3 });
    return w.postMessage({ t: 'send', kind, fps: hubFps(kind), readable }, [readable]);
  }
  // Other browsers: take the pictures from a hidden player.
  w.postMessage({ t: 'send', kind, fps: hubFps(kind) });
  const el = h('video', { muted: true, playsInline: true });
  el.muted = true; el.srcObject = new MediaStream([track]);
  let on = true, copy = null, pen = null, last = 0, waits = 0;
  // One picture at a time: the next is made once the worker took this one, so
  // a slow device leaves pictures out instead of piling them up.
  hub['took' + kind] = () => { waits = 0; };
  const due = () => {
    const t = performance.now(), fps = hubFps(kind);
    if ((waits && t - waits < 1000) || (fps && t - last < 600 / fps)) return false;
    last = waits = t;
    return true;
  };
  const next = () => {
    if (!on || hub.w !== w) return;
    if (el.videoWidth && due()) {
      const timestamp = Math.round(performance.now() * 1000);
      let frame = copies ? null : new VideoFrame(el, { timestamp });
      // A phone's picture can come as the sensor sees it, lying on its side,
      // with nothing that says so. The player shows it upright: copy that.
      if (!frame || (frame.displayWidth > frame.displayHeight) !== (el.videoWidth > el.videoHeight)) {
        if (frame) frame.close();
        if (!copy) { copy = document.createElement('canvas'); pen = copy.getContext('2d', { alpha: false }); }
        const [cw, ch] = SMALL ? fitSmall(el.videoWidth, el.videoHeight, kind === 1 ? camQ() : CAM_RES[1080]) : [el.videoWidth, el.videoHeight];
        if (copy.width !== cw || copy.height !== ch) { copy.width = cw; copy.height = ch; }
        pen.drawImage(el, 0, 0, cw, ch);
        frame = new VideoFrame(copy, { timestamp });
      }
      w.postMessage({ t: 'frame', kind, frame }, [frame]);
    }
    el.requestVideoFrameCallback(next);
  };
  el.play().then(() => el.requestVideoFrameCallback(next)).catch(() => {});
  hub['stop' + kind] = () => { on = false; el.srcObject = null; if (copy) copy.width = copy.height = 0; hub['took' + kind] = null; };
}
// The size of a copy on an iPhone or iPad: no more than chosen, whatever its
// camera gave. A camera that is nearly square may be a little higher.
function fitSmall(w, h, most) {
  const k = Math.min(1, most.w / Math.max(w, h), Math.sqrt(most.w * most.h * 1.34 / (w * h)));
  return k < 1 ? [Math.round(w * k / 2) * 2, Math.round(h * k / 2) * 2] : [w, h];
}
// What is sent must lie the same way as your own picture on this page. If
// not, this browser does not say how to turn it: copy it from a player.
function checkTurn(sent) {
  const t = V.tiles.get('u' + S.me), v = t && t.video;
  if (hub.flat || !V.cam || !sent || !sent.w || !v || v.hidden || !v.videoWidth || sent.w === sent.h || v.videoWidth === v.videoHeight
    || (sent.w > sent.h) === (v.videoWidth > v.videoHeight)) { hub.off = 0; return; }
  if (++hub.off < 3) return; // the phone may just be turning
  hub.flat = true;
  hubSend(1, V.cam);
}
function hubSendSound(track) {
  if (!hub.w) return;
  if (!track || !window.MediaStreamTrackProcessor || !window.AudioEncoder) return hub.w.postMessage({ t: 'unsendsound' });
  const { readable } = new MediaStreamTrackProcessor({ track });
  hub.w.postMessage({ t: 'sendsound', readable }, [readable]);
}
function hubMessage(m) {
  const k = m.uid + '|' + (m.kind === 1 ? 'cam' : 'screen');
  if (m.t === 'link') {
    hub.link = m.state;
    if (hub.link !== 'connected') hub.stats = hub.audience = null;
    renderStage();
  } else if (m.t === 'audience') {
    hub.audience = m;
    renderStage();
  } else if (m.t === 'qualityerror') {
    const what = m.kind === 1 ? 'cam' : 'screen';
    if (!m.quality || V.viewQuality.get(k) !== m.quality || !isWatching(m.uid, what)) return;
    setViewQuality(m.uid, what, 0);
    const reason = VIEW_TIERS[m.quality] + ' isn’t available for ' + uname(m.uid) + '’s ' + (m.kind === 1 ? 'camera' : 'screen') + '. Switched to Original.';
    if (V.panel?.key === k) V.panel.notice.textContent = reason;
    else toast(reason);
  } else if (m.t === 'recovering' || m.t === 'resumed') {
    if (!isWatching(m.uid, m.kind === 1 ? 'cam' : 'screen')) return;
    if (m.t === 'recovering') hub.recovering.add(k); else hub.recovering.delete(k);
    renderStage();
  } else if (m.t === 'show') {
    if (!isWatching(m.uid, m.kind === 1 ? 'cam' : 'screen')) return;
    hubDrop(k, true);
    if (hubDirect()) {
      const gen = new MediaStreamTrackGenerator({ kind: 'video' });
      hub.shows.set(k, { stream: new MediaStream([gen]) });
      hub.w.postMessage({ t: 'out', k, writable: gen.writable }, [gen.writable]);
    } else {
      const c = document.createElement('canvas');
      const draw = c.getContext('2d', { alpha: false, desynchronized: true });
      hub.shows.set(k, { c, draw, stream: c.captureStream() });
    }
    if (V.pip?.key === k) bindPip(V.pip);
    renderStage();
  } else if (m.t === 'pic') {
    const s = hub.shows.get(k), f = m.frame;
    try { if (s && s.c) {
      const fw = f.displayWidth, fh = f.displayHeight, side = m.turn % 180 !== 0, cw = side ? fh : fw, ch = side ? fw : fh;
      const [ow, oh] = SMALL ? fitSmall(cw, ch, CAM_RES[1080]) : [cw, ch], kx = ow / cw, ky = oh / ch;
      if (s.c.width !== ow || s.c.height !== oh) { s.c.width = ow; s.c.height = oh; }
      if (m.turn) {
        s.draw.setTransform(kx, 0, 0, ky, ow / 2, oh / 2);
        s.draw.rotate(m.turn * Math.PI / 180);
        s.draw.drawImage(f, -fw / 2, -fh / 2);
        s.draw.setTransform(1, 0, 0, 1, 0, 0);
      } else s.draw.drawImage(f, 0, 0, ow, oh);
    } } finally {
      f.close();
      hub.w.postMessage({ t: 'drawn', k }); // the worker counts on it
    }
  } else if (m.t === 'took') { const took = hub['took' + m.kind]; if (took) took(); } else if (m.t === 'sound') hubSound(m);
  // Only the one-second stats loop samples WebRTC. A worker update just
  // before a timer tick would otherwise leave almost no time between reads.
  else if (m.t === 'stats') { hub.stats = { ...m, time: Date.now() }; checkTurn(m.sending[1]); hubTidy(); }
  else if (m.t === 'skipped') {
    hubNote('skip' + m.user, 'Your connection is too slow for ' + uname(m.user) + '’s picture. It was ' + m.max / 1000 + ' seconds behind and jumped forward to live.', true);
  } else if (m.t === 'viewerslow') {
    hubNote('slow' + m.user, uname(m.user) + '’s connection is too slow for the quality you send. Their picture jumps forward every time it is ' + m.max / 1000 + ' seconds behind. A lower quality, or No delay, would fit.', true);
  } else if (m.t === 'sendskipped') {
    hubNote('send', 'Your upload is too slow for the quality you chose. The others were ' + m.max / 1000 + ' seconds behind, so it jumped forward to live. A lower quality, or No delay, would fit.', true);
  } else if (m.t === 'tooslow') {
    hubNote('cpu' + m.kind, 'This device cannot encode your ' + (m.kind === 1 ? 'camera' : 'screen') + ' at the size and frame rate you chose, so some pictures are left out. A lower setting would fit.', true);
  } else if (m.t === 'noencoder') {
    hub['dead' + m.kind] = true; // started again by a change of quality
    hubNote('enc' + m.kind, 'This device cannot encode video of that size. Choose a lower resolution.', true);
  } else if (m.t === 'slowdecode') {
    hubNote('dec' + m.uid, 'This device cannot show ' + uname(m.uid) + '’s picture as fast as it comes. It was ' + m.max / 1000 + ' seconds behind and jumped forward to live.', true);
  } else if (m.t === 'decerror' && m.soft) {
    hubNote('dec' + m.uid, 'This device cannot show ' + uname(m.uid) + '’s picture. A lower resolution may work.', true);
  }
}
function hubDrop(k, quiet) {
  const s = hub.shows.get(k);
  if (s) { for (const t of s.stream.getTracks()) t.stop(); hub.shows.delete(k); }
  if (hub.w && !quiet) hub.w.postMessage({ t: 'unshow', k });
  if (!quiet && k.endsWith('|screen')) {
    const uid = Number(k.split('|')[0]), ear = hub.ears.get(uid);
    if (ear) { try { ear.gain.disconnect(); } catch { /* already gone */ } hub.ears.delete(uid); }
  }
}
// Forgets pictures of people who left or turned theirs off.
function hubTidy(before) {
  // A later share, even from the same person, needs a new choice.
  let changed = false;
  for (const what of ['cam', 'screen']) for (const uid of V.watching[what]) {
    const v = vstate(uid);
    const prior = before?.get(uid)?.[what + '_id'];
    if (v?.channel === V.channel && (what === 'cam' ? v.video : v.screen) && (!prior || prior === v[what + '_id'])) continue;
    stopWatching(uid, what);
    changed = true;
  }
  if (changed) hubView();
  for (const k of [...hub.shows.keys()]) {
    const [uid, what] = k.split('|'), v = vstate(Number(uid));
    if (!v || v.channel !== V.channel || !(what === 'cam' ? v.video : v.screen)) hubDrop(k);
  }
  // A picture turned by hand stays turned until its camera or share ends.
  for (const k of [...V.turns.keys()]) {
    const v = vstate(Number(k.slice(1)));
    if (!v || v.channel !== V.channel || !(k[0] === 's' ? v.screen : v.video)) { V.turns.delete(k); if (V.tiles.has(k)) shape(V.tiles.get(k)); }
  }
  if (V.channel && !hubWorks() && S.voice.some((v) => v.channel === V.channel && v.user !== S.me && (v.video || v.screen))) hubNote('old', HUB_OLD, true);
}
// ---- voice through the host ----
// For two people whose PCs cannot reach each other directly (strict
// networks, hidden IP addresses, web browsers): their voice takes the way
// through the host, on a connection of its own.
const RELAY_AFTER = 6000; // ms without a direct connection
function relayVoice(uid, tell) {
  const p = V.peers.get(uid);
  if (!p || p.relay) return;
  if (!window.AudioEncoder || !window.AudioDecoder) {
    return toast('Could not connect voice with ' + uname(uid) + '. ' + HUB_OLD, true);
  }
  p.relay = true;
  clearTimeout(p.timer);
  dropEar(uid, p, 'audio');
  try { p.pc.close(); } catch { /* already closed */ }
  if (tell) send({ t: 'signal', to: uid, data: { relay: true } });
  if (!hub.v && S.media) {
    hub.voiceLink = 'connecting';
    const w = hub.v = new Worker('media-worker.js');
    w.onmessage = ({ data }) => {
      if (hub.v !== w) return;
      if (data.t === 'voice') hearRelayed(data);
      else if (data.t === 'link') { hub.voiceLink = data.state; hub.voiceStats = null; renderStage(); }
      else if (data.t === 'voiceStats') hub.voiceStats = { ...data, time: Date.now() };
    };
    w.postMessage({ t: 'open', key: S.media, voice: true, url: hubUrl() });
    relayMic();
  }
  relayTo();
}
function relayTo() {
  if (!hub.v) return;
  const users = [...V.peers].filter(([, p]) => p.relay).map(([uid]) => uid);
  if (hub.voiceStats) {
    for (const id of Object.keys(hub.voiceStats.receiving)) if (!users.includes(Number(id))) delete hub.voiceStats.receiving[id];
    if (!users.length) hub.voiceStats = null;
  }
  hub.v.postMessage({ t: 'to', users });
}
function relayMic() {
  if (hub.mic) { hub.mic(); hub.mic = null; }
  if (!hub.v || !V.sent) return;
  const bitrate = (VOICE_Q[prefs.voiceQ] || VOICE_Q.standard)[1];
  if (window.MediaStreamTrackProcessor) {
    const { readable } = new MediaStreamTrackProcessor({ track: V.sent });
    return hub.v.postMessage({ t: 'sendsound', readable, bitrate }, [readable]);
  }
  // Firefox and Safari: take the samples from the sound engine.
  const ctx = V.ctx, w = hub.v;
  let on = true, src = null, node = null;
  hub.mic = () => { on = false; if (src) src.disconnect(); if (node) { node.port.onmessage = null; node.disconnect(); } };
  (ctx && ctx.audioWorklet ? ctx.audioWorklet.addModule('/mic-worklet.js') : Promise.reject(new Error('no worklet'))).then(() => {
    if (!on || hub.v !== w) return;
    w.postMessage({ t: 'sendsound', bitrate });
    src = ctx.createMediaStreamSource(new MediaStream([V.sent]));
    node = new AudioWorkletNode(ctx, 'spot-mic', { numberOfOutputs: 0, channelCount: 1, channelCountMode: 'explicit' });
    node.port.onmessage = (e) => w.postMessage({ t: 'pcm', x: e.data, rate: ctx.sampleRate }, [e.data.buffer]);
    src.connect(node);
  }).catch(() => { if (on) toast('The others cannot hear you in this browser. Use Spot, Chrome or Edge.', true); });
}
// Pieces of 20 ms, played end to end. How much is kept in store follows how
// unevenly they arrive; what comes too late is skipped, so it stays live.
function hearRelayed(m) {
  const p = V.peers.get(m.uid), ctx = V.ctx;
  if (!p || !p.relay || !ctx || !V.bus || ctx.state !== 'running') return;
  let ear = p.audio;
  if (!ear) {
    ear = p.audio = { key: 'audio', el: null, src: ctx.createGain(), gain: ctx.createGain(), next: 0, store: 0.06 };
    ear.src.connect(ear.gain).connect(V.bus);
    applyEar(m.uid, ear);
    meterNode(m.uid, ear.src);
  }
  const t = ctx.currentTime;
  if (ear.next < t + 0.005) {
    if (ear.next) ear.store = Math.min(0.4, ear.store * 1.4);
    ear.next = t + ear.store;
  }
  if (ear.next - t > ear.store + 0.12) return;
  ear.store = Math.max(0.04, ear.store * 0.9997);
  const buf = ctx.createBuffer(1, m.x.length, m.rate);
  buf.copyToChannel(m.x, 0);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.connect(ear.src);
  src.start(ear.next);
  ear.next += buf.duration;
}
const hubStream = (uid, what) => { const s = hub.shows.get(uid + '|' + what); return s ? s.stream : null; };
// A screen's sound arrives in small pieces, each with the moment it belongs
// to the picture. They are played end to end, a hair faster or slower to
// stay with the picture, and moved only when they are clearly off.
function hubSound(m) {
  const ctx = V.ctx, v = vstate(m.uid);
  // A share that just ended can still have sound on its way here.
  if (!isWatching(m.uid, 'screen') || !v?.screen || !ctx || !V.bus || ctx.state !== 'running') return;
  let ear = hub.ears.get(m.uid);
  if (!ear) {
    ear = { key: 'sound', el: null, gain: ctx.createGain(), next: 0, rate: 1 };
    ear.gain.connect(V.bus);
    hub.ears.set(m.uid, ear);
    applyEar(m.uid, ear);
  }
  const at = ctx.currentTime + (m.at - performance.timeOrigin - performance.now()) / 1000;
  const off = at - ear.next;
  if (Math.abs(off) > 0.08) ear.next = at;
  if (ear.next < ctx.currentTime) { ear.next = 0; return; }
  const buf = ctx.createBuffer(m.ch.length, m.ch[0].length, m.rate);
  m.ch.forEach((x, i) => buf.copyToChannel(x, i));
  const src = ctx.createBufferSource();
  src.buffer = buf;
  // Left alone while it is close: each change of speed is a tiny click.
  if (Math.abs(off) > 0.08 || Math.abs(off) < 0.004) ear.rate = 1;
  else if (Math.abs(off) > 0.02) ear.rate = Math.max(0.9, Math.min(1.15, 1 - off * 2));
  src.playbackRate.value = ear.rate;
  src.connect(ear.gain);
  src.start(ear.next);
  ear.next += buf.duration / src.playbackRate.value;
}

function peer(uid, initiator) {
  let p = V.peers.get(uid);
  if (p) return p;
  const pc = new RTCPeerConnection(rtcConfig());
  p = { pc, audio: null, queue: [], remote: false, tuning: null, relay: false };
  V.peers.set(uid, p);
  // Hiding the address without a relay: there is no direct way to wait for.
  const waitForPeer = (ms) => {
    clearTimeout(p.timer);
    p.timer = setTimeout(() => { if (V.peers.get(uid) === p && pc.connectionState !== 'connected') relayVoice(uid, true); }, ms);
  };
  waitForPeer(prefs.hideIp && !S.turn ? 300 : RELAY_AFTER);
  if (initiator) {
    pc.addTransceiver(V.sent || 'audio', { direction: 'sendrecv', streams: V.stream ? [V.stream] : [] });
  }
  const current = () => V.peers.get(uid) === p && !p.relay;
  pc.onicecandidate = (e) => { if (current() && e.candidate) send({ t: 'signal', to: uid, data: { ice: e.candidate } }); };
  pc.ontrack = (e) => {
    if (!current()) return;
    hear(uid, p, 'audio', new MediaStream([e.track]));
  };
  pc.onconnectionstatechange = () => {
    if (!current()) return;
    if (pc.connectionState === 'connected') { clearTimeout(p.timer); tunePeer(p); }
    if (pc.connectionState === 'disconnected') waitForPeer(RELAY_AFTER);
    if (pc.connectionState === 'failed') relayVoice(uid, true);
  };
  if (initiator) {
    pc.createOffer().then((o) => pc.setLocalDescription(o))
      .then(() => current() && send({ t: 'signal', to: uid, data: { sdp: pc.localDescription } })).catch(() => {});
  }
  return p;
}

async function onSignal(m) {
  if (!V.channel || !V.stream) return;
  const d = m.data || {};
  // A new offer from someone we already had a connection with means they
  // rejoined (new window, or reconnected after a network drop) before the
  // server dropped their old entry. Start over instead of reusing the old one.
  if (d.sdp && d.sdp.type === 'offer') {
    const old = V.peers.get(m.from);
    if (old && (old.relay || old.pc.remoteDescription || old.pc.signalingState !== 'stable')) closePeer(m.from, old);
  }
  const p = peer(m.from, false);
  if (d.relay) return relayVoice(m.from, false);
  if (p.relay) return; // an offer still on its way; voice goes through the host now
  try {
    if (d.sdp) {
      await p.pc.setRemoteDescription(d.sdp);
      p.remote = true;
      for (const c of p.queue.splice(0)) await p.pc.addIceCandidate(c).catch(() => {});
      if (d.sdp.type === 'offer') {
        // The offer made the transceiver; send on it with whatever we have now.
        await Promise.all(p.pc.getTransceivers().map((tr, i) => {
          tr.direction = 'sendrecv';
          if (V.stream && tr.sender.setStreams) tr.sender.setStreams(V.stream);
          return tr.sender.replaceTrack(i === 0 ? V.sent || null : null).catch(() => {});
        }));
        await p.pc.setLocalDescription(await p.pc.createAnswer());
        if (V.peers.get(m.from) === p && !p.relay) send({ t: 'signal', to: m.from, data: { sdp: p.pc.localDescription } });
      }
    } else if (d.ice) {
      if (p.remote) await p.pc.addIceCandidate(d.ice); else p.queue.push(d.ice);
    }
  } catch { /* a failed peer shows up through connectionState */ }
}

// ---- camera and screen ----
const CAM_ERR = 'Camera not available. Allow camera access, or check that no other program is using it.';
function camConstraints(withDevice) {
  const q = camQ();
  const c = { width: { ideal: q.w }, height: { ideal: q.h }, frameRate: { ideal: q.fps } };
  // Flipped on a phone: the other side's camera, whichever it has.
  if (V.facing) { c.facingMode = { ideal: V.facing }; return c; }
  // exact: with "ideal", a camera that misses the size could lose to another one.
  if (withDevice && prefs.cam) c.deviceId = { exact: prefs.cam };
  return c;
}
// Screen sizes are upper limits: the picture is scaled down, never up.
function screenConstraints(track) {
  const q = screenQ();
  if (q.source) {
    // The user chooses the surface after this request. A high, non-binding
    // ideal avoids the browser's default (often 30 FPS) without imposing a
    // ceiling. Once selected, use the surface's own advertised rate.
    return { resizeMode: { ideal: 'none' }, frameRate: { ideal: sourceRate(track) } };
  }
  return { frameRate: { ideal: q.fps, max: q.fps }, width: { max: q.w }, height: { max: q.h } };
}

// Turns the camera on, or restarts it with the chosen device when it is on.
async function camStart() {
  if (!V.channel) return;
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return toast(CAM_ERR, true);
  V.camWant = true;
  // One camera opens at a time; a newer request (e.g. another device picked) runs after it.
  if (V.camBusy) { V.camAgain = true; return; }
  V.camBusy = true;
  camMark(); // before it opens: that alone may be too much
  renderCallControls();
  const gen = V.gen, cgen = ++V.camGen;
  const open = (withDevice) => navigator.mediaDevices.getUserMedia({ video: camConstraints(withDevice) }).then((s) => s.getVideoTracks()[0] || null);
  let track = null, failed = false;
  // Phones open one camera at a time, so a flip closes the old one first.
  // The others keep seeing the last picture meanwhile.
  const swap = V.flip;
  let back = false;
  V.flip = false;
  if (swap && V.cam) V.cam.stop();
  try { track = await open(true); } catch (ex) {
    // The saved camera is gone (unplugged): fall back to the default one.
    if (prefs.cam && ex && (ex.name === 'OverconstrainedError' || ex.name === 'NotFoundError')) {
      try { track = await open(false); } catch { failed = true; }
    } else failed = true;
  }
  if (swap && !track && gen === V.gen && V.camWant) {
    V.facing = V.facing === 'user' ? 'environment' : 'user';
    toast('Could not switch the camera.', true);
    try { track = await open(true); failed = false; back = true; } catch { failed = true; }
  }
  if (gen !== V.gen) { if (track) track.stop(); return; } // left the call meanwhile
  V.camBusy = false;
  const again = V.camAgain;
  V.camAgain = false;
  // Turned off (or started again) while it was opening.
  if (cgen !== V.camGen || !V.camWant) {
    if (track) track.stop();
    if (again && V.camWant) camStart();
    return;
  }
  if (!track) {
    if (swap && V.cam) { toast(CAM_ERR, true); camStop(); } else if (failed && V.cam) {
      // A switch to another camera failed: the old one stays on, so show that one in Settings.
      toast(CAM_ERR + ' Your previous camera stays on.', true);
      prefs.cam = (V.cam.getSettings && V.cam.getSettings().deviceId) || '';
      applyPrefs();
      if (V.onDevices) V.onDevices();
    } else {
      if (failed) toast(CAM_ERR, true);
      V.camWant = !!V.cam;
      camMark();
      renderCallControls();
    }
    if (again && V.camWant) camStart();
    return;
  }
  const old = V.cam;
  // The same camera again: there is no other one.
  if (swap && !back && old && camId(old) && camId(old) === camId(track)) toast('This device has no other camera.');
  V.cam = track; V.camStream = new MediaStream([track]);
  track.onended = () => { if (V.cam === track) camStop(); }; // unplugged
  hubSend(1, track);
  if (old) old.stop();
  applyVoiceState();
  if (V.onDevices) V.onDevices(); // camera names are readable now
  if (again) camStart();
}
function camStop() {
  V.camWant = false; V.camAgain = false;
  V.camGen++; // a camera still opening is dropped when it arrives
  if (!V.cam) { camMark(); return renderCallControls(); }
  V.cam.stop();
  V.cam = V.camStream = null;
  camMark();
  hubSend(1, null);
  applyVoiceState();
}
// camWant, not V.cam: a click while the camera is still opening cancels it.
const camId = (t) => (t.getSettings && t.getSettings().deviceId) || '';
// Which way the camera looks: away from you only on phones and tablets.
const camBack = () => ((V.cam && V.cam.getSettings && V.cam.getSettings().facingMode) || V.facing) === 'environment';
// Front to back camera, and back again.
function camFlip() {
  if (!V.cam || V.camBusy) return;
  V.facing = camBack() ? 'user' : 'environment';
  V.flip = true;
  camStart();
}
function camToggle() { if (!hubWorks()) return toast(HUB_OLD, true); if (V.camWant) camStop(); else camStart(); }

// Must run straight from a click: browsers only open the picker for a user gesture.
function screenToggle() {
  if (V.screen) return screenStop();
  if (!V.channel || V.screenBusy) return;
  const md = navigator.mediaDevices;
  if (!hubWorks()) return toast(HUB_OLD, true);
  if (!md || !md.getDisplayMedia) return toast('Screen sharing is not available here.', true);
  V.screenBusy = true;
  const gen = V.gen;
  // restrictOwnAudio keeps the call's own voices out of the shared sound where supported.
  const audio = prefs.screenAudio ? { restrictOwnAudio: true } : false;
  const asked = screenQ();
  md.getDisplayMedia({ video: screenConstraints(), audio }).then((stream) => {
    const vt = stream.getVideoTracks()[0];
    let at = stream.getAudioTracks()[0] || null;
    if (gen !== V.gen) return stopStream(stream);
    V.screenBusy = false;
    if (!vt) { stopStream(stream); return toast('The selected source has no video.', true); }
    // Whole-screen sound also records the call voices this PC plays. Unless the
    // browser confirms it left them out, others would hear themselves back,
    // so then only tab and window sound is sent.
    if (at) {
      const surface = (vt.getSettings && vt.getSettings().displaySurface) || '';
      const kept = (md.getSupportedConstraints && md.getSupportedConstraints().restrictOwnAudio)
        && at.getSettings && at.getSettings().restrictOwnAudio === true;
      if (!kept && surface !== 'browser' && surface !== 'window') {
        at.stop(); at = null;
        toast('Computer sound is only shared from a tab or window here.');
      }
    }
    if (at) at.contentHint = 'music';
    V.screen = vt; V.screenAudio = at; V.screenStream = new MediaStream([vt]);
    // What this share was started with; it cannot go above that later (see screenNeedsRestart).
    const got = (vt.getSettings && vt.getSettings()) || {};
    V.screenCap = { source: !!asked.source, w: asked.w, h: asked.h, fps: asked.fps, told: false,
      small: !!asked.w && got.width > 0 && got.height > 0 && got.width < asked.w && got.height < asked.h };
    // Stopped from the browser's or system's own "Stop sharing" control.
    vt.onended = () => { if (V.screen === vt) screenStop(); };
    hubSend(2, vt); hubSendSound(at);
    const current = screenQ();
    if (current.source || asked.w !== current.w || asked.fps !== current.fps) applyScreenQuality();
    applyVoiceState();
  }, (ex) => {
    if (gen === V.gen) V.screenBusy = false;
    // NotAllowedError: the picker was cancelled, which is not an error to the user.
    if (ex && ex.name !== 'NotAllowedError' && ex.name !== 'AbortError') toast('Could not share the screen.', true);
  });
}
function screenStop() {
  if (!V.screen) return;
  for (const t of [V.screen, V.screenAudio]) if (t) t.stop();
  V.screen = V.screenAudio = V.screenStream = V.screenCap = null;
  hubSend(2, null); hubSendSound(null);
  applyVoiceState();
}

// ---- live setting changes ----
function applyCamQuality() {
  if (!V.cam) return;
  if (hub.w) hub.w.postMessage({ t: 'fps', kind: 1, fps: hubFps(1) });
  V.cam.applyConstraints(camConstraints(false)).catch(() => {}).then(() => { if (hub.dead1 && V.cam) hubSend(1, V.cam); });
}
function applyScreenQuality() {
  const track = V.screen;
  if (!track) return;
  if (hub.w) hub.w.postMessage({ t: 'fps', kind: 2, fps: hubFps(2) });
  track.applyConstraints(screenConstraints(track)).catch(() => {
    if (track === V.screen) toast('The capture device could not apply the new quality. Stop sharing and share again.', true);
  }).then(() => { if (hub.dead2 && track === V.screen) hubSend(2, track); });
  // Lower settings apply at once; higher ones than the share was started with need a new share.
  const more = screenNeedsRestart();
  if (!V.screenCap) return;
  if (more && !V.screenCap.told) toast(SHARE_AGAIN, false, { ms: 6000 });
  V.screenCap.told = more;
}

// ---- quality menu in the call view ----
// Camera and screen-share size and frame rate, changed during a call
// without opening Settings. The same settings as Settings → Video and
// Screen share, applied the same way.
function closeQuality() {
  const q = V.qpop;
  if (!q) return;
  V.qpop = null;
  clearInterval(q.timer);
  const hadFocus = q.el.contains(document.activeElement);
  q.el.remove();
  q.btn.setAttribute('aria-expanded', 'false');
  q.btn.classList.remove('active');
  document.removeEventListener('mousedown', q.away, true);
  document.removeEventListener('keydown', q.key, true);
  window.removeEventListener('resize', closeQuality);
  if (hadFocus && q.btn.isConnected) q.btn.focus();
}
function toggleQuality(btn) {
  if (V.qpop) return closeQuality();
  closePop();
  const pick = (label, key, options, after, numeric) => {
    const s = h('select', { 'aria-label': label, onchange: () => { prefs[key] = numeric ? Number(s.value) : s.value; applyPrefs(); after(); } },
      options.map(([v, t]) => h('option', { value: v, selected: String(prefs[key]) === String(v) }, t)));
    return h('label', { class: 'q-row' }, h('span', null, label), s);
  };
  const again = h('p', { class: 'q-note warn', role: 'status', hidden: true }, SHARE_AGAIN);
  const now = h('p', { class: 'q-note', hidden: true });
  const wait = h('p', { class: 'q-note' }, lateNote());
  const paint = () => paintScreenQuality(fpsRow, now, again);
  const screenChanged = () => { applyScreenQuality(); paint(); };
  const fpsRow = pick('Frame rate', 'screenFps', SCREEN_FPS.map((f) => [f, f + ' FPS']), screenChanged, true);
  const camRate = pick('Frame rate', 'camFps', camRates(), applyCamQuality, true);
  const el = h('section', { class: 'glass pop qpop', role: 'dialog', 'aria-label': 'Video quality' },
    h('h4', null, icon('camera', 15), 'Camera'),
    pick('Resolution', 'camRes', camSizes(), () => { camRateList(camRate); applyPrefs(); applyCamQuality(); }),
    camRate,
    SMALL && h('p', { class: 'q-note' }, SMALL_NOTE),
    h('h4', null, icon('screen', 15), 'Screen share'),
    pick('Resolution', 'screenRes', Object.entries(SCREEN_RES).map(([k, v]) => [k, v.label]), screenChanged),
    fpsRow,
    now, again,
    h('h4', null, icon('refresh', 15), 'Slow connection'),
    pick('Delay', 'late', LATE, () => { applyLate(); wait.textContent = lateNote(); }, true), wait,
    h('p', { class: 'q-note' }, SOURCE_NOTE),
    h('button', { type: 'button', class: 'btn wide', onclick: showDiagnostics }, icon('signal', 15), 'Connection diagnostics'));
  const layer = $('#layer');
  layer.append(el);
  // Above the button, inside the window. Held by its bottom edge, so the
  // notes that come and go make it grow upward, away from the call bar;
  // too tall for the window, it scrolls.
  const a = btn.getBoundingClientRect(), L = layer.getBoundingClientRect();
  const w = el.offsetWidth;
  const x = Math.min(Math.max(L.left + 8, a.left + a.width / 2 - w / 2), L.right - w - 8);
  const bottom = Math.max(8, L.bottom - a.top + 10);
  el.style.left = (x - L.left) + 'px';
  el.style.bottom = bottom + 'px';
  el.style.maxHeight = Math.max(160, L.height - bottom - 8) + 'px';
  paint();
  const q = { el, btn, timer: setInterval(paint, 1500),
    away: (e) => { if (!el.contains(e.target) && !btn.contains(e.target)) closeQuality(); },
    key: (e) => { if (e.key === 'Escape') { e.stopPropagation(); closeQuality(); } },
    // Tabbing out of it closes it too.
    out: (e) => { const t = e.relatedTarget; if (t && !el.contains(t) && !btn.contains(t)) closeQuality(); } };
  el.addEventListener('focusout', q.out);
  V.qpop = q;
  btn.setAttribute('aria-expanded', 'true');
  btn.classList.add('active');
  document.addEventListener('mousedown', q.away, true);
  document.addEventListener('keydown', q.key, true);
  window.addEventListener('resize', closeQuality);
  const first = el.querySelector('select');
  if (first) first.focus();
}

// ---- call view (stage) ----
// Shows the call view in place of the chat, or the chat again.
// Native modal behavior keeps focus, Escape and Android Back inside the
// controls even when the player is in browser full screen.
function callPanel(title, anchor, key = null) {
  V.panel?.close();
  closePop(); closeQuality();
  const body = h('div', { class: 'stack' });
  const close = () => {
    if (V.panel !== panel) return;
    V.panel = null;
    sheet.close();
    sheet.remove();
    if (anchor?.isConnected) anchor.focus({ preventScroll: true });
  };
  const panel = V.panel = { body, close, key };
  const sheet = h('dialog', { class: 'glass dialog call-sheet', 'aria-label': title,
    oncancel: (e) => { e.preventDefault(); close(); },
    onclick: (e) => {
      if (e.target !== sheet) return;
      const r = sheet.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) close();
    } },
    h('header', null, h('h3', null, title),
      h('button', { type: 'button', class: 'ibtn', 'aria-label': 'Close', onclick: close }, icon('x'))), body);
  $('#layer').append(sheet);
  sheet.showModal();
  return panel;
}

function callSwitch(label, detail, checked, change) {
  const input = h('input', { type: 'checkbox', class: 'switch', role: 'switch', checked,
    onchange: () => change(input.checked) });
  return h('label', { class: 'set-row' }, h('span', { class: 'set-text' }, h('b', null, label), h('small', null, detail)), input);
}
function openAudio() {
  const panel = callPanel('Call audio', CTRL.audio);
  panel.body.append(
    h('div', null, volumeControl('Playback volume', callVolume(), setCallVolume),
      h('p', null, 'Adjusts voices and screen sound on this device.')),
    callSwitch('Deafen', 'Silences the call and mutes your mic.', V.deaf, toggleDeaf),
    h('button', { type: 'button', class: 'btn', onclick: openShortcuts }, icon('keyboard', 17), 'Keyboard shortcuts'));
}

const CALL_KEYS = {
  m: ['Mute or unmute mic', toggleMute],
  d: ['Deafen or undeafen', toggleDeaf],
  c: ['Toggle camera', camToggle],
  s: ['Start or stop sharing', screenToggle],
  a: ['Call audio', openAudio],
  i: ['Connection diagnostics', showDiagnostics],
};
function openShortcuts() {
  const panel = callPanel('Keyboard shortcuts', CTRL.audio);
  const line = (label, keys) => h('div', { class: 'row' }, h('span', { class: 'grow' }, label), keys.map((k) => h('kbd', null, k)));
  for (const [key, [label]] of Object.entries(CALL_KEYS)) panel.body.append(line(label, ['Shift', key.toUpperCase()]));
  panel.body.append(line('Keyboard shortcuts', ['?']), h('p', null, 'Available in the call view while no menu is open.'));
}
function callKey(e) {
  if (!V.stage || !V.channel || e.repeat || e.defaultPrevented || e.isComposing || e.ctrlKey || e.altKey || e.metaKey
      || V.panel || $('#layer').children.length || e.target.closest?.('input, textarea, select, [contenteditable], [role="textbox"]')) return;
  const key = e.key.toLowerCase();
  if (key === 'i' && (document.fullscreenElement || V.full)) return; // diagnostics sits outside full screen
  const run = key === '?' ? openShortcuts : e.shiftKey && CALL_KEYS[key]?.[1];
  if (!run) return;
  e.preventDefault();
  run();
}

function openPlayback(t) {
  const { uid, what, streamKey } = t;
  const screen = what === 'screen', sound = heardOf(uid);
  const panel = callPanel(screen ? 'Screen playback' : 'Camera playback', t.playbackBtn, streamKey);
  const choices = h('fieldset', { class: 'view-quality' }, h('legend', null, 'Quality for you'));
  const detail = ['As shared', 'Up to 30 fps', 'Up to 15 fps'];
  for (const [tier, label] of VIEW_TIERS.entries()) {
    const radio = h('input', { type: 'radio', name: 'quality', value: tier, checked: tier === (V.viewQuality.get(streamKey) || 0),
      onchange: () => {
        panel.notice.textContent = '';
        if (radio.checked) setViewQuality(uid, what, tier);
      } });
    choices.append(h('label', null, radio, h('b', null, label), h('small', null, detail[tier])));
  }
  panel.notice = h('p', { role: 'status' });
  panel.body.append(choices, panel.notice);
  if (screen) panel.body.append(
    h('div', null, volumeControl('Screen volume', sound.svol, (svol) => { setHeard(uid, { svol }); applyHearing(); })),
    callSwitch('Mute screen sound', 'You’ll still hear their voice.', sound.smute, (smute) => { setHeard(uid, { smute }); applyHearing(); }));
  const float = h('button', { type: 'button', class: 'btn',
    onclick: () => { panel.close(); startPip(t, true); } }, icon('pip', 17), 'Float in Spot');
  panel.body.append(float);
  panel.refresh = () => {
    choices.querySelectorAll('input').forEach((r) => { r.checked = Number(r.value) === (V.viewQuality.get(streamKey) || 0); });
    float.disabled = !hubStream(uid, what);
  };
  panel.refresh();
}

function viewers(what) {
  return hub.audience?.[what]?.filter(({ user }) => user !== S.me && vstate(user)?.channel === V.channel && S.users.has(user));
}
function openViewers(t) {
  const panel = callPanel(t.what === 'screen' ? 'Screen viewers' : 'Camera viewers', t.viewerBtn, t.streamKey);
  const list = h('div', { class: 'viewers', 'aria-live': 'polite' });
  panel.body.append(list);
  panel.refresh = () => {
    const audience = viewers(t.what);
    if (!audience?.length) {
      const empty = hub.link === 'reconnecting' ? 'Reconnecting…' : hub.link === 'connecting' ? 'Connecting…' : 'Viewer list unavailable.';
      list.replaceChildren(h('p', null, audience ? 'No one is watching yet.' : empty));
      return;
    }
    list.replaceChildren(...audience.map(({ user, quality, paused }) => {
      const status = paused ? t.what === 'screen' ? 'Sound only' : 'Paused' : 'Watching · ' + VIEW_TIERS[quality];
      return h('div', { class: 'row' }, avatar(S.users.get(user)), h('b', { class: 'grow' }, uname(user)),
        h('small', { class: paused ? '' : 'live' }, status));
    }));
  };
  panel.refresh();
}

// One player, always muted. Voice and screen sound continue through the
// existing mixer, including each person's local mute and gain.
function bindPip(p) {
  p.video.srcObject = hubStream(p.tile.uid, p.tile.what);
  p.video.play().catch(() => {});
}
function closePip() {
  const p = V.pip;
  if (!p) return;
  V.pip = null;
  if (p.native) {
    p.video.removeEventListener('leavepictureinpicture', p.leave);
    if (document.pictureInPictureElement === p.video) document.exitPictureInPicture().catch(() => {});
  } else {
    p.video.srcObject = null;
    p.el.remove();
    window.removeEventListener('resize', p.fit);
  }
  p.tile.pipBtn.classList.remove('active');
  p.tile.pipBtn.setAttribute('aria-pressed', 'false');
  hubView();
}
async function startPip(t, float = false) {
  if (!isWatching(t.uid, t.what) || !hubStream(t.uid, t.what)) return;
  const same = V.pip?.tile === t;
  closePip();
  if (same && !float) return;
  if (isFull(t)) leaveFull(t);
  const p = V.pip = { tile: t, key: t.streamKey, video: t.video, native: false };
  if (!float && document.pictureInPictureEnabled && t.video.requestPictureInPicture) {
    p.native = true;
    p.leave = () => { if (V.pip === p) closePip(); };
    t.video.addEventListener('leavepictureinpicture', p.leave);
    try {
      await t.video.requestPictureInPicture();
      // The watch could have ended while the system window was opening.
      if (V.pip !== p) {
        if (document.pictureInPictureElement === t.video && V.pip?.video !== t.video) document.exitPictureInPicture().catch(() => {});
        return;
      }
      t.pipBtn.classList.add('active');
      t.pipBtn.setAttribute('aria-pressed', 'true');
      hubView();
      return;
    } catch {
      t.video.removeEventListener('leavepictureinpicture', p.leave);
      if (V.pip !== p) return;
      p.native = false;
    }
  }
  // Desktop WebViews and some browsers lack system PiP. Keep only this
  // subscription visible in chat and let the user drag it clear of messages.
  const button = (label, ic, fn) => h('button', { type: 'button', class: 'ibtn', title: label, 'aria-label': label, onclick: fn }, icon(ic));
  p.video = h('video', { muted: true, playsInline: true, autoplay: true });
  p.video.muted = true;
  p.el = h('aside', { class: 'float-player', 'aria-label': 'Picture-in-picture' },
    p.video, h('div', { class: 'row' },
      h('span', { class: 'grow' }, uname(t.uid) + (t.what === 'screen' ? '’s screen' : '’s camera')),
      button('Return to call', 'fullscreen', () => { V.focus = t.k; showStage(true); t.el.focus(); }),
      button('Stop watching', 'x', () => setWatching(t.uid, t.what, false))));
  document.body.append(p.el);
  const move = (x, y) => {
    const title = parseFloat(getComputedStyle(document.body).getPropertyValue('--titlebar')) || 0;
    p.el.style.left = Math.max(6, Math.min(x, window.innerWidth - p.el.offsetWidth - 6)) + 'px';
    p.el.style.top = Math.max(title + 6, Math.min(y, window.innerHeight - p.el.offsetHeight - 6)) + 'px';
  };
  p.fit = () => move(p.el.offsetLeft, p.el.offsetTop);
  window.addEventListener('resize', p.fit);
  p.fit();
  p.el.onpointerdown = (e) => {
    if (!e.isPrimary || e.button || e.target.closest('button')) return;
    const x = e.clientX - p.el.offsetLeft, y = e.clientY - p.el.offsetTop;
    p.el.setPointerCapture(e.pointerId);
    p.el.onpointermove = (ev) => { if (ev.pointerId === e.pointerId) move(ev.clientX - x, ev.clientY - y); };
    p.el.onlostpointercapture = () => { p.el.onpointermove = null; };
  };
  bindPip(p);
  openChannel(S.cur);
}

function setStage(on) {
  on = !!(on && V.channel);
  if (!on) V.panel?.close();
  if (on && V.pip && !V.pip.native) closePip();
  if (!on) closeQuality();
  if (!on && ST.close) ST.close();
  if (V.stage !== on) for (const t of V.tiles.values()) resetPlayback(t);
  V.stage = on;
  hubView();
  if (!on) statsLoop();
  $('#call').hidden = !on;
  $('#chat').hidden = on;
}
function showStage(on) {
  setStage(on);
  if (V.stage) $('#app').classList.remove('show-side');
  renderChannels(); renderStage();
}

function dropTile(k) {
  const t = V.tiles.get(k);
  if (!t) return;
  if (V.panel && V.panel.key === t.streamKey) V.panel.close();
  if (V.pip?.tile === t) closePip();
  if (isFull(t)) leaveFull(t);
  clearTimeout(t.idle); clearTimeout(t.single);
  resetPlayback(t);
  t.video.srcObject = null;
  t.el.remove();
  V.tiles.delete(k);
  if (V.focus === k) V.focus = null;
}

// Moving a tile in the page ends its full screen, so a full-screen tile ignores this.
function toggleFocus(k) {
  const t = V.tiles.get(k);
  if (t && isFull(t)) return;
  for (const x of [t, V.tiles.get(V.focus)]) if (x) setZoom(x, 1);
  V.focus = V.focus === k ? null : k;
  renderStage();
}

// iPhones have no full screen for a page's own elements: there the tile
// fills the window instead (class "full"). So it does in the desktop program,
// below its title bar: real full screen would cover that bar, and with it the
// only way to move, shrink or close the window.
const isFull = (t) => document.fullscreenElement === t.el || V.full === t;
function leaveFull(t) {
  if (document.fullscreenElement === t.el) document.exitFullscreen().catch(() => {});
  if (V.full === t) { V.full = null; fullChanged(); }
}
function fullscreen(t) {
  if (isFull(t)) return leaveFull(t);
  const fill = () => { if (V.tiles.get(t.k) === t) { V.full = t; fullChanged(); } };
  if (t.el.requestFullscreen && !desktop) t.el.requestFullscreen().catch(fill); else fill();
}
function fullChanged() {
  document.body.classList.toggle('has-full', !!V.full);
  for (const t of V.tiles.values()) {
    const full = isFull(t);
    if (full === t.el.classList.contains('full')) continue;
    t.el.classList.toggle('full', full);
    setBtn(t.fs, full ? 'shrink' : 'fullscreen', full ? 'Leave full screen' : 'Full screen');
    setZoom(t, 1);
    showTools(t);
    if (full) holdTurn(t);
  }
  if (!document.fullscreenElement && screen.orientation && screen.orientation.unlock) { try { screen.orientation.unlock(); } catch { /* not a phone */ } }
}
// On a phone, full screen turns with the picture: a wide one fills the phone
// held sideways. Browsers that cannot do this follow the phone as usual.
function holdTurn(t) {
  if (!touchy() || document.fullscreenElement !== t.el || !screen.orientation || !screen.orientation.lock) return;
  try { screen.orientation.lock(t.el.classList.contains('tall') ? 'portrait' : 'landscape').catch(() => {}); } catch { /* not here */ }
}
// The buttons on a picture show while the mouse moves over it, or after a tap.
function showTools(t) {
  t.el.classList.add('show');
  clearTimeout(t.idle);
  t.idle = setTimeout(() => { if (!touchy() && (t.tools.matches(':hover') || t.watch?.matches?.(':hover'))) showTools(t); else t.el.classList.remove('show'); }, 2500);
}
// Which way the picture lies, after turning it by hand.
function shape(t) {
  const deg = V.turns.get(t.k) || 0, v = t.video, side = deg % 180 !== 0;
  const pw = side ? v.videoHeight : v.videoWidth, ph = side ? v.videoWidth : v.videoHeight;
  t.el.classList.toggle('side', side);
  t.el.classList.toggle('tall', ph > pw);
  v.style.setProperty('--turn', deg + 'deg');
}
function turnTile(t) {
  V.turns.set(t.k, ((V.turns.get(t.k) || 0) + 90) % 360);
  setZoom(t, 1);
  shape(t); // the phone's own direction stays: turning that too would undo it
}
// Zoom: only the large or full-screen picture, and only for you.
const canZoom = (t) => !t.video.hidden && (isFull(t) || V.focus === t.k);
function setZoom(t, s, x = 0, y = 0) {
  s = Math.min(8, Math.max(1, s));
  if (s < 1.02) s = 1;
  const mx = (s - 1) * t.el.clientWidth / 2, my = (s - 1) * t.el.clientHeight / 2;
  t.z = { s, x: Math.min(mx, Math.max(-mx, x)), y: Math.min(my, Math.max(-my, y)) };
  for (const [k, v] of [['--zoom', s], ['--zx', t.z.x + 'px'], ['--zy', t.z.y + 'px']]) t.video.style.setProperty(k, v);
  t.el.classList.toggle('zoomed', s > 1);
  t.zoomOut.hidden = s === 1;
  t.zoomOut.textContent = s.toFixed(1) + '×';
}
// Zooms so that what is at this place on the screen stays there, moved by
// as much as the fingers moved.
function zoomAt(t, s, cx, cy, dx = 0, dy = 0) {
  const r = t.el.getBoundingClientRect(), px = cx - r.left - r.width / 2, py = cy - r.top - r.height / 2;
  const k = Math.min(8, Math.max(1, s)) / t.z.s;
  setZoom(t, s, px - (px - t.z.x) * k + dx, py - (py - t.z.y) * k + dy);
}
function tileTouch(t) {
  const { el } = t, pts = new Map(); // fingers on the picture
  let dragged = false, start = null, touch = false, shown = false, tapped = -1e9;
  // (Not "contains": a button that changes its icon has let go of the one that was clicked.)
  const own = (e) => e.composedPath().some((node) => node === t.tools || node === t.watch || node === t.viewerBtn);
  const middle = () => {
    const [a, b] = [...pts.values()];
    return b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) } : { x: a.x, y: a.y, d: 0 };
  };
  el.addEventListener('pointerdown', (e) => {
    touch = e.pointerType !== 'mouse';
    shown = el.classList.contains('show'); // before the tap moves the focus here, which shows them
    clearTimeout(t.single); // the tile must not move away under a finger
    if (e.isPrimary) pts.clear(); // one whose end was missed
    if (!pts.size) { dragged = false; start = { x: e.clientX, y: e.clientY }; }
    if (own(e) || !canZoom(t) || (!touch && e.button) || pts.size > 1) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  });
  el.addEventListener('pointermove', (e) => {
    // A mouse that lies still can send these too, when the page moves under it.
    if (e.pointerType === 'mouse' && (e.movementX || e.movementY)) showTools(t);
    if (!pts.has(e.pointerId)) return;
    const a = middle();
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const b = middle();
    if (!dragged && (pts.size > 1 || Math.hypot(e.clientX - start.x, e.clientY - start.y) > 8)) {
      dragged = true;
      // A mouse may leave the tile while dragging; from here on it belongs to it. Fingers always do.
      if (!touch) { try { el.setPointerCapture(e.pointerId); } catch { /* already gone */ } }
    }
    if (pts.size > 1 && a.d > 10) zoomAt(t, t.z.s * b.d / a.d, a.x, a.y, b.x - a.x, b.y - a.y);
    else if (pts.size === 1 && dragged && t.z.s > 1) setZoom(t, t.z.s, t.z.x + b.x - a.x, t.z.y + b.y - a.y);
  });
  const up = (e) => { pts.delete(e.pointerId); };
  for (const n of ['pointerup', 'pointercancel']) el.addEventListener(n, up);
  el.addEventListener('pointerleave', (e) => {
    if (e.pointerType !== 'mouse') return;
    if (!dragged) pts.delete(e.pointerId);
    clearTimeout(t.idle); el.classList.remove('show');
  });
  for (const n of ['keydown', 'focusin']) el.addEventListener(n, () => showTools(t));
  // A touchpad pinch arrives as a wheel with Ctrl.
  el.addEventListener('wheel', (e) => {
    if (!canZoom(t)) return;
    e.preventDefault();
    const d = Math.max(-60, Math.min(60, e.deltaMode ? e.deltaY * 20 : e.deltaY));
    zoomAt(t, t.z.s * Math.exp(-d * (e.ctrlKey ? 0.01 : 0.003)), e.clientX, e.clientY);
  }, { passive: false });
  // One click or tap makes the tile large, or small again. Two go to full
  // screen with a mouse, and zoom with a finger.
  el.addEventListener('click', (e) => {
    if (own(e)) return showTools(t);
    if (dragged) { dragged = false; return; }
    const quick = performance.now() - tapped < 320;
    tapped = quick ? -1e9 : performance.now();
    clearTimeout(t.single);
    if (touch) showTools(t);
    if (!canZoom(t)) { if (!isFull(t)) toggleFocus(t.k); return; }
    if (quick) {
      if (!touch) fullscreen(t);
      else if (t.z.s > 1) setZoom(t, 1);
      else zoomAt(t, 2.5, e.clientX, e.clientY);
    } else if (!touch || shown) {
      t.single = setTimeout(() => {
        if (!isFull(t)) { if (V.focus === t.k) toggleFocus(t.k); } else if (touch) el.classList.remove('show');
      }, 330);
    }
  });
}

// Creates a tile once and then only updates it, so its video never restarts.
function tile(k, uid, f) {
  const screen = k[0] === 's', mine = uid === S.me;
  const what = screen ? 'screen' : 'cam';
  const offered = !mine && !!(screen ? f.screen : f.video);
  const watching = offered && isWatching(uid, what);
  let t = V.tiles.get(k);
  if (!t) {
    const el = h('div', { class: 'tile' + (screen ? ' screen' : ''), tabIndex: 0, role: 'button',
      onkeydown: (e) => { if (e.target === el && !isFull(t) && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); toggleFocus(k); } } });
    if (!screen) el.dataset.vu = uid; // speaking ring, same as the channel list
    const video = h('video', { autoplay: true, playsInline: true, muted: true });
    video.muted = true; // sound plays through the audio elements
    const av = h('div', { class: 'tile-av' });
    const label = h('div', { class: 'tile-label' });
    const quality = screen && h('span', { class: 'screen-quality', hidden: true,
      title: mine ? 'What you send' : 'What is shown here' });
    const stats = h('div', { class: 'tile-stats', hidden: true, 'aria-hidden': 'true' });
    const tool = (cls, ic, text, fn) => { const b = h('button', { class: 'ibtn ' + cls, type: 'button', onclick: fn }); setBtn(b, ic, text); return b; };
    const zoomOut = h('button', { class: 'ibtn zoom', type: 'button', title: 'Zoom out', hidden: true, onclick: () => setZoom(t, 1) });
    const fs = tool('fs', 'fullscreen', 'Full screen', () => fullscreen(t));
    const playbackBtn = !mine && tool('playback', 'sliders', 'Playback settings', () => openPlayback(t));
    const pipBtn = !mine && tool('pip', 'pip', 'Picture-in-picture', () => startPip(t));
    if (!mine) {
      playbackBtn.setAttribute('aria-haspopup', 'dialog');
      playbackBtn.append(h('span'));
      pipBtn.setAttribute('aria-pressed', 'false');
    }
    const viewerBtn = mine && h('button', { class: 'tile-viewers', type: 'button', 'aria-haspopup': 'dialog',
      onclick: () => openViewers(t) }, icon('eye', 16), h('span'));
    const tools = h('div', { class: 'tile-tools' }, playbackBtn, pipBtn, zoomOut, tool('turn', 'rotate', 'Rotate', () => turnTile(t)), fs);
    const watch = !mine && h('button', { class: 'btn tile-watch', type: 'button',
      onclick: () => setWatching(uid, what, !isWatching(uid, what)) });
    const waiting = !mine && h('span', { class: 'tile-waiting', role: 'status' }, 'Connecting…');
    el.append(video, av, label, stats);
    if (watch) el.append(watch, waiting);
    if (viewerBtn) el.append(viewerBtn);
    el.append(tools);
    if (!screen && !mine) {
      // Volume and mute for this person.
      const more = h('button', { class: 'ibtn more', type: 'button', title: 'Volume and mute', 'aria-label': 'Volume and mute for ' + uname(uid),
        onclick: (e) => { e.stopPropagation(); openPop(uid, more); } }, icon('more', 16));
      tools.append(more);
    }
    t = { k, uid, what, streamKey: uid + '|' + what, el, video, av, label, quality, stats, tools, fs, zoomOut,
      watch, waiting, playbackBtn, pipBtn, viewerBtn, key: '' };
    V.tiles.set(k, t);
    setZoom(t, 1); shape(t); tileTouch(t);
    video.addEventListener('resize', () => {
      const was = el.classList.contains('tall');
      shape(t);
      if (isFull(t) && was !== el.classList.contains('tall')) holdTurn(t);
    });
  }
  const stream = mine ? (screen ? V.screenStream : V.camStream) : watching ? hubStream(uid, what) : null;
  if (t.video.srcObject !== (stream || null)) {
    resetPlayback(t);
    if (t.quality) { t.quality.hidden = true; t.quality.textContent = ''; }
    t.video.srcObject = stream || null;
    if (!stream) { if (isFull(t)) leaveFull(t); setZoom(t, 1); }
    if (stream) t.video.play().catch(() => {});
  }
  t.video.hidden = !stream;
  t.el.classList.toggle('empty', !stream);
  t.av.hidden = !!stream || watching;
  if (t.watch) {
    t.playbackBtn.hidden = !watching;
    t.pipBtn.hidden = !watching || !stream;
    if (watching) {
      const tier = VIEW_TIERS[V.viewQuality.get(t.streamKey) || 0];
      t.playbackBtn.lastElementChild.textContent = tier;
      t.playbackBtn.title = 'Playback quality' + (screen ? ' and sound' : '') + ' · ' + tier;
      t.playbackBtn.setAttribute('aria-label', t.playbackBtn.title);
    }
    t.watch.hidden = !offered;
    const retry = hub.link === 'reconnecting' || hub.recovering.has(uid + '|' + what);
    t.waiting.hidden = !watching || (!!stream && !retry);
    t.waiting.textContent = hub.link === 'reconnecting' ? 'Reconnecting…' : retry ? 'Recovering video…' : 'Connecting…';
  } else {
    t.viewerBtn.hidden = !stream;
    if (stream) {
      const count = viewers(what)?.filter((v) => !v.paused).length;
      t.viewerBtn.lastElementChild.textContent = count ?? '–';
      t.viewerBtn.title = (screen ? 'Screen viewers' : 'Camera viewers') + (count == null ? ' · Unavailable' : ' · ' + count + ' watching');
      t.viewerBtn.setAttribute('aria-label', t.viewerBtn.title);
    } else if (V.panel?.key === t.streamKey) V.panel.close();
  }
  const name = uname(uid);
  const u = S.users.get(uid);
  // Only rebuild the label and avatar when something in them changed.
  const key = [name, u ? u.id : 0, f.muted, f.deaf, !!f.smuted, !mine && heardOf(uid).mute, offered, watching].join('|');
  if (t.key !== key) {
    t.key = key;
    t.el.classList.toggle('standby', offered && !watching);
    if (offered) {
      const action = watching ? 'Stop watching' : 'Start watching';
      t.watch.title = action + ' ' + name + (screen ? '’s screen' : '’s camera');
      t.watch.setAttribute('aria-label', t.watch.title);
      t.watch.classList.toggle('primary', !watching);
      t.watch.replaceChildren(icon(watching ? 'x' : 'play', 17), h('span', null, action));
    }
    t.av.replaceChildren(avatar(u));
    t.label.replaceChildren(...(offered && !watching ? [icon(screen ? 'screen' : 'camera', 14)] : []),
      h('span', null, screen ? name + '’s screen' : name), ...(screen ? [t.quality] : voiceMarks(f)));
    t.el.setAttribute('aria-label', (screen ? name + '’s screen' : name) + '. Click to enlarge.');
  }
  t.el.classList.toggle('mirror', mine && !screen && !camBack());
  t.el.classList.toggle('speaking', !screen && V.speaking.has(uid));
  return t;
}

function renderStage() {
  if (!V.stage || !V.channel) return;
  $('#diagnostics').classList.toggle('retry', hub.link === 'reconnecting' || hub.voiceLink === 'reconnecting' || hub.recovering.size > 0);
  const c = channel(V.channel);
  const list = S.voice.filter((v) => v.channel === V.channel).sort(byUser);
  $('#callMark').replaceChildren(icon('volume', 20));
  $('#callName').textContent = c ? c.name : 'Voice';
  $('#callCount').textContent = list.length === 1 ? '1 person' : list.length + ' people';
  // Your own camera and screen use local state, so they show at once.
  const flags = (v) => (v.user === S.me ? Object.assign({}, v, { video: !!V.cam, screen: !!V.screen }) : v);
  const want = [];
  // "Only video": people with no camera on are left out; screens always show.
  const only = !!prefs.onlyVideo;
  for (const v of list) if (!only || flags(v).video) want.push(['u' + v.user, v.user, flags(v)]);
  for (const v of list) if (flags(v).screen) want.push(['s' + v.user, v.user, flags(v)]);
  const keys = new Set(want.map((w) => w[0]));
  for (const k of [...V.tiles.keys()]) if (!keys.has(k)) dropTile(k);
  if (V.focus && !keys.has(V.focus)) V.focus = null;

  const big = $('#stageFocus'), grid = $('#stageTiles');
  big.hidden = !V.focus;
  grid.classList.toggle('strip', !!V.focus);
  // Moving the focused element out of its place drops keyboard focus; put it back after.
  const had = document.activeElement;
  let i = 0;
  for (const [k, uid, f] of want) {
    const t = tile(k, uid, f);
    t.el.classList.toggle('big', k === V.focus);
    if (k === V.focus) { if (t.el.parentNode !== big) { big.append(t.el); t.video.play().catch(() => {}); } continue; }
    // Move a tile only when it is out of place; moving restarts nothing but costs layout.
    if (grid.children[i] !== t.el) grid.insertBefore(t.el, grid.children[i] || null);
    i++;
  }
  grid.hidden = !!V.focus && i === 0; // no empty strip under a lone large tile
  if (had && had !== document.activeElement && had.isConnected && had.classList.contains('tile')) had.focus({ preventScroll: true });
  const hint = $('#stageHint');
  const empty = only && want.length === 0;
  hint.textContent = empty ? 'No one has a camera or screen share on.' : 'Waiting for others to join.';
  hint.hidden = !(list.length <= 1 || empty);
  const vb = $('#onlyVideo');
  if (vb) {
    const hidden = only ? list.filter((v) => !flags(v).video).length : 0;
    vb.textContent = only ? 'Show everyone' + (hidden ? ' (' + hidden + ' hidden)' : '') : 'Hide no-video';
    vb.title = only ? 'Show the people without a camera again' : 'Hide the people who have no camera on';
    vb.setAttribute('aria-pressed', String(only));
  }
  fitGrid();
  V.panel?.refresh?.();
  statsLoop();
}

// ---- call stats -----------------------------------------------------------------
// With "Show call stats" on, each tile shows what really goes over the
// network, once a second. Camera and screen are counted where they are
// sent and shown. Voice uses WebRTC stats or the host's voice connection.
const ST = { timer: null, prev: new Map(), busy: false, inspect: null, close: null };
function needsStats() {
  return !!V.channel && V.stage && (prefs.stats || !!ST.inspect || !!V.screen || V.watching.screen.size > 0 || V.watching.cam.size > 0);
}
function statsLoop() {
  const on = needsStats();
  if (on && !ST.timer) { ST.timer = setInterval(statsTick, 1000); statsTick(); }
  if (!on && ST.timer) {
    clearInterval(ST.timer); ST.timer = null; ST.prev.clear();
  }
  for (const t of V.tiles.values()) {
    if (!prefs.stats || !on) t.stats.hidden = true;
    if (t.quality) t.quality.hidden = prefs.stats || !on || t.video.hidden || !t.quality.textContent;
  }
}
// Count presentations on this particular player. The worker can hand it
// more frames than the browser actually presents. A callback can itself
// miss frames, so use the counter supplied with it, not callback frequency.
function resetPlayback(t) {
  if (t.playback?.id != null) t.video.cancelVideoFrameCallback?.(t.playback.id);
  t.playback = null;
}
function samplePlayback(t, key, delivered) {
  const v = t.video;
  if (!v.srcObject || document.hidden || (!v.requestVideoFrameCallback && !v.getVideoPlaybackQuality)) return null;
  const now = performance.now();
  let p = t.playback;
  if (!p) {
    p = t.playback = { time: now, last: now, count: null, prev: null, fps: null };
    if (v.requestVideoFrameCallback) {
      const frame = (_, info) => {
        if (p !== t.playback) return;
        p.count = info.presentedFrames;
        if (p.prev == null) { p.prev = p.count; p.time = performance.now(); }
        p.id = v.requestVideoFrameCallback(frame);
      };
      p.id = v.requestVideoFrameCallback(frame);
    }
  }
  if (!v.requestVideoFrameCallback) {
    const q = v.getVideoPlaybackQuality();
    p.count = q.totalVideoFrames - q.droppedVideoFrames;
  }
  if (p.count != null && (p.prev == null || now - p.time >= 500)) {
    p.fps = p.prev != null && p.count >= p.prev ? (p.count - p.prev) * 1000 / (now - p.time) : null;
    p.prev = p.count; p.time = now;
  }
  // A stalled player can follow a healthy decoder. Ignore background and
  // off-screen tiles. Decoder and network stalls are handled by the worker.
  if (p.fps > 0 || !delivered || !v.clientWidth || hub.link !== 'connected') p.last = now;
  else if (now - p.last >= 5000) {
    p.last = now;
    hub.w?.postMessage({ t: 'refresh', k: key });
  }
  return p.fps;
}
// Per second, from a counter that only grows.
function perSec(key, value, ts) {
  if (!Number.isFinite(value) || !Number.isFinite(ts)) return null;
  const old = ST.prev.get(key);
  ST.prev.set(key, { value, ts });
  if (!old || ts <= old.ts || value < old.value) return null;
  return (value - old.value) / ((ts - old.ts) / 1000);
}
// The voice connection with one person.
async function peerStats(uid, p) {
  const r = await p.pc.getStats();
  if (V.peers.get(uid) !== p || p.relay) return null;
  const out = { in: {}, out: {}, rtt: null, relay: null, remote: {} };
  let pairId = null;
  r.forEach((s) => { if (s.type === 'transport' && s.selectedCandidatePairId) pairId = s.selectedCandidatePairId; });
  r.forEach((s) => {
    if (s.type === 'inbound-rtp') {
      out.in = { bps: perSec(uid + '|in|b', s.bytesReceived * 8, s.timestamp),
        lost: perSec(uid + '|in|l', s.packetsLost, s.timestamp),
        got: perSec(uid + '|in|r', s.packetsReceived, s.timestamp), jitter: s.jitter };
    } else if (s.type === 'outbound-rtp') {
      out.out = { bps: perSec(uid + '|out|b', s.bytesSent * 8, s.timestamp) };
    } else if (s.type === 'remote-inbound-rtp') {
      out.remote = { loss: s.fractionLost, jitter: s.jitter };
    } else if (s.type === 'candidate-pair' && (s.id === pairId || (!pairId && s.nominated && s.state === 'succeeded'))) {
      if (s.currentRoundTripTime != null) out.rtt = s.currentRoundTripTime;
      const local = r.get(s.localCandidateId), remote = r.get(s.remoteCandidateId);
      if (local?.candidateType === 'relay' || remote?.candidateType === 'relay') out.relay = true;
      else if (local?.candidateType && remote?.candidateType) out.relay = false;
    }
  });
  return out;
}
const grade = (v, good, okay) => (v == null ? '' : v <= good ? 'ok' : v <= okay ? 'warn' : 'bad');
const mbps = (b) => (b == null ? '–' : b >= 1e6 ? (b / 1e6).toFixed(1) + ' Mbps' : Math.round(b / 1e3) + ' kbps');
const secsText = (ms) => (ms >= 1000 ? (ms / 1000).toFixed(1) + ' s' : Math.round(ms) + ' ms');
const fpsText = (v) => Number.isFinite(v) ? Math.round(v) + ' fps' : '–';
function pictureText(video) {
  if (!video?.w || !video.h) return '';
  return video.w + '×' + video.h + (video.fps == null ? '' : ' · ' + fpsText(video.fps) + (video.fallback ? ' delivered' : ''))
    + (video.delay > 1000 ? ' · ' + secsText(video.delay) + ' behind' : '');
}
function statsLines(v) {
  const span = (text, cls) => h('span', { class: cls || '' }, text);
  const lines = [], pic = v.picture;
  if (pic?.idle) lines.push([span('Waiting for viewers')]);
  else if (pic && pic.w) {
    lines.push([span(pic.w + '×' + pic.h), ' · ', span(fpsText(pic.fps) + (pic.local ? ' encoded' : pic.fallback ? ' delivered' : ' displayed'),
      grade(pic.want && pic.fps != null ? pic.want - pic.fps : null, 2, 8))]);
    lines.push([span(mbps(pic.bps)), ...(pic.delay == null ? [] : [' · ', span(secsText(pic.delay) + ' delay', grade(pic.delay, 600, 2500))])]);
  }
  const a = v.voice;
  if (a) {
    const first = [span(a.bps == null ? 'voice pending' : 'voice ' + mbps(a.bps))];
    if (a.rtt != null) first.push(' · ', span(secsText(a.rtt * 1000), grade(a.rtt * 1000, 100, 250)));
    lines.push(first);
    const details = [];
    if (a.loss != null) details.push(span('loss ' + a.loss.toFixed(1) + '%', grade(a.loss, 1, 5)));
    if (a.jitter != null) details.push(span('jitter ' + secsText(a.jitter * 1000), grade(a.jitter * 1000, 30, 60)));
    if (a.relay != null) details.push(span(a.relay ? 'relay' : 'direct', a.relay ? 'warn' : 'ok'));
    if (details.length) lines.push(details.flatMap((part, i) => i ? [' · ', part] : [part]));
  }
  const r = v.relayVoice;
  if (r) {
    const first = [span(r.mine ? 'relay out' : 'voice relay', 'warn'), ' · ', span(r.bps == null ? 'waiting for audio' : mbps(r.bps))];
    lines.push(first);
    if (r.rtt != null) lines.push([span('host RTT ' + secsText(r.rtt), grade(r.rtt, 100, 250))]);
    if (r.gaps != null) lines.push([span('gaps ' + r.gaps, r.gaps ? 'warn' : 'ok'),
      ...(r.jitter == null ? [] : [' · ', span('jitter ' + secsText(r.jitter), grade(r.jitter, 30, 60))])]);
  }
  return lines.map((parts) => h('div', null, ...parts));
}
async function statsTick() {
  if (!needsStats()) return statsLoop();
  if (ST.busy) return;
  ST.busy = true;
  try {
    const all = new Map(), gen = V.gen;
    if (prefs.stats || ST.inspect) {
      await Promise.all([...V.peers].map(async ([uid, p]) => {
        if (p.relay) return; // WebRTC was closed when voice switched to the host.
        try {
          const sample = await peerStats(uid, p);
          if (sample && V.peers.get(uid) === p && !p.relay) all.set(uid, sample);
        } catch { /* closed meanwhile */ }
      }));
      if (!needsStats() || V.gen !== gen) return;
    }
    const fresh = hub.stats && (hub.stats.time == null || Date.now() - hub.stats.time < 3000);
    const video = fresh && hub.link !== 'reconnecting' ? hub.stats : { sending: {}, showing: {} };
    const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
    const some = (xs) => xs.filter((x) => x != null);
    const relay = hub.voiceStats && Date.now() - hub.voiceStats.time < 3000 ? hub.voiceStats : null;
    const hasRelay = [...V.peers.values()].some((p) => p.relay);
    for (const [k, t] of V.tiles) {
      const uid = Number(k.slice(1)), screen = k[0] === 's', mine = uid === S.me;
      const key = uid + (screen ? '|screen' : '|cam');
      const sample = t.video.hidden ? null : mine ? video.sending[screen ? 2 : 1] : video.showing[key];
      let picture = null;
      if (sample && !hub.recovering.has(key)) {
        const fps = mine ? sample.fps : samplePlayback(t, key, sample.fps);
        const fallback = !mine && !t.video.requestVideoFrameCallback && !t.video.getVideoPlaybackQuality;
        picture = { ...sample, local: mine, fps: fallback ? sample.fps : fps, fallback };
      }
      if (screen) {
        const text = picture?.idle ? 'Waiting for viewers' : pictureText(picture);
        t.quality.hidden = prefs.stats || !text;
        t.quality.textContent = text && (mine && !picture?.idle ? 'Sending ' : '') + text;
      }
      if (!prefs.stats) continue;
      let voice = null;
      if (!screen && !mine) {
        const s = all.get(uid);
        if (s) voice = { bps: s.in.bps, rtt: s.rtt, loss: packetLoss(s.in), jitter: s.in.jitter, relay: s.relay };
      } else if (!screen && all.size) {
        // WebRTC sends a separate stream to each peer, including over TURN.
        const outs = [...all.values()];
        const rates = some(outs.map((s) => s.out.bps));
        voice = { bps: rates.length ? rates.reduce((a, b) => a + b, 0) : null, rtt: avg(some(outs.map((s) => s.rtt))),
          loss: avg(some(outs.map((s) => s.remote.loss)).map((x) => x * 100)), jitter: avg(some(outs.map((s) => s.remote.jitter))),
          relay: outs.some((s) => s.relay === true) ? true : outs.every((s) => s.relay === false) ? false : null };
      }
      // The host receives one copy. Its RTT says nothing about the other
      // person's connection, so keep both paths separate in mixed calls.
      let relayVoice = null;
      if (!screen && (mine ? hasRelay : V.peers.get(uid)?.relay)) {
        relayVoice = { mine, rtt: relay?.rtt, ...(mine ? { bps: relay?.sending } : relay?.receiving[uid]) };
      }
      const lines = statsLines({ picture, voice, relayVoice });
      t.stats.hidden = !lines.length;
      if (lines.length) t.stats.replaceChildren(...lines);
    }
    if (ST.inspect) ST.inspect(diagnosticSections(video, all, relay));
  } finally { ST.busy = false; }
}

function packetLoss(s) {
  if (s.lost == null || s.got == null || s.lost + s.got <= 0) return null;
  return 100 * s.lost / (s.lost + s.got);
}

// The panel and the tile overlays share one sample. Keep display names
// separate so copied measurements can be shared without naming anyone.
function diagnosticSections(video, peers, relay) {
  const sections = [];
  const ms = (v) => Number.isFinite(v) ? secsText(Math.max(0, v)) : '–';
  const fps = (v) => Number.isFinite(v) ? v.toFixed(1) + ' fps' : '–';
  const add = (title, uid, rows) => sections.push({ title, uid, rows });
  const relayed = [...V.peers.values()].some((p) => p.relay);
  const host = [
    ['Video link', hub.link || 'unavailable'], ['Host RTT', ms(video.rtt)], ['Upload backlog', ms(video.behind)],
    ['Voice rejoins', V.reconnects],
  ];
  if (relayed) host.push(['Voice relay RTT', ms(relay?.rtt)], ['Relay upload', mbps(relay?.sending)]);
  add('Room host', null, host);
  for (const what of ['screen', 'cam']) {
    const screen = what === 'screen';
    const users = [...V.watching[what]];
    if (screen ? V.screen : V.cam) users.unshift(S.me);
    for (const uid of users) {
      const mine = uid === S.me, key = uid + '|' + what;
      const s = (mine ? video.sending[screen ? 2 : 1] : video.showing[key]) || {};
      const size = s.w && s.h ? s.w + '×' + s.h : 'Waiting';
      const rows = mine && s.idle ? [['Video', 'Waiting for viewers'], ['Captured', fps(s.fresh)]] : [
        ['Resolution', hub.recovering.has(key) ? 'Recovering' : size],
        [mine ? 'Total video upload' : 'Video bitrate', mbps(s.bps)], [mine ? 'Peak encode lag' : 'Playback delay', ms(mine ? s.lag : s.delay)],
        ['Captured', fps(mine ? s.fresh : s.captured)], ['Encoded', fps(mine ? s.fps : s.encoded)],
      ];
      if (mine) {
        if (!s.idle && s.quality != null) rows.push(['Highest quality', VIEW_TIERS[s.quality]]);
        if (!s.idle) rows.push(['Target', s.want === 0 ? 'Source' : fps(s.want)]);
      }
      else {
        rows.push(['Playback choice', VIEW_TIERS[V.viewQuality.get(key) || 0]]);
        const t = V.tiles.get((screen ? 's' : 'u') + uid);
        rows.push(['Displayed', fps(s.w && !hub.recovering.has(key) ? t?.playback?.fps : null)], ['Delivered', fps(s.fps)],
          ['Buffer stalls', s.stalls ?? '–'], ['Refresh attempts', video.refreshes?.[key] ?? '–']);
      }
      add(screen ? 'Screen share' : 'Camera', uid, rows);
    }
  }
  for (const [uid, p] of V.peers) {
    if (p.relay) {
      const s = relay?.receiving[uid];
      add('Voice · host relay', uid, [
        ['Link', hub.voiceLink || 'connecting'], ['Incoming', mbps(s?.bps)],
        ['Jitter', ms(s?.jitter)], ['Audio gaps', s?.gaps ?? '–'],
      ]);
    } else {
      const s = peers.get(uid), loss = s && packetLoss(s.in);
      const route = s?.relay == null ? 'WebRTC' : s.relay ? 'TURN relay' : 'direct';
      add('Voice · ' + route, uid, [
        ['Link', p.pc.connectionState || 'connecting'], ['Incoming', mbps(s?.in.bps)], ['Outgoing', mbps(s?.out.bps)],
        ['Peer RTT', ms(s?.rtt * 1000)], ['Jitter', ms(s?.in.jitter * 1000)], ['Packet loss', loss == null ? '–' : loss.toFixed(1) + '%'],
      ]);
    }
  }
  return sections;
}
function diagnosticReport(sections) {
  const ids = new Map();
  return sections.map(({ title, uid, rows }) => {
    if (uid != null && uid !== S.me && !ids.has(uid)) ids.set(uid, ids.size + 1);
    const who = uid == null ? '' : uid === S.me ? ' · You' : ' · Peer ' + ids.get(uid);
    return [title + who, ...rows.map(([k, v]) => k + ' ' + v)].join('\n');
  }).join('\n\n');
}
function showDiagnostics() {
  if (!V.channel || !V.stage || ST.inspect) return;
  ST.close = dialog('Connection diagnostics', (body) => {
    const list = h('div', { class: 'diag-list' }, 'Measuring…');
    let latest;
    const copy = h('button', { class: 'btn small', type: 'button', disabled: true,
      onclick: () => copyText(diagnosticReport(latest), 'Diagnostics') }, 'Copy without names');
    body.append(list,
      h('p', null, 'Captured counts camera or screen frames. Encoded can include repeats. Displayed counts browser presentations. Sender rates update on full frames. A dash means no measurement.'),
      h('div', { class: 'end' }, copy));
    ST.inspect = (sections) => {
      latest = sections;
      copy.disabled = false;
      list.replaceChildren(...sections.map(({ title, uid, rows }) => h('section', null,
        h('h4', null, title, uid == null ? '' : ' · ' + (uid === S.me ? 'You' : uname(uid))),
        h('dl', null, rows.map(([label, value]) => h('div', null, h('dt', null, label), h('dd', null, value)))))));
    };
  }, { wide: true, onClose: () => {
    ST.close = ST.inspect = null;
    statsLoop();
    $('#diagnostics').focus({ preventScroll: true });
  } });
  statsLoop();
}

// Picks the column count that makes 16:9 tiles as large as possible.
function fitGrid() {
  const grid = $('#stageTiles');
  if (!V.stage || V.focus) { grid.style.gridTemplateColumns = ''; return; }
  const n = grid.children.length, W = grid.clientWidth, H = grid.clientHeight, gap = 10;
  if (!n || !W || !H) return;
  let best = 0, cols = 1;
  for (let c = 1; c <= n; c++) {
    const r = Math.ceil(n / c);
    const w = Math.min((W - (c - 1) * gap) / c, ((H - (r - 1) * gap) / r) * 16 / 9);
    if (w > best) { best = w; cols = c; }
  }
  grid.style.gridTemplateColumns = 'repeat(' + cols + ', ' + Math.max(140, Math.floor(best)) + 'px)';
}

// Speaking rings. A meter listens to a stream, or to a node that is already
// in the sound engine (then no second source is made for the same stream).
function meter(uid, stream) {
  dropMeter(uid);
  const ctx = audioCtx();
  if (!ctx) return;
  try {
    const src = ctx.createMediaStreamSource(stream);
    meterNode(uid, src, true);
  } catch { /* speaking rings are optional */ }
}
function meterNode(uid, node, own) {
  dropMeter(uid);
  try {
    const an = node.context.createAnalyser();
    an.fftSize = 512;
    node.connect(an);
    // own: the source was made for this meter alone and goes away with it.
    const off = () => { try { if (own) node.disconnect(); else node.disconnect(an); } catch { /* already gone */ } };
    V.meters.set(uid, { an, off, buf: new Uint8Array(an.fftSize) });
  } catch { /* speaking rings are optional */ }
}
// Connected audio nodes keep running until disconnected, so free them per person.
function dropMeter(uid) {
  const m = V.meters.get(uid);
  if (!m) return;
  if (m.off) m.off();
  V.meters.delete(uid);
}
// How loud an analyser's sound is right now, 0 to 1 (root mean square).
function level(an, buf) {
  an.getByteTimeDomainData(buf);
  let sum = 0;
  for (const v of buf) { const x = (v - 128) / 128; sum += x * x; }
  return Math.sqrt(sum / buf.length);
}
function sampleMeters() {
  for (const [uid, m] of V.meters) {
    // No ring for sound nobody gets to hear: your own muted microphone, or someone an admin muted.
    const quiet = smuted(uid) || (uid === S.me && (V.muted || V.deaf));
    const loud = !quiet && level(m.an, m.buf) > 0.035;
    if (loud === V.speaking.has(uid)) continue;
    if (loud) V.speaking.add(uid); else V.speaking.delete(uid);
    // The channel list row and the call tile both carry data-vu.
    for (const el of document.querySelectorAll('[data-vu="' + uid + '"]')) el.classList.toggle('speaking', loud);
  }
}

function beep(up) {
  try {
    const ctx = V.ctx || new (window.AudioContext || window.webkitAudioContext)();
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(up ? 520 : 660, ctx.currentTime);
    o.frequency.exponentialRampToValueAtTime(up ? 780 : 440, ctx.currentTime + 0.14);
    g.gain.setValueAtTime(0.07, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.22);
    o.connect(g).connect(ctx.destination);
    o.start(); o.stop(ctx.currentTime + 0.24);
    if (ctx !== V.ctx) setTimeout(() => ctx.close().catch(() => {}), 500);
  } catch { /* sound is optional */ }
}

// ---- wiring ---------------------------------------------------------------------
function wire() {
  $('#serverBtn').append(icon('link'));
  $('#prefsBtn').append(icon('sliders'));
  $('#attachBtn').append(icon('clip'));
  $('#sendBtn').append(icon('send'));
  $('#membersBtn').append(icon('users'));
  $('#openSide').append(icon('menu'));
  $('#openSide2').append(icon('menu'));

  // Call buttons: the stage's control bar and the sidebar's voice dock.
  const cbtn = (cls, onclick) => h('button', { class: cls, type: 'button', onclick });
  CTRL.mic = cbtn('cbtn', toggleMute);
  CTRL.audio = cbtn('cbtn', openAudio);
  CTRL.audio.setAttribute('aria-haspopup', 'dialog');
  CTRL.cam = cbtn('cbtn', camToggle);
  CTRL.screen = cbtn('cbtn', screenToggle);
  CTRL.quality = cbtn('cbtn', () => toggleQuality(CTRL.quality));
  CTRL.flip = cbtn('cbtn', camFlip);
  setBtn(CTRL.flip, 'flip', 'Flip camera');
  setBtn(CTRL.quality, 'sliders', 'Camera and sharing quality');
  for (const [button, key] of [[CTRL.mic, 'M'], [CTRL.audio, 'A'], [CTRL.cam, 'C'], [CTRL.screen, 'S']]) {
    button.setAttribute('aria-keyshortcuts', 'Shift+' + key);
  }
  CTRL.quality.setAttribute('aria-haspopup', 'dialog');
  CTRL.quality.setAttribute('aria-expanded', 'false');
  const leave = cbtn('cbtn leave', voiceLeave);
  setBtn(leave, 'leave', 'Leave call');
  $('#callBar').append(CTRL.mic, CTRL.audio, CTRL.cam, CTRL.flip, CTRL.screen, CTRL.quality, leave);
  CTRL.dockName = h('span');
  CTRL.dockCam = cbtn('ibtn', camToggle);
  CTRL.dockScreen = cbtn('ibtn', screenToggle);
  const dockLeave = cbtn('ibtn on', voiceLeave);
  setBtn(dockLeave, 'leave', 'Leave voice');
  $('#voiceDock').append(
    h('button', { class: 'dock-title grow', type: 'button', title: 'Open call', onclick: () => showStage(true) }, h('b', null, 'Voice connected'), CTRL.dockName),
    CTRL.dockCam, CTRL.dockScreen, dockLeave);
  renderCallControls();
  $('#showChat').onclick = () => openChannel(S.cur);
  $('#diagnostics').append(icon('signal', 18));
  $('#diagnostics').onclick = showDiagnostics;
  $('#onlyVideo').onclick = () => { prefs.onlyVideo = !prefs.onlyVideo; applyPrefs(); renderStage(); };
  if (window.ResizeObserver) new ResizeObserver(() => fitGrid()).observe($('#stageTiles'));
  document.addEventListener('keydown', callKey);
  document.addEventListener('keydown', (e) => {
    // Escape leaves focus mode, unless a dialog is open (it closes that instead).
    // In full screen, Escape only leaves full screen.
    if (e.key !== 'Escape' || $('#layer').children.length) return;
    if (V.full) leaveFull(V.full);
    else if (V.stage && V.focus && !document.fullscreenElement) toggleFocus(V.focus);
  });
  document.addEventListener('fullscreenchange', fullChanged);
  // Another invite link for this server was opened while its page is shown.
  window.addEventListener('hashchange', () => {
    if (!location.hash.startsWith('#join')) return;
    readHash();
    if ($('#auth').hidden) history.replaceState(null, '', location.pathname); else setAuthMode('register');
  });
  // The limits of a zoomed picture follow its size.
  window.addEventListener('resize', () => { for (const t of V.tiles.values()) if (t.z.s > 1) setZoom(t, t.z.s, t.z.x, t.z.y); });

  authMaker = passMaker($('#authPass'));
  $('#authPassRow').append(authMaker.make, authMaker.copy);
  $('#authPassRow').after(authMaker.note);
  $('#tabLogin').onclick = () => setAuthMode('login');
  $('#tabRegister').onclick = () => setAuthMode('register');
  $('#authForm').onsubmit = submitAuth;
  $('#authSwitch').onclick = () => ipc('home');

  $('#serverBtn').onclick = serverDialog;
  $('#prefsBtn').onclick = () => settingsDialog();
  $('#micBtn').onclick = toggleMute;
  $('#deafBtn').onclick = toggleDeaf;
  $('#membersBtn').onclick = () => {
    // Same breakpoint as the .show-members rule in style.css.
    if (matchMedia('(max-width: 880px), (max-height: 500px) and (pointer: coarse)').matches) $('#app').classList.toggle('show-members');
    else { prefs.members = !prefs.members; applyPrefs(); }
  };
  $('#openSide').onclick = $('#openSide2').onclick = () => $('#app').classList.toggle('show-side');
  for (const pane of [$('#chat'), $('#call')]) {
    pane.addEventListener('click', (e) => {
      if (!e.target.closest('#openSide, #openSide2')) $('#app').classList.remove('show-side');
      if (!e.target.closest('#membersBtn')) $('#app').classList.remove('show-members');
    });
  }

  const input = $('#input');
  $('#composer').onsubmit = (e) => { e.preventDefault(); sendMessage(); };
  input.addEventListener('input', () => {
    autoGrow(); updateSuggest();
    const now = Date.now();
    if (input.value && S.cur && now - (S.lastTyping || 0) > 3000) { S.lastTyping = now; send({ t: 'typing', channel: S.cur }); }
  });
  input.addEventListener('keydown', (e) => {
    if (!$('#suggest').hidden) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); sug.sel = (sug.sel + (e.key === 'ArrowDown' ? 1 : -1) + sug.items.length) % sug.items.length; return updateSuggest(); }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); return pickSuggest(sug.sel); }
      if (e.key === 'Escape') { e.preventDefault(); return hideSuggest(); }
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); sendMessage(); }
    else if (e.key === 'Escape' && S.replyTo) cancelReply();
    else if (e.key === 'ArrowUp' && !input.value) {
      const cache = S.msgs.get(S.cur);
      const mine = cache && [...cache.list].reverse().find((m) => m.author === S.me && m.content);
      const el = mine && $('#messages').querySelector('[data-id="' + mine.id + '"]');
      if (el) { e.preventDefault(); startEdit(mine, el); }
    }
  });
  input.addEventListener('blur', () => setTimeout(hideSuggest, 150));
  input.addEventListener('paste', (e) => {
    const files = [...(e.clipboardData ? e.clipboardData.files : [])];
    if (files.length) { e.preventDefault(); addFiles(files); }
  });
  $('#attachBtn').onclick = () => $('#fileInput').click();
  $('#fileInput').onchange = (e) => { addFiles([...e.target.files]); e.target.value = ''; };

  const chat = $('#chat');
  let drags = 0;
  const hasFiles = (e) => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
  chat.addEventListener('dragenter', (e) => { if (hasFiles(e)) { drags++; $('#dropHint').hidden = false; } });
  chat.addEventListener('dragleave', (e) => { if (hasFiles(e) && --drags <= 0) { drags = 0; $('#dropHint').hidden = true; } });
  chat.addEventListener('dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
  chat.addEventListener('drop', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault(); drags = 0; $('#dropHint').hidden = true;
    if (!S.cur) return;
    addFiles(droppedFiles(e.dataTransfer));
  });
  // A file dropped beside the chat (or over the call view) must not make the
  // window open that file in place of Spot.
  for (const type of ['dragover', 'drop']) {
    window.addEventListener(type, (e) => { if (hasFiles(e) && !e.defaultPrevented) { e.preventDefault(); if (e.dataTransfer) e.dataTransfer.dropEffect = 'none'; } });
  }

  // Downloads in the desktop program: it saves the file to the Downloads
  // folder and tells the page how it went. A browser shows its own download bar.
  // Each download gets a pop-up card in the corner: "Downloading…", then
  // "Downloaded" with Open and Show in folder.
  const downloads = new Map(); // download id -> its card
  const dlStack = h('div', { class: 'dl-stack', 'aria-live': 'polite' });
  // Outside #layer: dialogs cover it, and signing out does not remove it.
  document.body.append(dlStack);
  function dlCard(id, name, state, openable) {
    let card = downloads.get(id);
    if (!card) {
      card = h('section', { class: 'dl-card glass', role: 'status' });
      // The mouse or the keyboard on a card keeps it open.
      card.addEventListener('mouseenter', () => { card.hover = true; });
      card.addEventListener('mouseleave', () => { card.hover = false; });
      card.addEventListener('focusin', () => { card.focused = true; });
      card.addEventListener('focusout', () => { card.focused = false; });
      card.close = () => { clearInterval(card.timer); card.remove(); if (downloads.get(id) === card) downloads.delete(id); };
      downloads.set(id, card);
      dlStack.append(card);
      while (dlStack.children.length > 4) dlStack.firstElementChild.close();
    }
    const close = card.close;
    const done = state === 'done', failed = state === 'failed';
    card.className = 'dl-card glass' + (done ? ' done' : failed ? ' failed' : '');
    card.replaceChildren(
      h('span', { class: 'dl-ic' }, icon(done ? 'check' : failed ? 'x' : 'download', 20)),
      h('div', { class: 'dl-text' },
        h('b', null, done ? 'Downloaded' : failed ? 'Download failed' : 'Downloading…'),
        h('span', { title: name }, name),
        !done && !failed && h('div', { class: 'dl-bar' }, h('i')),
        done && h('div', { class: 'dl-acts' },
          openable && h('button', { class: 'btn small primary', type: 'button', onclick: () => { ipc('app:open:' + id); close(); } }, 'Open'),
          h('button', { class: 'btn small' + (openable ? '' : ' primary'), type: 'button', onclick: () => { ipc('app:reveal:' + id); close(); } }, 'Show in folder'))),
      h('button', { class: 'ibtn', type: 'button', title: 'Close', 'aria-label': 'Close', onclick: close }, icon('x', 16)));
    // Finished cards close by themselves after a while, unless the mouse is on them.
    clearInterval(card.timer);
    if (done || failed) {
      let left = done ? 15 : 10;
      card.timer = setInterval(() => { if (!card.hover && !card.focused && --left <= 0) close(); }, 1000);
    }
  }
  window.addEventListener('spot-download', (e) => {
    const d = (e && e.detail) || {};
    const id = Number(d.id);
    if (!desktop || !Number.isSafeInteger(id)) return;
    if (d.state !== 'started' && d.state !== 'done' && d.state !== 'failed') return;
    dlCard(id, String(d.name || 'file').slice(0, 120), d.state, d.openable === true);
  });

  $('#messages').addEventListener('scroll', () => {
    const box = $('#messages');
    if (box.scrollTop < 120 && S.cur) loadHistory(S.cur, true);
    if (nearBottom() && document.hasFocus() && isUnread(S.cur)) { markRead(S.cur); renderChannels(); }
  });
  window.addEventListener('focus', () => { if (S.cur && !V.stage && nearBottom()) { markRead(S.cur); renderChannels(); } });
  document.addEventListener('visibilitychange', camMark);
  document.addEventListener('visibilitychange', () => {
    for (const t of V.tiles.values()) resetPlayback(t);
    hubView();
  });
  if (SMALL) window.addEventListener('pagehide', () => { try { sessionStorage.removeItem(CAM_MARK); } catch { /* no storage here */ } });
  if (SMALL) window.addEventListener('pageshow', camMark);
  window.addEventListener('online', () => { if (S.token && !S.ws) connect(); });
  window.addEventListener('beforeunload', () => { if (V.channel || V.joining) send({ t: 'voice_leave' }); });
}

wire();
applyPrefs();
camAfterCrash();
if (S.token) connect(); else showAuth();

})();
