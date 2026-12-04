// Turns raw scan results into the member-facing report.
import { describeRule, wcagFromTags, IMPACT_WEIGHT } from './rules.mjs';

export function deadlineFor(population) {
  return population === 'large'
    ? { date: '2027-04-26', label: 'April 26, 2027', group: 'Governments serving 50,000 or more people' }
    : { date: '2028-04-26', label: 'April 26, 2028', group: 'Towns under 50,000 people and special districts' };
}

const PDF_TEXT = {
  scanned: {
    title: 'Some PDFs are scanned pictures, not text',
    why: 'A screen reader opens these and finds nothing to read. Search engines can\'t read them either.',
    fix: 'For new documents, save straight from Word or Google Docs as a PDF instead of scanning a printout. For old ones, run them through text recognition (OCR) in Adobe Acrobat, or move them to a clearly marked archive page.',
  },
  untagged: {
    title: 'Some PDFs have text but no reading structure (tags)',
    why: 'Screen readers may read the text in the wrong order and can\'t identify headings, lists or tables.',
    fix: 'In Word, use Save As › PDF with "Document structure tags for accessibility" checked. For existing files, Adobe Acrobat\'s "Make Accessible" action can add tags.',
  },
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
      title: altFindings.length === 1 ? 'A photo description doesn\'t describe the photo' : `${altFindings.length} photo descriptions don't describe the photo`,
      why: 'These images have alt text, so automated checks pass them, but the text is a file name, too vague, or misses information shown in the image.',
      fix: 'Review each suggestion below. If it\'s right, paste it into the image\'s alt text field in your site editor. If the image is decorative, mark it decorative instead.',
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
    version: 1,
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
