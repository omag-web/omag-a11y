// Scanner Lambda: triggered by SQS with {"id": "<scan id>"}.
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { SESv2Client, SendEmailCommand } from '@aws-sdk/client-sesv2';
import { LambdaClient, InvokeCommand } from '@aws-sdk/client-lambda';
import { NodeHttpHandler } from '@smithy/node-http-handler';
import { runScan } from './scan.mjs';
import { getUsage, setPrices } from './ai.mjs';

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const s3 = new S3Client({});
const ses = new SESv2Client({});
const lambda = new LambdaClient({ requestHandler: new NodeHttpHandler({ requestTimeout: 900_000, connectionTimeout: 10_000 }), maxAttempts: 1 });
const { TABLE_NAME, BUCKET_NAME, SITE_URL, FROM_EMAIL, CRAWLER_FUNCTION } = process.env;

/** Runs the crawl in the isolated crawler Lambda (no AWS permissions) and returns its results. */
async function remoteCrawler(args) {
  const res = await lambda.send(new InvokeCommand({ FunctionName: CRAWLER_FUNCTION, Payload: Buffer.from(JSON.stringify(args)) }));
  const body = JSON.parse(Buffer.from(res.Payload || []).toString() || '{}');
  if (res.FunctionError) throw new Error(`Crawler failed: ${body.errorMessage || res.FunctionError}`);
  if (!body.ok) throw new Error(body.error || 'The crawl failed.');
  return body;
}

async function setStatus(id, status, progress, extra = {}) {
  const names = { '#s': 'status', '#p': 'progress', '#u': 'updatedAt' };
  const values = { ':s': status, ':p': progress, ':u': new Date().toISOString() };
  let expr = 'SET #s = :s, #p = :p, #u = :u';
  for (const [k, v] of Object.entries(extra)) {
    names[`#${k}`] = k;
    values[`:${k}`] = v;
    expr += `, #${k} = :${k}`;
  }
  await ddb.send(new UpdateCommand({ TableName: TABLE_NAME, Key: { id }, UpdateExpression: expr, ExpressionAttributeNames: names, ExpressionAttributeValues: values }));
}

async function emailReport(scan, report) {
  if (!FROM_EMAIL || !scan.email) return;
  const link = `${SITE_URL.replace(/\/$/, '')}/report.html?id=${encodeURIComponent(scan.id)}`;
  const s = report.stats;
  const kinds = report.findings.length;
  const quick = report.findings.filter((f) => f.effort === 'easy').length;
  const line1 = kinds ? `We found ${kinds} kind${kinds === 1 ? '' : 's'} of problems${quick ? `, and ${quick} of them are quick fixes you can likely do yourself` : ''}.` : 'Good news: our checks didn\'t find any problems.';
  const text = `Your website accessibility report for ${report.site} is ready.

We checked ${s.pagesScanned} pages and ${s.pdfsChecked} PDF documents.
${line1}

The report explains each problem in plain English, who it affects, and how to fix it, step by step.

View your report: ${link}

This report is a tool from OMAG to help you find and fix common problems. It is not a legal sign-off that your website meets the law.`;
  const html = `<div style="font-family:Arial,sans-serif;color:#1c2733;max-width:560px;font-size:16px;line-height:1.5">
<p style="font-size:20px;font-weight:bold;color:#1f3d5c">Your website accessibility report is ready</p>
<p>We checked <b>${s.pagesScanned} pages</b> and <b>${s.pdfsChecked} PDF documents</b> on ${report.site}.</p>
<p>${line1}</p>
<p>The report explains each problem in plain English, who it affects, and how to fix it, step by step.</p>
<p><a href="${link}" style="display:inline-block;background:#3a6a9a;color:#fff;padding:12px 18px;border-radius:6px;text-decoration:none;font-weight:bold">View your report</a></p>
<p style="font-size:13px;color:#4a5a6b">This report is a tool from OMAG to help you find and fix common problems. It is not a legal sign-off that your website meets the law.</p></div>`;
  await ses.send(new SendEmailCommand({
    FromEmailAddress: FROM_EMAIL,
    Destination: { ToAddresses: [scan.email] },
    Content: { Simple: { Subject: { Data: `Accessibility report ready: ${report.site}` }, Body: { Text: { Data: text }, Html: { Data: html } } } },
  }));
}

async function processScan(id, context) {
  const { Item: scan } = await ddb.send(new GetCommand({ TableName: TABLE_NAME, Key: { id } }));
  if (!scan) return console.warn('scan not found', id);
  if (scan.status === 'done') return;

  // Use the latest price from the daily price check (falls back to the template default).
  try {
    const { Item: p } = await ddb.send(new GetCommand({ TableName: TABLE_NAME, Key: { id: 'config#pricing' } }));
    setPrices(p);
  } catch (e) {
    console.warn('price lookup failed; using default', e.message);
  }

  // Leave ~3 minutes after the crawl for the AI review and saving.
  const budgetMs = Math.max(context.getRemainingTimeInMillis() - 180_000, 120_000);
  try {
    const report = await runScan(scan, {
      crawler: remoteCrawler,
      budgetMs,
      maxPages: Number(process.env.MAX_PAGES || 40),
      log: console.log,
      onProgress: (status, msg) => setStatus(id, status, msg).catch(() => {}),
    });
    const key = `reports/${id}.json`;
    await s3.send(new PutObjectCommand({ Bucket: BUCKET_NAME, Key: key, Body: JSON.stringify(report), ContentType: 'application/json' }));
    const findingSummary = report.findings.map((f) => ({ r: f.ruleId, t: f.title, e: f.effort || null, n: f.pdfCount || f.pageCount || 0, s: f.source }));
    await setStatus(id, 'done', 'Report ready', { reportKey: key, site: report.site, stats: report.stats, findingSummary, aiUsage: getUsage() });
    await emailReport(scan, report).catch((e) => console.error('email failed', e));
  } catch (e) {
    console.error('scan failed', id, e);
    await setStatus(id, 'failed', String(e.message || e).slice(0, 300), { aiUsage: getUsage() });
  }
}

export const handler = async (event, context) => {
  for (const record of event.Records || []) {
    const { id } = JSON.parse(record.body);
    await processScan(id, context);
  }
};
