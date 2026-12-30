window.__ModuleLoader__.load({
  id: 'dsh-model-test',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const PANEL_ID = 'dsh-model-test';
    const SITE_URL = 'https://www.aiapipk.com/detect/';
    const API_BASE = '/api/dsh-model-test';
    const HOST_WORKSPACE = 'dsh-model-test:global';
    const SITE_HISTORY_KEY = 'aiapipk_model_detect_history_v1';
    const KEEPALIVE_MAX_MS = 20 * 60 * 1000;
    const KEEPALIVE_STALE_MS = 5 * 60 * 1000;

    /* ---- guest-injected functions: must stay self-contained ---- */
    function dmtInstallHook() {
      try {
        if (window.__DSH_MODEL_TEST_HOOK__ && window.__DSH_MODEL_TEST_HOOK__.version === 1) return true;
        var TERMINAL = { completed: true, failed: true, error: true, cancelled: true, canceled: true };
        var state = { version: 1, events: [], seq: 0 };
        window.__DSH_MODEL_TEST_HOOK__ = state;
        var START_RE = /^\/api\/detect\/(suite|iq|fingerprint)$/;
        var JOB_RE = /^\/api\/detect\/jobs\/([^/]+)$/;
        function pathOf(url) {
          try { return new URL(String(url || ''), location.href).pathname; } catch (e) { return ''; }
        }
        function strip(v) {
          if (Array.isArray(v)) return v.map(strip);
          if (v && typeof v === 'object') {
            var out = {};
            for (var k in v) {
              if (!Object.prototype.hasOwnProperty.call(v, k)) continue;
              if (/^(?:api[_-]?key|authorization|access[_-]?token|refresh[_-]?token|password|secret|x-detect-token|x-api-key|accessToken)$/i.test(k)) continue;
              out[k] = strip(v[k]);
            }
            return out;
          }
          return v;
        }
        function push(ev) {
          ev.seq = ++state.seq;
          ev.at = Date.now();
          state.events.push(ev);
          if (state.events.length > 300) state.events.splice(0, state.events.length - 200);
        }
        function wanted(path) {
          return START_RE.test(path) || JOB_RE.test(path);
        }
        function recordStartRequest(method, path) {
          if (method === 'POST' && START_RE.test(path)) push({ kind: 'start-request', method: method, path: path });
        }
        function recordResponse(method, path, status, raw) {
          try {
            if (status < 200 || status >= 300 || !raw || typeof raw !== 'object') return;
            var start = START_RE.exec(path);
            if (start && method === 'POST') {
              var snap = raw.snapshot && typeof raw.snapshot === 'object' ? raw.snapshot : null;
              if (snap && TERMINAL[snap.status]) push({ kind: 'start', method: method, path: path, status: status, data: strip(raw) });
              else push({ kind: 'start', method: method, path: path, status: status, data: { jobId: raw.jobId, mode: snap && snap.mode, status: (snap && snap.status) || raw.status || 'queued', progressPercent: snap && snap.progressPercent } });
              return;
            }
            var job = JOB_RE.exec(path);
            if (job && method === 'GET') {
              if (TERMINAL[raw.status]) push({ kind: 'job', method: method, path: path, status: status, jobId: job[1], data: strip(raw) });
              else push({ kind: 'job-progress', method: method, path: path, status: status, jobId: job[1], data: { jobId: raw.jobId || job[1], status: raw.status, progressPercent: raw.progressPercent, currentStep: raw.currentStep, mode: raw.mode } });
            }
          } catch (e) {}
        }
        var XHR = window.XMLHttpRequest;
        if (XHR && XHR.prototype) {
          var origOpen = XHR.prototype.open;
          var origSend = XHR.prototype.send;
          XHR.prototype.open = function(method, url) {
            try { this.__dmtMethod = String(method || 'GET').toUpperCase(); this.__dmtPath = pathOf(url); } catch (e) {}
            return origOpen.apply(this, arguments);
          };
          XHR.prototype.send = function() {
            var xhr = this;
            if (xhr && wanted(xhr.__dmtPath)) {
              recordStartRequest(xhr.__dmtMethod, xhr.__dmtPath);
              xhr.addEventListener('loadend', function() {
                var data = null;
                try {
                  if (xhr.responseType === 'json') data = xhr.response;
                  else if (!xhr.responseType || xhr.responseType === 'text') data = JSON.parse(xhr.responseText);
                } catch (e) {}
                recordResponse(xhr.__dmtMethod, xhr.__dmtPath, xhr.status, data);
              });
            }
            return origSend.apply(this, arguments);
          };
        }
        if (typeof window.fetch === 'function') {
          var origFetch = window.fetch;
          window.fetch = function(input, init) {
            var method = String((init && init.method) || (input && input.method) || 'GET').toUpperCase();
            var url = typeof input === 'string' ? input : (input && input.url) || '';
            var path = pathOf(url);
            recordStartRequest(method, path);
            return origFetch.apply(this, arguments).then(function(response) {
              if (wanted(path) && response && response.ok) {
                try {
                  response.clone().json().then(function(data) { recordResponse(method, path, response.status, data); }).catch(function() {});
                } catch (e) {}
              }
              return response;
            });
          };
        }
        return true;
      } catch (e) {
        return false;
      }
    }

    function dmtFillForm(payload) {
      try {
        var addr = document.querySelector('#detect-address');
        var key = document.querySelector('input[aria-label="临时 API Key"]');
        var model = document.querySelector('#detect-model-input');
        if (!addr || !key || !model) return { ok: false, reason: 'form-not-ready' };
        var setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        function setValue(el, value) {
          setter.call(el, value);
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
        }
        setValue(addr, String(payload.baseUrl || ''));
        setValue(key, String(payload.apiKey || ''));
        setValue(model, String(payload.modelName || ''));
        return { ok: true, model: model.value, address: addr.value, keyLength: key.value.length };
      } catch (e) {
        return { ok: false, reason: String(e && e.message || e) };
      }
    }

    /* The detection site keeps its "本浏览器最近检测记录" in localStorage under
       SITE_HISTORY_KEY. Back that one entry up to the plugin's local data dir and
       put it back when a fresh guest session has no key yet, so releasing the
       guest on page switch behaves like closing/reopening a browser tab. */
    function dmtReadSiteHistory() {
      try {
        var value = localStorage.getItem(SITE_HISTORY_KEY);
        return value === null ? null : String(value);
      } catch (e) { return null; }
    }

    function dmtRestoreSiteHistory(value) {
      try {
        if (typeof value !== 'string' || !value) return false;
        if (localStorage.getItem(SITE_HISTORY_KEY) !== null) return false;
        localStorage.setItem(SITE_HISTORY_KEY, value);
        return true;
      } catch (e) { return false; }
    }

    /* Capture the site's own rendered result panel together with its stylesheet.
       Runs inside the guest page; the result is stored in the local archive and
       rendered later in a script-disabled iframe so archived reports keep the
       site's original look. */
    async function dmtCaptureReport() {
      try {
        var doc = document;
        var formInput = doc.querySelector('#detect-address') || doc.querySelector('#detect-model-input');
        function textOf(el) { return el && el.textContent ? String(el.textContent) : ''; }
        function hasResultMarkers(text) {
          return /项检查|已完成|综合结论|识别结果|需要留意|同题画图|模型验真|Token\s*账单|最像|答对率|答对次数|和官方原版比一比|推理表现|画面预览|看答案解析/.test(String(text || ''));
        }
        function findRightResultColumn() {
          if (!formInput) return null;
          var form = null;
          try {
            if (typeof formInput.closest === 'function') form = formInput.closest('form');
          } catch (e) {}
          if (!form) {
            var p = formInput.parentNode;
            while (p) {
              if (p.tagName && String(p.tagName).toUpperCase() === 'FORM') { form = p; break; }
              p = p.parentNode;
            }
          }
          if (!form) return null;
          var parent = form.parentElement || form.parentNode;
          if (!parent || !parent.children) return null;
          var loose = null;
          var looseLen = 0;
          for (var i = 0; i < parent.children.length; i++) {
            var el = parent.children[i];
            if (!el || el === form) continue;
            if (typeof el.contains === 'function' && el.contains(formInput)) continue;
            var txt = el.textContent ? String(el.textContent) : '';
            if (txt.length < 30 || !hasResultMarkers(txt)) continue;
            if (/(^|\s)lg:col-span-7(\s|$)/.test(String(el.className || ''))) return el;
            if (txt.length > looseLen) { loose = el; looseLen = txt.length; }
          }
          return loose;
        }
        var fallback = false;
        var root = findRightResultColumn();
        if (!root) {
          var nodes = doc.querySelectorAll('div');
          var candidates = [];
          for (var i = 0; i < nodes.length; i++) {
            var el = nodes[i];
            if (formInput && el.contains(formInput)) continue;
            var txt = textOf(el);
            if (txt.length < 30 || txt.length > 250000) continue;
            if (!/(^|\s)space-y-(4|5)(\s|$)/.test(String(el.className || ''))) continue;
            if (/填写要检测的接口/.test(txt)) continue;
            if (!hasResultMarkers(txt)) continue;
            var score = txt.length;
            if (/本浏览器最近检测记录/.test(txt)) score -= 50000;
            if (/同题画图/.test(txt)) score += 5000;
            if (/识别结果不够确定|综合结论/.test(txt)) score += 3000;
            if (/答对率|答对次数|推理表现|画面预览/.test(txt)) score += 4000;
            candidates.push({ el: el, score: score });
          }
          candidates.sort(function(a, b) { return b.score - a.score; });
          root = candidates.length ? candidates[0].el : null;
        }
        if (!root) {
          var all = doc.querySelectorAll('section, main, div');
          var best = null;
          var bestLen = 0;
          for (var j = 0; j < all.length; j++) {
            var e2 = all[j];
            if (formInput && e2.contains(formInput)) continue;
            var t2 = textOf(e2);
            if (t2.length < 60 || t2.length > 200000) continue;
            if (!hasResultMarkers(t2)) continue;
            if (/本浏览器最近检测记录/.test(t2) && t2.length > 30000) continue;
            if (t2.length > bestLen) { best = e2; bestLen = t2.length; }
          }
          root = best;
        }
        if (!root) {
          root = doc.querySelector('main') || doc.getElementById('root') || doc.body;
          fallback = true;
        }
        var clone = root.cloneNode(true);
        var bad = clone.querySelectorAll('script, noscript, iframe, object, embed, input[type="password"], textarea');
        for (var k = 0; k < bad.length; k++) { if (bad[k].parentNode) bad[k].parentNode.removeChild(bad[k]); }
        var inputs = clone.querySelectorAll('input');
        for (var m = 0; m < inputs.length; m++) inputs[m].removeAttribute('value');
        var withAttrs = [clone].concat(Array.prototype.slice.call(clone.querySelectorAll('*')));
        for (var n = 0; n < withAttrs.length; n++) {
          var attrs = withAttrs[n].attributes || [];
          for (var a = attrs.length - 1; a >= 0; a--) {
            var nm = attrs[a].name || '';
            var val = String(attrs[a].value || '');
            if (/^on/i.test(nm)) withAttrs[n].removeAttribute(nm);
            else if ((nm === 'href' || nm === 'src' || nm === 'xlink:href') && /^\s*javascript:/i.test(val)) withAttrs[n].removeAttribute(nm);
          }
        }
        var cssParts = [];
        var styles = doc.querySelectorAll('style');
        for (var sIdx = 0; sIdx < styles.length; sIdx++) {
          if (styles[sIdx].textContent) cssParts.push(styles[sIdx].textContent);
        }
        var links = Array.prototype.slice.call(doc.querySelectorAll('link[rel~="stylesheet"]'));
        for (var l = 0; l < links.length; l++) {
          var href = links[l].href;
          if (!href) continue;
          try {
            var res = await fetch(href, { credentials: 'same-origin' });
            if (res.ok) {
              var sheetText = await res.text();
              if (sheetText) cssParts.push(sheetText);
            }
          } catch (e) {}
        }
        var css = cssParts.join('\n').replace(/<\/style/gi, '<\\/style');
        var html = clone.outerHTML || '';
        if (!html) return { ok: false, error: 'empty-report-html' };
        if (html.length > 2000000) return { ok: false, error: 'report-html-too-large', length: html.length };
        if (css.length > 3000000) return { ok: false, error: 'report-css-too-large', length: css.length };
        return {
          ok: true,
          fallback: fallback,
          capturedAt: new Date().toISOString(),
          title: doc.title || 'AIAPIPK 检测报告',
          url: location.href,
          html: html,
          css: css,
          text: textOf(clone).replace(/\s+/g, ' ').trim().slice(0, 4000),
          htmlLength: html.length,
          cssLength: css.length
        };
      } catch (e) {
        return { ok: false, error: String(e && e.message || e) };
      }
    }

    function buildStyledDoc(styled) {
      var css = String(styled && styled.css || '').replace(/<\/style/gi, '<\\/style');
      var html = String(styled && styled.html || '')
        .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, '')
        .replace(/<iframe\b[^>]*>[\s\S]*?<\/iframe\s*>/gi, '');
      var csp = "default-src 'none'; img-src https://www.aiapipk.com data: blob:; style-src 'unsafe-inline'; font-src https://www.aiapipk.com data:;";
      return '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' + csp + '"><base href="https://www.aiapipk.com/"><style>' + css + '</style><style>html,body{margin:0;padding:0;background:#f8fafc}body{padding:16px}a{pointer-events:none}</style></head><body><div id="dmt-styled-root">' + html + '</div></body></html>';
    }

    /* ---- pure helpers ---- */
    function msgOf(error) {
      if (!error) return '未知错误';
      return String(error.message || error);
    }
    function isTerminalStatus(status) {
      return status === 'completed' || status === 'failed' || status === 'error' || status === 'cancelled' || status === 'canceled';
    }
    function modeFromPath(path) {
      if (path === '/api/detect/iq') return 'iq';
      if (path === '/api/detect/fingerprint') return 'fingerprint';
      return 'suite';
    }
    function idFromJobPath(path) {
      var m = /^\/api\/detect\/jobs\/([^/]+)$/.exec(String(path || ''));
      return m ? decodeURIComponent(m[1]) : '';
    }
    function pad2(n) { return n < 10 ? '0' + n : '' + n; }
    function formatTime(value) {
      var d = new Date(value);
      if (isNaN(d.getTime())) return '—';
      return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
    }
    function fmtDuration(ms) {
      if (typeof ms !== 'number' || !isFinite(ms)) return '—';
      if (ms < 1000) return Math.round(ms) + ' ms';
      var s = ms / 1000;
      if (s < 60) return (Math.round(s * 10) / 10) + ' 秒';
      var m = Math.floor(s / 60);
      var r = Math.round(s % 60);
      return m + ' 分 ' + r + ' 秒';
    }
    function fmtTps(value) {
      return typeof value === 'number' && isFinite(value) ? value.toFixed(1) + ' tok/s' : '—';
    }
    function fmtRatio(value) {
      return typeof value === 'number' && isFinite(value) ? value.toFixed(2) + '×' : '—';
    }
    function fmtChecks(summary) {
      if (!summary || typeof summary.checksCompleted !== 'number' || typeof summary.checksTotal !== 'number') return '—';
      return summary.checksCompleted + '/' + summary.checksTotal;
    }
    function modeLabel(mode) {
      if (mode === 'suite') return '全面检测';
      if (mode === 'iq') return '降智测试';
      if (mode === 'fingerprint') return '模型验真';
      if (mode === 'signature') return 'Claude 验签';
      return mode || '—';
    }
    function statusLabel(status) {
      if (status === 'completed') return '已完成';
      if (status === 'failed' || status === 'error') return '失败';
      if (status === 'running') return '检测中';
      if (status === 'queued') return '排队中';
      if (status === 'cancelled' || status === 'canceled') return '已取消';
      if (status === 'pending') return '等待';
      if (status === 'skipped') return '跳过';
      return status || '—';
    }
    function modelLabel(model) {
      if (!model) return '未知模型';
      if (model.providerName || model.provider) return (model.providerName || model.provider) + ' / ' + (model.modelId || model.modelName || '未知模型');
      return model.modelName || model.modelId || '未知模型';
    }
    function fmtModules(modules) {
      if (!modules || typeof modules !== 'object') return '—';
      var keys = Object.keys(modules);
      if (!keys.length) return '—';
      return keys.map(function(k) { return k + ' ' + statusLabel(modules[k] && modules[k].status); }).join(' · ');
    }
    function verdictClass(archive) {
      var s = archive && archive.summary || {};
      if (s.verdict === 'pass') return 'pass';
      if (s.verdict && /fail|risk|bad|high/i.test(String(s.verdict))) return 'fail';
      if (s.verdict) return 'warn';
      if (archive && (archive.status === 'failed' || archive.status === 'error')) return 'fail';
      return 'info';
    }
    function verdictText(archive) {
      var s = archive && archive.summary || {};
      return s.verdictLabel || statusLabel(archive && archive.status) || '—';
    }
    function buildCompareRows(a, b) {
      var sa = a && a.summary || {};
      var sb = b && b.summary || {};
      var ma = sa.metrics || {};
      var mb = sb.metrics || {};
      var rows = [
        ['模型', modelLabel(a && a.model), modelLabel(b && b.model)],
        ['供应商', (a && a.model && (a.model.providerName || a.model.provider)) || '—', (b && b.model && (b.model.providerName || b.model.provider)) || '—'],
        ['检测模式', modeLabel(a && a.mode), modeLabel(b && b.mode)],
        ['状态', statusLabel(a && a.status), statusLabel(b && b.status)],
        ['综合结论', verdictText(a), verdictText(b)],
        ['完成项', fmtChecks(sa), fmtChecks(sb)],
        ['首字延迟', fmtDuration(ma.avgTtftMs), fmtDuration(mb.avgTtftMs)],
        ['平均输出速度', fmtTps(ma.avgTps), fmtTps(mb.avgTps)],
        ['最大输出倍率', fmtRatio(ma.maxOutputTokenRatio), fmtRatio(mb.maxOutputTokenRatio)],
        ['注入检测', ma.injectionSummary || ma.injectionTier || '—', mb.injectionSummary || mb.injectionTier || '—'],
        ['总耗时', fmtDuration(ma.totalDurationMs), fmtDuration(mb.totalDurationMs)],
        ['模块结果', fmtModules(sa.modules), fmtModules(sb.modules)],
        ['结论摘要', sa.verdictSummary || '—', sb.verdictSummary || '—']
      ];
      return rows.map(function(row) {
        var left = String(row[1] === undefined || row[1] === null ? '—' : row[1]);
        var right = String(row[2] === undefined || row[2] === null ? '—' : row[2]);
        return { label: row[0], left: left, right: right, changed: left !== right };
      });
    }

    const CSS = [
      '.dmt-root{position:relative;display:flex;flex-direction:column;width:100%;height:100%;min-width:0;min-height:0;overflow:hidden;background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-primary,#0f172a);font-family:var(--dsw-font-family,inherit);box-sizing:border-box}',
      '.dmt-root *{box-sizing:border-box}',
      '.dmt-bar{display:flex;align-items:center;gap:10px;padding:8px 14px;border-bottom:1px solid var(--dsw-alias-border-l2,#e2e8f0);background:var(--dsw-alias-bg-layer-1,#fff);flex:0 0 auto;min-height:52px;flex-wrap:wrap}',
      '.dmt-brand{display:flex;align-items:center;gap:7px;font-size:14px;font-weight:650;letter-spacing:.01em;white-space:nowrap;color:var(--dsw-alias-label-primary,#0f172a)}',
      '.dmt-brand-dot{width:8px;height:8px;border-radius:999px;background:var(--dsw-alias-brand-primary,#4f46e5);box-shadow:0 0 0 3px rgba(79,70,229,.14)}',
      '.dmt-picker{display:flex;align-items:center;gap:6px;min-width:0;flex:1 1 260px;max-width:520px}',
      '.dmt-select{width:100%;height:34px;border-radius:10px;border:1px solid var(--dsw-alias-border-l2,#dbe3ee);background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-primary,#0f172a);padding:0 28px 0 10px;font-size:13px;font-family:inherit;outline:none;cursor:pointer;text-overflow:ellipsis}',
      '.dmt-select:focus{border-color:var(--dsw-alias-brand-primary,#4f46e5);box-shadow:0 0 0 3px rgba(79,70,229,.14)}',
      '.dmt-select:disabled{opacity:.6;cursor:default}',
      '.dmt-status{display:flex;align-items:center;gap:7px;font-size:12px;color:var(--dsw-alias-label-secondary,#64748b);min-width:0;flex:0 1 auto}',
      '.dmt-status-text{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:min(34vw,380px)}',
      '.dmt-dot{width:7px;height:7px;border-radius:999px;background:#94a3b8;flex:0 0 auto}',
      '.dmt-dot.ready{background:#16a34a}.dmt-dot.loading{background:#f59e0b}.dmt-dot.active{background:#4f46e5}.dmt-dot.error{background:#e11d48}.dmt-dot.info{background:#0ea5e9}',
      '.dmt-actions{display:flex;align-items:center;gap:6px;margin-left:auto;flex:0 0 auto}',
      '.dmt-btn{height:32px;padding:0 11px;border-radius:9px;border:1px solid var(--dsw-alias-border-l2,#dbe3ee);background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-secondary,#475569);font-size:12.5px;font-family:inherit;cursor:pointer;display:inline-flex;align-items:center;gap:6px;white-space:nowrap}',
      '.dmt-btn:hover{background:var(--dsw-alias-interactive-bg-hover,#f1f5f9);color:var(--dsw-alias-label-primary,#0f172a)}',
      '.dmt-btn:disabled{opacity:.45;cursor:default}',
      '.dmt-btn.on{background:var(--dsw-alias-brand-primary,#4f46e5);border-color:transparent;color:#fff}',
      '.dmt-count{font-size:11px;line-height:16px;min-width:18px;padding:0 5px;border-radius:999px;background:rgba(100,116,139,.14);color:inherit;text-align:center}',
      '.dmt-stage{position:relative;flex:1 1 auto;min-height:0;display:flex}',
      '.dmt-anchor{position:relative;flex:1 1 auto;min-width:0;min-height:0;width:100%;height:100%;background:var(--dsw-alias-bg-base,#fff)}',
      '.dmt-drawer{position:absolute;top:0;right:0;bottom:0;width:min(1040px,98%);z-index:40;display:flex;flex-direction:column;background:#f8fafc;border-left:1px solid #e2e8f0;box-shadow:-16px 0 42px rgba(15,23,42,.14)}',
      '.dmt-drawer-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;padding:14px 18px;border-bottom:1px solid #e2e8f0;background:#fff;flex:0 0 auto}',
      '.dmt-drawer-title{font-size:15px;font-weight:700;color:#0f172a}',
      '.dmt-drawer-sub{font-size:12px;color:#64748b;margin-top:2px;line-height:1.5}',
      '.dmt-drawer-body{flex:1 1 auto;min-height:0;overflow:auto;padding:16px 18px 22px}',
      '.dmt-arch-item{border:1px solid #e2e8f0;border-radius:16px;padding:14px 16px;margin-bottom:12px;background:#fff;display:flex;gap:12px;align-items:flex-start;box-shadow:0 1px 2px rgba(15,23,42,.04);transition:border-color .15s,box-shadow .15s,background .15s}',
      '.dmt-arch-item.clickable{cursor:pointer}.dmt-arch-item.clickable:hover{border-color:#c7d2fe;box-shadow:0 4px 14px rgba(15,23,42,.06)}',
      '.dmt-arch-check{margin-top:3px;width:15px;height:15px;accent-color:var(--dsw-alias-brand-primary,#4f46e5);flex:0 0 auto;cursor:pointer}',
      '.dmt-arch-main{flex:1 1 auto;min-width:0}',
      '.dmt-arch-top{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}',
      '.dmt-arch-badges{display:flex;align-items:center;gap:8px;min-width:0;flex-wrap:wrap}',
      '.dmt-mode-badge{display:inline-flex;align-items:center;border-radius:6px;padding:2px 7px;font-size:10.5px;line-height:16px;font-weight:700;white-space:nowrap;background:#f1f5f9;color:#475569}',
      '.dmt-mode-badge.suite{background:#0f172a;color:#fff}.dmt-mode-badge.iq{background:#e0e7ff;color:#4338ca}.dmt-mode-badge.fingerprint{background:#d1fae5;color:#047857}.dmt-mode-badge.signature{background:#ede9fe;color:#6d28d9}',
      '.dmt-arch-endpoint{font-size:14px;font-weight:700;color:#0f172a;overflow-wrap:anywhere}',
      '.dmt-arch-modeltag{font-size:12.5px;color:#64748b;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;overflow-wrap:anywhere}',
      '.dmt-arch-styled{font-size:10.5px;line-height:16px;padding:1px 6px;border-radius:6px;background:#f1f5f9;color:#64748b;border:1px solid #e2e8f0;white-space:nowrap}',
      '.dmt-arch-model{font-size:13px;font-weight:650;color:var(--dsw-alias-label-primary,#0f172a);overflow-wrap:anywhere}',
      '.dmt-arch-time{font-size:11.5px;color:#94a3b8;white-space:nowrap}',
      '.dmt-arch-meta{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:6px;font-size:12px;color:#64748b}',
      '.dmt-arch-verdict{font-size:12px;font-weight:600;line-height:1.5;color:#475569}.dmt-arch-verdict.pass{color:#16a34a}.dmt-arch-verdict.warn{color:#b45309}.dmt-arch-verdict.fail{color:#dc2626}.dmt-arch-verdict.info{color:#4338ca}',
      '.dmt-pill{display:inline-flex;align-items:center;gap:4px;border-radius:6px;padding:2px 8px;font-size:11.5px;line-height:18px;background:#f1f5f9;color:#475569;white-space:nowrap}',
      '.dmt-pill.pass{background:#dcfce7;color:#15803d}.dmt-pill.warn{background:#fef3c7;color:#b45309}.dmt-pill.fail{background:#ffe4e6;color:#be123c}.dmt-pill.info{background:#e0e7ff;color:#4338ca}',
      '.dmt-arch-summary{font-size:12px;line-height:1.6;color:#64748b;margin-top:6px;overflow-wrap:anywhere}',
      '.dmt-arch-metrics{display:flex;gap:12px;flex-wrap:wrap;margin-top:6px;font-size:11.5px;color:#94a3b8}',
      '.dmt-drawer-foot{display:flex;align-items:center;gap:8px;justify-content:flex-end;padding:10px 18px;border-top:1px solid #e2e8f0;background:#fff;flex:0 0 auto;flex-wrap:wrap}',
      '.dmt-stylebar{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:10px}',
      '.dmt-style-tabs{display:inline-flex;gap:4px;padding:3px;border-radius:10px;background:#e2e8f0}',
      '.dmt-style-tab{height:28px;padding:0 11px;border:0;border-radius:8px;background:transparent;color:#475569;font-size:12px;font-weight:600;cursor:pointer}',
      '.dmt-style-tab.on{background:#fff;color:#0f172a;box-shadow:0 1px 2px rgba(15,23,42,.08)}',
      '.dmt-styled-wrap{background:#f8fafc;border-radius:16px;overflow:hidden}',
      '.dmt-styled-frame{display:block;width:100%;height:calc(100vh - 250px);min-height:560px;border:0;border-radius:16px;background:#f8fafc}',
      '.dmt-style-hint{font-size:11.5px;color:#94a3b8;margin-bottom:10px;line-height:1.6}',
      '.dmt-empty{text-align:center;color:var(--dsw-alias-label-tertiary,#94a3b8);font-size:13px;padding:40px 16px;line-height:1.8}',
      '.dmt-error{color:#be123c;font-size:12.5px;line-height:1.6;overflow-wrap:anywhere}',
      '.dmt-detail-card{border:1px solid #e2e8f0;border-radius:16px;padding:14px 16px;margin-bottom:12px;background:#fff;box-shadow:0 1px 2px rgba(15,23,42,.04)}',
      '.dmt-detail-title{font-size:11.5px;font-weight:650;color:var(--dsw-alias-label-tertiary,#64748b);letter-spacing:.03em;margin-bottom:8px}',
      '.dmt-kv{display:grid;grid-template-columns:minmax(88px,auto) 1fr;gap:5px 12px;font-size:12.5px;line-height:1.6;margin:0}',
      '.dmt-kv dt{color:var(--dsw-alias-label-tertiary,#94a3b8)}.dmt-kv dd{margin:0;color:var(--dsw-alias-label-primary,#0f172a);overflow-wrap:anywhere}',
      '.dmt-module{border-top:1px dashed var(--dsw-alias-border-l2,#e2e8f0);padding:8px 0}.dmt-module:first-child{border-top:0}',
      '.dmt-module-head{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12.5px;font-weight:600}',
      '.dmt-module pre,.dmt-json{white-space:pre-wrap;overflow-wrap:anywhere;font-size:11.5px;line-height:1.55;color:var(--dsw-alias-label-secondary,#475569);background:rgba(148,163,184,.10);border-radius:8px;padding:8px 10px;margin:6px 0 0;max-height:300px;overflow:auto;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}',
      '.dmt-compare-table{width:100%;border-collapse:collapse;font-size:12.5px}.dmt-compare-table th,.dmt-compare-table td{border-bottom:1px solid var(--dsw-alias-border-l2,#e2e8f0);padding:8px 9px;text-align:left;vertical-align:top;overflow-wrap:anywhere}.dmt-compare-table th{font-size:11.5px;color:var(--dsw-alias-label-tertiary,#64748b);font-weight:600;background:rgba(148,163,184,.07)}.dmt-compare-table tr.changed td{background:rgba(245,158,11,.07)}.dmt-compare-label{color:var(--dsw-alias-label-tertiary,#64748b);white-space:nowrap;font-size:12px}',
      '.dmt-muted{color:var(--dsw-alias-label-tertiary,#94a3b8);font-size:12px}',
      '.dmt-overlay{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;padding:24px;background:var(--dsw-alias-bg-base,#fff);z-index:30;text-align:center}',
      '.dmt-overlay-card{max-width:520px;line-height:1.8;font-size:13px;color:var(--dsw-alias-label-secondary,#64748b)}',
      '.dmt-overlay-title{font-size:14px;font-weight:650;color:var(--dsw-alias-label-primary,#0f172a);margin-bottom:6px}',
      '.dmt-details summary{cursor:pointer;font-size:12px;color:var(--dsw-alias-label-secondary,#64748b);margin-top:6px;user-select:none}',
      '@media (max-width:760px){.dmt-bar{gap:7px;padding:7px 10px}.dmt-status-text{max-width:42vw}.dmt-drawer{width:100%;border-left:0}}'
    ].join('\n');

    /* ---- controller: owns the guest webview, independent of React mount lifecycle ---- */
    function createController() {
      const listeners = new Set();
      let state = {
        status: 'idle', error: null,
        models: [], modelsLoading: false, modelsError: null, modelsLoaded: false,
        selected: null, applying: false,
        notice: null, noticeKind: 'info',
        activeJob: null, keepAlive: false, archiveVersion: 0
      };
      let disposed = false;
      let anchor = null;
      let panelVisible = false;
      let holder = null;
      let webview = null;
      let lease = null;
      let bridge = null;
      let ready = false;
      let hookReady = false;
      let creating = false;
      let createToken = 0;
      let hasLoadedTarget = false;
      let pollTimer = null;
      let boundsTimer = null;
      let polling = false;
      let resizeObs = null;
      let pendingSecret = null;
      let resolveSeq = 0;
      let applyTimer = null;
      let pendingStartAt = 0;
      let siteEntryUrl = SITE_URL;
      let siteEntryMode = 'legacy';
      let siteEntryLegacyMarked = false;
      let historyChecked = false;
      let historyRestoreAttempted = false;
      let historySyncing = false;
      let lastHistorySynced = null;
      let lastHistoryReadAt = 0;
      let releasing = null;
      const jobs = new Map();
      const savedJobs = new Set();
      const savingJobs = new Set();

      function getSnapshot() { return state; }
      function setState(patch) {
        if (disposed) return;
        state = Object.assign({}, state, patch);
        for (const fn of Array.from(listeners)) {
          try { fn(); } catch (e) {}
        }
      }
      function subscribe(fn) {
        listeners.add(fn);
        return function() { listeners.delete(fn); };
      }
      function setNotice(text, kind) { setState({ notice: text, noticeKind: kind || 'info' }); }
      function jobsSnapshot() {
        let best = null;
        for (const job of jobs.values()) {
          if (!best || job.startedAt > best.startedAt) best = job;
        }
        if (!best) return null;
        return { jobId: best.jobId, mode: best.mode, status: best.status, progressPercent: best.progressPercent, currentStep: best.currentStep, startedAt: best.startedAt };
      }
      function notifyJobs() {
        setState({ activeJob: jobsSnapshot(), keepAlive: Boolean(!panelVisible && webview && detectionRunning()) });
      }
      function detectionRunning() {
        const now = Date.now();
        if (pendingStartAt && now - pendingStartAt < 60000) return true;
        for (const job of jobs.values()) {
          if (job.status === 'queued' || job.status === 'running') {
            if (now - job.startedAt > KEEPALIVE_MAX_MS) continue;
            if (now - job.lastUpdate > KEEPALIVE_STALE_MS) continue;
            return true;
          }
        }
        return false;
      }
      function getBridge() {
        try {
          const carrier = globalThis.dshDesktop;
          if (carrier && carrier.protocolVersion === 1 && carrier.browser) return carrier.browser;
        } catch (e) {}
        return null;
      }
      function ensureHolder() {
        if (holder && holder.isConnected) return holder;
        holder = document.createElement('div');
        holder.setAttribute('data-dsh-model-test-view', '1');
        holder.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;display:flex;overflow:hidden;background:#fff;z-index:5;opacity:0;pointer-events:none;';
        document.body.appendChild(holder);
        return holder;
      }
      function setHolderRect(rect) {
        if (!holder) return;
        holder.style.left = Math.round(rect.left) + 'px';
        holder.style.top = Math.round(rect.top) + 'px';
        holder.style.width = Math.max(0, Math.round(rect.width)) + 'px';
        holder.style.height = Math.max(0, Math.round(rect.height)) + 'px';
      }
      function showHolder() {
        if (!holder || !anchor || !anchor.isConnected) return;
        let rect;
        try { rect = anchor.getBoundingClientRect(); } catch (e) { return; }
        setHolderRect(rect);
        holder.style.display = 'flex';
        holder.style.zIndex = '5';
        holder.style.opacity = '1';
        holder.style.pointerEvents = 'auto';
        holder.style.visibility = 'visible';
      }
      function hideHolderKeepAlive() {
        if (!holder) return;
        holder.style.display = 'flex';
        holder.style.opacity = '0.01';
        holder.style.pointerEvents = 'none';
        holder.style.zIndex = '5';
        holder.style.visibility = 'visible';
      }
      function hideHolderFully() {
        if (!holder) return;
        holder.style.opacity = '0';
        holder.style.pointerEvents = 'none';
        holder.style.visibility = 'hidden';
        holder.style.display = 'none';
        holder.style.width = '0px';
        holder.style.height = '0px';
      }
      function onShown() {
        if (disposed) return;
        if (!webview) ensureGuest();
        else showHolder();
        if (state.keepAlive) setState({ keepAlive: false });
      }
      function onHidden() {
        if (!webview) { hideHolderFully(); return; }
        if (detectionRunning()) {
          hideHolderKeepAlive();
          setState({ keepAlive: true, notice: '检测进行中，页面已在后台保留；完成后会自动存档并释放', noticeKind: 'info' });
        } else {
          hideHolderFully();
          releaseGuest('切走释放').catch(function() {});
        }
      }
      function syncBounds() {
        if (disposed) return;
        if (!anchor || !anchor.isConnected) {
          if (panelVisible) { panelVisible = false; onHidden(); }
          return;
        }
        let rect;
        try { rect = anchor.getBoundingClientRect(); } catch (e) { return; }
        const visible = rect.width > 4 && rect.height > 4 && anchor.offsetParent !== null;
        if (visible !== panelVisible) {
          panelVisible = visible;
          if (visible) onShown(); else onHidden();
        }
        if (panelVisible && holder) setHolderRect(rect);
      }
      function onWindowResize() { try { syncBounds(); } catch (e) {} }
      function attachAnchor(el) {
        if (disposed) return;
        anchor = el || null;
        if (!boundsTimer) boundsTimer = setInterval(function() { try { syncBounds(); } catch (e) {} }, 400);
        try { window.addEventListener('resize', onWindowResize); } catch (e) {}
        if (anchor && typeof ResizeObserver !== 'undefined') {
          try {
            if (resizeObs) resizeObs.disconnect();
            resizeObs = new ResizeObserver(function() { try { syncBounds(); } catch (e) {} });
            resizeObs.observe(anchor);
          } catch (e) {}
        }
        syncBounds();
      }
      function detachAnchor(el) {
        if (anchor !== el) return;
        anchor = null;
        try { if (resizeObs) resizeObs.disconnect(); } catch (e) {}
        resizeObs = null;
        if (panelVisible) {
          panelVisible = false;
          onHidden();
        }
      }

      async function loadModels(force) {
        if (disposed) return;
        if (state.modelsLoading) return;
        if (state.modelsLoaded && !force) return;
        setState({ modelsLoading: true, modelsError: null });
        try {
          const res = await fetch(API_BASE + '/models', { headers: { accept: 'application/json' }, cache: 'no-store' });
          const json = await res.json().catch(function() { return null; });
          if (!res.ok || !json || !json.ok) throw new Error((json && json.error) || ('HTTP ' + res.status));
          setState({ models: Array.isArray(json.providers) ? json.providers : [], modelsLoading: false, modelsLoaded: true });
        } catch (e) {
          setState({ modelsLoading: false, modelsError: msgOf(e) });
        }
      }

      async function resolveSelectedViaHost() {
        if (!selected) throw new Error('未选择模型');
        const res = await fetch(API_BASE + '/resolve', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ provider: selected.provider, model: selected.modelId }) });
        const json = await res.json().catch(function() { return null; });
        if (!res.ok || !json || !json.ok) throw new Error((json && json.error) || ('HTTP ' + res.status));
        return json;
      }

      function scheduleApplyRetry(attempt) {
        clearTimeout(applyTimer);
        if (disposed || !selected || !pendingSecret) return;
        if (attempt > 16) {
          setNotice('页面已加载，但未能自动填入检测栏；请刷新网站或重新选择模型', 'error');
          return;
        }
        applyTimer = setTimeout(async function() {
          if (disposed || !webview || !ready) return;
          const ok = await applySelectionToSite();
          if (!ok) scheduleApplyRetry(attempt + 1);
        }, 500);
      }

      async function applySelectionToSite() {
        if (!webview || !ready || !pendingSecret || !pendingSecret.baseUrl || !pendingSecret.apiKey) return true;
        let pathname = '';
        try { pathname = new URL(webview.getURL()).pathname; } catch (e) { pathname = ''; }
        if (pathname.indexOf('/detect') !== 0) return true;
        const payload = pendingSecret;
        const code = '(' + dmtFillForm.toString() + ')(' + JSON.stringify(payload) + ')';
        let result;
        try { result = await webview.executeJavaScript(code); } catch (e) { return false; }
        if (result && result.ok) {
          pendingSecret = null;
          setState({ notice: '已把 ' + (selected ? selected.modelId : payload.modelName) + ' 的 API 地址、密钥和模型名填入检测栏', noticeKind: 'ok' });
          return true;
        }
        return false;
      }

      async function selectModel(providerId, modelId) {
        if (disposed) return;
        if (!providerId || !modelId) {
          resolveSeq++;
          selected = null; pendingSecret = null;
          clearTimeout(applyTimer);
          setState({ selected: null, applying: false, notice: null });
          return;
        }
        const provider = state.models.find(function(p) { return p.id === providerId; });
        const model = provider && provider.models.find(function(m) { return m.id === modelId; });
        const seq = ++resolveSeq;
        clearTimeout(applyTimer);
        setState({ applying: true, notice: null });
        try {
          const res = await fetch(API_BASE + '/resolve', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ provider: providerId, model: modelId }) });
          const json = await res.json().catch(function() { return null; });
          if (seq !== resolveSeq || disposed) return;
          if (!res.ok || !json || !json.ok) throw new Error((json && json.error) || ('HTTP ' + res.status));
          selected = { provider: json.provider, providerName: json.providerName || (provider && provider.name) || json.provider, modelId: json.modelId, modelName: json.modelName || (model && model.name) || json.modelId, baseURL: json.baseURL };
          pendingSecret = { baseUrl: json.baseURL, apiKey: json.apiKey, modelName: json.modelName || json.modelId };
          setState({ selected: selected, applying: false });
          if (webview && ready) {
            const ok = await applySelectionToSite();
            if (!ok) scheduleApplyRetry(0);
          } else {
            setNotice('已选择 ' + selected.providerName + ' / ' + selected.modelId + '，页面加载完成后自动填入', 'info');
          }
        } catch (e) {
          if (seq === resolveSeq) setState({ applying: false, notice: msgOf(e), noticeKind: 'error' });
        }
      }

      async function reapplySelection() {
        if (!selected || !webview || !ready) return;
        if (pendingSecret) {
          const ok = await applySelectionToSite();
          if (!ok) scheduleApplyRetry(0);
          return;
        }
        const seq = ++resolveSeq;
        try {
          const json = await resolveSelectedViaHost();
          if (seq !== resolveSeq || disposed || !selected) return;
          pendingSecret = { baseUrl: json.baseURL, apiKey: json.apiKey, modelName: json.modelName || json.modelId };
          const ok = await applySelectionToSite();
          if (!ok) scheduleApplyRetry(0);
        } catch (e) {
          if (seq === resolveSeq) setNotice('页面已重新加载，但自动填入失败：' + msgOf(e), 'error');
        }
      }

      async function installHook() {
        if (!webview || !ready) return false;
        try {
          const code = '(' + dmtInstallHook.toString() + ')()';
          return Boolean(await webview.executeJavaScript(code));
        } catch (e) { return false; }
      }

      async function captureStyledReport() {
        if (!webview || !ready) return { ok: false, error: 'no-webview' };
        try {
          const code = '(' + dmtCaptureReport.toString() + ')()';
          const res = await webview.executeJavaScript(code);
          if (!res || typeof res !== 'object') return { ok: false, error: 'empty-capture' };
          try {
            const u = new URL(String(res.url || ''));
            if (u.hostname === '127.0.0.1' && u.pathname.indexOf('/detect/') === 0) res.url = SITE_URL;
          } catch (e) {}
          return res;
        } catch (e) {
          return { ok: false, error: msgOf(e) };
        }
      }

      function sleep(ms) { return new Promise(function(resolve) { setTimeout(resolve, ms); }); }

      async function resolveSiteEntry() {
        try {
          const res = await fetch(API_BASE + '/site-entry', { headers: { accept: 'application/json' }, cache: 'no-store' });
          const json = await res.json().catch(function() { return null; });
          if (res.ok && json && json.ok && typeof json.url === 'string' && /^https?:\/\//i.test(json.url)) {
            return { url: json.url, mode: json.mode === 'cached' ? 'cached' : 'legacy' };
          }
        } catch (e) {}
        return { url: SITE_URL, mode: 'legacy' };
      }

      async function markLegacyMigrated() {
        if (siteEntryMode !== 'legacy' || siteEntryLegacyMarked || !webview) return;
        siteEntryLegacyMarked = true;
        try {
          const res = await fetch(API_BASE + '/site-entry/migrated', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
          if (!res.ok) siteEntryLegacyMarked = false;
        } catch (e) { siteEntryLegacyMarked = false; }
      }

      async function persistSiteHistory(value) {
        if (typeof value !== 'string' || !value) return false;
        try {
          const res = await fetch(API_BASE + '/site-history', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ value: value }) });
          return res.ok;
        } catch (e) { return false; }
      }

      async function syncSiteHistoryFromGuest(force) {
        if (!webview || !ready || historySyncing) return;
        historySyncing = true;
        try {
          let value = null;
          try { value = await webview.executeJavaScript('(' + dmtReadSiteHistory.toString() + ')()'); } catch (e) { value = null; }
          if (typeof value !== 'string') return;
          if (!force && value === lastHistorySynced) return;
          if (await persistSiteHistory(value)) lastHistorySynced = value;
        } finally {
          historySyncing = false;
        }
      }

      async function ensureHistoryReady(el) {
        if (!el || webview !== el) return false;
        let current = null;
        try { current = await el.executeJavaScript('(' + dmtReadSiteHistory.toString() + ')()'); } catch (e) { current = null; }
        if (webview !== el) return false;
        if (typeof current === 'string') {
          historyChecked = true;
          lastHistorySynced = null;
          await syncSiteHistoryFromGuest(true).catch(function() {});
          return false;
        }
        historyChecked = true;
        if (historyRestoreAttempted) return false;
        historyRestoreAttempted = true;
        let backup = null;
        try {
          const res = await fetch(API_BASE + '/site-history', { headers: { accept: 'application/json' }, cache: 'no-store' });
          const json = await res.json().catch(function() { return null; });
          if (res.ok && json && json.ok && typeof json.value === 'string') backup = json.value;
        } catch (e) { backup = null; }
        if (typeof backup !== 'string' || !backup || webview !== el) return false;
        let restored = false;
        try { restored = Boolean(await el.executeJavaScript('(' + dmtRestoreSiteHistory.toString() + ')(' + JSON.stringify(backup) + ')')); } catch (e) { restored = false; }
        if (!restored || webview !== el) return false;
        historyChecked = false;
        lastHistorySynced = backup;
        try { el.reload(); } catch (e) { historyChecked = true; }
        return true;
      }

      async function releaseGuest(reason) {
        if (!webview || releasing === webview) return;
        const el = webview;
        releasing = el;
        try {
          if (ready) {
            await new Promise(function(resolve) { setTimeout(resolve, 120); });
            if (webview !== el || panelVisible) return;
            let value = null;
            try { value = await el.executeJavaScript('(' + dmtReadSiteHistory.toString() + ')()'); } catch (e) { value = null; }
            if (webview !== el) return;
            if (typeof value === 'string' && value !== lastHistorySynced) {
              if (await persistSiteHistory(value)) lastHistorySynced = value;
            }
            if (webview !== el || panelVisible) return;
          }
        } finally {
          if (releasing === el) releasing = null;
        }
        const id = lease;
        const br = bridge || getBridge();
        webview = null;
        lease = null;
        ready = false;
        hookReady = false;
        historyChecked = false;
        historyRestoreAttempted = false;
        historySyncing = false;
        lastHistorySynced = null;
        lastHistoryReadAt = 0;
        hasLoadedTarget = false;
        creating = false;
        createToken++;
        clearTimeout(applyTimer);
        if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
        polling = false;
        if (resizeObs) { try { resizeObs.disconnect(); } catch (e) {} resizeObs = null; }
        if (el) { try { el.remove(); } catch (e) {} }
        hideHolderFully();
        siteEntryUrl = SITE_URL;
        siteEntryMode = 'legacy';
        siteEntryLegacyMarked = false;
        if (id && br && typeof br.release === 'function') {
          try { await br.release(id); } catch (e) {}
        }
        pendingSecret = null;
        if (!disposed) setState({ status: 'idle', error: null, keepAlive: false, activeJob: jobs.size ? jobsSnapshot() : null });
      }

      async function ensureGuest() {
        if (disposed || webview || creating) return;
        const b = getBridge();
        if (!b || typeof b.acquire !== 'function') {
          setState({ status: 'error', error: '内嵌网页仅在 DSH 桌面端可用；当前环境没有桌面端浏览器桥。' });
          return;
        }
        bridge = b;
        creating = true;
        const token = ++createToken;
        let entry = { url: SITE_URL, mode: 'legacy' };
        try { entry = await resolveSiteEntry(); } catch (e) {}
        if (token !== createToken || disposed) { creating = false; return; }
        siteEntryUrl = entry.url;
        siteEntryMode = entry.mode;
        siteEntryLegacyMarked = false;
        historyChecked = false;
        historyRestoreAttempted = false;
        historySyncing = false;
        lastHistorySynced = null;
        lastHistoryReadAt = 0;
        setState({ status: 'loading', error: null });
        let reservation;
        try {
          reservation = await bridge.acquire(HOST_WORKSPACE);
        } catch (e) {
          creating = false;
          setState({ status: 'error', error: '创建内嵌页面失败：' + msgOf(e) });
          return;
        }
        if (token !== createToken || disposed) {
          creating = false;
          try { await bridge.release(reservation.lease); } catch (e) {}
          return;
        }
        lease = reservation.lease;
        let el;
        try {
          el = document.createElement('webview');
          el.setAttribute('name', reservation.lease);
          el.setAttribute('partition', reservation.partition);
          el.setAttribute('src', 'about:blank#' + reservation.lease);
          el.style.cssText = 'width:100%;height:100%;flex:1 1 auto;border:0;display:flex;background:#fff;min-height:0;';
          el.addEventListener('dom-ready', function() {
            if (webview !== el) return;
            if (!hasLoadedTarget) {
              hasLoadedTarget = true;
              try { el.loadURL(siteEntryUrl).catch(function(err) { if (webview === el) setState({ status: 'error', error: '加载检测页失败：' + msgOf(err) }); }); }
              catch (err) { setState({ status: 'error', error: '加载检测页失败：' + msgOf(err) }); }
            }
          });
          el.addEventListener('did-finish-load', function() {
            if (webview !== el) return;
            ready = true;
            hookReady = false;
            historyChecked = false;
            setState({ status: 'ready', error: null });
            if (panelVisible) showHolder();
            ensureHistoryReady(el).then(function(reloaded) {
              if (webview !== el || !ready || reloaded) return;
              return markLegacyMigrated().then(function() {
                if (webview !== el || !ready) return;
                historyChecked = true;
                return installHook().then(function(ok) {
                if (webview !== el) return;
                hookReady = ok;
                if (ready) reapplySelection();
                });
              });
            }).catch(function() {
              if (webview !== el) return;
              historyChecked = true;
              installHook().then(function(ok) { if (webview !== el) return; hookReady = ok; if (ready) reapplySelection(); }).catch(function() {});
            });
          });
          el.addEventListener('did-fail-load', function(ev) {
            if (webview !== el) return;
            if (ev && ev.isMainFrame && ev.errorCode !== -3) setState({ status: 'error', error: '加载检测页失败（' + (ev.errorDescription || ev.errorCode) + '）' });
          });
          el.addEventListener('render-process-gone', function() {
            if (webview !== el) return;
            releaseGuest('渲染进程退出');
          });
          el.addEventListener('destroyed', function() {
            if (webview !== el) return;
            webview = null; lease = null; ready = false; hookReady = false; creating = false;
            setState({ status: 'idle' });
          });
          const holderEl = ensureHolder();
          holderEl.appendChild(el);
          webview = el;
          creating = false;
          if (panelVisible) showHolder();
          else { hideHolderFully(); releaseGuest('切走释放').catch(function() {}); }
          if (webview === el) {
            if (pollTimer) clearInterval(pollTimer);
            pollTimer = setInterval(function() { tick().catch(function() {}); }, 500);
          }
        } catch (e) {
          creating = false;
          try { if (el && el.remove) el.remove(); } catch (err) {}
          try { await bridge.release(lease || reservation.lease); } catch (err) {}
          lease = null;
          setState({ status: 'error', error: '创建内嵌页面失败：' + msgOf(e) });
        }
      }

      async function finalizeArchive(jobId, snapshot, modeHint) {
        if (!jobId || savedJobs.has(jobId) || savingJobs.has(jobId)) return;
        savingJobs.add(jobId);
        try {
          const snapModelName = snapshot && snapshot.modelName ? String(snapshot.modelName) : '';
          const sel = selected;
          let model;
          if (sel) model = { provider: sel.provider, providerName: sel.providerName, modelId: sel.modelId, modelName: sel.modelName, baseURL: sel.baseURL };
          else model = { provider: '', providerName: '', modelId: snapModelName, modelName: snapModelName, baseURL: '' };
          if (snapModelName && sel && sel.modelId !== snapModelName) model = { provider: '', providerName: '', modelId: snapModelName, modelName: snapModelName, baseURL: '' };
          // Let the site render its result panel, then save that rendered panel
          // together with its stylesheet so the local archive keeps the same look.
          let styled = null;
          let styledError = null;
          if (webview && ready && snapshot && isTerminalStatus(snapshot.status)) {
            for (let attempt = 0; attempt < 16; attempt++) {
              await sleep(attempt === 0 ? 1200 : 700);
              if (!webview || !ready) break;
              const cap = await captureStyledReport();
              if (cap && cap.ok && !cap.fallback) {
                styled = { schemaVersion: 1, capturedAt: cap.capturedAt, title: cap.title, url: cap.url, html: cap.html, css: cap.css, text: cap.text, htmlLength: cap.htmlLength, cssLength: cap.cssLength };
                break;
              }
              if (cap && !cap.ok) styledError = cap.error || 'capture-failed';
            }
          }
          const record = { schemaVersion: 1, jobId: jobId, model: model, mode: (snapshot && snapshot.mode) || modeHint, status: snapshot && snapshot.status, startedAt: snapshot && snapshot.startedAt || null, finishedAt: snapshot && snapshot.finishedAt || null, snapshot: snapshot };
          if (styled) record.styled = styled;
          let lastError = null;
          for (let attempt = 0; attempt < 2; attempt++) {
            try {
              const res = await fetch(API_BASE + '/archives', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ archive: record }) });
              const json = await res.json().catch(function() { return null; });
              if (!res.ok || !json || !json.ok) throw new Error((json && json.error) || ('HTTP ' + res.status));
              savedJobs.add(jobId);
              setState({ archiveVersion: state.archiveVersion + 1, notice: '检测完成，已存档' + (styled ? '（含官网原样样式）' : '') + '：' + (model.modelName || '未知模型') + (!styled && styledError ? '；样式捕获失败：' + styledError : ''), noticeKind: 'ok' });
              return;
            } catch (e) {
              lastError = e;
              if (attempt === 0) await new Promise(function(resolve) { setTimeout(resolve, 800); });
            }
          }
          setNotice('检测完成，但存档失败：' + msgOf(lastError), 'error');
        } finally {
          savingJobs.delete(jobId);
        }
      }

      async function handleEvents(events) {
        for (const ev of events) {
          if (!ev || typeof ev !== 'object') continue;
          if (ev.kind === 'start-request') {
            pendingStartAt = Date.now();
            notifyJobs();
          } else if (ev.kind === 'start') {
            pendingStartAt = 0;
            const d = ev.data || {};
            const mode = d.mode || (d.snapshot && d.snapshot.mode) || modeFromPath(ev.path);
            if (ev.status >= 200 && ev.status < 300 && d.jobId) {
              const snapStatus = d.snapshot && d.snapshot.status;
              if (d.snapshot && isTerminalStatus(snapStatus)) {
                jobs.set(d.jobId, { jobId: d.jobId, mode: mode, status: snapStatus, startedAt: Date.now(), lastUpdate: Date.now() });
                notifyJobs();
                await finalizeArchive(d.jobId, d.snapshot, mode);
                jobs.delete(d.jobId);
                notifyJobs();
              } else {
                jobs.set(d.jobId, { jobId: d.jobId, mode: mode, status: d.status || snapStatus || 'queued', progressPercent: d.progressPercent, startedAt: Date.now(), lastUpdate: Date.now() });
                notifyJobs();
              }
            } else {
              setNotice('检测启动失败，请查看网站提示', 'error');
              notifyJobs();
            }
          } else if (ev.kind === 'job-progress' || ev.kind === 'job') {
            const d = ev.data || {};
            const jobId = d.jobId || ev.jobId || idFromJobPath(ev.path);
            const job = jobs.get(jobId);
            if (!job) continue;
            if (ev.kind === 'job') {
              job.status = d.status || 'completed';
              job.lastUpdate = Date.now();
              notifyJobs();
              await finalizeArchive(jobId, d, job.mode);
              jobs.delete(jobId);
              notifyJobs();
            } else {
              job.status = d.status || job.status;
              job.progressPercent = d.progressPercent;
              job.currentStep = d.currentStep;
              job.lastUpdate = Date.now();
              notifyJobs();
            }
          }
        }
        if (!panelVisible && webview && jobs.size === 0 && !(pendingStartAt && Date.now() - pendingStartAt < 60000)) {
          await releaseGuest('检测结束');
        }
      }

      async function tick() {
        if (disposed || !webview || !ready) return;
        syncBounds();
        if (!webview || !ready || !historyChecked) return;
        if (!hookReady) {
          hookReady = await installHook();
          if (!hookReady || !webview) return;
        }
        if (polling) return;
        polling = true;
        try {
          const code = "(function(){var h=window.__DSH_MODEL_TEST_HOOK__;if(!h||!Array.isArray(h.events))return [];return h.events.splice(0,h.events.length);})()";
          const events = await webview.executeJavaScript(code);
          if (Array.isArray(events) && events.length) await handleEvents(events);
        } catch (e) {
          /* navigation in progress */
        } finally {
          polling = false;
        }
        if (!disposed && webview && ready && Date.now() - lastHistoryReadAt > 1200) {
          lastHistoryReadAt = Date.now();
          syncSiteHistoryFromGuest(false).catch(function() {});
        }
        if (!disposed && webview && !panelVisible && !detectionRunning()) {
          await releaseGuest('释放页面');
        }
      }

      function reload() {
        if (disposed) return;
        if (webview && ready) {
          try { webview.reload(); } catch (e) {}
          if (selected) reapplySelection();
        } else {
          releaseGuest('重新加载').then(function() { if (panelVisible) ensureGuest(); });
        }
      }

      function dispose() {
        if (disposed) return;
        disposed = true;
        if (boundsTimer) { clearInterval(boundsTimer); boundsTimer = null; }
        if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
        clearTimeout(applyTimer);
        try { window.removeEventListener('resize', onWindowResize); } catch (e) {}
        try { if (resizeObs) resizeObs.disconnect(); } catch (e) {}
        resizeObs = null;
        const el = webview; const id = lease; const br = bridge || getBridge();
        try { if (el && ready) el.executeJavaScript('(' + dmtReadSiteHistory.toString() + ')()').then(function(value) { if (typeof value === 'string') persistSiteHistory(value).catch(function() {}); }).catch(function() {}); } catch (e) {}
        webview = null; lease = null;
        if (el) { try { el.remove(); } catch (e) {} }
        if (id && br && typeof br.release === 'function') { try { br.release(id).catch(function() {}); } catch (e) {} }
        if (holder) { try { holder.remove(); } catch (e) {} holder = null; }
        listeners.clear();
      }

      return { getSnapshot: getSnapshot, subscribe: subscribe, attachAnchor: attachAnchor, detachAnchor: detachAnchor, loadModels: loadModels, selectModel: selectModel, reload: reload, dispose: dispose };
    }

    /* ---- React view ---- */
    function ModelTestPage(props) {
      const controller = props.controller;
      const [ctl, setCtl] = React.useState(function() { return controller.getSnapshot(); });
      const anchorRef = React.useRef(null);
      const [archives, setArchives] = React.useState([]);
      const [archivesLoading, setArchivesLoading] = React.useState(false);
      const [archivesError, setArchivesError] = React.useState(null);
      const [archivesDir, setArchivesDir] = React.useState('');
      const [drawerOpen, setDrawerOpen] = React.useState(false);
      const [detail, setDetail] = React.useState(null);
      const [detailView, setDetailView] = React.useState('styled');
      const [detailLoading, setDetailLoading] = React.useState(false);
      const [compareIds, setCompareIds] = React.useState([]);
      const [compareOpen, setCompareOpen] = React.useState(false);
      const [archivesNotice, setArchivesNotice] = React.useState(null);

      React.useEffect(function() {
        const unsub = controller.subscribe(function() { setCtl(controller.getSnapshot()); });
        return unsub;
      }, [controller]);

      React.useEffect(function() {
        const el = anchorRef.current;
        if (!el) return undefined;
        controller.attachAnchor(el);
        return function() { controller.detachAnchor(el); };
      }, [controller]);

      React.useEffect(function() { controller.loadModels(false); }, [controller]);

      const loadArchives = React.useCallback(async function() {
        setArchivesLoading(true);
        setArchivesError(null);
        try {
          const res = await fetch(API_BASE + '/archives', { headers: { accept: 'application/json' }, cache: 'no-store' });
          const json = await res.json().catch(function() { return null; });
          if (!res.ok || !json || !json.ok) throw new Error((json && json.error) || ('HTTP ' + res.status));
          setArchives(Array.isArray(json.archives) ? json.archives : []);
          setArchivesDir(json.dataDir || '');
        } catch (e) {
          setArchivesError(msgOf(e));
        } finally {
          setArchivesLoading(false);
        }
      }, []);

      React.useEffect(function() { loadArchives(); }, [loadArchives, ctl.archiveVersion]);

      const selectedValue = ctl.selected ? JSON.stringify([ctl.selected.provider, ctl.selected.modelId]) : '';

      function onSelectChange(event) {
        const raw = event.target.value;
        if (!raw) { controller.selectModel('', ''); return; }
        try {
          const pair = JSON.parse(raw);
          controller.selectModel(pair[0], pair[1]);
        } catch (e) {}
      }

      async function loadDetail(id) {
        setDetailLoading(true);
        setCompareOpen(false);
        setArchivesNotice(null);
        try {
          const res = await fetch(API_BASE + '/archives/detail?id=' + encodeURIComponent(id), { headers: { accept: 'application/json' }, cache: 'no-store' });
          const json = await res.json().catch(function() { return null; });
          if (!res.ok || !json || !json.ok) throw new Error((json && json.error) || ('HTTP ' + res.status));
          setDetail(json.archive);
          setDetailView(json.archive && json.archive.styled && json.archive.styled.html ? 'styled' : 'data');
        } catch (e) {
          setArchivesNotice('读取存档详情失败：' + msgOf(e));
        } finally {
          setDetailLoading(false);
        }
      }

      function toggleCompare(id, checked) {
        setCompareIds(function(prev) {
          if (!checked) return prev.filter(function(x) { return x !== id; });
          if (prev.indexOf(id) >= 0) return prev;
          const next = prev.concat([id]);
          return next.length > 2 ? next.slice(next.length - 2) : next;
        });
      }

      function openDrawer() {
        setDrawerOpen(function(open) { return !open; });
        setDetail(null);
        setCompareOpen(false);
        setArchivesNotice(null);
      }

      const compareA = compareIds.length === 2 ? archives.find(function(a) { return a.id === compareIds[0]; }) : null;
      const compareB = compareIds.length === 2 ? archives.find(function(a) { return a.id === compareIds[1]; }) : null;

      let statusText = '';
      let dotClass = '';
      if (ctl.status === 'error') { dotClass = 'error'; statusText = ctl.error || '内嵌页面出错'; }
      else if (ctl.activeJob) {
        dotClass = 'active';
        statusText = statusLabel(ctl.activeJob.status) + (typeof ctl.activeJob.progressPercent === 'number' ? ' ' + ctl.activeJob.progressPercent + '%' : '') + (ctl.keepAlive ? ' · 后台保留中' : '');
      } else if (ctl.notice) { dotClass = ctl.noticeKind === 'error' ? 'error' : ctl.noticeKind === 'ok' ? 'ready' : 'info'; statusText = ctl.notice; }
      else if (ctl.applying) { dotClass = 'loading'; statusText = '正在读取本机模型配置…'; }
      else if (ctl.keepAlive) { dotClass = 'info'; statusText = '检测进行中，页面在后台保留；完成后自动存档并释放'; }
      else if (ctl.status === 'loading') { dotClass = 'loading'; statusText = '正在加载检测页…'; }
      else if (ctl.status === 'ready') { dotClass = 'ready'; statusText = '已连接检测页'; }

      const headerTitle = compareOpen ? '检测结果对比' : detail ? '存档详情' : '检测结果存档';
      const headerSub = archivesDir ? '存档目录：' + archivesDir : '按检测时间与模型保存';

      let drawerContent;
      if (compareOpen && compareA && compareB) {
        const rows = buildCompareRows(compareA, compareB);
        drawerContent = h('div', null,
          h('div', { className: 'dmt-detail-card' },
            h('div', { className: 'dmt-detail-title' }, '对比说明'),
            h('div', { className: 'dmt-muted' }, '左侧为较早选中的存档，右侧为后选中的存档；高亮行表示两次结果不同。')
          ),
          h('table', { className: 'dmt-compare-table' },
            h('thead', null, h('tr', null,
              h('th', null, '项目'),
              h('th', null, 'A · ' + modelLabel(compareA.model) + ' · ' + formatTime(compareA.savedAt)),
              h('th', null, 'B · ' + modelLabel(compareB.model) + ' · ' + formatTime(compareB.savedAt))
            )),
            h('tbody', null, rows.map(function(row, idx) {
              return h('tr', { key: idx, className: row.changed ? 'changed' : '' },
                h('td', { className: 'dmt-compare-label' }, row.label),
                h('td', null, row.left),
                h('td', null, row.right)
              );
            }))
          )
        );
      } else if (detail) {
        const snap = detail.snapshot || {};
        const suite = snap.suite || null;
        const summary = detail.summary || {};
        const metrics = summary.metrics || {};
        const styled = detail.styled && detail.styled.html ? detail.styled : null;
        const structured = h('div', null,
          h('div', { className: 'dmt-detail-card' },
            h('div', { className: 'dmt-detail-title' }, '基本信息'),
            h('dl', { className: 'dmt-kv' },
              h('dt', null, '模型'), h('dd', null, modelLabel(detail.model)),
              h('dt', null, '检测时间'), h('dd', null, formatTime(detail.savedAt)),
              h('dt', null, '检测模式'), h('dd', null, modeLabel(detail.mode)),
              h('dt', null, '状态'), h('dd', null, statusLabel(detail.status)),
              h('dt', null, '综合结论'), h('dd', null, summary.verdictLabel || '—'),
              h('dt', null, '完成项'), h('dd', null, fmtChecks(summary)),
              h('dt', null, '接口域名'), h('dd', null, (detail.model && detail.model.endpointHost) || snap.endpointHost || '—')
            )
          ),
          summary.verdictSummary ? h('div', { className: 'dmt-detail-card' },
            h('div', { className: 'dmt-detail-title' }, '结论摘要'),
            h('div', { className: 'dmt-arch-summary' }, summary.verdictSummary)
          ) : null,
          h('div', { className: 'dmt-detail-card' },
            h('div', { className: 'dmt-detail-title' }, '各项指标'),
            h('dl', { className: 'dmt-kv' },
              h('dt', null, '首字延迟'), h('dd', null, fmtDuration(metrics.avgTtftMs)),
              h('dt', null, '平均输出速度'), h('dd', null, fmtTps(metrics.avgTps)),
              h('dt', null, '最大输出倍率'), h('dd', null, fmtRatio(metrics.maxOutputTokenRatio)),
              h('dt', null, '注入检测'), h('dd', null, metrics.injectionSummary || metrics.injectionTier || '—'),
              h('dt', null, '总耗时'), h('dd', null, fmtDuration(metrics.totalDurationMs)),
              h('dt', null, '模块结果'), h('dd', null, fmtModules(summary.modules))
            )
          ),
          suite && suite.modules ? h('div', { className: 'dmt-detail-card' },
            h('div', { className: 'dmt-detail-title' }, '各模块结果'),
            Object.keys(suite.modules).map(function(key) {
              const mod = suite.modules[key] || {};
              return h('div', { key: key, className: 'dmt-module' },
                h('div', { className: 'dmt-module-head' },
                  h('span', null, key),
                  h('span', { className: 'dmt-pill ' + (mod.status === 'completed' ? 'pass' : mod.status === 'failed' ? 'fail' : 'info') }, statusLabel(mod.status))
                ),
                mod.errorMessage ? h('div', { className: 'dmt-error', style: { marginTop: '4px' } }, mod.errorMessage) : null,
                h('details', { className: 'dmt-details' },
                  h('summary', null, '查看该模块原始结果'),
                  h('pre', null, JSON.stringify(mod.data !== undefined ? mod.data : mod, null, 2))
                )
              );
            })
          ) : null,
          h('div', { className: 'dmt-detail-card' },
            h('details', { className: 'dmt-details' },
              h('summary', null, '查看全部结果 JSON'),
              h('pre', { className: 'dmt-json' }, JSON.stringify(snap, null, 2))
            )
          )
        );
        drawerContent = h('div', null,
          styled ? h('div', { className: 'dmt-stylebar' },
            h('div', { className: 'dmt-style-hint', style: { marginBottom: 0 } }, '官网原样报告：已保存检测页当时的界面与样式'),
            h('div', { className: 'dmt-style-tabs' },
              h('button', { type: 'button', className: 'dmt-style-tab' + (detailView !== 'data' ? ' on' : ''), onClick: function() { setDetailView('styled'); } }, '官网样式'),
              h('button', { type: 'button', className: 'dmt-style-tab' + (detailView === 'data' ? ' on' : ''), onClick: function() { setDetailView('data'); } }, '结构化数据')
            )
          ) : h('div', { className: 'dmt-style-hint' }, '此存档未包含官网页面样式，以下为结构化数据。'),
          styled && detailView !== 'data'
            ? h('div', { className: 'dmt-styled-wrap' },
                h('iframe', { className: 'dmt-styled-frame', title: '官网原样检测报告', sandbox: '', srcDoc: buildStyledDoc(styled) })
              )
            : structured
        );
      } else {
        let listBody;
        if (archivesLoading && archives.length === 0) listBody = h('div', { className: 'dmt-empty' }, '正在读取存档…');
        else if (archivesError) listBody = h('div', { className: 'dmt-empty' }, h('div', { className: 'dmt-error' }, '读取存档失败：' + archivesError), h('button', { className: 'dmt-btn', style: { marginTop: '12px' }, onClick: loadArchives }, '重试'));
        else if (archivesNotice) listBody = h('div', { className: 'dmt-empty' }, h('div', { className: 'dmt-error' }, archivesNotice));
        else if (archives.length === 0) listBody = h('div', { className: 'dmt-empty' }, '还没有检测存档。', h('br'), '在网站里完成一次检测后，会自动保存到这里。');
        else {
          listBody = h('div', null, archives.map(function(a) {
            const sm = a.summary || {};
            const mm = sm.metrics || {};
            const checked = compareIds.indexOf(a.id) >= 0;
            return h('div', { key: a.id, className: 'dmt-arch-item clickable', role: 'button', tabIndex: 0, onClick: function() { loadDetail(a.id); }, onKeyDown: function(e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); loadDetail(a.id); } } },
              h('input', { type: 'checkbox', className: 'dmt-arch-check', 'aria-label': '选择用于对比', checked: checked, onClick: function(e) { e.stopPropagation(); }, onChange: function(e) { toggleCompare(a.id, e.target.checked); } }),
              h('div', { className: 'dmt-arch-main' },
                h('div', { className: 'dmt-arch-top' },
                  h('div', { className: 'dmt-arch-badges' },
                    h('span', { className: 'dmt-mode-badge ' + String(a.mode || '') }, modeLabel(a.mode)),
                    h('span', { className: 'dmt-arch-endpoint' }, (a.model && a.model.endpointHost) || '—'),
                    h('span', { className: 'dmt-arch-modeltag' }, (a.model && (a.model.modelId || a.model.modelName)) || '未知模型')
                  ),
                  h('div', { className: 'dmt-arch-time' }, formatTime(a.savedAt))
                ),
                h('div', { className: 'dmt-arch-meta' },
                  h('span', { className: 'dmt-arch-verdict ' + verdictClass(a) }, verdictText(a)),
                  typeof sm.checksTotal === 'number' ? h('span', null, '完成 ' + fmtChecks(sm) + ' 项检查') : null,
                  a.hasStyled ? h('span', { className: 'dmt-arch-styled' }, '含官网样式') : null
                ),
                sm.verdictSummary ? h('div', { className: 'dmt-arch-summary' }, sm.verdictSummary) : null,
                h('div', { className: 'dmt-arch-metrics' },
                  typeof mm.avgTtftMs === 'number' ? h('span', null, '首字 ' + fmtDuration(mm.avgTtftMs)) : null,
                  typeof mm.avgTps === 'number' ? h('span', null, fmtTps(mm.avgTps)) : null,
                  typeof mm.totalDurationMs === 'number' ? h('span', null, '总耗时 ' + fmtDuration(mm.totalDurationMs)) : null,
                  typeof mm.maxOutputTokenRatio === 'number' ? h('span', null, '账单比 ' + fmtRatio(mm.maxOutputTokenRatio)) : null
                )
              )
            );
          }));
        }
        drawerContent = h('div', null,
          detailLoading ? h('div', { className: 'dmt-empty' }, '正在读取存档详情…') : null,
          listBody
        );
      }

      return h('div', { className: 'dmt-root' },
        h('style', null, CSS),
        h('div', { className: 'dmt-bar' },
          h('div', { className: 'dmt-brand' }, h('span', { className: 'dmt-brand-dot' }), '模型检测'),
          h('div', { className: 'dmt-picker' },
            h('select', { className: 'dmt-select', 'aria-label': '选择本机 DSH 模型', value: selectedValue, onChange: onSelectChange, disabled: ctl.modelsLoading || ctl.applying },
              h('option', { value: '' }, ctl.modelsLoading ? '正在读取本机 DSH 模型…' : '选择本机 DSH 模型…'),
              ctl.models.map(function(p) {
                return h('optgroup', { key: p.id, label: p.name + (p.configured ? '' : '（未配置可用密钥）') },
                  p.models.map(function(m) {
                    return h('option', { key: p.id + '::' + m.id, value: JSON.stringify([p.id, m.id]), disabled: !p.configured }, m.id + (m.name && m.name !== m.id ? ' — ' + m.name : ''));
                  })
                );
              })
            )
          ),
          h('div', { className: 'dmt-status', title: statusText || ctl.status },
            h('span', { className: 'dmt-dot ' + dotClass }),
            h('span', { className: 'dmt-status-text' }, statusText)
          ),
          h('div', { className: 'dmt-actions' },
            h('button', { type: 'button', className: 'dmt-btn', onClick: function() { controller.reload(); }, title: '重新加载检测页' }, '刷新'),
            h('button', { type: 'button', className: 'dmt-btn' + (drawerOpen ? ' on' : ''), onClick: openDrawer, title: '查看检测存档' }, '历史存档', h('span', { className: 'dmt-count' }, String(archives.length)))
          )
        ),
        h('div', { className: 'dmt-stage' },
          h('div', { className: 'dmt-anchor', ref: anchorRef }),
          ctl.status === 'error' ? h('div', { className: 'dmt-overlay' },
            h('div', { className: 'dmt-overlay-card' },
              h('div', { className: 'dmt-overlay-title' }, '检测页未能加载'),
              h('div', null, ctl.error || '未知错误'),
              h('button', { type: 'button', className: 'dmt-btn', style: { marginTop: '12px' }, onClick: function() { controller.reload(); } }, '重试')
            )
          ) : null,
          ctl.modelsError ? h('div', { style: { position: 'absolute', left: '12px', bottom: '10px', zIndex: 35, background: 'var(--dsw-alias-bg-layer-1,#fff)', border: '1px solid var(--dsw-alias-border-l2,#e2e8f0)', borderRadius: '10px', padding: '8px 10px', maxWidth: '78%', boxShadow: '0 6px 20px rgba(15,23,42,.10)' } },
            h('span', { className: 'dmt-error' }, '读取本机模型失败：' + ctl.modelsError),
            h('button', { type: 'button', className: 'dmt-btn', style: { marginLeft: '8px', height: '26px' }, onClick: function() { controller.loadModels(true); } }, '重试')
          ) : null,
          drawerOpen ? h('div', { className: 'dmt-drawer', role: 'dialog', 'aria-label': '检测结果存档' },
            h('div', { className: 'dmt-drawer-head' },
              h('div', null,
                h('div', { className: 'dmt-drawer-title' }, headerTitle),
                h('div', { className: 'dmt-drawer-sub' }, headerSub)
              ),
              h('button', { type: 'button', className: 'dmt-btn', onClick: openDrawer, 'aria-label': '关闭存档面板' }, '关闭')
            ),
            h('div', { className: 'dmt-drawer-body' },
              archivesNotice && (detail || compareOpen) ? h('div', { className: 'dmt-error', style: { marginBottom: '8px' } }, archivesNotice) : null,
              drawerContent
            ),
            h('div', { className: 'dmt-drawer-foot' },
              detail || compareOpen ? h('button', { type: 'button', className: 'dmt-btn', onClick: function() { setDetail(null); setCompareOpen(false); setArchivesNotice(null); } }, '返回存档列表') : null,
              (!detail && !compareOpen) ? h('button', { type: 'button', className: 'dmt-btn', disabled: compareIds.length !== 2, onClick: function() { setCompareOpen(true); setDetail(null); } }, '对比所选（' + compareIds.length + '/2）') : null,
              h('button', { type: 'button', className: 'dmt-btn', onClick: openDrawer }, '关闭')
            )
          ) : null
        )
      );
    }

    function NavIcon(props) {
      const size = props && Number.isFinite(props.size) ? props.size : 16;
      return h('svg', { viewBox: '0 0 16 16', width: size, height: size, fill: 'none', stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true', focusable: 'false', style: { display: 'block' } },
        h('path', { d: 'M2.2 3.4h11.6v7.2H2.2z' }),
        h('path', { d: 'M5.4 13.2h5.2M8 10.6v2.6' }),
        h('path', { d: 'M4.4 6.8l1.3 1.3 2.1-2.3M9.3 6.4h2.2' })
      );
    }

    function apply(ctx) {
      if (!ctx || !ctx.slots) return;
      const controller = createController();
      ctx.effect(function() {
        const disposers = [];
        disposers.push(ctx.slots.inject('sidebar.panellist', function() {
          return ctx.slots.register({ name: 'sidebar.panellist', id: PANEL_ID, order: 45, label: function() { return '模型检测'; } }, NavIcon);
        }));
        disposers.push(ctx.slots.inject('main', function() {
          return ctx.slots.register({ name: 'main', key: PANEL_ID, inject: function() { return { controller: controller }; } }, ModelTestPage);
        }));
        return function() {
          for (const dispose of disposers.splice(0)) { try { dispose(); } catch (e) {} }
          try { controller.dispose(); } catch (e) {}
        };
      }, 'dsh-model-test: panel');
    }

    return {
      inject: ['slots'],
      apply: apply,
      __test: {
        createController: createController,
        dmtInstallHook: dmtInstallHook,
        dmtFillForm: dmtFillForm,
        dmtReadSiteHistory: dmtReadSiteHistory,
        dmtRestoreSiteHistory: dmtRestoreSiteHistory,
        dmtCaptureReport: dmtCaptureReport,
        buildStyledDoc: buildStyledDoc,
        buildCompareRows: buildCompareRows,
        modeLabel: modeLabel,
        formatTime: formatTime,
        fmtDuration: fmtDuration
      }
    };
  }
});
