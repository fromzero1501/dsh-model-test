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
  const extraWindow = extra && extra.window ? extra.window : {};
  const mergedExtra = Object.assign({}, extra || {});
  delete mergedExtra.window;
  const sandbox = Object.assign({
    location: { href: 'https://www.aiapipk.com/detect/' },
    URL, console
  }, mergedExtra);
  sandbox.window = Object.assign({ __ModuleLoader__: { load(def) { definition = def; } } }, extraWindow);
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

test('capture keeps the whole right-hand result column for IQ reports with same-origin CSS', async () => {
  class FakeElement {
    constructor(tag, opts) {
      opts = opts || {};
      this.tagName = String(tag).toUpperCase();
      this.className = opts.className || '';
      this.attrs = Object.assign({}, opts.attrs || {});
      this.children = [];
      this.parentNode = null;
      this._text = opts.text || '';
      this.href = opts.href || '';
    }
    get parentElement() { return this.parentNode; }
    get textContent() { return this._text + this.children.map((child) => child.textContent).join(''); }
    get attributes() { return Object.entries(this.attrs).map(([name, value]) => ({ name, value: String(value) })); }
    get outerHTML() {
      const attrs = Object.entries(this.attrs).map(([name, value]) => ' ' + name + '="' + String(value) + '"').join('');
      return '<' + this.tagName.toLowerCase() + attrs + '>' + this._text + this.children.map((child) => child.outerHTML).join('') + '</' + this.tagName.toLowerCase() + '>';
    }
    appendChild(child) { child.parentNode = this; this.children.push(child); return child; }
    contains(node) { return node === this || this.children.some((child) => child.contains(node)); }
    closest(sel) {
      let node = this;
      while (node) {
        if (sel === 'form' && node.tagName === 'FORM') return node;
        node = node.parentNode;
      }
      return null;
    }
    cloneNode(deep) {
      const copy = new FakeElement(this.tagName, { className: this.className, attrs: this.attrs, text: this._text, href: this.href });
      if (deep) this.children.forEach((child) => copy.appendChild(child.cloneNode(true)));
      return copy;
    }
    removeChild(child) {
      const idx = this.children.indexOf(child);
      if (idx >= 0) this.children.splice(idx, 1);
      child.parentNode = null;
      return child;
    }
    removeAttribute(name) { delete this.attrs[name]; }
    matches(selector) {
      const sel = selector.trim();
      if (sel === '*') return true;
      const inputMatch = /^input\[type="([^"]+)"\]$/.exec(sel);
      if (inputMatch) return this.tagName === 'INPUT' && this.attrs.type === inputMatch[1];
      const linkMatch = /^link\[rel~="([^"]+)"\]$/.exec(sel);
      if (linkMatch) return this.tagName === 'LINK' && String(this.attrs.rel || '').split(/\s+/).includes(linkMatch[1]);
      return this.tagName === sel.toUpperCase();
    }
    querySelectorAll(selector) {
      const parts = selector.split(',').map((part) => part.trim());
      const out = [];
      const walk = (node) => {
        node.children.forEach((child) => {
          if (parts.some((part) => child.matches(part))) out.push(child);
          walk(child);
        });
      };
      walk(this);
      return out;
    }
  }
  function buildDoc(hasResult) {
    const body = new FakeElement('body');
    const input = new FakeElement('input', { attrs: { id: 'detect-address', value: 'sk-secret' } });
    const form = new FakeElement('form', { className: 'lg:col-span-5 rounded-2xl', text: '填写要检测的接口 ' });
    form.appendChild(input);
    const grid = new FakeElement('div', { className: 'grid lg:grid-cols-12' });
    const right = new FakeElement('div', {
      className: 'lg:col-span-7 space-y-5 scroll-mt-20',
      attrs: { onclick: 'alert(1)' },
      text: hasResult ? '推理表现正常 答对率 100% 答对次数 1/1 和官方原版比一比（正确答案：21）' : '正在读取检测结果，请稍候'
    });
    right.appendChild(new FakeElement('span', { className: 'rounded-2xl', text: '答对率 100%' }));
    right.appendChild(new FakeElement('script', { text: 'alert(1)' }));
    grid.appendChild(form);
    grid.appendChild(right);
    body.appendChild(grid);
    const link = new FakeElement('link', { attrs: { rel: 'stylesheet', href: 'http://127.0.0.1:57321/assets/style.css' }, href: 'http://127.0.0.1:57321/assets/style.css' });
    const style = new FakeElement('style', { text: '.bg-emerald-50{background:#ecfdf5}' });
    return {
      body,
      title: 'AIAPIPK 检测报告',
      querySelector(sel) {
        if (sel === '#detect-address') return input;
        if (sel === '#detect-model-input') return null;
        if (sel === 'main') return null;
        return null;
      },
      querySelectorAll(sel) {
        if (sel === 'style') return [style];
        if (sel === 'link[rel~="stylesheet"]') return [link];
        return body.querySelectorAll(sel);
      },
      getElementById() { return null; }
    };
  }
  const fetchCalls = [];
  const fetch = async (url, options) => {
    fetchCalls.push({ url, options });
    return { ok: true, text: async () => '.lg\\:col-span-7{padding:1rem}' };
  };
  const { api, sandbox } = loadClient();
  sandbox.fetch = fetch;
  sandbox.document = buildDoc(true);
  const cap = await api.__test.dmtCaptureReport();
  assert.equal(cap.ok, true);
  assert.equal(cap.fallback, false);
  assert.equal(cap.html.includes('推理表现正常'), true);
  assert.equal(cap.html.includes('答对率 100%'), true);
  assert.equal(cap.html.includes('和官方原版比一比'), true);
  assert.equal(cap.html.includes('填写要检测的接口'), false);
  assert.equal(cap.html.includes('onclick'), false);
  assert.equal(cap.html.includes('alert(1)'), false);
  assert.equal(cap.css.includes('.bg-emerald-50'), true);
  assert.equal(cap.css.includes('.lg\\:col-span-7'), true);
  assert.equal(fetchCalls.length, 1);
  assert.equal(fetchCalls[0].options.credentials, 'same-origin');

  sandbox.document = buildDoc(false);
  const missing = await api.__test.dmtCaptureReport();
  assert.equal(missing.ok, true);
  assert.equal(missing.fallback, true);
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

