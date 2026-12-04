// Crawls a site with headless Chromium and runs axe-core on each page.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';
import { WCAG_TAGS } from './rules.mjs';
import { assertPublicHost, isAllowedUrl } from './safeurl.mjs';

const require = createRequire(import.meta.url);
const AXE_SOURCE = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');

const SKIP_EXT = /\.(jpe?g|png|gif|webp|svg|ico|bmp|tiff?|mp4|mov|avi|mp3|wav|zip|docx?|xlsx?|pptx?|csv|txt|xml|json|css|js|ics|vcf)(\?|$)/i;
const SKIP_PATH = /\/(wp-admin|wp-login|login|logout|signin|account|cart|checkout|search)(\/|\?|$)|[?&](print|replytocom|share)=/i;
const UA = 'Mozilla/5.0 (OMAG Accessibility Checker; +https://web-audit.omag.org) Chrome/131 Safari/537.36';

export async function launchBrowser() {
  if (process.env.LOCAL_CHROME) {
    return puppeteer.launch({ executablePath: process.env.LOCAL_CHROME, headless: true, args: ['--no-sandbox'] });
  }
  const chromium = (await import('@sparticuz/chromium')).default;
  return puppeteer.launch({
    args: chromium.args,
    defaultViewport: { width: 1280, height: 900 },
    executablePath: await chromium.executablePath(),
    headless: true,
  });
}

function sameSite(a, b) {
  const strip = (h) => h.replace(/^www\./i, '').toLowerCase();
  return strip(a) === strip(b);
}

function cleanUrl(href, base) {
  try {
    const u = new URL(href, base);
    if (!['http:', 'https:'].includes(u.protocol)) return null;
    u.hash = '';
    u.pathname = u.pathname.replace(/\/index\.(html?|php|aspx?)$/i, '/');
    // drop common tracking params so we don't scan the same page twice
    for (const k of [...u.searchParams.keys()]) if (/^(utm_|fbclid|gclid|mc_)/i.test(k)) u.searchParams.delete(k);
    return u;
  } catch {
    return null;
  }
}

/**
 * @returns {Promise<{pages: object[], pdfLinks: Map<string, object>, images: object[], startUrl: string}>}
 */
