// Daily price check: looks up the AI model's current on-demand price in the AWS Price List
// API and saves it to the scans table (id "config#pricing"). The scanner uses the saved
// price for each scan's cost estimate; the staff dashboard shows where it came from.
// If the model can't be found, the last good price (or the template default) stays in use
// and the dashboard says so.
import { PricingClient, GetProductsCommand, DescribeServicesCommand } from '@aws-sdk/client-pricing';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, PutCommand } from '@aws-sdk/lib-dynamodb';

const pricing = new PricingClient({ region: 'us-east-1' }); // the Price List API lives in us-east-1
const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const { TABLE_NAME } = process.env;
const MODEL_ID = process.env.MODEL_ID || 'openai.gpt-6-luna';
const REGION = process.env.PRICE_REGION || 'us-east-1';
const DEFAULT_IN = Number(process.env.DEFAULT_PRICE_IN_PER_M || 0.11);
const DEFAULT_OUT = Number(process.env.DEFAULT_PRICE_OUT_PER_M || 0.55);
const SERVICE_CODES = ['AmazonBedrock', 'AmazonBedrockFoundationModels', 'AmazonBedrockService'];
const KEY = 'config#pricing';

const squash = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
// "openai.gpt-6-luna" -> "gpt6luna"
const needle = squash(MODEL_ID.replace(/^[a-z]+\./i, '').replace(/[:@].*$/, '').replace(/-v\d+$/i, ''));

/** "1K tokens" -> 1000, "Million tokens" -> 1e6, "tokens" -> 1 */
export function tokensPerUnit(unit = '', description = '') {
  const t = `${unit} ${description}`.toLowerCase();
  if (/million|\b1\s*m\b|per\s*1m|1m\s*(input|output)?\s*tokens/.test(t)) return 1e6;
  if (/thousand|\b1\s*k\b|per\s*1k|1k\s*(input|output)?\s*tokens|1,000/.test(t)) return 1e3;
  return 1;
}

