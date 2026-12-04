// Checks linked PDFs: does it have real text (not a scanned picture), is it tagged,
// does it have a title and language. These are rule-based checks, not AI.
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { isAllowedUrl } from './safeurl.mjs';

const MAX_BYTES = 20 * 1024 * 1024;

async function fetchPdf(url, allowPrivate) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 25000);
  try {
    // Follow redirects by hand so every hop is checked against private addresses.
    let current = url;
    let res;
    for (let hop = 0; ; hop++) {
      if (hop > 5) throw new Error('too many redirects');
      if (!(await isAllowedUrl(current, allowPrivate))) throw new Error('points to a non-public address');
      res = await fetch(current, { signal: ctrl.signal, redirect: 'manual', headers: { 'User-Agent': 'OMAG Accessibility Checker' } });
      if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
        current = new URL(res.headers.get('location'), current).href;
        await res.body?.cancel();
        continue;
      }
      break;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const len = Number(res.headers.get('content-length') || 0);
    if (len > MAX_BYTES) throw new Error('too large');
    const chunks = [];
    let total = 0;
    for await (const chunk of res.body) {
      total += chunk.length;
      if (total > MAX_BYTES) throw new Error('too large');
      chunks.push(chunk);
    }
    return { bytes: new Uint8Array(Buffer.concat(chunks)), lastModified: res.headers.get('last-modified') || null };
  } finally {
    clearTimeout(timer);
  }
}

export async function inspectPdf(link, allowPrivate = false) {
  const out = { ...link, fileName: decodeURIComponent(new URL(link.url).pathname.split('/').pop() || 'document.pdf') };
  try {
    const { bytes, lastModified } = await fetchPdf(link.url, allowPrivate);
    out.lastModified = lastModified;
    out.sizeKb = Math.round(bytes.length / 1024);
    const task = getDocument({ data: bytes, isEvalSupported: false, disableFontFace: true, useSystemFonts: false, verbosity: 0 });
    const doc = await task.promise;
    out.pageCount = doc.numPages;

    let chars = 0;
    const sample = Math.min(doc.numPages, 3);
    for (let i = 1; i <= sample; i++) {
      const p = await doc.getPage(i);
      const tc = await p.getTextContent();
      chars += tc.items.reduce((n, it) => n + (it.str ? it.str.trim().length : 0), 0);
    }
    out.hasText = chars >= 40 * sample;

    const markInfo = await doc.getMarkInfo().catch(() => null);
    const structTree = doc.numPages ? await (await doc.getPage(1)).getStructTree().catch(() => null) : null;
    out.tagged = !!(markInfo?.Marked || (structTree && structTree.children && structTree.children.length));

    const meta = await doc.getMetadata().catch(() => null);
    out.title = meta?.info?.Title?.trim() || null;
    out.lang = meta?.info?.Language || null;
    if (!out.lang) {
      // Catalog /Lang isn't exposed by every pdfjs version; best effort.
      try { out.lang = (await doc.getLanguage?.()) || null; } catch { /* ignore */ }
    }
    out.created = meta?.info?.CreationDate || null;
    await task.destroy();

    out.problems = [];
    if (!out.hasText) out.problems.push('scanned');
    else if (!out.tagged) out.problems.push('untagged');
    if (out.hasText && !out.title) out.problems.push('no-title');
    out.status = out.problems.length ? 'fail' : 'pass';
  } catch (e) {
    out.status = 'error';
    out.error = String(e.message || e).slice(0, 200);
  }
  return out;
}

export async function inspectPdfs(links, { allowPrivate = false, concurrency = 4, deadline = Infinity, log = () => {} } = {}) {
  const list = [...links];
  const results = [];
  let i = 0;
  async function worker() {
    while (i < list.length && Date.now() < deadline) {
      const link = list[i++];
      const r = await inspectPdf(link, allowPrivate);
      results.push(r);
      log(`pdf ${results.length}/${list.length}: ${r.fileName} -> ${r.status} ${r.problems?.join(',') || r.error || ''}`);
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker));
  const skipped = list.length - results.length;
  return { results, skipped };
}
