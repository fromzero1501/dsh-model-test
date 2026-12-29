import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';

export const name = 'dsh-model-test';
export const version = '0.3.0';

const ROUTE_PREFIX = '/api/dsh-model-test';
const HEALTH_PATH = '/dsh-model-test/health';
const MAX_JSON_BODY = 2 * 1024 * 1024;
const MAX_ARCHIVE_BODY = 6 * 1024 * 1024;
const MAX_STYLED_HTML = 2 * 1000 * 1000;
const MAX_STYLED_CSS = 3 * 1000 * 1000;
const SITE_HISTORY_KEY = 'aiapipk_model_detect_history_v1';
const MAX_SITE_HISTORY_BYTES = 1024 * 1024;
const SENSITIVE_KEY = /^(?:api[_-]?key|authorization|access[_-]?token|refresh[_-]?token|password|secret|x-detect-token|x-api-key|accessToken)$/i;
const SAFE_ID = /^[A-Za-z0-9_-]{1,120}$/;

function writeJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' });
  res.end(payload);
}

async function readJsonBody(req, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buf.length;
    if (size > limit) { const err = new Error('body too large'); err.code = 'BODY_TOO_LARGE'; throw err; }
    chunks.push(buf);
  }
  const text = Buffer.concat(chunks).toString('utf8').trim();
  if (!text) return {};
  try { return JSON.parse(text); } catch { const err = new Error('malformed JSON'); err.code = 'MALFORMED_JSON'; throw err; }
}

function getHeader(req, key) {
  const headers = req && req.headers ? req.headers : {};
  const value = headers[key.toLowerCase()];
  return Array.isArray(value) ? value[0] : value;
}

function isLoopbackHostname(hostname) {
  const h = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
  return h === '127.0.0.1' || h === 'localhost' || h === '::1';
}

function sameOriginAllowed(req) {
  const host = getHeader(req, 'host');
  if (typeof host !== 'string' || !host) return false;
  let hostUrl;
  try { hostUrl = new URL('http://' + host); } catch { return false; }
  if (!isLoopbackHostname(hostUrl.hostname)) return false;
  if (getHeader(req, 'sec-fetch-site') === 'cross-site') return false;
  const origin = getHeader(req, 'origin');
  if (origin !== undefined) {
    try { if (new URL(origin).host !== hostUrl.host) return false; } catch { return false; }
  }
  return true;
}

function admissionRejection(req, connection) {
  if (connection === undefined || connection === null) return 503;
  const admit = connection.admit;
  if (typeof admit === 'function') {
    try {
      const admission = admit.call(connection, req);
      if (admission && typeof admission === 'object' && 'rejection' in admission) return admission.rejection;
      if (admission && typeof admission === 'object' && 'peer' in admission) return undefined;
      return 503;
    } catch { return 503; }
  }
  const reject = connection.requestRejection;
  if (typeof reject !== 'function') return 503;
  try { return reject.call(connection, req) ?? undefined; } catch { return 503; }
}

export function dshHomeDir() {
  return process.env.DSH_HOME || path.join(os.homedir(), '.dsh');
}

export function resolveDataDir() {
  return process.env.DSH_MODEL_TEST_DATA_DIR || path.join(dshHomeDir(), 'model-test');
}

export function sanitizeValue(value, depth = 0) {
  if (depth > 30) return null;
  if (Array.isArray(value)) return value.map((item) => sanitizeValue(item, depth + 1));
  if (value && typeof value === 'object') {
    const out = {};
    for (const key of Object.keys(value)) {
      if (SENSITIVE_KEY.test(key)) continue;
      out[key] = sanitizeValue(value[key], depth + 1);
    }
    return out;
  }
  return value;
}

function asString(value, max) {
  return typeof value === 'string' ? value.slice(0, max) : '';
}

function stripUrlUserinfo(value) {
  if (typeof value !== 'string' || !value) return '';
  try { const url = new URL(value); if (url.username || url.password) { url.username = ''; url.password = ''; } return url.href.replace(/\/$/, ''); } catch { return value.slice(0, 500); }
}

