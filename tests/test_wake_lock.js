const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { parseHTML } = require('linkedom');
const script = fs.readFileSync('assets/site.js', 'utf8');
const settle = () => new Promise(resolve => setImmediate(resolve));

function setup(request) {
  const { document, window } = parseHTML('<html><body><button id="cook-mode"></button><div id="cook-bar" hidden><button id="exit-cook-mode"></button></div></body></html>');
  const navigator = request ? { wakeLock: { request } } : {};
  let visibility = 'visible';
  Object.defineProperty(document, 'visibilityState', { get: () => visibility });
  window.scrollTo = () => {};
  vm.runInNewContext(script, { document, window, navigator, URL });
  return {
    active: () => document.body.classList.contains('cook-mode'),
    enter: () => document.querySelector('#cook-mode').click(),
    exit: () => document.querySelector('#exit-cook-mode').click(),
    escape() { const event = new window.Event('keydown'); event.key = 'Escape'; document.dispatchEvent(event); },
    show(next) { visibility = next; document.dispatchEvent(new window.Event('visibilitychange')); },
  };
}

function sentinel() {
  return { released: false, releases: 0, async release() { this.released = true; this.releases++; } };
}

test('Cooking Mode holds one screen lock only while active', async () => {
  const types = [];
  const lock = sentinel();
  const page = setup(async type => { types.push(type); return lock; });
  assert.deepEqual(types, []);
  page.enter();
  page.enter();
  await settle();
  assert.deepEqual(types, ['screen']);
  assert.equal(lock.releases, 0);
  page.exit();
  assert.equal(lock.releases, 1);
});

test('returning to a visible recipe reacquires the lock only in Cooking Mode', async () => {
  const locks = [];
  const page = setup(async () => { const lock = sentinel(); locks.push(lock); return lock; });
  page.enter();
  await settle();
  page.show('hidden');
  assert.equal(locks[0]?.releases, 1);
  page.show('visible');
  await settle();
  assert.equal(locks.length, 2);
  page.escape();
  assert.equal(locks[1].releases, 1);
  page.show('hidden');
  page.show('visible');
  assert.equal(locks.length, 2);
});

test('a pending lock granted after Cooking Mode exits is released', async () => {
  const lock = sentinel();
  let complete;
  const page = setup(() => new Promise(resolve => { complete = resolve; }));
  page.enter();
  page.exit();
  assert.equal(typeof complete, 'function');
  complete(lock);
  await settle();
  assert.equal(lock.releases, 1);
});

test('Cooking Mode still works when the wake lock is unsupported or denied', async () => {
  let attempts = 0;
  const denied = setup(async () => { attempts++; throw Error('NotAllowedError'); });
  for (const page of [setup(), denied]) {
    page.enter();
    await settle();
    assert.equal(page.active(), true);
    page.exit();
    assert.equal(page.active(), false);
  }
  assert.equal(attempts, 1);
});