import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import {
  summarizeSnapshot, createArchiveStore, listLocalModels, resolveLocalModel,
  createRouteHandlers, sanitizeValue, resolveDataDir, normalizeStyled, createSiteHistoryStore, createSiteEntry
} from '../index.js';

const REF = 'TEST_A6API_KEY';
const SECRET = 'sk-test-secret-1234567890';
const profile = {
  displayName: 'a6api-dsh',
  apiKeyEnv: REF,
  baseURL: 'https://api.example.test/v1',
  models: [{ id: 'deepseek-v4.1-flash-1017', name: 'deepseek-v4.1-flash-1017' }]
};
const depsBase = () => ({
  settings: { describe: () => [{ ns: 'llm-pi-ai', value: { providers: { 'a6api-dsh': profile } } }] },
  llm: {
    listConfigurableProviders: () => [{ provider: 'a6api-dsh', displayName: 'a6api-dsh', settingsNs: 'llm-pi-ai', settingsPath: ['providers', 'a6api-dsh'] }],
    listModels: async (provider) => provider === 'a6api-dsh' ? [{ provider, id: 'deepseek-v4.1-flash-1017', name: 'deepseek-v4.1-flash-1017' }] : []
  },
  credentials: { resolve: async (ref) => ref === REF ? { value: SECRET } : undefined }
});

function sampleSnapshot() {
  return {
    jobId: 'suite_testjob1',
    mode: 'suite',
    status: 'completed',
    modelName: 'deepseek-v4.1-flash-1017',
    endpointHost: 'api.example.test',
    startedAt: '2026-12-29T12:44:49.765Z',
    finishedAt: '2026-12-29T12:51:04.442Z',
    progressPercent: 100,
    suite: {
      verdict: 'pass',
      verdictLabel: '通过 · 核心项正常',
      verdictSummary: '经典题合格，动态题 2/3。',
      checksCompleted: 3,
      checksTotal: 4,
      metrics: { avgTtftMs: 11295, avgTps: 199.2, maxOutputTokenRatio: 1, injectionTier: 'micro_injection', injectionSummary: '少量额外内容（影响不大）', totalDurationMs: 374674 },
      modules: {
        fingerprint: { status: 'completed', data: { verdict: 'pass', score: 90 } },
        candy: { status: 'completed', data: { run: { outcome: 'ok' } } },
        dynamic: { status: 'completed', data: { runs: [] } },
        drawing: { status: 'failed', errorMessage: '本次请求未能完成', data: { outcome: 'error' } }
      }
    }
  };
}

test('summarizeSnapshot extracts suite verdict, metrics and module statuses', () => {
  const s = summarizeSnapshot(sampleSnapshot());
  assert.equal(s.verdict, 'pass');
  assert.equal(s.verdictLabel, '通过 · 核心项正常');
  assert.equal(s.checksCompleted, 3);
  assert.equal(s.checksTotal, 4);
  assert.equal(s.metrics.avgTps, 199.2);
  assert.equal(s.metrics.totalDurationMs, 374674);
  assert.equal(s.modules.drawing.status, 'failed');
  assert.equal(s.modules.drawing.errorMessage, '本次请求未能完成');
  assert.equal(s.modules.fingerprint.verdict, 'pass');
  assert.deepEqual(summarizeSnapshot(null), {});
});

test('listLocalModels exposes providers without leaking the API key', async () => {
  const providers = await listLocalModels(depsBase());
  assert.equal(providers.length, 1);
  assert.equal(providers[0].id, 'a6api-dsh');
  assert.equal(providers[0].configured, true);
  assert.equal(providers[0].baseURL, 'https://api.example.test/v1');
  assert.equal(providers[0].models[0].id, 'deepseek-v4.1-flash-1017');
  assert.equal(JSON.stringify(providers).includes(SECRET), false);
  assert.equal('apiKey' in providers[0], false);
});