function numOrNull(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function summarizeSnapshot(snapshot) {
  if (!snapshot || typeof snapshot !== 'object') return {};
  const suite = snapshot.suite && typeof snapshot.suite === 'object' ? snapshot.suite : null;
  const iq = snapshot.iq && typeof snapshot.iq === 'object' ? snapshot.iq : null;
  const fp = snapshot.fingerprint && typeof snapshot.fingerprint === 'object' ? snapshot.fingerprint : null;
  const verdict = suite && suite.verdict !== undefined ? suite.verdict : (iq && iq.summary && iq.summary.verdict) || (fp && fp.verdict) || null;
  const verdictLabel = suite && suite.verdictLabel ? suite.verdictLabel : (iq && iq.summary && iq.summary.verdictLabel) || (fp && fp.verdictLabel) || null;
  const verdictSummary = suite && suite.verdictSummary ? suite.verdictSummary : (iq && iq.summary && iq.summary.verdictSummary) || (fp && fp.verdictSummary) || null;
  const metrics = {};
  if (suite && suite.metrics && typeof suite.metrics === 'object') {
    for (const key of ['avgTtftMs', 'avgTps', 'maxOutputTokenRatio', 'injectionTier', 'injectionSummary', 'totalDurationMs']) {
      if (suite.metrics[key] !== undefined) metrics[key] = suite.metrics[key];
    }
  }
  const modules = {};
  if (suite && suite.modules && typeof suite.modules === 'object') {
    for (const key of Object.keys(suite.modules)) {
      const mod = suite.modules[key];
      if (!mod || typeof mod !== 'object') { modules[key] = { status: null, errorMessage: null, verdict: null }; continue; }
      modules[key] = { status: mod.status || null, errorMessage: mod.errorMessage || null, verdict: mod.data && mod.data.verdict ? mod.data.verdict : null };
    }
  }
  return {
    verdict: verdict || null,
    verdictLabel: verdictLabel || null,
    verdictSummary: verdictSummary || null,
    checksCompleted: suite ? numOrNull(suite.checksCompleted) : null,
    checksTotal: suite ? numOrNull(suite.checksTotal) : null,
    metrics,
    modules
  };
}

function normalizeModel(model, snapshot) {
  const src = model && typeof model === 'object' ? model : {};
  const modelId = asString(src.modelId || (snapshot && snapshot.modelName) || '', 200);
  return {
    provider: asString(src.provider, 120),
    providerName: asString(src.providerName, 160),
    modelId,
    modelName: asString(src.modelName || modelId, 200),
    baseURL: stripUrlUserinfo(asString(src.baseURL, 800)),
    endpointHost: asString((snapshot && snapshot.endpointHost) || src.endpointHost, 200)
  };
}

export function normalizeStyled(styled) {
  if (!styled || typeof styled !== 'object') return null;
  const rawHtml = typeof styled.html === 'string' ? styled.html : '';
  const rawCss = typeof styled.css === 'string' ? styled.css : '';
  if (!rawHtml.trim() || !rawCss.trim()) return null;
  if (rawHtml.length > MAX_STYLED_HTML || rawCss.length > MAX_STYLED_CSS) return null;
  const html = rawHtml.replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, '').replace(/<iframe\b[^>]*>[\s\S]*?<\/iframe\s*>/gi, '');
  if (!html.trim()) return null;
  const css = rawCss.replace(/<\/style/gi, '<\\/style');
  return {
    schemaVersion: 1,
    capturedAt: asString(styled.capturedAt, 60) || new Date().toISOString(),
    title: asString(styled.title, 200),
    url: asString(styled.url, 800),
    html,
    css,
    text: asString(styled.text, 20000),
    htmlLength: html.length,
    cssLength: css.length
  };
}

