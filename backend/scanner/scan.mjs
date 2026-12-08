// One full scan: crawl (via the isolated crawler), AI review, report.
// `crawler` is a function that runs crawlAndInspect: the Lambda passes one that
// invokes the crawler Lambda; run-local.mjs passes the local function.
import { reviewAltText, prioritizePdfs, writeSummary, resetUsage } from './ai.mjs';
import { buildReport } from './report.mjs';

export async function runScan(scan, { crawler, maxPages = 40, budgetMs = 10 * 60 * 1000, log = console.log, onProgress = async () => {} }) {
  resetUsage();
  await onProgress('scanning', 'Checking your pages and PDFs');
  const result = await crawler({ url: scan.url, maxPages, budgetMs });
  const crawl = {
    ...result.crawl,
    images: result.crawl.images.map(({ jpegB64, ...rest }) => ({ ...rest, jpeg: Buffer.from(jpegB64, 'base64') })),
  };
  const { pdfs } = result;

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