export async function crawlSite(browser, startUrl, opts = {}) {
  const maxPages = opts.maxPages ?? 40;
  const maxPdfs = opts.maxPdfs ?? 150;
  const maxImages = opts.maxImages ?? 40;
  const deadline = opts.deadline ?? Date.now() + 8 * 60 * 1000;
  const allowPrivate = !!opts.allowPrivate;
  const log = opts.log ?? (() => {});

  const start = new URL(startUrl);
  const queue = [{ url: start.href, depth: 0 }];
  const seen = new Set([start.href]);
  const pages = [];
  const pdfLinks = new Map(); // url -> { url, linkText, foundOn, foundOnTitle }
  const images = [];
  const imageSrcSeen = new Set();
  const checkedHosts = new Set();
  const maxImageBytes = opts.maxImageBytes ?? 3_000_000; // keeps the crawler's reply under Lambda's 6 MB limit
  let imageBytes = 0;

  const page = await browser.newPage();
  await page.setUserAgent(UA);
  await page.setViewport({ width: 1280, height: 900 });
  // Block heavy media to keep the crawl fast; images still load for alt-text review.
  await page.setRequestInterception(true);
  // Every request (pages, redirects, scripts, images, a page's own fetch calls) must go
  // to a public address on a standard web port. Blocks SSRF into the Lambda's internal
  // runtime API (127.0.0.1) and other private ranges.
  page.on('request', async (req) => {
    try {
      const t = req.resourceType();
      if (t === 'media' || t === 'websocket' || t === 'eventsource') return await req.abort();
      if (!(await isAllowedUrl(req.url(), allowPrivate))) {
        log(`blocked request to non-public address: ${req.url().slice(0, 120)}`);
        return await req.abort('blockedbyclient');
      }
      await req.continue();
    } catch {
      /* request already handled or page closed */
    }
  });

  while (queue.length && pages.length < maxPages && Date.now() < deadline) {
    const { url, depth } = queue.shift();
    const u = new URL(url);
    try {
      if (!checkedHosts.has(u.hostname)) {
        await assertPublicHost(u.hostname, allowPrivate);
        checkedHosts.add(u.hostname);
      }
      const resp = await page.goto(url, { waitUntil: 'networkidle2', timeout: 30000 }).catch(async (e) => {
        // networkidle can time out on chatty sites; fall back to whatever loaded
        if (/timeout/i.test(e.message)) return null;
        throw e;
      });
      const ctype = resp?.headers()?.['content-type'] || 'text/html';
      if (resp && !/html/i.test(ctype)) {
        if (/pdf/i.test(ctype) && pdfLinks.size < maxPdfs) pdfLinks.set(url, { url, linkText: '', foundOn: url, foundOnTitle: '' });
        continue;
      }
      const finalUrl = page.url();
      if (!sameSite(new URL(finalUrl).hostname, start.hostname)) continue; // redirected off-site
      if (finalUrl !== url) {
        if (seen.has(finalUrl) && pages.some((p) => p.url === finalUrl)) continue;
        seen.add(finalUrl);
      }

      await page.evaluate(AXE_SOURCE);
      const axeResult = await page.evaluate(async (tags) => {
        // eslint-disable-next-line no-undef
        const r = await axe.run(document, { runOnly: { type: 'tag', values: tags }, resultTypes: ['violations'] });
        return r.violations.map((v) => ({
          id: v.id,
          impact: v.impact,
          help: v.help,
          description: v.description,
          helpUrl: v.helpUrl,
          tags: v.tags,
          nodeCount: v.nodes.length,
          nodes: v.nodes.slice(0, 10).map((n) => ({ target: n.target.join(' '), html: n.html.slice(0, 300), summary: (n.failureSummary || '').slice(0, 400) })),
        }));
      }, WCAG_TAGS);

      const info = await page.evaluate(() => {
        const text = (el) => (el.innerText || el.textContent || el.getAttribute('aria-label') || el.title || '').replace(/\s+/g, ' ').trim();
        const links = [...document.querySelectorAll('a[href]')].map((a) => ({ href: a.href, text: text(a).slice(0, 160) }));
        const imgs = [...document.querySelectorAll('img[alt]')]
          .filter((img) => {
            const alt = img.getAttribute('alt').trim();
            const r = img.getBoundingClientRect();
            return alt && img.naturalWidth >= 80 && img.naturalHeight >= 60 && r.width >= 80 && r.height >= 60;
          })
          .slice(0, 15)
          .map((img, i) => {
            img.setAttribute('data-omag-img', String(i));
            return { idx: i, src: img.currentSrc || img.src, alt: img.getAttribute('alt').trim().slice(0, 300) };
          });
        return { title: document.title || '', links, imgs };
      });

      pages.push({ url: finalUrl, title: info.title, violations: axeResult });
      log(`scanned ${pages.length}/${maxPages}: ${finalUrl} (${axeResult.length} rule failures)`);

      // Screenshots of images with alt text, for the AI review step.
      for (const img of info.imgs) {
        if (images.length >= maxImages) break;
        if (imageSrcSeen.has(img.src)) continue;
        imageSrcSeen.add(img.src);
        try {
          const el = await page.$(`img[data-omag-img="${img.idx}"]`);
          if (!el) continue;
          await el.scrollIntoView();
          const shot = await el.screenshot({ type: 'jpeg', quality: 70 });
          if (shot.length > 400_000 || imageBytes + shot.length > maxImageBytes) continue;
          imageBytes += shot.length;
          images.push({ pageUrl: finalUrl, pageTitle: info.title, src: img.src, alt: img.alt, jpeg: Buffer.from(shot) });
        } catch {
          /* image off-screen or detached; skip */
        }
      }

      for (const l of info.links) {
        const lu = cleanUrl(l.href, finalUrl);
        if (!lu) continue;
        if (/\.pdf(\?|$)/i.test(lu.pathname + lu.search)) {
          if (!pdfLinks.has(lu.href) && pdfLinks.size < maxPdfs) {
            pdfLinks.set(lu.href, { url: lu.href, linkText: l.text, foundOn: finalUrl, foundOnTitle: info.title });
          }
          continue;
        }
        if (!sameSite(lu.hostname, start.hostname)) continue;
        if (SKIP_EXT.test(lu.pathname) || SKIP_PATH.test(lu.pathname + lu.search)) continue;
        if (seen.has(lu.href) || depth + 1 > 4) continue;
        seen.add(lu.href);
        queue.push({ url: lu.href, depth: depth + 1 });
      }
    } catch (e) {
      log(`failed ${url}: ${e.message}`);
      if (pages.length === 0 && url === start.href) throw new Error(`We couldn't open ${url}. ${e.message}`);
    }
  }

  await page.close();
  return { pages, pdfLinks, images, startUrl: start.href, hitPageLimit: pages.length >= maxPages };
}