export function createArchiveStore(baseDir = resolveDataDir()) {
  const dir = path.join(baseDir, 'archives');
  function ensureDir() { fs.mkdirSync(dir, { recursive: true }); }
  function toListItem(rec) {
    return {
      id: rec.id,
      savedAt: rec.savedAt,
      jobId: rec.jobId || '',
      site: rec.site || '',
      pageUrl: rec.pageUrl || '',
      model: rec.model || {},
      mode: rec.mode || '',
      status: rec.status || '',
      startedAt: rec.startedAt || null,
      finishedAt: rec.finishedAt || null,
      summary: rec.summary || {},
      hasStyled: Boolean(rec.styled && rec.styled.html),
      size: JSON.stringify(rec).length
    };
  }
  function list() {
    if (!fs.existsSync(dir)) return [];
    const items = [];
    for (const file of fs.readdirSync(dir)) {
      if (!file.endsWith('.json')) continue;
      try {
        const rec = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
        if (rec && typeof rec === 'object' && typeof rec.id === 'string') items.push(toListItem(rec));
      } catch { /* skip unreadable archive */ }
    }
    items.sort((a, b) => String(b.savedAt || '').localeCompare(String(a.savedAt || '')));
    return items;
  }
  function read(id) {
    if (typeof id !== 'string' || !SAFE_ID.test(id)) return null;
    const file = path.join(dir, id + '.json');
    if (!fs.existsSync(file)) return null;
    try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
  }
  function save(record) {
    if (!record || typeof record !== 'object') { const err = new Error('archive record is required'); err.code = 'INVALID_ARCHIVE'; throw err; }
    if (!record.snapshot || typeof record.snapshot !== 'object') { const err = new Error('snapshot is required'); err.code = 'INVALID_SNAPSHOT'; throw err; }
    const rawJobId = asString(record.jobId || record.snapshot.jobId || '', 160);
    const id = SAFE_ID.test(rawJobId) ? rawJobId : crypto.randomUUID();
    ensureDir();
    const file = path.join(dir, id + '.json');
    const snapshot = sanitizeValue(record.snapshot);
    const styled = normalizeStyled(record.styled);
    if (record.styled && !styled) { const err = new Error('styled report is invalid or too large'); err.code = 'INVALID_STYLED'; throw err; }
    if (fs.existsSync(file)) {
      const existing = read(id);
      let updatedStyled = false;
      if (existing && styled && !existing.styled) {
        existing.styled = styled;
        const tmpExisting = file + '.' + crypto.randomUUID() + '.tmp';
        fs.writeFileSync(tmpExisting, JSON.stringify(existing, null, 2), 'utf8');
        fs.renameSync(tmpExisting, file);
        updatedStyled = true;
      }
      return { ok: true, id, duplicate: true, savedAt: existing && existing.savedAt, updatedStyled, hasStyled: Boolean((existing && existing.styled && existing.styled.html) || styled) };
    }
    const out = {
      schemaVersion: 1,
      id,
      jobId: rawJobId,
      savedAt: new Date().toISOString(),
      site: 'https://www.aiapipk.com',
      pageUrl: 'https://www.aiapipk.com/detect/',
      model: normalizeModel(record.model, snapshot),
      mode: asString(snapshot.mode || record.mode || '', 40),
      status: asString(snapshot.status || record.status || '', 40),
      startedAt: asString(snapshot.startedAt || record.startedAt || '', 60) || null,
      finishedAt: asString(snapshot.finishedAt || record.finishedAt || '', 60) || null,
      summary: summarizeSnapshot(snapshot),
      snapshot,
      ...(styled ? { styled } : {})
    };
    const tmp = file + '.' + crypto.randomUUID() + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(out, null, 2), 'utf8');
    fs.renameSync(tmp, file);
    return { ok: true, id, duplicate: false, savedAt: out.savedAt, summary: out.summary, model: out.model, hasStyled: Boolean(styled) };
  }
  return { dir, list, read, save };
}

/* Local mirror of the detection site's own browser history entry. The site keeps
   its "本浏览器最近检测记录" list in localStorage under SITE_HISTORY_KEY and needs
   the job access tokens in those entries to reopen a record. This mirror lives in
   the plugin's private data directory only (never in an archive or the repo), so
   the site's own records survive our guest being released and DSH restarts just
   as they would in a normal browser profile. */
