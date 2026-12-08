// OMAG staff dashboard. Sign-in is Cognito's hosted page (authorization code + PKCE);
// data comes from GET /admin/scans, which the API only serves to signed-in admins.
// All scan data is rendered with textContent, never innerHTML.
(function () {
  var app = document.getElementById('app');
  var account = document.getElementById('account');
  var AUTH = window.OMAG_A11Y_AUTH || {};
  var API = window.OMAG_A11Y_API;
  var REDIRECT = location.origin + location.pathname;
  var memory = {};
  var DAY = 86400000;

  // ---------- small helpers ----------
  function store(k, v) { try { if (v == null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, v); } catch (e) { if (v == null) delete memory[k]; else memory[k] = v; } }
  function load(k) { try { return sessionStorage.getItem(k); } catch (e) { return memory[k] || null; } }

  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v == null || v === false) return;
      if (k === 'class') n.className = v;
      else if (k === 'text') n.textContent = v;
      else if (k.slice(0, 2) === 'on') n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v === true ? '' : v);
    });
    (kids || []).forEach(function (c) {
      if (c == null || c === false) return;
      n.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
    });
    return n;
  }
  function fmtDate(iso) { try { return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }); } catch (e) { return iso || ''; } }
  function daysAgo(iso) { return Math.floor((Date.now() - new Date(iso).getTime()) / DAY); }
  function b64url(bytes) { return btoa(String.fromCharCode.apply(null, new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
  function randomString() { var a = new Uint8Array(32); crypto.getRandomValues(a); return b64url(a); }
  function claims(jwt) { try { return JSON.parse(atob(jwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); } catch (e) { return {}; } }

  // ---------- sign-in ----------
  async function signIn() {
    var verifier = randomString();
    var state = randomString();
    store('pkce_verifier', verifier);
    store('pkce_state', state);
    var challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
    location.href = 'https://' + AUTH.domain + '/oauth2/authorize?' + new URLSearchParams({
      response_type: 'code', client_id: AUTH.clientId, redirect_uri: REDIRECT, scope: 'openid email',
      code_challenge_method: 'S256', code_challenge: challenge, state: state,
    });
  }

  function signOut() {
    store('id_token', null);
    location.href = 'https://' + AUTH.domain + '/logout?' + new URLSearchParams({ client_id: AUTH.clientId, logout_uri: REDIRECT });
  }

  async function finishSignIn(code, state) {
    if (!state || state !== load('pkce_state')) throw new Error('Sign-in could not be verified. Please try again.');
    var res = await fetch('https://' + AUTH.domain + '/oauth2/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'authorization_code', client_id: AUTH.clientId, code: code, redirect_uri: REDIRECT, code_verifier: load('pkce_verifier') || '' }),
    });
    var data = await res.json();
    if (!res.ok || !data.id_token) throw new Error('Sign-in failed. Please try again.');
    store('id_token', data.id_token);
    store('pkce_verifier', null);
    store('pkce_state', null);
    history.replaceState(null, '', REDIRECT);
  }

  function currentToken() {
    var t = load('id_token');
    if (!t) return null;
    var c = claims(t);
    if (!c.exp || c.exp * 1000 < Date.now() + 60000) { store('id_token', null); return null; }
    return t;
  }

  function showSignIn(message) {
    account.replaceChildren();
    app.replaceChildren(el('section', { class: 'card', style: 'max-width:560px;margin:40px auto;display:flex;flex-direction:column;gap:14px' }, [
      el('h1', { style: 'font-size:30px', text: 'Staff dashboard' }),
      el('p', { class: 'lead', text: 'Track which member towns have checked their websites, who is improving, and the most common problems across members.' }),
      message ? el('div', { class: 'error', role: 'alert', text: message }) : null,
      el('div', {}, [el('button', { class: 'btn btn-primary', type: 'button', text: 'Sign in with your OMAG staff account', onclick: signIn })]),
      el('p', { class: 'muted', style: 'margin:0;font-size:14px', text: 'For OMAG staff only. Ask the dashboard administrator for access.' }),
    ]));
  }

  // ---------- data shaping ----------
  function buildTowns(scans) {
    var bySite = {};
    scans.filter(function (s) { return s.status === 'done' && s.site; }).forEach(function (s) {
      (bySite[s.site] = bySite[s.site] || []).push(s);
    });
    return Object.keys(bySite).map(function (site) {
      var list = bySite[site].sort(function (a, b) { return a.createdAt < b.createdAt ? -1 : 1; });
      var first = list[0];
      var latest = list[list.length - 1];
      var kinds = (latest.findingSummary || []).length;
      var firstKinds = (first.findingSummary || []).length;
      var quick = (latest.findingSummary || []).filter(function (f) { return f.e === 'easy'; }).length;
      var st = latest.stats || {};
      var age = daysAgo(latest.createdAt);
      var status;
      if (list.length === 1) status = 'First scan';
      else if (kinds < firstKinds) status = 'Improving';
      else if (kinds > firstKinds) status = 'More problems';
      else status = 'No change';
      var followUp = kinds > 0 && age > 90;
      var name = null;
      list.forEach(function (s) { if (s.orgName) name = s.orgName; });
      return {
        site: site,
        name: name || site,
        population: latest.population === 'large' ? '50,000+' : 'Under 50,000',
        firstScanned: first.createdAt,
        lastScanned: latest.createdAt,
        scans: list.length,
        kinds: kinds,
        change: kinds - firstKinds,
        quick: quick,
        pdfs: (st.pdfsUnreadable || 0) + (st.pdfsUntagged || 0),
        status: status,
        followUp: followUp,
        latestId: latest.id,
        contact: latest.email || '',
        latestFindings: latest.findingSummary || [],
      };
    });
  }

  function commonProblems(towns) {
    var counts = {};
    towns.forEach(function (t) {
      t.latestFindings.forEach(function (f) {
        var c = counts[f.r] = counts[f.r] || { title: f.t, towns: 0, effort: f.e };
        c.towns += 1;
        c.title = f.t;
      });
    });
    return Object.keys(counts).map(function (k) { return counts[k]; })
      .sort(function (a, b) { return b.towns - a.towns; }).slice(0, 10);
  }

  // ---------- rendering ----------
  function tile(n, label, sub) {
    return el('div', { class: 'card tile' }, [el('div', { class: 'n', text: String(n) }), el('div', { class: 'label', text: label }), el('div', { class: 'sub', text: sub })]);
  }

  function statusChip(t) {
    var map = { 'Improving': 'chip-easy', 'First scan': 'chip-medium', 'No change': 'chip-medium', 'More problems': 'chip-vendor' };
    return el('span', {}, [
      el('span', { class: 'chip ' + (map[t.status] || 'chip-medium'), text: t.status }),
      t.followUp ? el('span', { class: 'chip chip-followup', style: 'margin-left:6px', text: 'Follow up' }) : null,
    ]);
  }

  function changeText(t) {
    if (t.scans === 1) return '—';
    if (t.change < 0) return (-t.change) + ' fewer';
    if (t.change > 0) return t.change + ' more';
    return 'Same';
  }

  var COLUMNS = [
    ['name', 'Town'],
    ['status', 'Status'],
    ['kinds', 'Kinds of problems'],
    ['change', 'Since first scan'],
    ['quick', 'Quick fixes left'],
    ['pdfs', 'PDFs with problems'],
    ['lastScanned', 'Last checked'],
    ['scans', 'Scans'],
  ];

  function townsTable(towns) {
    var sortKey = 'lastScanned';
    var dir = -1;
    var query = '';
    var tbody = el('tbody');
    var headCells = {};

    function rows() {
      var q = query.toLowerCase();
      var list = towns.filter(function (t) { return !q || t.name.toLowerCase().indexOf(q) >= 0 || t.site.indexOf(q) >= 0; });
      list.sort(function (a, b) {
        var x = a[sortKey], y = b[sortKey];
        if (typeof x === 'string') return dir * x.localeCompare(y);
        return dir * (x - y);
      });
      tbody.replaceChildren.apply(tbody, list.map(function (t) {
        return el('tr', {}, [
          el('td', {}, [el('div', { style: 'font-weight:600', text: t.name }), el('div', { class: 'muted', style: 'font-size:13px', text: t.site + ' · ' + t.population })]),
          el('td', {}, [statusChip(t)]),
          el('td', { text: String(t.kinds) }),
          el('td', { text: changeText(t) }),
          el('td', { text: String(t.quick) }),
          el('td', { text: String(t.pdfs) }),
          el('td', { text: fmtDate(t.lastScanned) }),
          el('td', { text: String(t.scans) }),
          el('td', {}, [
            el('a', { href: 'report.html?id=' + encodeURIComponent(t.latestId), target: '_blank', rel: 'noopener', text: 'Latest report' }),
            t.contact ? el('div', { class: 'muted', style: 'font-size:13px;word-break:break-all', text: t.contact }) : null,
          ]),
        ]);
      }));
      if (!list.length) tbody.appendChild(el('tr', {}, [el('td', { colspan: '9', class: 'muted', text: towns.length ? 'No towns match your search.' : 'No finished scans yet.' })]));
      Object.keys(headCells).forEach(function (k) {
        headCells[k].setAttribute('aria-sort', k === sortKey ? (dir === 1 ? 'ascending' : 'descending') : 'none');
      });
    }

    var head = el('tr', {}, COLUMNS.map(function (c) {
      var th = el('th', { scope: 'col' }, [el('button', { type: 'button', class: 'sort', text: c[1], onclick: function () {
        if (sortKey === c[0]) dir = -dir; else { sortKey = c[0]; dir = typeof towns[0]?.[c[0]] === 'string' && c[0] !== 'lastScanned' ? 1 : -1; }
        rows();
      } })]);
      headCells[c[0]] = th;
      return th;
    }).concat([el('th', { scope: 'col', text: 'Report and contact' })]));

    var search = el('input', { type: 'search', id: 'town-search', placeholder: 'Search towns', style: 'max-width:320px', oninput: function (e) { query = e.target.value; rows(); } });
    rows();
    return el('section', { class: 'card', style: 'display:flex;flex-direction:column;gap:14px' }, [
      el('div', { class: 'section-head' }, [
        el('h2', { text: 'Member towns' }),
        el('div', { class: 'actions' }, [
          el('label', { for: 'town-search', class: 'skip', text: 'Search towns' }),
          search,
          el('button', { type: 'button', class: 'btn btn-secondary btn-small', text: 'Download CSV', onclick: function () { downloadCsv(towns); } }),
        ]),
      ]),
      el('p', { class: 'muted', style: 'margin:0;font-size:14px', text: '"Follow up" means problems remain and the town hasn\'t re-checked in over 90 days. Click a column name to sort.' }),
      el('div', { class: 'table-wrap' }, [el('table', {}, [el('thead', {}, [head]), tbody])]),
    ]);
  }

  function problemsChart(problems, townCount) {
    if (!problems.length) return null;
    return el('section', { class: 'card', style: 'display:flex;flex-direction:column;gap:12px' }, [
      el('h2', { text: 'Most common problems across members' }),
      el('p', { class: 'muted', style: 'margin:0;font-size:14px', text: 'Share of towns whose latest scan has each problem. Good candidates for training sessions, newsletter tips or a how-to video.' }),
      el('ul', { class: 'bars' }, problems.map(function (p) {
        var pct = Math.round((p.towns / townCount) * 100);
        return el('li', {}, [
          el('div', { class: 'bar-label' }, [el('span', { text: p.title }), el('span', { class: 'muted', text: p.towns + ' of ' + townCount + ' towns (' + pct + '%)' })]),
          el('div', { class: 'bar', 'aria-hidden': 'true' }, [el('div', { style: 'width:' + Math.max(pct, 2) + '%' })]),
        ]);
      })),
    ]);
  }

  function money(n) {
    if (!n) return '$0.00';
    return '$' + n.toFixed(n < 0.01 ? 4 : n < 1 ? 3 : 2);
  }
  function compact(n) { return n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'K' : String(n); }

  function aiState(s) {
    var u = s.aiUsage;
    if (!u) return { text: '—', note: 'Before usage tracking' };
    if (u.enabled === false) return { text: 'Off', note: 'AI was turned off' };
    if (!u.calls) return { text: 'Not needed', note: 'Nothing for AI to review' };
    if (u.failures === u.calls) return { text: 'Failed', note: 'Report went out without AI suggestions' };
    if (u.failures) return { text: 'Partly failed', note: u.failures + ' of ' + u.calls + ' AI requests failed' };
    return { text: 'OK', note: money(u.costUsd) };
  }

  function priceLine(pr) {
    if (!pr) return el('p', { class: 'muted', style: 'margin:0;font-size:14px', text: 'Price check hasn\'t run yet. Costs use the default price from template.yaml until it does (it runs after each deploy and every morning).' });
    var perM = '$' + Number(pr.inPerM).toFixed(3).replace(/0$/, '') + ' per 1M tokens in, $' + Number(pr.outPerM).toFixed(3).replace(/0$/, '') + ' per 1M tokens out';
    var changed = pr.previousInPerM != null && pr.changedAt && daysAgo(pr.changedAt) <= 60
      ? ' Price changed on ' + fmtDate(pr.changedAt) + ' (was $' + Number(pr.previousInPerM).toFixed(2) + ' / $' + Number(pr.previousOutPerM).toFixed(2) + ').' : '';
    if (pr.status !== 'ok') {
      return el('div', { class: 'error', role: 'status' }, [
        el('strong', { text: 'We couldn\'t find the current AI price on ' + fmtDate(pr.checkedAt) + '. ' }),
        'Cost estimates are using ' + perM + ' (' + pr.source + '). If AWS has changed its price list, ask your developer to check the price-check log.',
      ]);
    }
    return el('p', { class: 'muted', style: 'margin:0;font-size:14px', text: 'Price used for new scans: ' + perM + '. From the ' + pr.source + ', checked ' + fmtDate(pr.checkedAt) + '.' + changed });
  }

  function aiSection(scans, pricing) {
    var tracked = scans.filter(function (s) { return s.aiUsage; });
    var monthKey = function (iso) { return iso.slice(0, 7); };
    var thisMonth = new Date().toISOString().slice(0, 7);
    var now = tracked.filter(function (s) { return monthKey(s.createdAt) === thisMonth; });
    var sum = function (list, k) { return list.reduce(function (a, s) { return a + (s.aiUsage[k] || 0); }, 0); };
    var cost = sum(now, 'costUsd');
    var withAi = now.filter(function (s) { return s.aiUsage.calls; });
    var recentFail = tracked.filter(function (s) { return s.aiUsage.failures && daysAgo(s.createdAt) <= 7; });

    var months = {};
    tracked.forEach(function (s) {
      var m = months[monthKey(s.createdAt)] = months[monthKey(s.createdAt)] || { scans: 0, calls: 0, failures: 0, tokensIn: 0, tokensOut: 0, cost: 0 };
      m.scans += 1; m.calls += s.aiUsage.calls || 0; m.failures += s.aiUsage.failures || 0;
      m.tokensIn += s.aiUsage.inputTokens || 0; m.tokensOut += s.aiUsage.outputTokens || 0; m.cost += s.aiUsage.costUsd || 0;
    });
    var monthRows = Object.keys(months).sort().reverse().slice(0, 6);
    var monthName = function (k) { return new Date(k + '-15T12:00:00Z').toLocaleDateString('en-US', { month: 'long', year: 'numeric' }); };

    return el('section', { class: 'card', style: 'display:flex;flex-direction:column;gap:14px' }, [
      el('h2', { text: 'AI usage' }),
      priceLine(pricing),
      recentFail.length ? el('div', { class: 'error', role: 'status' }, [
        el('strong', { text: 'AI had trouble on ' + recentFail.length + (recentFail.length === 1 ? ' scan' : ' scans') + ' this week. ' }),
        'Those reports still went out, but without some or all of the AI suggestions. Most recent error: ',
        el('code', { text: recentFail[0].aiUsage.lastError || 'unknown' }),
      ]) : null,
      el('div', { class: 'tiles' }, [
        tile(money(cost), 'estimated AI cost this month', withAi.length ? 'About ' + money(cost / withAi.length) + ' per scan' : 'No AI use yet this month'),
        tile(sum(now, 'calls'), 'AI requests this month', compact(sum(now, 'inputTokens') + sum(now, 'outputTokens')) + ' tokens'),
        tile(sum(now, 'failures'), 'failed AI requests this month', sum(now, 'failures') ? 'See the warning above or the scans table' : 'Everything worked'),
      ]),
      monthRows.length ? el('div', { class: 'table-wrap' }, [el('table', {}, [
        el('thead', {}, [el('tr', {}, ['Month', 'Scans', 'AI requests', 'Failed', 'Tokens in / out', 'Estimated cost'].map(function (h) { return el('th', { scope: 'col', text: h }); }))]),
        el('tbody', {}, monthRows.map(function (k) {
          var m = months[k];
          return el('tr', {}, [el('td', { text: monthName(k) }), el('td', { text: String(m.scans) }), el('td', { text: String(m.calls) }), el('td', { text: String(m.failures) }),
            el('td', { text: compact(m.tokensIn) + ' / ' + compact(m.tokensOut) }), el('td', { text: money(m.cost) })]);
        })),
      ])]) : el('p', { class: 'muted', style: 'margin:0', text: 'No AI usage recorded yet. Usage tracking starts with scans run after December 8, 2026.' }),
      el('p', { class: 'muted', style: 'margin:0;font-size:13px', text: 'Costs are estimates: tokens used times the price at the time of each scan. Your AWS bill is the final word, and the monthly AWS budget alert still applies.' }),
    ]);
  }

  function recentScans(scans) {
    var list = scans.slice(0, 25);
    var label = { done: 'Finished', failed: 'Failed', queued: 'Waiting', scanning: 'Running', reviewing: 'Running', 'checking-pdfs': 'Running' };
    return el('section', { class: 'card', style: 'display:flex;flex-direction:column;gap:12px' }, [
      el('h2', { text: 'Recent scans' }),
      el('div', { class: 'table-wrap' }, [el('table', {}, [
        el('thead', {}, [el('tr', {}, ['Date', 'Town', 'Requested by', 'Result', 'AI', 'Report'].map(function (h) { return el('th', { scope: 'col', text: h }); }))]),
        el('tbody', {}, list.map(function (s) {
          return el('tr', {}, [
            el('td', { text: fmtDate(s.createdAt) }),
            el('td', {}, [el('div', { text: s.orgName || s.site || '' }), s.orgName ? el('div', { class: 'muted', style: 'font-size:13px', text: s.site }) : null]),
            el('td', { style: 'word-break:break-all', text: s.email || '—' }),
            el('td', {}, [el('span', { text: label[s.status] || s.status }), s.status === 'failed' && s.progress ? el('div', { class: 'muted', style: 'font-size:13px', text: s.progress }) : null]),
            (function () { var a = aiState(s); return el('td', {}, [el('div', { text: a.text }), el('div', { class: 'muted', style: 'font-size:13px', text: a.note })]); })(),
            el('td', {}, [s.status === 'done' ? el('a', { href: 'report.html?id=' + encodeURIComponent(s.id), target: '_blank', rel: 'noopener', text: 'Open' }) : el('span', { class: 'muted', text: '—' })]),
          ]);
        })),
      ])]),
    ]);
  }

  function csvCell(v) {
    var s = String(v == null ? '' : v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // keep spreadsheet apps from running it as a formula
    return '"' + s.replace(/"/g, '""') + '"';
  }

  function downloadCsv(towns) {
    var header = ['Town', 'Website', 'Population', 'Status', 'Follow up', 'Kinds of problems', 'Change since first scan', 'Quick fixes left', 'PDFs with problems', 'First checked', 'Last checked', 'Scans', 'Contact', 'Latest report'];
    var base = location.origin + location.pathname.replace(/admin\.html$/, '');
    var lines = [header.map(csvCell).join(',')].concat(towns.map(function (t) {
      return [t.name, t.site, t.population, t.status, t.followUp ? 'Yes' : 'No', t.kinds, t.scans > 1 ? t.change : '', t.quick, t.pdfs,
        fmtDate(t.firstScanned), fmtDate(t.lastScanned), t.scans, t.contact, base + 'report.html?id=' + t.latestId].map(csvCell).join(',');
    }));
    var blob = new Blob([lines.join('\r\n')], { type: 'text/csv' });
    var a = el('a', { href: URL.createObjectURL(blob), download: 'accessibility-checker-towns-' + new Date().toISOString().slice(0, 10) + '.csv' });
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  function render(data, who) {
    var scans = data.scans || [];
    var towns = buildTowns(scans);
    var month = scans.filter(function (s) { return daysAgo(s.createdAt) <= 30; });
    var improving = towns.filter(function (t) { return t.status === 'Improving'; }).length;
    var followUps = towns.filter(function (t) { return t.followUp; }).length;
    var failed = month.filter(function (s) { return s.status === 'failed'; }).length;

    account.replaceChildren(
      el('span', { style: 'color:#fff;font-size:14px', text: who }),
      el('button', { class: 'btn btn-small btn-ghost', type: 'button', text: 'Sign out', onclick: signOut, style: 'background:transparent' }),
    );

    app.replaceChildren(
      el('section', { style: 'display:flex;flex-wrap:wrap;justify-content:space-between;align-items:baseline;gap:8px' }, [
        el('h1', { style: 'font-size:34px', text: 'Website Accessibility Checker' }),
        el('div', { class: 'muted', style: 'font-size:14px', text: 'Updated ' + new Date(data.generatedAt).toLocaleString('en-US') }),
      ]),
      el('section', { class: 'tiles' }, [
        tile(towns.length, towns.length === 1 ? 'town has checked its site' : 'towns have checked their sites', 'All time'),
        tile(month.length, month.length === 1 ? 'scan in the last 30 days' : 'scans in the last 30 days', failed ? failed + ' failed' : 'None failed'),
        tile(improving, improving === 1 ? 'town is improving' : 'towns are improving', 'Fewer kinds of problems than their first scan'),
        tile(followUps, followUps === 1 ? 'town to follow up with' : 'towns to follow up with', 'Problems left, no re-check in 90+ days'),
      ]),
      townsTable(towns),
      problemsChart(commonProblems(towns), towns.length),
      aiSection(scans, data.pricing),
      recentScans(scans),
    );
  }

  async function loadDashboard(token) {
    app.replaceChildren(el('p', { class: 'muted', text: 'Loading the latest scans…' }));
    var res = await fetch(API + '/admin/scans', { headers: { authorization: 'Bearer ' + token } });
    if (res.status === 401 || res.status === 403) { store('id_token', null); return showSignIn('Your sign-in expired. Please sign in again.'); }
    var data = await res.json();
    if (!res.ok) throw new Error(data.error || 'The dashboard could not load.');
    render(data, claims(token).email || '');
  }

  // ---------- start ----------
  (async function start() {
    if (!AUTH.domain || !AUTH.clientId) {
      return app.replaceChildren(el('div', { class: 'error', text: 'Sign-in isn\'t set up yet. Run the deploy workflow so this page gets its sign-in settings.' }));
    }
    try {
      var params = new URLSearchParams(location.search);
      if (params.get('error')) { history.replaceState(null, '', REDIRECT); return showSignIn('Sign-in was cancelled or failed. Please try again.'); }
      if (params.get('code')) await finishSignIn(params.get('code'), params.get('state'));
      var token = currentToken();
      if (!token) return showSignIn();
      await loadDashboard(token);
    } catch (e) {
      showSignIn(e.message || 'Something went wrong. Please sign in again.');
    }
  })();
})();
