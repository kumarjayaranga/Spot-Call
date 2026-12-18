'use strict';
// MA Servers client. Plain JavaScript, no build step, no dependencies.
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
  hash: 'M4 9h16M4 15h16M10 3 8 21M16 3l-2 18',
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
  users: 'M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM23 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8',
  menu: 'M3 6h18M3 12h18M3 18h18',
  leave: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  file: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6',
  shield: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z',
  crown: 'M2 19h20M3 7l4.5 5L12 5l4.5 7L21 7l-2 9H5L3 7z',
  link: 'M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1',
  home: 'M3 12 12 3l9 9M5 10v10h14V10',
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
const prefs = Object.assign({ calm: false, notify: false, mic: '', members: true }, LS.get('prefs', {}));
const S = {
  token: LS.get('token', null), ws: null, retry: 500, retryTimer: 0, pingTimer: 0,
  me: 0, server: { name: 'Spot' }, users: new Map(), online: new Set(),
  channels: [], last: {}, read: {}, mentions: {}, cur: null, msgs: new Map(),
  voice: [], ice: [], maxUpload: 25, httpsPort: null, port: 7777, lanIp: null,
  pending: [], replyTo: null, draft: null, typing: new Map(), rid: 1, waiting: new Map(), ready: false,
};
const V = { channel: null, stream: null, peers: new Map(), muted: false, deaf: false, joining: false, ctx: null, meters: new Map(), timer: 0, speaking: new Set() };

const me = () => S.users.get(S.me);
const rank = (u) => ({ owner: 3, admin: 2, member: 1 }[u && u.role] || 0);
const staff = () => rank(me()) >= 2;
const uname = (id) => (S.users.get(id) || {}).name || 'Unknown';
const hue = (id) => (Number(id) * 137.508) % 360;
const channel = (id) => S.channels.find((c) => c.id === id);

function applyPrefs() {
  document.documentElement.classList.toggle('calm', !!prefs.calm);
  $('#app').classList.toggle('no-members', !prefs.members);
  LS.set('prefs', prefs);
}

// ---- toasts, banner, dialogs ------------------------------------------------
function toast(text, bad) {
  const t = h('div', { class: 'toast' + (bad ? ' bad' : '') }, text);
  $('#toasts').append(t);
  setTimeout(() => t.remove(), bad ? 6000 : 3500);
}
function banner(text) {
  const b = $('#banner');
  b.hidden = !text;
  b.textContent = text || '';
}

