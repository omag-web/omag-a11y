// Turns raw scan results into the member-facing report.
import { describeRule, wcagFromTags, IMPACT_WEIGHT } from './rules.mjs';

export function deadlineFor(population) {
  return population === 'large'
    ? { date: '2027-04-26', label: 'April 26, 2027', group: 'Governments serving 50,000 or more people' }
    : { date: '2028-04-26', label: 'April 26, 2028', group: 'Towns under 50,000 people and special districts' };
}

const PDF_TEXT = {
  scanned: {
    title: 'Some PDF documents are just pictures of paper',
    why: 'These PDFs were made by scanning a printed page, so there\'s no real text inside, only a photo of it. A screen reader (the program blind visitors use to hear documents) finds nothing to read, and Google can\'t search them either.',
    affects: ['People who are blind', 'People with low vision', 'Everyone searching your site'],
    effort: 'medium',
    owner: 'you',
    steps: [
      'Going forward, save documents straight from Word or Google Docs as a PDF (File › Save As › PDF) instead of printing and scanning them.',
      'For the most-used scanned files, open them in Adobe Acrobat and use "Scan & OCR" › "Recognize text." That turns the picture back into real text.',
      'For old files nobody needs anymore (past minutes, old agendas), move them to a page clearly labeled "Archive." Archived documents may be exempt from the rule.',
    ],
  },
  untagged: {
    title: 'Some PDF documents are missing their "reading order"',
    why: 'These PDFs have real text, but no hidden map of headings, lists and tables. Screen readers may read them out of order or run everything together.',
    affects: ['People who are blind'],
    effort: 'medium',
    owner: 'you',
    steps: [
      'Going forward, in Word choose File › Save As › PDF, click "Options," and check "Document structure tags for accessibility." Google Docs and newer Word versions often do this automatically.',
      'For existing files, open them in Adobe Acrobat and run "Make Accessible" (under Accessibility tools).',
    ],
  },
};

const ALT_TEXT = {
  why: 'These pictures do have a description, so a computer check passes them. But the description is a file name, too vague, or leaves out information that\'s in the picture (like the date on a flyer). Blind visitors miss what the picture is telling everyone else.',
  affects: ['People who are blind'],
  effort: 'easy',
  owner: 'you',
  steps: [
    'Look at each picture below next to our suggested description.',
    'If the suggestion is right, click "Copy suggestion," open the picture in your website editor, and paste it into the "alt text" or "image description" box.',
    'If the picture is only decoration, mark it as "decorative" instead.',
  ],
};