test('resolveLocalModel returns the selected model and its credential', async () => {
  const hit = await resolveLocalModel(depsBase(), 'a6api-dsh', 'deepseek-v4.1-flash-1017');
  assert.equal(hit.providerName, 'a6api-dsh');
  assert.equal(hit.baseURL, 'https://api.example.test/v1');
  assert.equal(hit.apiKey, SECRET);
  await assert.rejects(() => resolveLocalModel(depsBase(), 'a6api-dsh', 'missing-model'), (e) => e.code === 'MODEL_NOT_FOUND');
});

test('resolveLocalModel refuses when the credential is missing', async () => {
  const deps = depsBase();
  deps.credentials.resolve = async () => undefined;
  await assert.rejects(() => resolveLocalModel(deps, 'a6api-dsh', 'deepseek-v4.1-flash-1017'), (e) => e.code === 'MISSING_CREDENTIAL');
  const providers = await listLocalModels(deps);
  assert.equal(providers[0].configured, false);
});

test('archive store saves, sanitizes, lists and reads records', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dmt-test-'));
  const store = createArchiveStore(dir);
  const snap = sampleSnapshot();
  snap.apiKey = SECRET;
  snap.accessToken = 'secret-job-token';
  snap.suite.modules.candy.data.headers = { authorization: 'Bearer ' + SECRET, 'x-safe': 'kept' };
  const saved = store.save({ jobId: 'suite_testjob1', model: { provider: 'a6api-dsh', providerName: 'a6api-dsh', modelId: 'deepseek-v4.1-flash-1017', modelName: 'deepseek-v4.1-flash-1017', baseURL: 'https://api.example.test/v1', apiKey: SECRET }, snapshot: snap });
  assert.equal(saved.ok, true);
  assert.equal(saved.id, 'suite_testjob1');
  assert.equal(saved.duplicate, false);
  const disk = fs.readFileSync(path.join(store.dir, 'suite_testjob1.json'), 'utf8');
  assert.equal(disk.includes(SECRET), false);
  assert.equal(disk.includes('secret-job-token'), false);
  assert.equal(disk.includes('"authorization"'), false);
  assert.equal(disk.includes('"x-safe": "kept"'), true);
  assert.equal(store.list().length, 1);
  assert.equal(store.list()[0].summary.verdict, 'pass');
  assert.equal('snapshot' in store.list()[0], false);
  const detail = store.read('suite_testjob1');
  assert.equal(detail.model.provider, 'a6api-dsh');
  assert.equal(detail.snapshot.suite.modules.candy.data.headers['x-safe'], 'kept');
  assert.equal(store.save({ jobId: 'suite_testjob1', snapshot: snap }).duplicate, true);
  assert.equal(store.read('../escape'), null);
  assert.equal(sanitizeValue({ password: 'x', nested: { api_key: 'y', ok: 1 } }).password, undefined);
  assert.equal(sanitizeValue({ password: 'x', nested: { api_key: 'y', ok: 1 } }).nested.ok, 1);
});

function fakeRes() {
  return { statusCode: 0, headers: {}, body: '', writeHead(status, headers) { this.statusCode = status; Object.assign(this.headers, headers || {}); }, end(chunk) { if (chunk) this.body += String(chunk); } };
}
function fakeReq({ method = 'GET', url = '/', headers = {}, body } = {}) {
  return {
    method, url,
    headers: Object.assign({ host: '127.0.0.1:62792', origin: 'http://127.0.0.1:62792' }, headers),
    async *[Symbol.asyncIterator]() { if (body !== undefined) yield Buffer.from(JSON.stringify(body)); }
  };
}
async function call(route, req) {
  const res = fakeRes();
  await route.handler(req, res);
  return { status: res.statusCode, headers: res.headers, json: JSON.parse(res.body) };
}

