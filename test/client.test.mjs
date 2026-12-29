import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const source = fs.readFileSync(path.join(here, '..', 'client.js'), 'utf8');

function loadClient(extra) {
  let definition;
  const sandbox = Object.assign({
    window: { __ModuleLoader__: { load(def) { definition = def; } } },
    location: { href: 'https://www.aiapipk.com/detect/' },
    URL, console
  }, extra || {});
  sandbox.globalThis = sandbox;
  vm.runInNewContext(source, sandbox, { filename: 'client.js' });
  assert.equal(definition.id, 'dsh-model-test');
  const fakeReact = { createElement() { return null; }, useState() {}, useEffect() {}, useRef() {}, useCallback(fn) { return fn; } };
  const api = definition.factory((name) => {
    if (name === 'react') return fakeReact;
    throw new Error('unexpected require: ' + name);
  });
  return { api, sandbox, definition };
}

test('client module registers panel entry and exposes pure helpers', () => {
  const { api } = loadClient();
  assert.equal(typeof api.apply, 'function');
  assert.deepEqual(Array.from(api.inject), ['slots']);
  assert.equal(typeof api.__test.buildCompareRows, 'function');
  const a = { model: { providerName: 'a6api-dsh', provider: 'a6api-dsh', modelId: 'deepseek-v4.1-flash-1017' }, mode: 'suite', status: 'completed', summary: { verdict: 'pass', verdictLabel: '通过', checksCompleted: 3, checksTotal: 4, metrics: { avgTtftMs: 11295, avgTps: 199.2, maxOutputTokenRatio: 1, totalDurationMs: 374674 }, modules: { fingerprint: { status: 'completed' }, drawing: { status: 'failed' } } } };
  const b = { model: { providerName: 'a6api-dsh', provider: 'a6api-dsh', modelId: 'deepseek-v4.1-flash-1017' }, mode: 'suite', status: 'completed', summary: { verdict: 'pass', verdictLabel: '通过', checksCompleted: 4, checksTotal: 4, metrics: { avgTtftMs: 10200, avgTps: 150, maxOutputTokenRatio: 1, totalDurationMs: 300000 }, modules: { fingerprint: { status: 'completed' }, drawing: { status: 'completed' } } } };
  const rows = api.__test.buildCompareRows(a, b);
  const byLabel = Object.fromEntries(rows.map((r) => [r.label, r]));
  assert.equal(byLabel['平均输出速度'].changed, true);
  assert.equal(byLabel['平均输出速度'].left, '199.2 tok/s');
  assert.equal(byLabel['平均输出速度'].right, '150.0 tok/s');
  assert.equal(byLabel['模型'].changed, false);
  assert.equal(byLabel['完成项'].changed, true);
  assert.equal(byLabel['模块结果'].left, 'fingerprint 已完成 · drawing 失败');
  assert.equal(byLabel['首字延迟'].left, '11.3 秒');
  assert.equal(api.__test.fmtDuration(374674), '6 分 15 秒');
  assert.equal(api.__test.modeLabel('suite'), '全面检测');
});

test('injected hook records start/job events without access tokens or API keys', () => {
  class FakeXHR {
    constructor() { this.listeners = {}; this.status = 0; this.responseType = ''; this.responseText = ''; }
    addEventListener(name, fn) { (this.listeners[name] = this.listeners[name] || []).push(fn); }
    open(method, url) { this._method = method; this._url = url; }
    send() { this._sent = true; }
    respond(status, body) { this.status = status; this.responseText = JSON.stringify(body); (this.listeners.loadend || []).forEach((fn) => fn.call(this)); }
  }
  const { api, sandbox } = loadClient();
  const fakeWindow = sandbox.window;
  fakeWindow.XMLHttpRequest = FakeXHR;
  const ok = api.__test.dmtInstallHook();
  assert.equal(ok, true);
  assert.equal(api.__test.dmtInstallHook(), true);
  const hook = fakeWindow.__DSH_MODEL_TEST_HOOK__;
  assert.ok(hook);
  const events = () => hook.events.splice(0, hook.events.length);

  const start = new FakeXHR();
  start.open('POST', 'https://www.aiapipk.com/api/detect/suite');
  start.send();
  assert.equal(events()[0].kind, 'start-request');
  start.respond(202, { jobId: 'suite_abc', accessToken: 'secret-token-value', snapshot: { status: 'queued', mode: 'suite', apiKey: 'sk-secret' } });
  let evs = events();
  assert.equal(evs.length, 1);
  assert.equal(evs[0].kind, 'start');
  assert.equal(evs[0].data.jobId, 'suite_abc');
  assert.equal(evs[0].data.status, 'queued');
  assert.equal(JSON.stringify(evs).includes('secret-token-value'), false);
  assert.equal(JSON.stringify(evs).includes('sk-secret'), false);

  const progress = new FakeXHR();
  progress.open('GET', '/api/detect/jobs/suite_abc');
  progress.send();
  progress.respond(200, { jobId: 'suite_abc', status: 'running', progressPercent: 42, currentStep: '动态题', accessToken: 'secret-token-value' });
  evs = events();
  assert.equal(evs[0].kind, 'job-progress');
  assert.equal(evs[0].data.progressPercent, 42);
  assert.equal(JSON.stringify(evs).includes('secret-token-value'), false);

  const done = new FakeXHR();
  done.open('GET', '/api/detect/jobs/suite_abc');
  done.send();
  done.respond(200, { jobId: 'suite_abc', status: 'completed', modelName: 'deepseek-v4.1-flash-1017', suite: { verdict: 'pass', modules: { fingerprint: { status: 'completed' } } }, apiKey: 'sk-secret' });
  evs = events();
  assert.equal(evs[0].kind, 'job');
  assert.equal(evs[0].data.status, 'completed');
  assert.equal(evs[0].data.suite.verdict, 'pass');
  assert.equal(JSON.stringify(evs).includes('sk-secret'), false);

  const ignored = new FakeXHR();
  ignored.open('GET', '/api/detect/records/runs?limit=30');
  ignored.send();
  assert.equal(events().length, 0);
});

