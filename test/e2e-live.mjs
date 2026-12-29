// Live end-to-end check for the plugin's guest hook, form filler and archive store.
// Run with: node test/e2e-live.mjs --live --data-dir <dir> [--result <file>]
// Uses the installed DSH desktop profile's playwright-core, Edge and the a6api-dsh credential.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import vm from 'node:vm';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createArchiveStore } from '../index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const opt = (name, fallback) => { const i = args.indexOf(name); return i >= 0 && args[i + 1] ? args[i + 1] : fallback; };
if (!flag('--live')) { console.error('Refusing to spend real requests without --live'); process.exit(2); }

const profileDir = opt('--profile', path.join(os.homedir(), 'AppData', 'Roaming', 'dsh-desktop', 'harness', 'profiles', 'desktop'));
const profileNm = path.join(profileDir, 'node_modules');
const dataDir = opt('--data-dir', path.join(os.tmpdir(), 'dmt-e2e-' + Date.now()));
const resultFile = opt('--result', path.join(here, '..', '.test-tmp', 'e2e-live-result.json'));
const credFile = opt('--credentials', path.join(os.homedir(), 'AppData', 'Roaming', 'dsh-desktop', 'harness', '.credentials.yaml'));
const provider = opt('--provider', 'a6api-dsh');
const credRef = opt('--cred-ref', 'A6API_DSH_API_KEY');
const baseUrl = opt('--base-url', 'https://api-a6api.asia/v1');
const modelName = opt('--model', 'deepseek-v4.1-flash-1017');
const timeoutMs = Number(opt('--timeout-ms', String(13 * 60 * 1000)));

process.env.TEMP = process.env.TEMP || path.join(os.homedir(), 'AppData', 'Local', 'Temp');
process.env.TMP = process.env.TMP || process.env.TEMP;
process.env.USERPROFILE = process.env.USERPROFILE || os.homedir();
process.env.LOCALAPPDATA = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
process.env.APPDATA = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');

const yamlMod = await import(pathToFileURL(path.join(profileNm, 'js-yaml', 'dist', 'js-yaml.mjs')).href);
const YAML = yamlMod.default || yamlMod;
const credentials = YAML.load(fs.readFileSync(credFile, 'utf8'));
const apiKey = credentials && credentials.refs && credentials.refs[credRef];
if (typeof apiKey !== 'string' || apiKey.length < 6) throw new Error('credential ref not found in DSH credentials');

// Load the shipped client module in a vm to exercise its actual injected functions.
const source = fs.readFileSync(path.join(here, '..', 'client.js'), 'utf8');
let definition;
const sandbox = { window: { __ModuleLoader__: { load(def) { definition = def; } } }, location: { href: 'https://www.aiapipk.com/detect/' }, URL, console };
sandbox.globalThis = sandbox;
vm.runInNewContext(source, sandbox, { filename: 'client.js' });
const fakeReact = { createElement() { return null; }, useState() {}, useEffect() {}, useRef() {}, useCallback(fn) { return fn; } };
const api = definition.factory((name) => { if (name === 'react') return fakeReact; throw new Error('unexpected require: ' + name); });
const installHookSrc = api.__test.dmtInstallHook.toString();
const fillFormSrc = api.__test.dmtFillForm.toString();