test('routes: guarded model/archive endpoints and unauthenticated health probe', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dmt-routes-'));
  const handlers = createRouteHandlers(Object.assign({}, depsBase(), { dataDir: dir, getConnection: () => ({ admit: () => ({ peer: { id: 'local' } }) }) }));
  const byPath = new Map(handlers.map((r) => [r.path, r]));
  assert.ok(byPath.has('/dsh-model-test/health'));
  assert.equal((await call(byPath.get('/dsh-model-test/health'), fakeReq())).status, 200);
  assert.equal((await call(byPath.get('/dsh-model-test/health'), fakeReq({ method: 'POST' }))).status, 405);

  const models = await call(byPath.get('/api/dsh-model-test/models'), fakeReq());
  assert.equal(models.status, 200);
  assert.equal(models.json.providers[0].id, 'a6api-dsh');
  assert.equal(JSON.stringify(models.json).includes(SECRET), false);

  const resolved = await call(byPath.get('/api/dsh-model-test/resolve'), fakeReq({ method: 'POST', body: { provider: 'a6api-dsh', model: 'deepseek-v4.1-flash-1017' } }));
  assert.equal(resolved.status, 200);
  assert.equal(resolved.json.apiKey, SECRET);
  const missing = await call(byPath.get('/api/dsh-model-test/resolve'), fakeReq({ method: 'POST', body: { provider: 'a6api-dsh', model: 'nope' } }));
  assert.equal(missing.status, 404);

  const record = { jobId: 'suite_route1', model: { provider: 'a6api-dsh', providerName: 'a6api-dsh', modelId: 'deepseek-v4.1-flash-1017', modelName: 'deepseek-v4.1-flash-1017', baseURL: 'https://api.example.test/v1' }, snapshot: sampleSnapshot() };
  const saved = await call(byPath.get('/api/dsh-model-test/archives'), fakeReq({ method: 'POST', body: { archive: record } }));
  assert.equal(saved.status, 200);
  assert.equal(saved.json.ok, true);
  assert.equal(saved.json.id, 'suite_route1');
  const list = await call(byPath.get('/api/dsh-model-test/archives'), fakeReq());
  assert.equal(list.status, 200);
  assert.equal(list.json.archives.length, 1);
  assert.equal(JSON.stringify(list.json).includes(SECRET), false);
  const detail = await call(byPath.get('/api/dsh-model-test/archives/detail'), fakeReq({ url: '/api/dsh-model-test/archives/detail?id=suite_route1' }));
  assert.equal(detail.status, 200);
  assert.equal(detail.json.archive.summary.verdict, 'pass');
  const badDetail = await call(byPath.get('/api/dsh-model-test/archives/detail'), fakeReq({ url: '/api/dsh-model-test/archives/detail?id=../x' }));
  assert.equal(badDetail.status, 400);

  const cross = await call(byPath.get('/api/dsh-model-test/models'), fakeReq({ headers: { 'sec-fetch-site': 'cross-site' } }));
  assert.equal(cross.status, 403);
});

test('routes fail closed without an authenticated connection', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dmt-routes-'));
  const handlers = createRouteHandlers(Object.assign({}, depsBase(), { dataDir: dir, getConnection: () => undefined }));
  const models = handlers.find((r) => r.path === '/api/dsh-model-test/models');
  const res = await call(models, fakeReq());
  assert.equal(res.status, 503);
  const health = handlers.find((r) => r.path === '/dsh-model-test/health');
  assert.equal((await call(health, fakeReq())).status, 200);
});

test('resolveDataDir honors the test override', () => {
  const old = process.env.DSH_MODEL_TEST_DATA_DIR;
  process.env.DSH_MODEL_TEST_DATA_DIR = 'C:/tmp/dmt-data';
  assert.equal(resolveDataDir(), 'C:/tmp/dmt-data');
  if (old === undefined) delete process.env.DSH_MODEL_TEST_DATA_DIR; else process.env.DSH_MODEL_TEST_DATA_DIR = old;
});


