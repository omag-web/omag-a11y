// One full scan: crawl + axe, PDFs, AI review, report. No AWS storage here,
// so it can also run from the command line (see run-local.mjs).
import { launchBrowser, crawlSite } from './crawl.mjs';
import { inspectPdfs } from './pdf.mjs';
import { reviewAltText, prioritizePdfs, writeSummary } from './ai.mjs';
import { buildReport } from './report.mjs';
import { normalizeUrl, assertPublicHost } from './safeurl.mjs';

export async function runScan(scan, { deadline, maxPages = 40, log = console.log, onProgress = async () => {}, allowPrivate = false } = {}) {
  const start = normalizeUrl(scan.url);
  await assertPublicHost(start.hostname, allowPrivate);

  const total = deadline - Date.now();
  const crawlDeadline = Date.now() + total * 0.55;
  const pdfDeadline = Date.now() + total * 0.8;

  await onProgress('scanning', 'Checking your pages');
  const browser = await launchBrowser();
  let crawl;
  try {
    crawl = await crawlSite(browser, start.href, { maxPages, deadline: crawlDeadline, log, allowPrivate });
  } finally {
    await browser.close().catch(() => {});
  }
  if (!crawl.pages.length) throw new Error(`We couldn't load any pages from ${start.hostname}.`);

  await onProgress('checking-pdfs', `Checking ${crawl.pdfLinks.size} PDFs`);
  const pdfs = await inspectPdfs(crawl.pdfLinks.values(), { deadline: pdfDeadline, log, allowPrivate });

  await onProgress('reviewing', 'AI is reviewing photo descriptions and PDFs');
  const failingPdfs = pdfs.results.filter((p) => p.status === 'fail');
  const [altFindings, pdfPriority] = await Promise.all([
    reviewAltText(crawl.images, log),
    prioritizePdfs(failingPdfs, log),
  ]);

  const report = buildReport({ scan, crawl, pdfs, pdfPriority, altFindings, summary: null });
  report.summary = await writeSummary({
    site: report.site,
    stats: report.stats,
    topFindings: report.findings.slice(0, 6).map((f) => ({ title: f.title, pages: f.pageCount, source: f.source })),
  }, log);
  return report;
}