export function createSiteHistoryStore(baseDir = resolveDataDir()) {
  const dir = baseDir;
  const file = path.join(dir, 'site-history.json');
  function ensureDir() { fs.mkdirSync(dir, { recursive: true }); }
  function read() {
    try {
      if (!fs.existsSync(file)) return null;
      const rec = JSON.parse(fs.readFileSync(file, 'utf8'));
      return rec && rec.key === SITE_HISTORY_KEY && typeof rec.value === 'string' ? rec.value : null;
    } catch { return null; }
  }
  function save(value) {
    if (typeof value !== 'string' || value.length === 0) { const err = new Error('site history value is required'); err.code = 'INVALID_SITE_HISTORY'; throw err; }
    if (Buffer.byteLength(value, 'utf8') > MAX_SITE_HISTORY_BYTES) { const err = new Error('site history is too large'); err.code = 'INVALID_SITE_HISTORY'; throw err; }
    let parsed;
    try { parsed = JSON.parse(value); } catch { const err = new Error('site history must be valid JSON'); err.code = 'INVALID_SITE_HISTORY'; throw err; }
    if (!Array.isArray(parsed)) { const err = new Error('site history must be an array'); err.code = 'INVALID_SITE_HISTORY'; throw err; }
    ensureDir();
    const out = { schemaVersion: 1, key: SITE_HISTORY_KEY, updatedAt: new Date().toISOString(), bytes: Buffer.byteLength(value, 'utf8'), value };
    const tmp = file + '.' + crypto.randomUUID() + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(out), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, file);
    return { ok: true, updatedAt: out.updatedAt, bytes: out.bytes };
  }
  return { dir, file, read, save };
}

function getByPath(obj, segments) {
  let cur = obj;
  for (const seg of segments || []) {
    if (cur === null || cur === undefined || typeof cur !== 'object') return undefined;
    cur = cur[seg];
  }
  return cur;
}

async function resolveProviderKey(credentials, profile) {
  if (!profile || typeof profile !== 'object') return '';
  const ref = typeof profile.apiKeyEnv === 'string' ? profile.apiKeyEnv : '';
  if (ref) {
    let value = '';
    try {
      const hit = credentials && typeof credentials.resolve === 'function' ? await credentials.resolve(ref) : undefined;
      value = typeof hit === 'string' ? hit : (hit && typeof hit.value === 'string' ? hit.value : '');
    } catch { value = ''; }
    if (!value && process.env[ref]) value = process.env[ref];
    if (value) return String(value);
  }
  const inline = profile.apiKey;
  if (typeof inline === 'string' && inline.length > 0 && inline.indexOf('*') < 0 && inline.indexOf('•') < 0) return inline;
  return '';
}

async function collectProviderProfiles({ llm, settings }) {
  if (!llm || typeof llm.listConfigurableProviders !== 'function') throw new Error('LLM service is unavailable');
  const configurable = llm.listConfigurableProviders() || [];
  const described = settings && typeof settings.describe === 'function' ? await settings.describe() : [];
  const byNs = new Map();
  for (const desc of Array.isArray(described) ? described : []) if (desc && typeof desc.ns === 'string') byNs.set(desc.ns, desc);
  const out = [];
  for (const cfg of configurable) {
    if (!cfg || typeof cfg.provider !== 'string') continue;
    const desc = byNs.get(cfg.settingsNs);
    const raw = desc ? desc.value : undefined;
    const profile = getByPath(raw, cfg.settingsPath || []);
    if (!profile || typeof profile !== 'object') continue;
    out.push({ cfg, profile });
  }
  return out;
}

export async function listLocalModels({ llm, settings, credentials }) {
  const entries = await collectProviderProfiles({ llm, settings });
  const providers = [];
  for (const { cfg, profile } of entries) {
    const baseURL = asString(profile.baseURL || cfg.defaultBaseURL || '', 800);
    const key = await resolveProviderKey(credentials, profile);
    let models = [];
    try { models = await llm.listModels(cfg.provider); } catch { models = []; }
    if ((!Array.isArray(models) || models.length === 0) && Array.isArray(profile.models)) models = profile.models;
    const seen = new Set();
    const norm = [];
    for (const m of Array.isArray(models) ? models : []) {
      const id = typeof m === 'string' ? m : (m && typeof m.id === 'string' ? m.id : '');
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const display = m && typeof m === 'object' && typeof m.name === 'string' && m.name ? m.name : id;
      norm.push({ id, name: display });
    }
    if (norm.length === 0) continue;
    providers.push({
      id: cfg.provider,
      name: asString(profile.displayName || cfg.displayName || cfg.provider, 160),
      baseURL,
      configured: Boolean(baseURL && key),
      models: norm
    });
  }
  providers.sort((a, b) => (Number(b.configured) - Number(a.configured)) || a.name.localeCompare(b.name));
  return providers;
}