function dialog(title, build, opts = {}) {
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

// ---- avatars ----------------------------------------------------------------
function avatar(u, withStatus) {
  const name = u ? u.name : '?';
  const letters = name.trim().split(/\s+/).slice(0, 2).map((w) => [...w][0] || '').join('').toUpperCase();
  const el = h('span', { class: 'av', style: `--hue:${hue(u ? u.id : 0)}`, 'aria-hidden': 'true' }, letters);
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

// ---- sign in ----------------------------------------------------------------
let authMode = 'login';
function setAuthMode(mode) {
  authMode = mode;
  $('#tabLogin').classList.toggle('on', mode === 'login');
  $('#tabRegister').classList.toggle('on', mode === 'register');
  $('#authPass').autocomplete = mode === 'register' ? 'new-password' : 'current-password';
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
  } catch { /* the form still works; errors show on submit */ }
  const hint = $('#authHint');
  hint.hidden = !setup;
  if (setup) hint.textContent = 'This server is new. The first account has to be made on the host PC, and it becomes the owner.';
  setAuthMode(setup || location.hash === '#join' ? 'register' : 'login');
  $('#authName').focus();
}

async function submitAuth(e) {
  e.preventDefault();
  const btn = $('#authGo'), err = $('#authError');
  err.hidden = true; btn.disabled = true;
  try {
    const body = { name: $('#authName').value, password: $('#authPass').value };
    const r = await api(authMode === 'register' ? '/api/register' : '/api/login', body);
    S.token = r.token; LS.set('token', r.token);
    $('#authPass').value = '';
    if (location.hash) history.replaceState(null, '', location.pathname);
    connect();
  } catch (ex) {
    err.textContent = ex.message; err.hidden = false;
  }
  btn.disabled = false;
}

function signOut(tellServer) {
  if (tellServer && S.token) api('/api/logout', {}).catch(() => {});
  S.token = null; LS.del('token');
  voiceTeardown();
  const ws = S.ws; S.ws = null;
  if (ws) ws.close();
  clearTimeout(S.retryTimer); clearInterval(S.pingTimer);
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
  ws.onopen = () => ws.send(JSON.stringify({ t: 'auth', token: S.token }));
  ws.onmessage = (e) => {
    let m;
    try { m = JSON.parse(e.data); } catch { return; }
    const fn = ON[m.t];
    if (fn) fn(m);
  };
  ws.onclose = () => {
    if (S.ws !== ws) return;
    S.ws = null;
    clearInterval(S.pingTimer);
    if (V.channel || V.joining) { voiceTeardown(); toast('Voice disconnected.', true); }
    if (!S.token) return;
    banner('Connection lost. Reconnecting…');
    S.retry = Math.min(S.retry * 2, 15000);
    S.retryTimer = setTimeout(connect, S.retry);
  };
}

const ON = {
  auth_failed() { signOut(false); },
  pong() {},
  error(m) {
    if (V.joining) voiceTeardown();
    restoreDraft();
    toast(m.message, true);
  },

  ready(m) {
    S.retry = 500; S.ready = true;
    S.me = m.me; S.server = m.server;
    S.users = new Map(m.users.map((u) => [u.id, u]));
    S.online = new Set(m.online);
    S.channels = m.channels; S.last = {};
    for (const [k, v] of Object.entries(m.last)) S.last[k] = v;
    S.voice = m.voice; S.ice = m.ice || [];
    S.maxUpload = m.max_upload_mb; S.httpsPort = m.https_port; S.port = m.port; S.lanIp = m.lan_ip; S.invite = m.invite;
    S.read = LS.get('read.' + S.me, {});
    S.msgs.clear(); S.mentionRe = null;
    clearInterval(S.pingTimer);
    S.pingTimer = setInterval(() => send({ t: 'ping' }), 25000);
    banner('');
    $('#auth').hidden = true; $('#app').hidden = false;
    renderServer(); renderMe(); renderMembers(); renderVoiceDock();
    const saved = LS.get('chan', 0);
    const start = S.channels.find((c) => c.id === saved && c.kind === 'text') || S.channels.find((c) => c.kind === 'text');
    openChannel(start ? start.id : null);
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
    const seen = here && document.hasFocus() && (pinned || m.author === S.me);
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
    cache.list = cache.list.filter((x) => x.id !== m.id);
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
    renderMembers(); renderMe(); renderChannels();
    if (S.cur) renderMessages(true);
  },
  channel({ channel: c }) {
    const i = S.channels.findIndex((x) => x.id === c.id);
    if (i >= 0) S.channels[i] = c; else S.channels.push(c);
    renderChannels();
    if (c.id === S.cur) renderHead();
  },
  channel_delete(m) {
    S.channels = S.channels.filter((c) => c.id !== m.id);
    S.msgs.delete(m.id);
    if (S.cur === m.id) { const next = S.channels.find((c) => c.kind === 'text'); openChannel(next ? next.id : null); }
    else renderChannels();
  },
  server(m) { S.server.name = m.name; renderServer(); },

  voice(m) {
    const before = new Set(S.voice.filter((v) => v.channel === V.channel).map((v) => v.user));
    S.voice = m.list;
    if (V.channel) {
      const now = new Set(S.voice.filter((v) => v.channel === V.channel).map((v) => v.user));
      if (!now.has(S.me)) voiceTeardown();
      else {
        for (const [uid, p] of V.peers) if (!now.has(uid)) { closePeer(uid, p); beep(false); }
        for (const uid of now) if (!before.has(uid) && uid !== S.me) beep(true);
      }
    }
    renderChannels(); renderVoiceDock();
  },
  voice_joined(m) {
    // An unrelated error toast may have cancelled the join meanwhile; the
    // microphone is gone, so leave again instead of half joining.
    if (!V.stream) { send({ t: 'voice_leave' }); return; }
    V.joining = false; V.channel = m.channel;
    applyVoiceState();
    meter(S.me, V.stream);
    V.timer = setInterval(sampleMeters, 120);
    for (const uid of m.peers) peer(uid, true);
    beep(true);
    renderVoiceDock(); renderChannels(); renderMe();
  },
  voice_moved() { voiceTeardown(); toast('Voice moved to your other window.'); },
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
  const u = me();
  if (!u) return;
  $('#meCard').replaceChildren(avatar(u, true), h('div', { class: 'grow' }, h('b', null, u.name), h('span', null, u.role)));
  const mic = $('#micBtn'), deaf = $('#deafBtn');
  mic.replaceChildren(icon(V.muted ? 'micOff' : 'mic')); mic.classList.toggle('on', V.muted);
  mic.title = V.muted ? 'Unmute microphone' : 'Mute microphone';
  deaf.replaceChildren(icon(V.deaf ? 'headOff' : 'head')); deaf.classList.toggle('on', V.deaf);
  deaf.title = V.deaf ? 'Turn sound back on' : 'Mute sound';
}

const isUnread = (id) => (S.last[id] || 0) > (S.read[id] || 0);
function markRead(id) {
  if (!id || !S.last[id]) return;
  S.mentions[id] = 0;
  if (S.read[id] === S.last[id]) return;
  S.read[id] = S.last[id];
  LS.set('read.' + S.me, S.read);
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
    const unread = c.id !== S.cur && isUnread(c.id);
    const count = S.mentions[c.id] || 0;
    kids.push(h('div', Object.assign({ class: 'ch' + (c.id === S.cur ? ' active' : '') + (unread ? ' unread' : ''), tabIndex: 0, role: 'button' }, activate(() => openChannel(c.id))),
      icon('hash', 17), h('span', { class: 'label' }, c.name),
      count ? h('span', { class: 'count' }, count) : unread && h('i', { class: 'dot' }),
      editBtn(c)));
  }
  kids.push(section('Voice', 'voice'));
  for (const c of S.channels.filter((c) => c.kind === 'voice')) {
    const inside = S.voice.filter((v) => v.channel === c.id);
    kids.push(h('div', Object.assign({ class: 'ch' + (V.channel === c.id ? ' live' : ''), tabIndex: 0, role: 'button', title: V.channel === c.id ? 'You are in this voice channel' : 'Join voice' }, activate(() => voiceJoin(c.id))),
      icon('volume', 17), h('span', { class: 'label' }, c.name), editBtn(c)));
    if (inside.length) {
      kids.push(h('div', { class: 'vusers' }, inside.map((v) => h('div', { class: 'vu' + (V.speaking.has(v.user) ? ' speaking' : ''), dataset: { vu: v.user } },
        avatar(S.users.get(v.user)), h('span', { class: 'label' }, uname(v.user)),
        v.deaf ? icon('headOff', 14) : v.muted && icon('micOff', 14)))));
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
  dock.replaceChildren(
    h('div', { class: 'grow' }, h('b', null, 'Voice connected'), h('span', null, c ? c.name : '')),
    h('button', { class: 'ibtn on', type: 'button', title: 'Leave voice', onclick: voiceLeave }, icon('leave')));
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
const fileChip = (f) => h('a', { class: 'file', href: fileUrl(f), download: f.name }, icon('file', 26),
  h('div', null, h('b', null, f.name), h('small', null, sizeLabel(f.size))));
function filesEl(files) {
  return h('div', { class: 'files' }, files.map((f) => {
    const url = fileUrl(f);
    if (/^image\/(png|jpeg|gif|webp)$/.test(f.mime)) {
      const img = h('img', { src: url, alt: f.name, loading: 'lazy' });
      const stick = nearBottom();
      img.addEventListener('load', () => { if (stick) scrollBottom(); });
      const link = h('a', { class: 'img', href: url, onclick: (e) => { e.preventDefault(); lightbox(f); } }, img);
      // A file named .png that is not really a picture shows as a plain download.
      img.addEventListener('error', () => link.replaceWith(fileChip(f)));
      return link;
    }
    return fileChip(f);
  }));
}
function lightbox(f) {
  dialog('', (body) => {
    body.className = 'lightbox';
    body.append(h('img', { src: fileUrl(f), alt: f.name }),
      h('a', { class: 'btn small', href: fileUrl(f), download: f.name }, 'Download ' + f.name));
  }, { wide: true });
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
      h('time', { title: new Date(m.ts).toLocaleString() }, hhmm(m.ts))));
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
    kids.push(h('div', { class: 'intro' }, h('div', { class: 'big' }, icon('hash', 22)),
      h('h3', null, 'Welcome to #' + (c ? c.name : '')), h('p', null, 'This is the very beginning of this channel.')));
    if (S.invite) kids.push(h('div', { class: 'invite-row' }, h('span', null, 'Friends on any network join with this server’s invite code.'),
      h('button', { class: 'btn small primary', type: 'button', onclick: () => copyText(S.invite, 'Invite code') }, 'Copy invite code')));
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
  $('#chMark').replaceChildren(icon('hash', 20));
  $('#chName').textContent = c ? c.name : 'No channel';
  $('#chTopic').textContent = c ? c.topic : '';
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

function renderPending() {
  $('#pending').replaceChildren(...S.pending.map((p) => h('div', { class: 'chip ' + p.state },
    icon('file', 14), h('span', null, p.state === 'up' ? 'Uploading ' + p.name + '…' : p.name),
    h('button', { class: 'ibtn small', type: 'button', title: 'Remove', onclick: () => { S.pending = S.pending.filter((x) => x !== p); renderPending(); } }, icon('x', 13)))));
}

async function addFiles(files) {
  for (const f of files) {
    if (S.pending.length >= 10) { toast('A message can have at most 10 attachments.', true); break; }
    if (f.size > S.maxUpload * 1048576) { toast(f.name + ' is larger than ' + S.maxUpload + ' MB.', true); continue; }
    const item = { name: f.name || 'file', state: 'up', id: null };
    S.pending.push(item); renderPending();
    try {
      const fd = new FormData();
      fd.append('file', f, item.name);
      const res = await fetch('/api/upload', { method: 'POST', headers: { Authorization: 'Bearer ' + S.token }, body: fd });
      let data = {};
      try { data = await res.json(); } catch { /* no body */ }
      if (!res.ok) throw new Error(data.error || 'Upload failed.');
      item.id = data.id; item.name = data.name; item.state = 'ok';
    } catch (ex) {
      S.pending = S.pending.filter((x) => x !== item);
      toast(ex.message || 'Upload failed.', true);
    }
    renderPending();
  }
}

function sendMessage() {
  const input = $('#input');
  const content = input.value.trim();
  if (S.pending.some((p) => p.state === 'up')) return toast('Wait for the upload to finish.');
  const files = S.pending.map((p) => p.id);
  if (!content && !files.length) return;
  if (!S.cur) return;
  // The server echoes the nonce back with the message, which tells us it went through.
  const nonce = Math.random().toString(36).slice(2, 12);
  if (!send({ t: 'send', channel: S.cur, content, files, reply: S.replyTo ? S.replyTo.id : undefined, nonce })) {
    return toast('Not connected. Your message was not sent.', true);
  }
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
function inviteLink() {
  const loopback = /^(localhost|127\.|\[::1\])/.test(location.hostname);
  const base = loopback && S.lanIp ? 'http://' + S.lanIp + ':' + S.port : location.origin;
  return base + '/#join';
}

function serverDialog() {
  dialog(S.server.name, (body, close) => {
    const isOwner = rank(me()) === 3;
    {
      body.append(h('h4', null, 'Invite people'));
      if (S.invite) {
        const code = h('input', { class: 'copy', readOnly: true, value: S.invite });
        body.append(
          h('p', null, 'Send this invite code to a friend on any network. They install Spot, paste the code into Join, create an account and they are in. The code never changes; anyone who has it can join.'),
          h('div', { class: 'row' }, code, h('button', { class: 'btn small primary', type: 'button', onclick: () => copyText(code.value, 'Invite code') }, 'Copy')));
      }
      const link = h('input', { class: 'copy', readOnly: true, value: inviteLink() });
      body.append(
        h('p', null, S.invite ? 'On the same Wi-Fi, this address also works, in Spot or in a web browser:' : 'This server is open to the local network only. Send this address to someone on the same Wi-Fi:'),
        h('div', { class: 'row' }, link, h('button', { class: 'btn small', type: 'button', onclick: () => copyText(link.value, 'Address') }, 'Copy')));
      if (S.httpsPort && S.lanIp) {
        body.append(h('p', null, 'People joining from a web browser on another device need the secure address for voice: ',
          h('b', null, 'https://' + S.lanIp + ':' + S.httpsPort), '. Their browser shows a certificate warning once, because the certificate is made by this PC.'));
      }
    }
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

function channelDialog(c, kind) {
  kind = c ? c.kind : kind;
  dialog(c ? 'Edit channel' : 'New ' + kind + ' channel', (body, close) => {
    const name = h('input', { value: c ? c.name : '', maxLength: 32, placeholder: kind === 'voice' ? 'Hangout' : 'announcements' });
    const topic = h('input', { value: c ? c.topic : '', maxLength: 200, placeholder: 'What is this channel for?' });
    const save = () => {
      if (!name.value.trim()) return name.focus();
      if (c) send({ t: 'channel_update', id: c.id, name: name.value, topic: topic.value });
      else send({ t: 'channel_create', name: name.value, kind });
      close();
    };
    name.addEventListener('keydown', (e) => { if (e.key === 'Enter') save(); });
    body.append(h('label', null, 'Name', name));
    if (c && kind === 'text') body.append(h('label', null, 'Topic', topic));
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

function prefsDialog() {
  dialog('Settings', (body, close) => {
    const toggle = (label, note, key, after) => h('label', { class: 'toggle' },
      h('input', { type: 'checkbox', checked: !!prefs[key], onchange: (e) => { prefs[key] = e.target.checked; applyPrefs(); if (after) after(e.target); } }),
      h('span', null, label, h('small', null, note)));

    body.append(h('h4', null, 'Appearance'),
      toggle('Lighter effects', 'Turns off all blur and motion. Use this on a slow PC.', 'calm'),
      h('h4', null, 'Notifications'),
      toggle('Desktop notifications', 'Shows new messages when this window is not in front.', 'notify', async (box) => {
        if (!box.checked) return;
        let p = 'denied';
        try { p = await Notification.requestPermission(); } catch { /* unsupported */ }
        if (p !== 'granted') { prefs.notify = false; box.checked = false; applyPrefs(); toast('Notifications are blocked for this page.', true); }
      }));

    const mic = h('select', { onchange: () => { prefs.mic = mic.value; applyPrefs(); if (V.channel) toast('Rejoin voice to use the new microphone.'); } }, h('option', { value: '' }, 'System default'));
    body.append(h('h4', null, 'Voice'), h('label', null, 'Microphone', mic));
    if (navigator.mediaDevices && navigator.mediaDevices.enumerateDevices) {
      navigator.mediaDevices.enumerateDevices().then((list) => {
        list.filter((d) => d.kind === 'audioinput' && d.deviceId && d.deviceId !== 'default').forEach((d, i) =>
          mic.append(h('option', { value: d.deviceId, selected: d.deviceId === prefs.mic }, d.label || 'Microphone ' + (i + 1))));
      }).catch(() => {});
    }

    const oldP = h('input', { type: 'password', autocomplete: 'current-password', placeholder: 'Current password' });
    const newP = h('input', { type: 'password', autocomplete: 'new-password', placeholder: 'New password (8 or more characters)' });
    body.append(h('h4', null, 'Account'), oldP, newP,
      h('div', { class: 'end' },
        h('button', { class: 'btn danger', type: 'button', onclick: () => { close(); signOut(true); } }, 'Sign out'),
        h('span', { class: 'grow' }),
        h('button', { class: 'btn primary', type: 'button', onclick: async () => {
          try { await api('/api/password', { old: oldP.value, new: newP.value }); oldP.value = newP.value = ''; toast('Password changed. Other devices were signed out.'); }
          catch (ex) { toast(ex.message, true); }
        } }, 'Change password')));
  });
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

async function voiceJoin(id) {
  if (V.channel === id || V.joining) return;
  if (!window.isSecureContext || !navigator.mediaDevices || !window.RTCPeerConnection) return explainSecure();
  if (V.channel) voiceLeave();
  V.joining = true;
  try {
    const audio = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
    if (prefs.mic) audio.deviceId = { ideal: prefs.mic };
    V.stream = await navigator.mediaDevices.getUserMedia({ audio });
  } catch {
    V.joining = false;
    return toast('Microphone not available. Allow microphone access to join voice.', true);
  }
  if (!send({ t: 'voice_join', channel: id })) voiceTeardown();
}

function voiceLeave() {
  if (!V.channel && !V.joining) return;
  send({ t: 'voice_leave' });
  beep(false);
  voiceTeardown();
}

function closePeer(uid, p) {
  try { p.pc.close(); } catch { /* already closed */ }
  if (p.audio) { p.audio.srcObject = null; p.audio.remove(); }
  V.peers.delete(uid); V.meters.delete(uid); V.speaking.delete(uid);
}

function voiceTeardown() {
  for (const [uid, p] of [...V.peers]) closePeer(uid, p);
  if (V.stream) V.stream.getTracks().forEach((t) => t.stop());
  clearInterval(V.timer);
  if (V.ctx) { V.ctx.close().catch(() => {}); V.ctx = null; }
  V.meters.clear(); V.speaking.clear();
  V.stream = null; V.channel = null; V.joining = false;
  if (S.ready) { renderVoiceDock(); renderChannels(); renderMe(); }
}

function applyVoiceState() {
  if (V.stream) V.stream.getAudioTracks().forEach((t) => { t.enabled = !V.muted && !V.deaf; });
  for (const p of V.peers.values()) if (p.audio) p.audio.muted = V.deaf;
  if (V.channel) send({ t: 'voice_state', muted: V.muted || V.deaf, deaf: V.deaf });
  renderMe();
}

function peer(uid, initiator) {
  let p = V.peers.get(uid);
  if (p) return p;
  const pc = new RTCPeerConnection({ iceServers: S.ice.length ? [{ urls: S.ice }] : [] });
  p = { pc, audio: null, queue: [], remote: false };
  V.peers.set(uid, p);
  V.stream.getTracks().forEach((t) => pc.addTrack(t, V.stream));
  pc.onicecandidate = (e) => { if (e.candidate) send({ t: 'signal', to: uid, data: { ice: e.candidate } }); };
  pc.ontrack = (e) => {
    if (!p.audio) { p.audio = h('audio', { autoplay: true }); $('#audio').append(p.audio); }
    p.audio.srcObject = e.streams[0];
    p.audio.muted = V.deaf;
    p.audio.play().catch(() => {});
    meter(uid, e.streams[0]);
  };
  pc.onconnectionstatechange = () => {
    if (pc.connectionState === 'failed' && V.peers.get(uid) === p) toast('Could not connect voice with ' + uname(uid) + '.', true);
  };
  if (initiator) {
    pc.createOffer().then((o) => pc.setLocalDescription(o))
      .then(() => send({ t: 'signal', to: uid, data: { sdp: pc.localDescription } })).catch(() => {});
  }
  return p;
}

async function onSignal(m) {
  if (!V.channel || !V.stream) return;
  const p = peer(m.from, false), d = m.data || {};
  try {
    if (d.sdp) {
      await p.pc.setRemoteDescription(d.sdp);
      p.remote = true;
      for (const c of p.queue.splice(0)) await p.pc.addIceCandidate(c).catch(() => {});
      if (d.sdp.type === 'offer') {
        await p.pc.setLocalDescription(await p.pc.createAnswer());
        send({ t: 'signal', to: m.from, data: { sdp: p.pc.localDescription } });
      }
    } else if (d.ice) {
      if (p.remote) await p.pc.addIceCandidate(d.ice); else p.queue.push(d.ice);
    }
  } catch { /* a failed peer shows up through connectionState */ }
}

function meter(uid, stream) {
  try {
    V.ctx = V.ctx || new (window.AudioContext || window.webkitAudioContext)();
    const an = V.ctx.createAnalyser();
    an.fftSize = 512;
    V.ctx.createMediaStreamSource(stream).connect(an);
    V.meters.set(uid, { an, buf: new Uint8Array(an.fftSize) });
  } catch { /* speaking rings are optional */ }
}
function sampleMeters() {
  for (const [uid, m] of V.meters) {
    m.an.getByteTimeDomainData(m.buf);
    let sum = 0;
    for (const v of m.buf) { const x = (v - 128) / 128; sum += x * x; }
    const loud = Math.sqrt(sum / m.buf.length) > 0.035 && !(uid === S.me && (V.muted || V.deaf));
    if (loud === V.speaking.has(uid)) continue;
    if (loud) V.speaking.add(uid); else V.speaking.delete(uid);
    const row = document.querySelector('[data-vu="' + uid + '"]');
    if (row) row.classList.toggle('speaking', loud);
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

  $('#tabLogin').onclick = () => setAuthMode('login');
  $('#tabRegister').onclick = () => setAuthMode('register');
  $('#authForm').onsubmit = submitAuth;
  $('#authSwitch').onclick = () => ipc('home');

  $('#serverBtn').onclick = serverDialog;
  $('#prefsBtn').onclick = prefsDialog;
  $('#micBtn').onclick = () => { V.muted = !V.muted; if (!V.muted) V.deaf = false; applyVoiceState(); };
  $('#deafBtn').onclick = () => { V.deaf = !V.deaf; applyVoiceState(); };
  $('#membersBtn').onclick = () => {
    // Same breakpoint as the .show-members rule in style.css.
    if (matchMedia('(max-width: 880px)').matches) $('#app').classList.toggle('show-members');
    else { prefs.members = !prefs.members; applyPrefs(); }
  };
  $('#openSide').onclick = () => $('#app').classList.toggle('show-side');
  $('#chat').addEventListener('click', (e) => {
    if (!e.target.closest('#openSide')) $('#app').classList.remove('show-side');
    if (!e.target.closest('#membersBtn')) $('#app').classList.remove('show-members');
  });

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
    addFiles([...e.dataTransfer.files]);
  });

  $('#messages').addEventListener('scroll', () => {
    const box = $('#messages');
    if (box.scrollTop < 120 && S.cur) loadHistory(S.cur, true);
    if (nearBottom() && document.hasFocus() && isUnread(S.cur)) { markRead(S.cur); renderChannels(); }
  });
  window.addEventListener('focus', () => { if (S.cur && nearBottom()) { markRead(S.cur); renderChannels(); } });
  window.addEventListener('beforeunload', () => { if (V.channel) send({ t: 'voice_leave' }); });
}

wire();
applyPrefs();
if (S.token) connect(); else showAuth();

})();
