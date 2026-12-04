// Renders a scan report. All site-derived text goes through textContent, never innerHTML.
(function () {
  var app = document.getElementById('app');
  var params = new URLSearchParams(location.search);
  var id = params.get('id');
  var pollTimer = null;

  // ---------- tiny DOM helper ----------
  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        var v = attrs[k];
        if (v == null || v === false) return;
        if (k === 'class') n.className = v;
        else if (k === 'text') n.textContent = v;
        else if (k.slice(0, 2) === 'on') n.addEventListener(k.slice(2), v);
        else n.setAttribute(k, v === true ? '' : v);
      });
    }
    (kids || []).forEach(function (c) {
      if (c == null || c === false) return;
      n.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
    });
    return n;
  }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many || one + 's'); }
  function fmtDate(iso) {
    try { return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }); } catch (e) { return iso; }
  }
  function safeHref(u) { return /^https?:\/\//i.test(u || '') ? u : null; }
  function pageLabel(p) {
    var path = '';
    try { path = new URL(p.url).pathname; } catch (e) { path = p.url; }
    return (p.title ? p.title + ' ' : '') + '(' + (path || '/') + ')';
  }
  function badge(source) {
    return source === 'ai'
      ? el('span', { class: 'badge badge-ai', text: 'AI SUGGESTION' })
      : el('span', { class: 'badge badge-auto', text: 'AUTOMATED CHECK' });
  }
  function copyButton(text, label) {
    var b = el('button', { class: 'btn btn-primary btn-small', type: 'button', text: label || 'Copy' });
    b.addEventListener('click', function () {
      navigator.clipboard.writeText(text).then(function () {
        b.textContent = 'Copied';
        setTimeout(function () { b.textContent = label || 'Copy'; }, 2000);
      });
    });
    return b;
  }

  // ---------- loading / progress ----------
  var STAGES = [
    ['queued', 'Waiting to start'],
    ['scanning', 'Checking your pages'],
    ['checking-pdfs', 'Checking your PDFs'],
    ['reviewing', 'AI review of photos and PDFs'],
    ['done', 'Report ready'],
  ];

  function renderProgress(data) {
    var idx = Math.max(0, STAGES.findIndex(function (s) { return s[0] === data.status; }));
    var pct = Math.round(((idx + 0.5) / STAGES.length) * 100);
    app.replaceChildren(
      el('section', { class: 'card progress' }, [
        el('div', { class: 'eyebrow', text: 'Scan in progress' }),
        el('h1', { text: data.site || 'Your website' }),
        el('div', { class: 'bar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(pct), 'aria-label': 'Scan progress' }, [
          el('div', { style: 'width:' + pct + '%' }),
        ]),
        el('p', { class: 'lead', role: 'status', text: data.progress || STAGES[idx][1] }),
        el('ol', { class: 'stage-list' }, STAGES.slice(0, 4).map(function (s, i) {
          var state = i < idx ? 'done' : i === idx ? 'current' : 'todo';
          return el('li', { class: state }, [(state === 'done' ? '✓ ' : state === 'current' ? '→ ' : '○ ') + s[1]]);
        })),
        el('p', { class: 'muted', style: 'margin:0', text: 'This usually takes 5 to 10 minutes. You can leave this page open, or bookmark it and come back. If you entered an email, we\'ll send you the link too.' }),
      ]),
    );
  }

  function renderError(msg) {
    clearTimeout(pollTimer);
    app.replaceChildren(el('section', { class: 'card' }, [
      el('h1', { text: 'We couldn\'t finish this scan' }),
      el('p', { class: 'lead', style: 'margin-top:12px', text: msg }),
      el('p', {}, [el('a', { class: 'btn btn-primary', href: './', text: 'Try again' })]),
    ]));
  }

  async function poll() {
    try {
      var res = await fetch(window.OMAG_A11Y_API + '/scans/' + encodeURIComponent(id));
      var data = await res.json();
      if (!res.ok) return renderError(data.error || 'Report not found.');
      if (data.status === 'failed') return renderError(data.progress || 'The scan stopped unexpectedly.');
      if (data.status === 'done' && data.report) return renderReport(data.report);
      renderProgress(data);
    } catch (e) {
      // network blip: keep trying
    }
    pollTimer = setTimeout(poll, 5000);
  }

  // ---------- report ----------
  function vendorEmail(report) {
    var link = location.href;
    var lines = [
      'Hello,',
      '',
      'We ran an accessibility check on ' + report.site + ' through OMAG\'s Website Accessibility Checker. Under the ADA Title II web rule, our site needs to meet WCAG 2.1 AA by ' + report.deadline.label + '. Could you help us fix the items below and let us know a timeline?',
      '',
    ];
    report.findings.filter(function (f) { return f.source === 'automated'; }).slice(0, 10).forEach(function (f) {
      var where = f.pdfCount ? plural(f.pdfCount, 'PDF') : plural(f.pageCount, 'page');
      lines.push('- ' + (f.technical || f.title) + ' (' + where + (f.wcag && f.wcag.length ? ', WCAG ' + f.wcag.join(', ') : '') + ')');
    });
    lines.push('', 'The full report, with the pages and page elements affected, is here: ' + link, '', 'Thank you,');
    var body = lines.join('\n');
    if (body.length > 1800) body = body.slice(0, 1700) + '\n…\nFull report: ' + link;
    return 'mailto:?subject=' + encodeURIComponent('Website accessibility fixes for ' + report.site) + '&body=' + encodeURIComponent(body);
  }

  function pagesDetails(f) {
    if (!f.pages || !f.pages.length) return null;
    return el('details', {}, [
      el('summary', { text: 'Where: ' + plural(f.pages.length, 'page') }),
      el('ul', {}, f.pages.map(function (p) {
        var href = safeHref(p.url);
        return el('li', {}, [
          href ? el('a', { href: href, target: '_blank', rel: 'noopener', text: pageLabel(p) }) : pageLabel(p),
          p.count ? el('span', { class: 'muted', text: ' · ' + plural(p.count, 'spot') }) : null,
        ]);
      })),
    ]);
  }

  function technicalDetails(f) {
    if (!f.examples || !f.examples.length) return null;
    return el('details', {}, [
      el('summary', { text: 'Technical details for your web vendor' }),
      el('p', { style: 'margin:8px 0 0' }, [
        'Rule: ' + (f.technical || f.ruleId) + (f.wcag && f.wcag.length ? ' (WCAG ' + f.wcag.join(', ') + ')' : '') + ' ',
        safeHref(f.helpUrl) ? el('a', { href: f.helpUrl, target: '_blank', rel: 'noopener', text: 'How to fix' }) : null,
      ]),
      el('div', {}, f.examples.map(function (x) {
        return el('pre', { class: 'code', text: x.html });
      })),
    ]);
  }

  var GROUPS = [
    ['now', 'Fix now', 'Documents residents use today'],
    ['soon', 'Fix soon', 'Still relevant, used less'],
    ['archive', 'Consider archiving', 'Old documents. Moving them to a clearly marked archive page may qualify for the rule\'s archive exception.'],
  ];

  function pdfBlock(f) {
    var groups = GROUPS.map(function (g) {
      var items = f.pdfs.filter(function (p) { return p.group === g[0]; });
      if (!items.length) return null;
      return el('div', { class: 'pdf-group' }, [
        el('h4', { text: g[1] + ' · ' + items.length }),
        el('div', { class: 'muted', text: g[2] }),
        el('ul', {}, items.slice(0, 25).map(function (p) {
          var href = safeHref(p.url);
          return el('li', {}, [
            href ? el('a', { href: href, target: '_blank', rel: 'noopener', text: p.linkText || p.fileName }) : p.fileName,
            p.reason ? el('div', { class: 'muted', text: p.reason }) : null,
          ]);
        }).concat(items.length > 25 ? [el('li', { class: 'muted', text: '…and ' + (items.length - 25) + ' more' })] : [])),
      ]);
    });
    return el('div', { style: 'display:flex;flex-direction:column;gap:8px' }, [
      f.priorityByAi ? el('div', { class: 'meta' }, [badge('ai'), el('span', { class: 'muted', text: 'Sorted into groups by AI from the file names and where they\'re linked. Check the groups before you act.' })]) : null,
      el('div', { class: 'pdf-groups' }, groups),
    ]);
  }

  function altBlock(f) {
    return el('div', { style: 'display:flex;flex-direction:column;gap:12px' }, f.images.map(function (im) {
      var src = safeHref(im.src) || (/^sample\/[\w.-]+$/.test(im.src || '') ? im.src : null);
      var suggestion = im.verdict === 'decorative' ? '' : im.suggestion || '';
      return el('div', { class: 'alt-item' }, [
        src ? el('img', { src: src, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' }) : null,
        el('div', { class: 'text' }, [
          el('div', {}, [el('span', { class: 'muted', text: 'Page: ' }), safeHref(im.pageUrl) ? el('a', { href: im.pageUrl, target: '_blank', rel: 'noopener', text: im.pageTitle || im.pageUrl }) : '']),
          el('div', {}, [el('span', { class: 'muted', text: 'Current description: ' }), el('code', { text: im.alt })]),
          im.verdict === 'decorative'
            ? el('div', { text: 'Suggested: mark this image as decorative (empty alt text).' })
            : el('div', {}, [el('span', { class: 'muted', text: 'Suggested: ' }), '"' + suggestion + '"']),
          im.reason ? el('div', { class: 'muted', text: 'Why: ' + im.reason }) : null,
          suggestion ? el('div', { class: 'actions no-print' }, [copyButton(suggestion, 'Copy suggestion')]) : null,
        ]),
      ]);
    }));
  }

  function findingCard(f) {
    var where = f.pdfCount ? plural(f.pdfCount, 'PDF') : plural(f.pageCount, 'page');
    return el('article', { class: 'card finding' }, [
      el('div', { class: 'meta' }, [badge(f.source), el('span', { text: where + (f.wcag && f.wcag.length ? ' · WCAG ' + f.wcag.join(', ') : '') })]),
      el('h3', { text: f.title }),
      el('p', { text: f.why }),
      el('div', { class: 'fixbox' }, [el('strong', { text: 'How to fix: ' }), f.fix]),
      f.pdfs ? pdfBlock(f) : null,
      f.images ? altBlock(f) : null,
      f.pdfs || f.images ? null : pagesDetails(f),
      technicalDetails(f),
    ]);
  }

  function tile(n, of, label, sub) {
    return el('div', { class: 'card tile' }, [
      el('div', { class: 'n' }, [String(n), of != null ? el('small', { text: ' of ' + of }) : null]),
      el('div', { class: 'label', text: label }),
      el('div', { class: 'sub', text: sub }),
    ]);
  }

  function renderReport(r) {
    clearTimeout(pollTimer);
    var s = r.stats;
    document.title = 'Accessibility report: ' + (r.orgName || r.site) + ' | OMAG';
    var nodes = [];

    nodes.push(el('section', { class: 'hero' }, [
      el('div', { class: 'main' }, [
        el('div', { class: 'eyebrow', text: 'Accessibility report' }),
        el('h1', { text: r.orgName || r.site }),
        el('div', { class: 'muted', text: r.site + ' · Scanned ' + fmtDate(r.scannedAt) + ' · ' + plural(s.pagesScanned, 'page') + ' and ' + plural(s.pdfsChecked, 'PDF') + ' checked' }),
        el('div', { class: 'actions', style: 'margin-top:8px' }, [
          el('button', { class: 'btn btn-primary', type: 'button', text: 'Download PDF report', onclick: function () { document.querySelectorAll('details').forEach(function (d) { d.open = true; }); window.print(); } }),
          el('a', { class: 'btn btn-secondary', href: vendorEmail(r), text: 'Email fixes to our web vendor' }),
          copyButton(location.href, 'Copy report link'),
        ]),
      ]),
      el('div', { class: 'card' }, [
        el('div', { class: 'eyebrow', text: 'Your federal deadline' }),
        el('div', { class: 'big', text: r.deadline.label }),
        el('div', { class: 'muted', style: 'font-size:14px', text: 'ADA Title II web rule. ' + r.deadline.group + '. Standard: WCAG 2.1 AA. These dates may still change.' }),
      ]),
    ]));

    if (r.summary) {
      nodes.push(el('section', { class: 'card summary' }, [
        el('div', { class: 'meta' }, [badge('ai'), el('span', { class: 'muted', text: 'Overview written by AI from the results below' })]),
        el('p', { text: r.summary }),
      ]));
    }

    nodes.push(el('section', { class: 'tiles' }, [
      tile(s.problemsToFix, null, 'Problems to fix', 'Found by automated checks'),
      tile(s.aiSuggestions, null, 'Need a human look', 'AI suggestions to review'),
      tile(s.pdfsUnreadable, s.pdfsChecked, 'PDFs a screen reader can\'t read', s.pdfsUntagged ? s.pdfsUntagged + ' more have text but no structure' : 'Scanned pictures with no text'),
      tile(s.pagesPassing, s.pagesScanned, 'Pages with no problems found', 'By the automated checks'),
    ]));

    nodes.push(el('section', { class: 'card legend' }, [
      el('div', {}, [badge('automated'), 'A pass/fail rule test. Same result every time.']),
      el('div', {}, [badge('ai'), 'A judgment call. Review before you act on it.']),
    ]));

    var list = el('section', { style: 'display:flex;flex-direction:column;gap:14px' }, [
      el('div', { class: 'section-head' }, [
        el('h2', { text: r.findings.length ? 'Fix these first' : 'No problems found by the automated checks' }),
        r.findings.length ? el('div', { class: 'muted', style: 'font-size:14px', text: 'Sorted by how serious each problem is and how many pages it affects' }) : null,
      ]),
    ].concat(r.findings.map(findingCard)));
    nodes.push(list);

    nodes.push(el('section', { class: 'card' }, [
      el('details', {}, [
        el('summary', { text: 'All ' + plural(r.pages.length, 'page') + ' we checked' }),
        el('div', { class: 'table-wrap' }, [
          el('table', {}, [
            el('thead', {}, [el('tr', {}, [el('th', { text: 'Page' }), el('th', { text: 'Problems found' })])]),
            el('tbody', {}, r.pages.map(function (p) {
              var href = safeHref(p.url);
              return el('tr', {}, [
                el('td', {}, [href ? el('a', { href: href, target: '_blank', rel: 'noopener', text: pageLabel(p) }) : pageLabel(p)]),
                el('td', { text: p.issues ? String(p.issues) : 'None' }),
              ]);
            })),
          ]),
        ]),
      ]),
    ]));

    var notes = [];
    if (r.hitPageLimit) notes.push('We checked the first ' + s.pagesScanned + ' pages we found. Larger sites may have more pages with the same problems.');
    if (s.pdfsSkipped) notes.push(plural(s.pdfsSkipped, 'PDF') + ' couldn\'t be downloaded or opened and weren\'t checked.');
    notes.push('This report is a risk-reduction tool from OMAG, not a legal certification of compliance. Automated checks catch only part of what WCAG covers, and AI suggestions should be reviewed by a person. Things like keyboard navigation, video captions and plain language still need a human review.');
    nodes.push(el('footer', { class: 'disclaimer' }, notes.map(function (t) { return el('p', { style: 'margin:0 0 8px', text: t }); })));

    app.replaceChildren.apply(app, nodes);
  }

  // ---------- start ----------
  if (!id) {
    renderError('This link is missing its report ID. Start a new scan from the home page.');
  } else if (id === 'sample') {
    fetch('sample-report.json').then(function (r) { return r.json(); }).then(renderReport).catch(function () { renderError('Sample report not found.'); });
  } else {
    poll();
  }
})();