export async function resolveLocalModel({ llm, settings, credentials }, providerId, modelId) {
  if (typeof providerId !== 'string' || !providerId || typeof modelId !== 'string' || !modelId) {
    const err = new Error('provider and model are required'); err.code = 'INVALID_SELECTION'; throw err;
  }
  const entries = await collectProviderProfiles({ llm, settings });
  let chosen;
  for (const entry of entries) {
    const models = await (async () => {
      try { const hit = await llm.listModels(entry.cfg.provider); if (Array.isArray(hit) && hit.length) return hit; } catch { /* fall back to configured list */ }
      return Array.isArray(entry.profile.models) ? entry.profile.models : [];
    })();
    const model = models.find((m) => (typeof m === 'string' ? m : m && m.id) === modelId);
    if (entry.cfg.provider === providerId && model) { chosen = { entry, model }; break; }
  }
  if (!chosen) { const err = new Error('model is not configured in local DSH'); err.code = 'MODEL_NOT_FOUND'; throw err; }
  const { cfg, profile } = chosen.entry;
  const baseURL = asString(profile.baseURL || cfg.defaultBaseURL || '', 800);
  if (!baseURL) { const err = new Error('provider has no usable API base URL'); err.code = 'MISSING_BASE_URL'; throw err; }
  const apiKey = await resolveProviderKey(credentials, profile);
  if (!apiKey) { const err = new Error('provider credential is not configured in local DSH'); err.code = 'MISSING_CREDENTIAL'; throw err; }
  const modelName = typeof chosen.model === 'object' && chosen.model && typeof chosen.model.name === 'string' && chosen.model.name ? chosen.model.name : modelId;
  return { provider: cfg.provider, providerName: asString(profile.displayName || cfg.displayName || cfg.provider, 160), modelId, modelName: asString(modelName, 200), baseURL, apiKey };
}