test('styled snapshots are sanitized, stored, listed, and can upgrade an existing archive', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dmt-styled-'));
  const store = createArchiveStore(dir);
  const snap = sampleSnapshot();
  const base = { jobId: 'suite_styled1', model: { provider: 'a6api-dsh', providerName: 'a6api-dsh', modelId: 'deepseek-v4.1-flash-1017', modelName: 'deepseek-v4.1-flash-1017', baseURL: 'https://api.example.test/v1' }, snapshot: snap };
  const first = store.save(base);
  assert.equal(first.hasStyled, false);
  const styled = {
    schemaVersion: 1, capturedAt: '2026-12-29T14:00:00.000Z', title: 'AIAPIPK 检测报告', url: 'https://www.aiapipk.com/detect/',
    html: '<div class="space-y-4 rounded-2xl bg-amber-50"><script>alert(1)</script><span>有疑点</span></div>',
    css: '.rounded-2xl{border-radius:1rem}.bg-amber-50{background:#fffbeb}</style><script>x</script>',
    text: '有疑点'
  };
  const upgraded = store.save(Object.assign({}, base, { styled }));
  assert.equal(upgraded.duplicate, true);
  assert.equal(upgraded.updatedStyled, true);
  assert.equal(upgraded.hasStyled, true);
  const rec = store.read('suite_styled1');
  assert.ok(rec.styled);
  assert.equal(rec.styled.html.includes('<script'), false);
  assert.equal(rec.styled.html.includes('有疑点'), true);
  assert.equal(rec.styled.css.includes('</style>'), false);
  assert.equal(store.list()[0].hasStyled, true);
  assert.equal('styled' in store.list()[0], false);
  const second = store.save({ jobId: 'suite_styled2', snapshot: snap, styled });
  assert.equal(second.hasStyled, true);
  assert.ok(store.read('suite_styled2').styled.css.includes('border-radius'));
  assert.throws(() => store.save({ jobId: 'suite_big', snapshot: snap, styled: { html: '<div>' + 'x'.repeat(2000001) + '</div>', css: '.x{}' } }), /invalid|too large/i);
  assert.equal(normalizeStyled({ html: '<script>x</script>', css: '.x{}' }), null);
  assert.equal(normalizeStyled({ html: '<div>x</div>', css: '' }), null);
});

test('site history store mirrors the site localStorage entry with validation and no archive exposure', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dmt-site-history-'));
  const store = createSiteHistoryStore(dir);
  assert.equal(store.read(), null);
  assert.throws(() => store.save('not json'), (e) => e.code === 'INVALID_SITE_HISTORY');
  assert.throws(() => store.save('{}'), (e) => e.code === 'INVALID_SITE_HISTORY');
  const value = JSON.stringify([{ jobId: 'suite_h1', accessToken: 'site-job-token', modelName: 'deepseek-v4.1-flash-1017', verdict: 'pass' }]);
  const saved = store.save(value);
  assert.equal(saved.ok, true);
  assert.equal(saved.bytes > 0, true);
  assert.equal(JSON.stringify(saved).includes('site-job-token'), false);
  assert.equal(store.read(), value);
  assert.equal(store.save('[]').ok, true);
  assert.equal(store.read(), '[]');
  const raw = fs.readFileSync(path.join(dir, 'site-history.json'), 'utf8');
  assert.equal(JSON.parse(raw).key, 'aiapipk_model_detect_history_v1');
  assert.equal(JSON.parse(raw).value, '[]');
  const archives = createArchiveStore(dir);
  archives.save({ jobId: 'suite_h1', snapshot: sampleSnapshot() });
  assert.equal(JSON.stringify(archives.list()).includes('site-job-token'), false);
});

test('routes: site-history backup save/read is guarded and validates input', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dmt-history-routes-'));
  const handlers = createRouteHandlers(Object.assign({}, depsBase(), { dataDir: dir, getConnection: () => ({ admit: () => ({ peer: { id: 'local' } }) }) }));
  const route = handlers.find((r) => r.path === '/api/dsh-model-test/site-history');
  assert.ok(route);
  const empty = await call(route, fakeReq());
  assert.equal(empty.status, 200);
  assert.equal(empty.json.value, null);
  const value = JSON.stringify([{ jobId: 'suite_h2', accessToken: 'secret-job-token', modelName: 'deepseek-v4.1-flash-1017' }]);
  const saved = await call(route, fakeReq({ method: 'POST', body: { value } }));
  assert.equal(saved.status, 200);
  assert.equal(saved.json.ok, true);
  assert.equal(JSON.stringify(saved.json).includes('secret-job-token'), false);
  const got = await call(route, fakeReq());
  assert.equal(got.status, 200);
  assert.equal(got.json.value, value);
  const bad = await call(route, fakeReq({ method: 'POST', body: { value: '{}' } }));
  assert.equal(bad.status, 400);
  assert.equal(bad.json.code, 'INVALID_SITE_HISTORY');
  const cross = await call(route, fakeReq({ headers: { 'sec-fetch-site': 'cross-site' } }));
  assert.equal(cross.status, 403);
  assert.equal((await call(route, fakeReq({ method: 'DELETE' }))).status, 405);
  const closed = createRouteHandlers(Object.assign({}, depsBase(), { dataDir: dir, getConnection: () => undefined }));
  assert.equal((await call(closed.find((r) => r.path === '/api/dsh-model-test/site-history'), fakeReq())).status, 503);
});

