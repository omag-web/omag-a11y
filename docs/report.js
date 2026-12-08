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
      ? el('span', { class: 'badge badge-ai', text: 'AI suggestion: please double-check' })
      : el('span', { class: 'badge badge-auto', text: 'Checked by computer' });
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
    ['scanning', 'Checking your pages and PDFs'],
    ['reviewing', 'AI review of photos and PDFs'],
    ['done', 'Report ready'],
  ];

  var TIPS = [
    'While you wait: about 1 in 4 American adults has some kind of disability.',
    'While you wait: describing a picture usually takes less than a minute in your website editor.',
    'While you wait: documents saved straight from Word as a PDF are far easier to fix than scanned paper.',
    'While you wait: problems that appear on many pages often come from one setting, so one fix clears them all.',
  ];
  var tipIndex = 0;

  function renderProgress(data) {
    var idx = Math.max(0, STAGES.findIndex(function (s) { return s[0] === data.status; }));
    var pct = Math.round(((idx + 0.5) / STAGES.length) * 100);
    tipIndex = (tipIndex + 1) % TIPS.length;
    app.replaceChildren(
      el('section', { class: 'progress' }, [
        el('h1', { text: 'Checking ' + (data.site || 'your website') }),
        el('p', { class: 'lead', text: 'This usually takes 5 to 10 minutes. Keep this page open, or bookmark it and come back. If you gave us an email, we\'ll send you the link too.' }),
        el('div', { class: 'bar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(pct), 'aria-label': 'Scan progress' }, [
          el('div', { style: 'width:' + pct + '%' }),
        ]),
        el('ol', { class: 'stage-list' }, STAGES.slice(0, STAGES.length - 1).map(function (s, i) {
          var state = i < idx ? 'done' : i === idx ? 'current' : 'todo';
          return el('li', { class: state }, [s[1], state === 'done' ? el('span', { class: 'skip', text: ' (done)' }) : state === 'current' ? el('span', { class: 'skip', text: ' (in progress)' }) : null]);
        })),
        el('p', { role: 'status', class: 'skip', text: data.progress || STAGES[idx][1] }),
        el('p', { class: 'wait-tip', text: TIPS[tipIndex] }),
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
  var EFFORT = {
    easy: { label: 'Quick fix', cls: 'chip-easy', hint: 'Usually a few minutes in your website editor' },
    medium: { label: 'Takes some time', cls: 'chip-medium', hint: 'No special skills needed, just some time' },
    vendor: { label: 'Ask your web vendor', cls: 'chip-vendor', hint: 'Needs whoever built or hosts your website' },
  };
  var OWNER = {
    you: 'You can likely fix this yourself.',
    either: 'You can try this yourself, or hand it to your web vendor.',
    vendor: 'Send this to whoever built or hosts your website (your "web vendor").',
  };

  function isVendorItem(f) { return f.owner === 'vendor' || f.effort === 'vendor'; }

  function vendorEmail(report) {
    var link = location.href.split('#')[0];
    var lines = [
      'Hello,',
      '',
      'We checked ' + report.site + ' with OMAG\'s Website Accessibility Checker. A federal rule (ADA Title II) requires our website to meet the WCAG 2.1 AA accessibility standard by ' + report.deadline.label + '.',
      '',
      'Could you help us fix the items below and let us know a timeline?',
      '',
    ];
    report.findings.filter(function (f) { return f.source === 'automated'; }).slice(0, 12).forEach(function (f, i) {
      var where = f.pdfCount ? plural(f.pdfCount, 'PDF') : plural(f.pageCount, 'page');
      lines.push((i + 1) + '. ' + f.title + ' (' + where + ')');
      if (f.technical || (f.wcag && f.wcag.length)) lines.push('   Technical: ' + (f.technical || f.ruleId) + (f.wcag && f.wcag.length ? ' [WCAG ' + f.wcag.join(', ') + ']' : ''));
    });
    lines.push('', 'The full report lists every page affected, with the code involved, under "For your web vendor":', link, '', 'Thank you,');
    var body = lines.join('\n');
    if (body.length > 1800) body = body.slice(0, 1650) + '\n…\n\nFull report: ' + link;
    return 'mailto:?subject=' + encodeURIComponent('Website accessibility fixes for ' + report.site) + '&body=' + encodeURIComponent(body);
  }

  function pagesDetails(f) {
    if (!f.pages || !f.pages.length) return null;
    return el('details', {}, [
      el('summary', { text: 'See where we found this (' + plural(f.pages.length, 'page') + ')' }),
      el('ul', {}, f.pages.map(function (p) {
        var href = safeHref(p.url);
        return el('li', {}, [
          href ? el('a', { href: href, target: '_blank', rel: 'noopener noreferrer', text: pageLabel(p) }) : pageLabel(p),
          p.count > 1 ? el('span', { class: 'muted', text: ' (' + p.count + ' spots on this page)' }) : null,
        ]);
      })),
    ]);
  }

  function technicalDetails(f) {
    if (!f.technical && !(f.examples && f.examples.length)) return null;
    return el('details', { class: 'vendor-details' }, [
      el('summary', { text: 'For your web vendor: technical details' }),
      el('p', { style: 'margin:8px 0 0' }, [
        'Check: ' + (f.technical || f.ruleId) + (f.wcag && f.wcag.length ? ' (WCAG ' + f.wcag.join(', ') + ')' : '') + ' ',
        safeHref(f.helpUrl) ? el('a', { href: f.helpUrl, target: '_blank', rel: 'noopener noreferrer', text: 'Developer guidance' }) : null,
      ]),
      f.examples && f.examples.length ? el('p', { class: 'muted', style: 'margin:8px 0 0', text: 'Examples of the page code involved:' }) : null,
      el('div', {}, (f.examples || []).map(function (x) {
        return el('pre', { class: 'code', text: x.html });
      })),
    ]);
  }

  var GROUPS = [
    ['now', 'Fix these first', 'Documents residents use today, like current agendas, forms and fee schedules'],
    ['soon', 'Fix these next', 'Still useful, but used less often'],
    ['archive', 'Consider moving to an archive page', 'Old documents. Moving them to a page clearly labeled "Archive" may mean you don\'t have to fix them.'],
  ];

  function pdfBlock(f) {
    var groups = GROUPS.map(function (g) {
      var items = f.pdfs.filter(function (p) { return p.group === g[0]; });
      if (!items.length) return null;
      return el('div', { class: 'pdf-group' }, [
        el('h4', { text: g[1] + ' (' + items.length + ')' }),
        el('div', { class: 'muted', text: g[2] }),
        el('ul', {}, items.slice(0, 25).map(function (p) {
          var href = safeHref(p.url);
          return el('li', {}, [
            href ? el('a', { href: href, target: '_blank', rel: 'noopener noreferrer', text: p.linkText || p.fileName }) : p.fileName,
            p.reason ? el('div', { class: 'muted', text: p.reason }) : null,
          ]);
        }).concat(items.length > 25 ? [el('li', { class: 'muted', text: '…and ' + (items.length - 25) + ' more' })] : [])),
      ]);
    });
    return el('div', { class: 'block' }, [
      el('h4', { class: 'block-title', text: 'Your PDF documents, sorted by what to do first' }),
      f.priorityByAi ? el('div', { class: 'meta' }, [badge('ai'), el('span', { class: 'muted', text: 'AI sorted these by their names and where they\'re linked. Move any that are in the wrong group.' })]) : null,
      el('div', { class: 'pdf-groups' }, groups),
    ]);
  }

  function altBlock(f) {
    return el('div', { class: 'block' }, [el('h4', { class: 'block-title', text: 'The pictures and our suggested descriptions' })].concat(f.images.map(function (im) {
      // only https images (no mixed content); bundled sample images are relative paths
      var src = /^https:\/\//i.test(im.src || '') ? im.src : (/^sample\/[\w.-]+$/.test(im.src || '') ? im.src : null);
      var suggestion = im.verdict === 'decorative' ? '' : im.suggestion || '';
      return el('div', { class: 'alt-item' }, [
        src ? el('img', { src: src, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' }) : null,
        el('div', { class: 'text' }, [
          el('div', {}, [el('span', { class: 'muted', text: 'On the page: ' }), safeHref(im.pageUrl) ? el('a', { href: im.pageUrl, target: '_blank', rel: 'noopener noreferrer', text: im.pageTitle || im.pageUrl }) : '']),
          el('div', {}, [el('span', { class: 'muted', text: 'Description now: ' }), el('span', { class: 'quote', text: '"' + im.alt + '"' })]),
          im.verdict === 'decorative'
            ? el('div', {}, [el('strong', { text: 'Suggestion: ' }), 'This picture looks like decoration only. Mark it as "decorative" in your editor.'])
            : el('div', {}, [el('strong', { text: 'Suggested description: ' }), el('span', { class: 'quote', text: '"' + suggestion + '"' })]),
          im.reason ? el('div', { class: 'muted', text: 'Why: ' + im.reason }) : null,
          suggestion ? el('div', { class: 'actions no-print' }, [copyButton(suggestion, 'Copy suggestion')]) : null,
        ]),
      ]);
    })));
  }

  var ICONS = {
    easy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12 5 5 9-10"/></svg>',
    medium: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>',
    vendor: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.5 6.5a4 4 0 0 0-5.2 5.2L4 17v3h3l5.3-5.3a4 4 0 0 0 5.2-5.2l-2.6 2.6-2.4-.6-.6-2.4z"/></svg>',
  };
  function svgIcon(markup) {
    // static, trusted icon markup (never report data)
    var t = document.createElement('template');
    t.innerHTML = markup;
    return t.content.firstChild;
  }

  function effortChip(f) {
    var e = EFFORT[f.effort];
    return e ? el('span', { class: 'chip ' + e.cls, title: e.hint }, [svgIcon(ICONS[f.effort]), e.label]) : null;
  }

  // ---------- "mark as done" (saved in this browser only) ----------
  var doneKey = null;
  var done = {};
  function loadDone(id) {
    doneKey = 'omag-a11y-done:' + id;
    try { done = JSON.parse(localStorage.getItem(doneKey) || '{}') || {}; } catch (e) { done = {}; }
  }
  function saveDone() { try { localStorage.setItem(doneKey, JSON.stringify(done)); } catch (e) { /* storage blocked: keep in memory */ } }
  function updateDoneUi(total) {
    var n = Object.keys(done).filter(function (k) { return done[k]; }).length;
    document.querySelectorAll('[data-done-count]').forEach(function (x) { x.textContent = n + ' of ' + total + ' done'; });
    document.querySelectorAll('[data-done-bar]').forEach(function (x) { x.style.width = (total ? Math.round((n / total) * 100) : 0) + '%'; });
    document.querySelectorAll('[data-done-meter]').forEach(function (x) { x.setAttribute('aria-valuenow', String(n)); });
    document.querySelectorAll('[data-finding]').forEach(function (x) {
      x.classList.toggle('is-done', !!done[x.getAttribute('data-finding')]);
    });
  }

  function findingCard(f, i, total) {
    var where = f.pdfCount ? 'In ' + plural(f.pdfCount, 'PDF document') : 'On ' + plural(f.pageCount, 'page');
    var hasSteps = f.steps && f.steps.length;
    var box = el('input', { type: 'checkbox', id: 'done-' + f.id });
    box.checked = !!done[f.id];
    box.addEventListener('change', function () { done[f.id] = box.checked; saveDone(); updateDoneUi(total); });
    return el('article', { class: 'finding' + (done[f.id] ? ' is-done' : ''), id: 'finding-' + f.id, 'data-finding': f.id, 'data-owner': isVendorItem(f) ? 'vendor' : 'you', 'aria-labelledby': 'title-' + f.id }, [
      el('div', { class: 'num', 'aria-hidden': 'true', text: String(i + 1) }),
      el('div', { class: 'meta' }, [effortChip(f), badge(f.source), el('span', { text: where })]),
      el('h3', { id: 'title-' + f.id, text: f.title }),
      el('label', { class: 'done-check', for: 'done-' + f.id }, [box, 'Mark as done']),
      el('div', { class: 'collapsible' }, [
        f.affects && f.affects.length ? el('div', { class: 'affects' }, [el('span', { class: 'muted', text: 'Who this affects:' })].concat(f.affects.map(function (a) { return el('span', { class: 'tag', text: a }); }))) : null,
        el('p', {}, [el('strong', { text: 'Why it matters: ' }), f.why]),
        el('div', { class: 'fixbox' }, [
          el('h4', { class: 'fix-head', text: 'How to fix it' }),
          f.owner ? el('p', { class: 'owner', text: OWNER[f.owner] }) : null,
          hasSteps ? el('ol', { class: 'steps-list' }, f.steps.map(function (st) { return el('li', { text: st }); })) : el('p', { text: f.fix }),
        ]),
        f.pdfs ? pdfBlock(f) : null,
        f.images ? altBlock(f) : null,
        f.pdfs || f.images ? null : pagesDetails(f),
        technicalDetails(f),
      ]),
    ]);
  }

  function tile(n, label, sub) {
    return el('div', { class: 'tile' }, [
      el('div', { class: 'n', text: String(n) }),
      el('div', { class: 'label', text: label }),
      el('div', { class: 'sub', text: sub }),
    ]);
  }

  function verdict(r) {
    var s = r.stats;
    var types = r.findings.length;
    var pagesWithProblems = r.pages.filter(function (p) { return p.issues > 0; }).length;
    var quick = r.findings.filter(function (f) { return f.effort === 'easy'; }).length;
    var level = types === 0 ? 'good' : types <= 3 ? 'close' : types <= 8 ? 'some' : 'more';
    var heads = {
      good: 'Good news: our checks didn\'t find any problems',
      close: 'You\'re close. Just a few things to fix.',
      some: 'Some work to do, and most of it is doable',
      more: 'There\'s work to do, but you don\'t have to do it all at once',
    };
    var bits = [];
    if (types) {
      bits.push('We found ' + plural(types, 'kind of problem', 'kinds of problems') + (pagesWithProblems ? ' on ' + pagesWithProblems + ' of the ' + s.pagesScanned + ' pages we checked' : '') + '.');
      if (quick) bits.push(quick === 1 ? 'One is a quick fix you can likely do yourself.' : quick + ' of them are quick fixes you can likely do yourself.');
      bits.push('Problems that show up on many pages usually come from one setting, so one fix can clear them all.');
    } else {
      bits.push('That\'s a great start. Computers can\'t check everything, so see "What computers can\'t check" near the end of this report.');
    }
    return el('section', { class: 'verdict' }, [
      el('div', {}, [el('h2', { text: heads[level] }), el('p', { text: bits.join(' ') })]),
      types ? el('div', { class: 'done-meter' }, [
        el('div', { class: 'count', 'data-done-count': '', text: '0 of ' + types + ' done' }),
        el('div', { class: 'bar', role: 'meter', 'data-done-meter': '', 'aria-label': 'Problems marked as done', 'aria-valuemin': '0', 'aria-valuemax': String(types), 'aria-valuenow': '0' }, [el('div', { 'data-done-bar': '', style: 'width:0%' })]),
        el('div', { class: 'muted', style: 'font-size:14px', text: 'Tick "Mark as done" as you go. It\'s saved in this browser.' }),
      ]) : null,
    ]);
  }

  function nextSteps(r) {
    var mine = r.findings.filter(function (f) { return !isVendorItem(f); });
    var order = { easy: 0, medium: 1 };
    mine = mine.slice().sort(function (a, b) {
      return (order[a.effort] ?? 1) - (order[b.effort] ?? 1) || r.findings.indexOf(a) - r.findings.indexOf(b);
    });
    var vendor = r.findings.filter(isVendorItem);
    var steps = mine.slice(0, vendor.length ? 2 : 3).map(function (f) {
      return el('li', {}, [
        el('a', { href: '#finding-' + f.id, text: f.title }),
        effortChip(f),
      ]);
    });
    if (vendor.length) {
      steps.push(el('li', {}, [
        el('a', { href: vendorEmail(r), text: 'Email the ' + plural(vendor.length, 'technical item') + ' to your web vendor' }),
        el('span', { class: 'muted', text: 'We\'ve written the email for you. Just add their address.' }),
      ]));
    }
    if (!steps.length) return null;
    return el('section', { class: 'next-steps', 'aria-labelledby': 'next-title' }, [
      el('h2', { id: 'next-title', text: 'Start here' }),
      el('ol', {}, steps),
    ]);
  }

  function primer() {
    return el('section', { class: 'primer' }, [
      el('details', {}, [
        el('summary', { text: 'New to this? What this report is about (1-minute read)' }),
        el('div', { class: 'primer-body' }, [
          el('p', { text: 'Some residents use websites differently. People who are blind use a "screen reader," a program that reads the page out loud. People who can\'t use a mouse move around with the keyboard. People with low vision zoom in or need darker text.' }),
          el('p', { text: 'This report shows where your website gets in their way and how to fix it, most important first. You don\'t need to be a web expert. Each item says whether it\'s a quick fix you can do in your website editor, or something to hand to your web vendor (whoever built or hosts your site).' }),
          el('ul', {}, [
            el('li', {}, [badge('automated'), 'A computer test with a clear yes-or-no answer. You\'ll get the same result every time.']),
            el('li', {}, [badge('ai'), 'AI\'s best guess on something that takes judgment, like whether a picture\'s description fits the picture.']),
          ]),
        ]),
      ]),
    ]);
  }

  function filters(r) {
    var vendorCount = r.findings.filter(isVendorItem).length;
    if (!vendorCount || vendorCount === r.findings.length) return null;
    var opts = [['all', 'Everything (' + r.findings.length + ')'], ['you', 'Things I can fix (' + (r.findings.length - vendorCount) + ')'], ['vendor', 'For my web vendor (' + vendorCount + ')']];
    var buttons = opts.map(function (o) {
      return el('button', { type: 'button', class: 'filter', 'aria-pressed': o[0] === 'all' ? 'true' : 'false', text: o[1], onclick: function (e) {
        buttons.forEach(function (b) { b.setAttribute('aria-pressed', 'false'); });
        e.currentTarget.setAttribute('aria-pressed', 'true');
        document.querySelectorAll('.finding').forEach(function (card) {
          card.hidden = o[0] !== 'all' && card.getAttribute('data-owner') !== o[0];
        });
      } });
    });
    return el('div', { class: 'filters no-print', role: 'group', 'aria-label': 'Show findings' }, [el('span', { class: 'muted', text: 'Show:' })].concat(buttons));
  }

  function toc(r) {
    return el('nav', { class: 'toc no-print', 'aria-label': 'Problems in this report' }, [
      el('h2', { text: 'Your to-do list' }),
      el('ol', {}, r.findings.map(function (f, i) {
        return el('li', { 'data-finding': f.id, class: done[f.id] ? 'is-done' : null }, [
          el('a', { href: '#finding-' + f.id }, [el('span', { class: 'num', 'aria-hidden': 'true', text: String(i + 1) }), el('span', { text: f.title })]),
        ]);
      })),
      el('a', { href: '#more-info', style: 'padding:7px 10px', text: 'Glossary and more' }),
    ]);
  }

  var GLOSSARY = [
    ['Screen reader', 'A program that reads web pages out loud. Most people who are blind use one.'],
    ['Picture description (alt text)', 'A short line of text attached to a picture, read out loud by screen readers. Most website editors call it "alt text" or "image description."'],
    ['Website editor', 'Wherever you log in to change your website, like Squarespace, Wix, WordPress, CivicPlus or Revize.'],
    ['Web vendor', 'The company or person who built, hosts or manages your website.'],
    ['PDF document', 'A file like an agenda, minutes or a form that opens in Adobe Reader or your browser.'],
    ['Archive page', 'A page clearly labeled as old records kept for reference. Archived documents that aren\'t changed may not need to be fixed.'],
    ['ADA Title II', 'The part of the Americans with Disabilities Act that covers state and local governments. A 2024 rule applies it to websites.'],
    ['WCAG 2.1 AA', 'The technical standard the rule uses to say what "accessible" means. You don\'t need to read it; this report translates it.'],
  ];

  function renderReport(r) {
    clearTimeout(pollTimer);
    loadDone(r.id || 'report');
    var s = r.stats;
    document.title = 'Website accessibility report: ' + (r.orgName || r.site) + ' | OMAG';
    var pdfProblems = (s.pdfsUnreadable || 0) + (s.pdfsUntagged || 0);
    var pagesWithProblems = r.pages.filter(function (p) { return p.issues > 0; }).length;
    var total = r.findings.length;
    var nodes = [];

    nodes.push(el('section', { class: 'hero' }, [
      el('div', { class: 'main' }, [
        el('p', { class: 'eyebrow', text: 'Website accessibility report' }),
        el('h1', { text: r.orgName || r.site }),
        el('div', { class: 'site-line' }, [
          el('span', { text: r.site }),
          el('span', { text: 'Checked ' + fmtDate(r.scannedAt) }),
          el('span', { text: plural(s.pagesScanned, 'page') + ' and ' + plural(s.pdfsChecked, 'PDF document') }),
        ]),
        el('div', { class: 'actions', style: 'margin-top:10px' }, [
          el('a', { class: 'btn btn-primary', href: vendorEmail(r), text: 'Email the fixes to our web vendor' }),
          el('button', { class: 'btn btn-secondary', type: 'button', text: 'Print or save as PDF', onclick: function () { document.querySelectorAll('details').forEach(function (d) { d.open = true; }); window.print(); } }),
          copyButton(location.href.split('#')[0], 'Copy link to this report'),
        ]),
      ]),
      el('aside', { class: 'deadline', 'aria-label': 'Your deadline' }, [
        el('div', { class: 'label', text: 'Your deadline' }),
        el('div', { class: 'big', text: r.deadline.label }),
        el('p', { text: 'A federal rule (ADA Title II) says city and town websites must work for people with disabilities by this date. ' + r.deadline.group + '. The date could still change.' }),
      ]),
    ]));

    nodes.push(verdict(r));

    if (r.summary) {
      nodes.push(el('section', { class: 'summary' }, [
        el('div', { class: 'meta' }, [badge('ai'), el('span', { text: 'Quick summary, written by AI from the results below' })]),
        el('p', { text: r.summary }),
      ]));
    }

    nodes.push(nextSteps(r));

    nodes.push(el('section', { class: 'tiles', 'aria-label': 'Report at a glance' }, [
      tile(total, total === 1 ? 'kind of problem' : 'kinds of problems', pagesWithProblems ? 'Found on ' + pagesWithProblems + ' of ' + s.pagesScanned + ' pages' : 'Across the whole site'),
      tile(r.findings.filter(function (f) { return f.effort === 'easy'; }).length, 'quick fixes', 'You can likely do these yourself'),
      tile(pdfProblems, pdfProblems === 1 ? 'PDF document' : 'PDF documents', 'Some residents can\'t read them (out of ' + s.pdfsChecked + ' checked)'),
      tile(s.aiSuggestions || 0, 'picture descriptions', 'For you to double-check'),
    ]));

    nodes.push(primer());

    if (total) {
      nodes.push(el('div', { class: 'report-body' }, [
        toc(r),
        el('section', { class: 'findings', 'aria-labelledby': 'fix-title' }, [
          el('div', { class: 'section-head' }, [
            el('h2', { id: 'fix-title', text: 'What to fix, most important first' }),
          ]),
          el('p', { class: 'muted', text: 'Sorted by how much each problem gets in people\'s way and how many pages have it.' }),
          filters(r),
        ].concat(r.findings.map(function (f, i) { return findingCard(f, i, total); }))),
      ]));
    } else {
      nodes.push(el('section', {}, [el('h2', { text: 'No problems found by our checks' })]));
    }

    nodes.push(el('section', { class: 'primer' }, [
      el('details', {}, [
        el('summary', { text: 'Every page we checked (' + r.pages.length + ')' }),
        el('div', { class: 'table-wrap' }, [
          el('table', {}, [
            el('thead', {}, [el('tr', {}, [el('th', { scope: 'col', text: 'Page' }), el('th', { scope: 'col', text: 'Kinds of problems' })])]),
            el('tbody', {}, r.pages.map(function (p) {
              var href = safeHref(p.url);
              return el('tr', {}, [
                el('td', {}, [href ? el('a', { href: href, target: '_blank', rel: 'noopener noreferrer', text: pageLabel(p) }) : pageLabel(p)]),
                el('td', { text: p.issues ? String(p.issues) : 'None found' }),
              ]);
            })),
          ]),
        ]),
      ]),
    ]));

    nodes.push(el('div', { class: 'closing', id: 'more-info' }, [
      el('section', {}, [
        el('h2', { text: 'What computers can\'t check' }),
        el('p', { class: 'muted', text: 'Every so often, have someone try these by hand:' }),
        el('ul', { class: 'plain-list' }, [
          el('li', { text: 'Use your site with only the keyboard (Tab to move, Enter to click). Can you reach every menu, link and button, and see where you are?' }),
          el('li', { text: 'Turn on captions for every video, and read them for mistakes.' }),
          el('li', { text: 'Zoom your browser to 200%. Is everything still readable, without text getting cut off?' }),
          el('li', { text: 'Read your most-used pages out loud. Is the language plain, and do links say where they go (not just "click here")?' }),
        ]),
      ]),
      el('section', {}, [
        el('h2', { text: 'Words you might see' }),
        el('dl', { class: 'glossary', style: 'grid-template-columns:1fr' }, GLOSSARY.reduce(function (acc, g) {
          return acc.concat([el('dt', { text: g[0] }), el('dd', { text: g[1] })]);
        }, [])),
      ]),
    ]));

    var notes = [];
    if (r.hitPageLimit) notes.push('We checked the first ' + s.pagesScanned + ' pages we found. If your site is bigger, other pages may have the same problems, and fixing a site-wide setting usually fixes them too.');
    if (s.pdfsSkipped) notes.push(plural(s.pdfsSkipped, 'PDF document') + ' couldn\'t be opened, so we couldn\'t check them.');
    notes.push('This report is a tool from OMAG to help you find and fix common problems. It is not a legal sign-off that your website meets the law.');
    nodes.push(el('footer', { class: 'disclaimer' }, notes.map(function (t) { return el('p', { text: t }); })));

    app.replaceChildren.apply(app, nodes.filter(Boolean));
    updateDoneUi(total);
    if (location.hash) { var t = document.getElementById(location.hash.slice(1)); if (t) t.scrollIntoView(); }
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