test('controller hides the overlay on leave and loads the cached site entry', async () => {
  let holder = null;
  let webview = null;
  function makeEl(tag) {
    return {
      tagName: tag, style: {}, attrs: {}, listeners: {}, isConnected: false, removed: false, loaded: null,
      setAttribute(k, v) { this.attrs[k] = v; },
      addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); },
      appendChild(child) { this.children = this.children || []; this.children.push(child); child.isConnected = true; },
      remove() { this.removed = true; this.isConnected = false; },
      loadURL(u) { this.loaded = u; return Promise.resolve(); },
      getURL() { return this.loaded || 'about:blank'; },
      executeJavaScript() { return Promise.resolve(null); }
    };
  }
  const body = { children: [], appendChild(el) { el.isConnected = true; this.children.push(el); } };
  const document = { body, createElement(tag) { const el = makeEl(tag); if (tag === 'div') holder = el; if (tag === 'webview') webview = el; return el; } };
  const released = [];
  const dshDesktop = { protocolVersion: 1, browser: {
    async acquire() { return { lease: 'lease-1', partition: 'persist:test' }; },
    async release(id) { released.push(id); }
  } };
  const fetchCalls = [];
  const fetch = async (url) => {
    fetchCalls.push(url);
    return { ok: true, status: 200, json: async () => ({ ok: true, url: 'http://127.0.0.1:57321/detect/?__dmt=testtoken', mode: 'cached' }) };
  };
  const { api } = loadClient({
    document,
    window: { addEventListener() {}, removeEventListener() {} },
    setInterval: () => 1,
    clearInterval: () => {},
    setTimeout: () => 1,
    clearTimeout: () => {},
    fetch,
    dshDesktop
  });
  const ctl = api.__test.createController();
  const anchor = { isConnected: true, offsetParent: {}, getBoundingClientRect: () => ({ left: 20, top: 30, width: 600, height: 400 }) };
  try {
    ctl.attachAnchor(anchor);
    for (let i = 0; i < 4; i += 1) await new Promise((r) => setImmediate(r));
    assert.ok(holder, 'holder created');
    assert.ok(webview, 'webview created');
    assert.equal(fetchCalls[0], '/api/dsh-model-test/site-entry');
    assert.equal(holder.style.display, 'flex');
    assert.equal(holder.style.opacity, '1');
    (webview.listeners['dom-ready'] || []).forEach((fn) => fn());
    assert.equal(webview.loaded, 'http://127.0.0.1:57321/detect/?__dmt=testtoken');

    // Switching away while the guest is still loading must hide the fixed holder immediately.
    ctl.detachAnchor(anchor);
    assert.equal(holder.style.display, 'none');
    assert.equal(holder.style.opacity, '0');
    assert.equal(holder.style.visibility, 'hidden');
    assert.equal(holder.style.width, '0px');
    assert.equal(holder.style.height, '0px');
    for (let i = 0; i < 3; i += 1) await new Promise((r) => setImmediate(r));
    assert.equal(webview.removed, true);
    assert.deepEqual(released, ['lease-1']);
  } finally {
    ctl.dispose();
  }
});