/** Pulls input/output per-million prices for the model out of raw price list entries. */
export function extractPrices(priceListJsonStrings) {
  // Regional standard rates first; "global" cross-region rates only if no regional rate is listed.
  const found = { input: [], output: [], globalInput: [], globalOutput: [] };
  const seen = [];
  for (const raw of priceListJsonStrings) {
    if (!squash(raw).includes(needle)) continue;
    const item = JSON.parse(raw);
    const attrs = item.product?.attributes || {};
    for (const term of Object.values(item.terms?.OnDemand || {})) {
      for (const dim of Object.values(term.priceDimensions || {})) {
        const usd = Number(dim.pricePerUnit?.USD);
        if (!Number.isFinite(usd) || usd <= 0) continue;
        const text = `${attrs.usagetype || ''} ${attrs.inferenceType || ''} ${attrs.feature || ''} ${dim.description || ''}`.toLowerCase();
        seen.push({ usagetype: attrs.usagetype, unit: dim.unit, usd, description: dim.description });
        // standard on-demand only: skip batch, cached, priority, flex, provisioned, etc.
        if (/batch|cache|priority|flex|provisioned|reserved|latency|training|storage|custom|image|audio|video|embed|long_?ctx|long context/.test(text)) continue;
        const perM = usd * (1e6 / tokensPerUnit(dim.unit, dim.description));
        const isGlobal = /global/.test(text);
        if (/output/.test(text)) (isGlobal ? found.globalOutput : found.output).push(perM);
        else if (/input/.test(text)) (isGlobal ? found.globalInput : found.input).push(perM);
      }
    }
  }
  // most common value wins (several regional / profile entries usually share a price)
  const mode = (xs) => {
    if (!xs.length) return null;
    const counts = new Map();
    for (const x of xs) counts.set(Math.round(x * 1e6) / 1e6, (counts.get(Math.round(x * 1e6) / 1e6) || 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0];
  };
  const regional = found.input.length && found.output.length;
  return {
    inPerM: regional ? mode(found.input) : mode(found.globalInput),
    outPerM: regional ? mode(found.output) : mode(found.globalOutput),
    rate: regional ? 'standard' : 'global',
    matches: seen.length,
    sample: seen.slice(0, 8),
  };
}

async function fetchService(serviceCode) {
  const out = [];
  let NextToken;
  let pages = 0;
  do {
    const res = await pricing.send(new GetProductsCommand({
      ServiceCode: serviceCode,
      Filters: [{ Type: 'TERM_MATCH', Field: 'regionCode', Value: REGION }],
      MaxResults: 100,
      NextToken,
    }));
    out.push(...(res.PriceList || []));
    NextToken = res.NextToken;
    pages += 1;
  } while (NextToken && pages < 200);
  return out;
}

export const handler = async () => {
  const checkedAt = new Date().toISOString();
  const { Item: previous } = await ddb.send(new GetCommand({ TableName: TABLE_NAME, Key: { id: KEY } }));
  const tried = [];
  let result = null;
  let serviceUsed = null;
  let lastError = null;

  for (const code of SERVICE_CODES) {
    try {
      const svc = await pricing.send(new DescribeServicesCommand({ ServiceCode: code, MaxResults: 1 }));
      if (!svc.Services?.length) { tried.push(`${code}: not in price list`); continue; }
      const list = await fetchService(code);
      const r = extractPrices(list);
      tried.push(`${code}: ${list.length} entries, ${r.matches} for ${needle}`);
      if (r.inPerM && r.outPerM) { result = r; serviceUsed = code; break; }
      if (r.matches && !result) result = r; // keep for diagnostics
    } catch (e) {
      lastError = String(e.message || e).slice(0, 200);
      tried.push(`${code}: error ${lastError}`);
    }
  }

  const sane = result && result.inPerM && result.outPerM
    && result.inPerM > 0.001 && result.inPerM < 200 && result.outPerM > 0.001 && result.outPerM < 500;

  // Only compare against a previous price recorded with the same lookup rules (v2),
  // so a change in how we read the price list isn't reported as a price change.
  const prev = previous?.v === 2 ? previous : null;
  let item;
  if (sane) {
    item = {
      id: KEY, v: 2, status: 'ok', model: MODEL_ID, inPerM: result.inPerM, outPerM: result.outPerM,
      source: `AWS price list (${result.rate} rate, ${REGION})`, checkedAt, lastGoodAt: checkedAt,
      changedAt: prev && (prev.inPerM !== result.inPerM || prev.outPerM !== result.outPerM) ? checkedAt : prev?.changedAt || null,
      previousInPerM: prev?.status === 'ok' && prev.inPerM !== result.inPerM ? prev.inPerM : prev?.previousInPerM ?? null,
      previousOutPerM: prev?.status === 'ok' && prev.outPerM !== result.outPerM ? prev.outPerM : prev?.previousOutPerM ?? null,
      note: tried.join(' · '),
    };
  } else {
    // keep using the last good price, or the template default
    const keep = previous?.lastGoodAt ? previous : null;
    item = {
      id: KEY, v: 2, status: 'not-found', model: MODEL_ID,
      inPerM: keep?.inPerM ?? DEFAULT_IN, outPerM: keep?.outPerM ?? DEFAULT_OUT,
      source: keep ? `Last price found on ${keep.lastGoodAt.slice(0, 10)}` : 'Default from template.yaml',
      checkedAt, lastGoodAt: keep?.lastGoodAt ?? null, changedAt: keep?.changedAt ?? null,
      note: (lastError ? `${lastError} · ` : '') + tried.join(' · '),
    };
  }
  await ddb.send(new PutCommand({ TableName: TABLE_NAME, Item: item }));
  const summary = { ...item, sample: result?.sample || [] };
  console.log(JSON.stringify(summary));
  return summary;
};