const pwMod = await import(pathToFileURL(path.join(profileNm, 'playwright-core', 'index.js')).href);
const { chromium } = pwMod.default || pwMod;
const edge = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find((p) => fs.existsSync(p));
if (!edge) throw new Error('no local Edge/Chrome found');
const browser = await chromium.launch({ executablePath: edge, headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await context.newPage();
let capturedStart = null;
page.on('request', (req) => {
  try {
    if (req.method() !== 'POST') return;
    const p = new URL(req.url()).pathname;
    if (!/^\/api\/detect\/(suite|iq|fingerprint)$/.test(p)) return;
    const data = req.postDataJSON();
    capturedStart = { path: p, baseUrl: data.baseUrl, modelName: data.modelName, protocol: data.protocol, keyMatches: data.apiKey === apiKey, effort: data.effort, tier: data.tier };
  } catch {}
});
const out = { startedAt: new Date().toISOString(), provider, modelName, baseUrl, dataDir, ok: false };
const writeOut = () => { try { fs.mkdirSync(path.dirname(resultFile), { recursive: true }); fs.writeFileSync(resultFile, JSON.stringify(out, null, 2)); } catch {} };
writeOut();
const progressLog = [];
try {
  await page.goto('https://www.aiapipk.com/detect/', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForSelector('#detect-address', { timeout: 30000 });
  const hookOk = await page.evaluate('(' + installHookSrc + ')()');
  if (!hookOk) throw new Error('guest hook installation failed');
  const filled = await page.evaluate('(' + fillFormSrc + ')(' + JSON.stringify({ baseUrl: baseUrl, apiKey: apiKey, modelName: modelName }) + ')');
  if (!filled || !filled.ok) throw new Error('form fill failed: ' + (filled && filled.reason));
  await page.waitForTimeout(300);
  const startBtn = page.getByRole('button', { name: /开始全面检测/ });
  if (await startBtn.count() !== 1) throw new Error('start button not found');
  await startBtn.click();
  const clickAt = Date.now();
  let jobId = '';
  let terminal = null;
  let lastLogAt = 0;
  while (Date.now() - clickAt < timeoutMs) {
    const events = await page.evaluate(() => { const h = window.__DSH_MODEL_TEST_HOOK__; return h && Array.isArray(h.events) ? h.events.splice(0, h.events.length) : []; });
    for (const ev of events) {
      if (!ev || typeof ev !== 'object') continue;
      if (ev.kind === 'start' && ev.data && ev.data.jobId) { jobId = String(ev.data.jobId); out.jobId = jobId; writeOut(); }
      if (ev.kind === 'job-progress' && Date.now() - lastLogAt > 10000) {
        lastLogAt = Date.now();
        const d = ev.data || {};
        const line = { at: Math.round((Date.now() - clickAt) / 1000), status: d.status, progressPercent: d.progressPercent, currentStep: d.currentStep };
        progressLog.push(line); out.progress = progressLog.slice(-8); writeOut();
        console.log(JSON.stringify(line));
      }
      if (ev.kind === 'job' && ev.data) { terminal = ev.data; break; }
    }
    if (terminal) break;
    await page.waitForTimeout(1200);
  }
  if (!capturedStart) throw new Error('no detect start request captured (form values may not have reached React state)');
  out.startRequest = capturedStart;
  if (!/^https?:\/\//.test(String(capturedStart.baseUrl || ''))) throw new Error('baseUrl was not loaded into site form');
  if (capturedStart.modelName !== modelName) throw new Error('model name was not loaded into site form');
  if (!capturedStart.keyMatches) throw new Error('API key was not loaded into site form');
  if (!terminal) throw new Error('detection did not reach a terminal snapshot before timeout; jobId=' + jobId);
  if (!jobId) jobId = String(terminal.jobId || '');
  if (!jobId) throw new Error('terminal snapshot has no jobId');
  const store = createArchiveStore(dataDir);
  const saved = store.save({ jobId: jobId, model: { provider, providerName: provider, modelId: modelName, modelName: modelName, baseURL: baseUrl }, snapshot: terminal });
  const record = store.read(saved.id);
  if (!record) throw new Error('archive was not readable after save');
  const blob = JSON.stringify(record);
  if (blob.includes(apiKey)) throw new Error('archive leaked the API key');
  if (/"accessToken"\s*:/.test(blob)) throw new Error('archive leaked an access token field');
  const listed = store.list().find((x) => x.id === saved.id);
  if (!listed) throw new Error('archive missing from list()');
  out.ok = true; out.finishedAt = new Date().toISOString();
  out.archive = {
    id: saved.id, duplicate: saved.duplicate === true, file: path.join(store.dir, saved.id + '.json'),
    bytes: Buffer.byteLength(blob), status: record.status, mode: record.mode, model: record.model,
    savedAt: record.savedAt, startedAt: record.startedAt, finishedAt: record.finishedAt,
    summary: record.summary, snapshotTopKeys: Object.keys(record.snapshot || {}),
    archiveCount: store.list().length, keyLeak: blob.includes(apiKey)
  };
  writeOut();
  console.log('E2E_OK ' + JSON.stringify({ jobId, status: record.status, verdict: record.summary.verdict, verdictLabel: record.summary.verdictLabel, checks: [record.summary.checksCompleted, record.summary.checksTotal], metrics: record.summary.metrics, archive: path.join(store.dir, saved.id + '.json'), bytes: out.archive.bytes }));
} catch (error) {
  out.error = String(error && error.stack || error);
  writeOut();
  console.error('E2E_FAIL ' + out.error);
  process.exitCode = 1;
} finally {
  try { await browser.close(); } catch {}
}