test('routes: site-entry and migration endpoints are guarded and expose only the entry URL', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dmt-entry-routes-'));
  let migrated = 0;
  const fakeSiteEntry = {
    async getEntry() { return { url: 'http://127.0.0.1:57321/detect/?__dmt=abc', mode: 'cached' }; },
    async markMigrated() { migrated += 1; return { url: 'http://127.0.0.1:57321/detect/?__dmt=abc', mode: 'cached' }; },
    dispose() {}
  };
  const allowed = () => ({ admit: () => ({ peer: { id: 'local' } }) });
  const handlers = createRouteHandlers(Object.assign({}, depsBase(), { dataDir: dir, siteEntry: fakeSiteEntry, getConnection: allowed }));
  const entryRoute = handlers.find((r) => r.path === '/api/dsh-model-test/site-entry');
  const migratedRoute = handlers.find((r) => r.path === '/api/dsh-model-test/site-entry/migrated');
  const entry = await call(entryRoute, fakeReq());
  assert.equal(entry.status, 200);
  assert.equal(entry.json.mode, 'cached');
  assert.equal(entry.json.url.includes('__dmt='), true);
  assert.equal((await call(entryRoute, fakeReq({ method: 'POST' }))).status, 405);
  assert.equal((await call(migratedRoute, fakeReq())).status, 405);
  const done = await call(migratedRoute, fakeReq({ method: 'POST' }));
  assert.equal(done.status, 200);
  assert.equal(done.json.mode, 'cached');
  assert.equal(migrated, 1);
  assert.equal((await call(entryRoute, fakeReq({ headers: { 'sec-fetch-site': 'cross-site' } }))).status, 403);
  const closed = createRouteHandlers(Object.assign({}, depsBase(), { dataDir: dir, siteEntry: fakeSiteEntry, getConnection: () => undefined }));
  assert.equal((await call(closed.find((r) => r.path === '/api/dsh-model-test/site-entry'), fakeReq())).status, 503);
});