export function createRouteHandlers(deps) {
  const store = deps.store || createArchiveStore(deps.dataDir || resolveDataDir());
  const siteHistory = deps.siteHistoryStore || createSiteHistoryStore(deps.dataDir || resolveDataDir());
  const getConnection = deps.getConnection || (() => undefined);
  const guard = async (req, res) => {
    const rejection = admissionRejection(req, getConnection());
    if (rejection !== undefined) {
      const status = typeof rejection === 'number' ? rejection : 403;
      writeJson(res, status, { error: status === 401 || status === 403 ? 'host authentication required' : 'route admission unavailable' });
      return false;
    }
    if (!sameOriginAllowed(req)) { writeJson(res, 403, { error: 'same-origin loopback request required' }); return false; }
    return true;
  };
  const routes = [];
  routes.push({ kind: 'exact', path: HEALTH_PATH, handler(req, res) {
    if (req.method !== 'GET') { writeJson(res, 405, { ok: false, error: 'method not allowed' }); return; }
    writeJson(res, 200, { ok: true, name, version });
  } });
  routes.push({ kind: 'exact', path: ROUTE_PREFIX + '/models', handler: async (req, res) => {
    if (!(await guard(req, res))) return;
    if (req.method !== 'GET') { writeJson(res, 405, { ok: false, error: 'method not allowed' }); return; }
    try { const providers = await listLocalModels(deps); writeJson(res, 200, { ok: true, providers }); }
    catch (error) { writeJson(res, 500, { ok: false, error: '无法读取本机模型配置', code: error && error.code || 'MODELS_FAILED' }); }
  } });
  routes.push({ kind: 'exact', path: ROUTE_PREFIX + '/resolve', handler: async (req, res) => {
    if (!(await guard(req, res))) return;
    if (req.method !== 'POST') { writeJson(res, 405, { ok: false, error: 'method not allowed' }); return; }
    let body; try { body = await readJsonBody(req, MAX_JSON_BODY); } catch (error) { writeJson(res, 400, { ok: false, error: '请求格式无效', code: error && error.code || 'BAD_BODY' }); return; }
    try {
      const hit = await resolveLocalModel(deps, body && body.provider, body && body.model);
      writeJson(res, 200, { ok: true, provider: hit.provider, providerName: hit.providerName, modelId: hit.modelId, modelName: hit.modelName, baseURL: hit.baseURL, apiKey: hit.apiKey });
    } catch (error) {
      const code = error && error.code || 'RESOLVE_FAILED';
      const status = code === 'MODEL_NOT_FOUND' || code === 'INVALID_SELECTION' ? 404 : code === 'MISSING_CREDENTIAL' || code === 'MISSING_BASE_URL' ? 409 : 500;
      writeJson(res, status, { ok: false, error: code === 'MISSING_CREDENTIAL' ? '该供应商在 DSH 中未配置可用密钥' : code === 'MODEL_NOT_FOUND' ? '本机 DSH 中找不到该模型' : '无法解析该模型的本机配置', code });
    }
  } });
  routes.push({ kind: 'exact', path: ROUTE_PREFIX + '/archives', handler: async (req, res) => {
    if (!(await guard(req, res))) return;
    if (req.method === 'GET') {
      try { writeJson(res, 200, { ok: true, archives: store.list(), dataDir: store.dir }); }
      catch { writeJson(res, 500, { ok: false, error: '读取存档失败' }); }
      return;
    }
    if (req.method !== 'POST') { writeJson(res, 405, { ok: false, error: 'method not allowed' }); return; }
    let body; try { body = await readJsonBody(req, MAX_ARCHIVE_BODY); } catch (error) { writeJson(res, 400, { ok: false, error: '请求格式无效', code: error && error.code || 'BAD_BODY' }); return; }
    try { const result = store.save(body && body.archive ? body.archive : body); writeJson(res, 200, result); }
    catch (error) { writeJson(res, 400, { ok: false, error: '存档写入失败', code: error && error.code || 'ARCHIVE_FAILED' }); }
  } });
  routes.push({ kind: 'exact', path: ROUTE_PREFIX + '/site-history', handler: async (req, res) => {
    if (!(await guard(req, res))) return;
    if (req.method === 'GET') {
      try { writeJson(res, 200, { ok: true, value: siteHistory.read() }); }
      catch { writeJson(res, 500, { ok: false, error: '读取站点记录失败' }); }
      return;
    }
    if (req.method !== 'POST') { writeJson(res, 405, { ok: false, error: 'method not allowed' }); return; }
    let body; try { body = await readJsonBody(req, MAX_SITE_HISTORY_BYTES + 4096); } catch (error) { writeJson(res, 400, { ok: false, error: '请求格式无效', code: error && error.code || 'BAD_BODY' }); return; }
    try { writeJson(res, 200, siteHistory.save(body && body.value)); }
    catch (error) { writeJson(res, 400, { ok: false, error: '站点记录写入失败', code: error && error.code || 'SITE_HISTORY_FAILED' }); }
  } });
  routes.push({ kind: 'exact', path: ROUTE_PREFIX + '/archives/detail', handler: async (req, res) => {
    if (!(await guard(req, res))) return;
    if (req.method !== 'GET') { writeJson(res, 405, { ok: false, error: 'method not allowed' }); return; }
    let id = '';
    try { id = new URL(req.url || '/', 'http://localhost').searchParams.get('id') || ''; } catch { id = ''; }
    if (!SAFE_ID.test(id)) { writeJson(res, 400, { ok: false, error: 'invalid id' }); return; }
    const record = store.read(id);
    if (!record) { writeJson(res, 404, { ok: false, error: 'archive not found' }); return; }
    writeJson(res, 200, { ok: true, archive: record });
  } });
  return routes;
}

export function apply(ctx) {
  if (!ctx || typeof ctx.inject !== 'function') return;
  ctx.inject(['webServer', 'settings', 'llm', 'credentials'], (sctx) => {
    let connectionContext = sctx;
    const bindAuth = (actx) => {
      connectionContext = actx;
      if (actx && typeof actx.effect === 'function') actx.effect(() => () => { if (connectionContext === actx) connectionContext = sctx; }, 'dsh-model-test: auth context');
    };
    if (typeof sctx.inject === 'function') {
      try { sctx.inject(['connection:authentication'], bindAuth); } catch { /* older hosts use the dotted key */ }
      try { sctx.inject(['connection.authentication'], (actx) => { if (connectionContext === sctx) bindAuth(actx); }); } catch { /* optional */ }
    }
    const getConnection = () => { try { return connectionContext.get('connection'); } catch { return undefined; } };
    let credentials; try { credentials = sctx.get('credentials'); } catch { credentials = undefined; }
    const llm = sctx.get('llm');
    const settings = sctx.get('settings');
    const webServer = sctx.get('webServer');
    const routes = createRouteHandlers({ llm, settings, credentials, getConnection, version });
    for (const route of routes) {
      sctx.effect(() => webServer.register(route), 'dsh-model-test: route ' + route.path);
    }
  });
}
