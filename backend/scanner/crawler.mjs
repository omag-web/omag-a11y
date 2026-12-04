// Crawler Lambda: the only code that touches untrusted content (headless Chrome on the
// scanned site, and parsing its PDFs). Its IAM role has NO AWS permissions beyond
// writing its own logs, so even a browser exploit can't reach scan records, reports,
// email or the AI. It returns raw results; the scanner Lambda does everything else.
import { launchBrowser, crawlSite } from './crawl.mjs';
import { inspectPdfs } from './pdf.mjs';
import { normalizeUrl, assertPublicHost } from './safeurl.mjs';

export async function crawlAndInspect({ url, maxPages = 40, budgetMs = 10 * 60 * 1000, allowPrivate = false, log = console.log }) {
  const start = normalizeUrl(url);
  await assertPublicHost(start.hostname, allowPrivate);

  const crawlDeadline = Date.now() + budgetMs * 0.7;
  const pdfDeadline = Date.now() + budgetMs;

  const browser = await launchBrowser();
  let crawl;
  try {
    crawl = await crawlSite(browser, start.href, { maxPages, deadline: crawlDeadline, log, allowPrivate });
  } finally {
    await browser.close().catch(() => {});
  }
  if (!crawl.pages.length) throw new Error(`We couldn't load any pages from ${start.hostname}.`);

  const pdfs = await inspectPdfs(crawl.pdfLinks.values(), { deadline: pdfDeadline, log, allowPrivate });

  return {
    crawl: {
      startUrl: crawl.startUrl,
      hitPageLimit: crawl.hitPageLimit,
      pages: crawl.pages,
      pdfLinkCount: crawl.pdfLinks.size,
      images: crawl.images.map(({ jpeg, ...rest }) => ({ ...rest, jpegB64: Buffer.from(jpeg).toString('base64') })),
    },
    pdfs,
  };
}

export const handler = async (event, context) => {
  const budgetMs = Math.min(event.budgetMs || 600_000, context.getRemainingTimeInMillis() - 30_000);
  try {
    return { ok: true, ...(await crawlAndInspect({ url: event.url, maxPages: event.maxPages, budgetMs })) };
  } catch (e) {
    return { ok: false, error: String(e.message || e).slice(0, 300) };
  }
};