test('site cache server: session guard, cached document/assets, live API proxy and migration entry', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dmt-site-cache-'));
  let detectHits = 0;
  let assetHits = 0;
  const upstream = http.createServer((req, res) => {
    const u = new URL(req.url || '/', 'http://127.0.0.1');
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      if (req.method === 'GET' && u.pathname === '/detect/') {
        detectHits += 1;
        const body = '<!doctype html><html><head><title>Fake Detect</title></head><body><div id="root">fake</div></body></html>';
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'last-modified': 'Wed, 29 Dec 2026 10:00:00 GMT' });
        res.end(body);
        return;
      }
      if (req.method === 'GET' && u.pathname === '/assets/app.js') {
        assetHits += 1;
        res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8' });
        res.end('console.log("fake-asset");');
        return;
      }
      if (u.pathname === '/api/detect/meta') {
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=300' });
        res.end(JSON.stringify({ method: req.method, cookie: req.headers.cookie || '', origin: req.headers.origin || '', host: req.headers.host || '' }));
        return;
      }
      if (u.pathname === '/api/detect/echo') {
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ method: req.method, body: Buffer.concat(chunks).toString('utf8'), tokenHeader: req.headers['x-detect-token'] || null, origin: req.headers.origin || '', cookie: req.headers.cookie || '' }));
        return;
      }
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('upstream not found');
    });
  });
  await new Promise((resolve) => upstream.listen(0, '127.0.0.1', resolve));
  const upPort = upstream.address().port;
  const upstreamOrigin = 'http://127.0.0.1:' + upPort;
  const entry = createSiteEntry(tmp, { upstreamOrigin, port: 0 });
  try {
    const legacy = await entry.getEntry();
    assert.equal(legacy.mode, 'legacy');
    assert.equal(legacy.url, upstreamOrigin + '/detect/');
    const migrated = await entry.markMigrated();
    assert.equal(migrated.mode, 'cached');
    const entryUrl = new URL(migrated.url);
    assert.equal(entryUrl.pathname, '/detect/');
    const token = entryUrl.searchParams.get('__dmt');
    assert.match(token, /^[a-f0-9]{32}$/);

    const first = await fetch(migrated.url, { redirect: 'manual' });
    assert.equal(first.status, 200);
    const html = await first.text();
    assert.match(html, /Fake Detect/);
    assert.match(html, /__dmt/);
    const setCookie = first.headers.getSetCookie ? first.headers.getSetCookie()[0] : first.headers.get('set-cookie');
    assert.match(String(setCookie), /^dmt_site_session=[a-f0-9]{32}; Path=\/; HttpOnly; SameSite=Lax/);
    const cookie = String(setCookie).split(';')[0];
    const hitsAfterFirst = detectHits;
    assert.ok(hitsAfterFirst >= 1);
    const second = await fetch(migrated.url, { headers: { cookie }, redirect: 'manual' });
    assert.equal(second.status, 200);
    assert.match(await second.text(), /Fake Detect/);
    assert.equal(detectHits, hitsAfterFirst);

    const noCookie = await fetch(entryUrl.origin + '/api/detect/meta');
    assert.equal(noCookie.status, 403);
    const meta = await fetch(entryUrl.origin + '/api/detect/meta', { headers: { cookie, origin: entryUrl.origin, referer: entryUrl.origin + '/detect/' } });
    assert.equal(meta.status, 200);
    const metaJson = await meta.json();
    assert.equal(metaJson.host, '127.0.0.1:' + upPort);
    assert.equal(metaJson.origin, upstreamOrigin);
    assert.equal(metaJson.cookie, '');

    const assetNoCookie = await fetch(entryUrl.origin + '/assets/app.js');
    assert.equal(assetNoCookie.status, 403);
    const asset = await fetch(entryUrl.origin + '/assets/app.js', { headers: { cookie } });
    assert.equal(asset.status, 200);
    assert.equal(asset.headers.get('x-dmt-cache'), 'miss');
    assert.equal(await asset.text(), 'console.log("fake-asset");');
    assert.equal(assetHits, 1);
    const assetAgain = await fetch(entryUrl.origin + '/assets/app.js', { headers: { cookie } });
    assert.equal(assetAgain.status, 200);
    assert.equal(assetAgain.headers.get('x-dmt-cache'), 'hit');
    assert.equal(await assetAgain.text(), 'console.log("fake-asset");');
    assert.equal(assetHits, 1);

    const echo = await fetch(entryUrl.origin + '/api/detect/echo', {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json', 'x-detect-token': 'job-token', origin: entryUrl.origin },
      body: JSON.stringify({ hello: 'world' })
    });
    assert.equal(echo.status, 200);
    const echoJson = await echo.json();
    assert.equal(echoJson.method, 'POST');
    assert.equal(JSON.parse(echoJson.body).hello, 'world');
    assert.equal(echoJson.tokenHeader, 'job-token');
    assert.equal(echoJson.origin, upstreamOrigin);
    assert.equal(echoJson.cookie, '');

    const wrong = await fetch(entryUrl.origin + '/detect/?__dmt=wrong', { redirect: 'manual' });
    assert.equal(wrong.status, 302);
    assert.equal(wrong.headers.get('location'), upstreamOrigin + '/detect/');
    assert.ok(fs.existsSync(path.join(tmp, 'site-cache', 'detect.html')));
    assert.ok(fs.existsSync(path.join(tmp, 'site-cache', 'assets')));
  } finally {
    entry.dispose();
    await new Promise((resolve) => upstream.close(resolve));
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