test('fill helper writes React-compatible values into the detect form', () => {
  class FakeInput {
    constructor() { this._value = ''; this.events = []; }
    dispatchEvent(ev) { this.events.push(ev.type + ':' + ev.bubbles); return true; }
  }
  Object.defineProperty(FakeInput.prototype, 'value', { get() { return this._value; }, set(v) { this._value = v; }, configurable: true });
  class FakeEvent { constructor(type, init) { this.type = type; this.bubbles = !!(init && init.bubbles); } }
  const addr = new FakeInput();
  const key = new FakeInput();
  const model = new FakeInput();
  const doc = { querySelector(sel) { if (sel === '#detect-address') return addr; if (sel === 'input[aria-label="临时 API Key"]') return key; if (sel === '#detect-model-input') return model; return null; } };
  const { api, sandbox } = loadClient();
  sandbox.document = doc;
  sandbox.HTMLInputElement = FakeInput;
  sandbox.Event = FakeEvent;
  const out = api.__test.dmtFillForm({ baseUrl: 'https://api.example.test/v1', apiKey: 'sk-test-secret', modelName: 'deepseek-v4.1-flash-1017' });
  assert.equal(out.ok, true);
  assert.equal(addr.value, 'https://api.example.test/v1');
  assert.equal(key.value, 'sk-test-secret');
  assert.equal(model.value, 'deepseek-v4.1-flash-1017');
  assert.deepEqual(addr.events, ['input:true', 'change:true']);
  assert.equal(out.keyLength, 14);
  sandbox.document = { querySelector() { return null; } };
  assert.equal(api.__test.dmtFillForm({}).reason, 'form-not-ready');
});


test('styled archive document is script-free and keeps the site stylesheet', () => {
  const { api } = loadClient();
  assert.equal(typeof api.__test.dmtCaptureReport, 'function');
  const doc = api.__test.buildStyledDoc({ html: '<div class="space-y-4 rounded-2xl bg-amber-50"><script>alert(1)</script><span>有疑点</span></div>', css: '.rounded-2xl{border-radius:1rem}.bg-amber-50{background:#fffbeb}</style><script>x</script>' });
  assert.equal(doc.includes('Content-Security-Policy'), true);
  assert.equal(doc.includes('<script>alert(1)'), false);
  assert.equal(doc.includes('rounded-2xl'), true);
  assert.equal(doc.includes('border-radius:1rem'), true);
  assert.equal(doc.includes('<base href="https://www.aiapipk.com/">'), true);
  assert.equal(doc.includes('</style><script>x</script>'), false);
});

test('site history helper restores only when the site has no key, and respects a cleared list', () => {
  const map = new Map();
  const fakeStorage = { getItem(k) { return map.has(k) ? map.get(k) : null; }, setItem(k, v) { map.set(k, String(v)); }, removeItem(k) { map.delete(k); } };
  const { api } = loadClient({ localStorage: fakeStorage });
  assert.equal(api.__test.dmtReadSiteHistory(), null);
  assert.equal(api.__test.dmtRestoreSiteHistory(''), false);
  const backup = JSON.stringify([{ jobId: 'suite_h1', accessToken: 'tok', modelName: 'deepseek-v4.1-flash-1017' }]);
  assert.equal(api.__test.dmtRestoreSiteHistory(backup), true);
  assert.equal(api.__test.dmtReadSiteHistory(), backup);
  assert.equal(api.__test.dmtRestoreSiteHistory('[]'), false);
  assert.equal(api.__test.dmtReadSiteHistory(), backup);
  map.set('aiapipk_model_detect_history_v1', '[]');
  assert.equal(api.__test.dmtRestoreSiteHistory(backup), false);
  assert.equal(api.__test.dmtReadSiteHistory(), '[]');
});