export function buildReport({ scan, crawl, pdfs, pdfPriority, altFindings, summary }) {
  // ---- automated page findings, grouped by rule across pages
  const byRule = new Map();
  for (const page of crawl.pages) {
    for (const v of page.violations) {
      let f = byRule.get(v.id);
      if (!f) {
        f = {
          id: `auto-${v.id}`,
          source: 'automated',
          ruleId: v.id,
          wcag: wcagFromTags(v.tags),
          impact: v.impact || 'moderate',
          helpUrl: v.helpUrl,
          technical: v.help,
          ...describeRule(v),
          pages: [],
          instanceCount: 0,
          examples: [],
        };
        byRule.set(v.id, f);
      }
      const n = v.nodeCount ?? v.nodes.length;
      f.pages.push({ url: page.url, title: page.title, count: n });
      f.instanceCount += n;
      for (const n of v.nodes) if (f.examples.length < 3) f.examples.push({ html: n.html, target: n.target, pageUrl: page.url });
    }
  }

  const findings = [...byRule.values()].map((f) => ({ ...f, pageCount: f.pages.length }));

  // ---- PDF findings (detection is rule-based; priority groups are an AI suggestion when ai=true)
  const groupOf = new Map((pdfPriority?.groups || []).map((g) => [g.url, g]));
  const failing = pdfs.results.filter((p) => p.status === 'fail').map((p) => ({
    url: p.url, fileName: p.fileName, linkText: p.linkText, foundOn: p.foundOn, foundOnTitle: p.foundOnTitle,
    pageCount: p.pageCount, lastModified: p.lastModified, problems: p.problems,
    group: groupOf.get(p.url)?.group || 'soon', reason: groupOf.get(p.url)?.reason || '',
  }));
  for (const kind of ['scanned', 'untagged']) {
    const list = failing.filter((p) => p.problems.includes(kind));
    if (!list.length) continue;
    findings.push({
      id: `pdf-${kind}`,
      source: 'automated',
      ruleId: `pdf-${kind}`,
      wcag: kind === 'scanned' ? ['1.1.1', '1.3.1'] : ['1.3.1', '1.3.2'],
      impact: kind === 'scanned' ? 'critical' : 'serious',
      ...PDF_TEXT[kind],
      fix: PDF_TEXT[kind].steps.join(' '),
      technical: kind === 'scanned' ? 'PDF has no text layer (image-only); fails WCAG 1.1.1 and 1.3.1' : 'PDF has no tag structure; fails WCAG 1.3.1 and 1.3.2',
      pdfCount: list.length,
      priorityByAi: !!pdfPriority?.ai,
      pdfs: list,
      pages: [...new Map(list.map((p) => [p.foundOn, { url: p.foundOn, title: p.foundOnTitle, count: 0 }])).values()]
        .map((pg) => ({ ...pg, count: list.filter((p) => p.foundOn === pg.url).length })),
      instanceCount: list.length,
      pageCount: new Set(list.map((p) => p.foundOn)).size,
    });
  }

  // ---- AI alt-text findings
  if (altFindings.length) {
    findings.push({
      id: 'ai-alt-text',
      source: 'ai',
      ruleId: 'alt-text-quality',
      wcag: ['1.1.1'],
      impact: 'serious',
      title: altFindings.length === 1 ? 'A picture\'s description doesn\'t match the picture' : `${altFindings.length} pictures have descriptions that don't match the picture`,
      ...ALT_TEXT,
      fix: ALT_TEXT.steps.join(' '),
      technical: 'Image alternative text present but not meaningful (WCAG 1.1.1), per AI review of the image',
      images: altFindings.map((a) => ({ pageUrl: a.pageUrl, pageTitle: a.pageTitle, src: a.src, alt: a.alt, verdict: a.verdict, reason: a.reason, suggestion: a.suggestion })),
      pages: [...new Map(altFindings.map((a) => [a.pageUrl, { url: a.pageUrl, title: a.pageTitle }])).values()],
      instanceCount: altFindings.length,
      pageCount: new Set(altFindings.map((a) => a.pageUrl)).size,
    });
  }

  findings.sort((a, b) =>
    (IMPACT_WEIGHT[b.impact] || 1) * Math.max(b.pageCount, 1) - (IMPACT_WEIGHT[a.impact] || 1) * Math.max(a.pageCount, 1));

  const passingPages = crawl.pages.filter((p) => p.violations.length === 0).length;
  const automated = findings.filter((f) => f.source === 'automated');
  const stats = {
    pagesScanned: crawl.pages.length,
    pagesPassing: passingPages,
    issueTypes: findings.length,
    quickFixes: findings.filter((f) => f.effort === 'easy').length,
    problemsToFix: automated.reduce((n, f) => n + (f.ruleId.startsWith('pdf-') ? f.pdfCount : f.pageCount), 0),
    aiSuggestions: altFindings.length,
    pdfPriorityByAi: !!pdfPriority?.ai,
    pdfsFound: crawl.pdfLinkCount,
    pdfsChecked: pdfs.results.filter((p) => p.status !== 'error').length,
    pdfsUnreadable: failing.filter((p) => p.problems.includes('scanned')).length,
    pdfsUntagged: failing.filter((p) => p.problems.includes('untagged')).length,
    pdfsSkipped: pdfs.skipped + pdfs.results.filter((p) => p.status === 'error').length,
    imagesReviewed: crawl.images.length,
  };

  return {
    version: 2,
    id: scan.id,
    site: new URL(crawl.startUrl).hostname.replace(/^www\./, ''),
    startUrl: crawl.startUrl,
    orgName: scan.orgName || null,
    scannedAt: new Date().toISOString(),
    deadline: deadlineFor(scan.population),
    hitPageLimit: crawl.hitPageLimit,
    stats,
    summary,
    findings,
    pages: crawl.pages.map((p) => ({ url: p.url, title: p.title, issues: p.violations.length })),
  };
}
