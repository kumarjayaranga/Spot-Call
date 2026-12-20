// Exercise the Settings pane with the update states sent by the desktop.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const app = fs.readFileSync(require.resolve('../web/app.js'), 'utf8');
const start = app.indexOf('  function updates(pane) {');
const end = app.indexOf('  // ---- About', start);
assert.ok(start > 0 && end > start);

function updates(state) {
  const messages = [], elements = [];
  const ctx = {
    window: { __spotUpdate: state, addEventListener(_, fn) { this.paint = fn; } },
    V: { channel: 7 }, stops: [], pane: { append() {} }, card() {}, close() {},
    ipc: (msg) => messages.push(msg),
    confirmBox(_, text, label, onOk) { ctx.confirm = onOk; },
    h(tag, props, textContent) {
      const el = { tag, ...props, style: {}, textContent };
      elements.push(el);
      return el;
    },
  };
  vm.runInNewContext(app.slice(start, end) + '\nupdates(pane);', ctx);
  assert.equal(messages.pop(), 'app:update:state');
  return { ctx, messages, act: elements.find((e) => e.class === 'btn primary'),
    auto: elements.find((e) => e.type === 'checkbox'), note: elements.find((e) => e['aria-live']) };
}

test('joined server downloads first and can then ask Windows to confirm a restart', () => {
  const state = { state: 'available', installed: true, latest: '0.7.0', canSet: false, canAskRestart: true };
  const { ctx, messages, act, auto } = updates(state);
  assert.equal(act.textContent, 'Download');
  assert.equal(auto.disabled, true);
  act.onclick();
  state.state = 'ready';
  ctx.window.paint();
  assert.equal(act.textContent, 'Restart to finish');
  act.onclick();
  assert.deepEqual(messages, ['app:update:install', 'app:update:install']);
  state.canAskRestart = false;
  ctx.window.paint();
  assert.equal(act.textContent, 'Open start screen');
});

test('older desktops on a joined server offer a working path and warn before leaving a call', () => {
  const { ctx, messages, act, note } = updates({ state: 'ready', installed: true, canSet: false });
  assert.equal(act.textContent, 'Open start screen');
  assert.match(note.textContent, /Restart now/);
  act.onclick();
  assert.deepEqual(messages, []);
  ctx.confirm();
  assert.deepEqual(messages, ['home']);
});

test('own server keeps restart and automatic updates, portable downloads still open releases', () => {
  const { messages, act, auto } = updates({ state: 'ready', installed: true, canSet: true });
  assert.equal(act.textContent, 'Restart to finish');
  assert.equal(auto.disabled, false);
  act.onclick();
  assert.deepEqual(messages, ['app:update:install']);
  assert.equal(updates({ state: 'available', installed: false }).act.textContent, 'Get it');
});

test('desktop banner allows confirmed restart even when the joined server serves an old Settings page', () => {
  const chrome = fs.readFileSync(require.resolve('../src/bin/chrome.js'), 'utf8');
  const start = chrome.indexOf("    const upd = el(");
  const end = chrome.indexOf("    root.append(wrap)", start);
  assert.ok(start > 0 && end > start);
  const messages = [], buttons = [];
  const state = { state: 'ready', installed: true, canSet: false, canAskRestart: true };
  const ctx = {
    window: { __spotUpdate: state, addEventListener(_, fn) { this.update = fn; } },
    app: (msg) => messages.push(msg), wrap: {}, H: 1, UH: 1, reserve() {},
    el(tag) {
      const el = { style: {}, setAttribute() {}, classList: { toggle() {} },
        addEventListener(_, fn) { this.click = fn; }, replaceChildren() { buttons.length = 0; } };
      if (tag === 'button') buttons.push(el);
      return el;
    },
  };
  vm.runInNewContext(chrome.slice(start, end), ctx);
  assert.equal(buttons[0].textContent, 'Restart now');
  buttons[0].click();
  assert.deepEqual(messages, ['update:state', 'update:install']);
  state.canAskRestart = false;
  ctx.window.update();
  assert.deepEqual(buttons.map((b) => b.textContent), ['Later']);
});
