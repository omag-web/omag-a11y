// Scanner Lambda: triggered by SQS with {"id": "<scan id>"}.
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { SESv2Client, SendEmailCommand } from '@aws-sdk/client-sesv2';
import { runScan } from './scan.mjs';

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const s3 = new S3Client({});
const ses = new SESv2Client({});
const { TABLE_NAME, BUCKET_NAME, SITE_URL, FROM_EMAIL } = process.env;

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
  const text = `Your website accessibility report for ${report.site} is ready.

${s.pagesScanned} pages and ${s.pdfsChecked} PDFs checked.
${s.problemsToFix} problems to fix · ${s.aiSuggestions} AI suggestions to review · ${s.pdfsUnreadable} PDFs a screen reader can't read.

View your report: ${link}

This report is a risk-reduction tool from OMAG, not a legal certification of compliance.`;
  const html = `<div style="font-family:Arial,sans-serif;color:#1c2733;max-width:560px">
<p style="font-size:18px;font-weight:bold;color:#1f3d5c">Your accessibility report for ${report.site} is ready</p>
<p>${s.pagesScanned} pages and ${s.pdfsChecked} PDFs checked.</p>
<ul><li><b>${s.problemsToFix}</b> problems to fix</li><li><b>${s.aiSuggestions}</b> AI suggestions to review</li><li><b>${s.pdfsUnreadable}</b> PDFs a screen reader can't read</li></ul>
<p><a href="${link}" style="display:inline-block;background:#3a6a9a;color:#fff;padding:12px 18px;border-radius:6px;text-decoration:none;font-weight:bold">View your report</a></p>
<p style="font-size:12px;color:#4a5a6b">This report is a risk-reduction tool from OMAG, not a legal certification of compliance.</p></div>`;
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

  // leave ~60s to save results before Lambda's hard stop
  const deadline = Date.now() + Math.max(context.getRemainingTimeInMillis() - 90_000, 60_000);
  try {
    const report = await runScan(scan, {
      deadline,
      maxPages: Number(process.env.MAX_PAGES || 40),
      log: console.log,
      onProgress: (status, msg) => setStatus(id, status, msg).catch(() => {}),
    });
    const key = `reports/${id}.json`;
    await s3.send(new PutObjectCommand({ Bucket: BUCKET_NAME, Key: key, Body: JSON.stringify(report), ContentType: 'application/json' }));
    await setStatus(id, 'done', 'Report ready', { reportKey: key, site: report.site, stats: report.stats });
    await emailReport(scan, report).catch((e) => console.error('email failed', e));
  } catch (e) {
    console.error('scan failed', id, e);
    await setStatus(id, 'failed', String(e.message || e).slice(0, 300));
  }
}

export const handler = async (event, context) => {
  for (const record of event.Records || []) {
    const { id } = JSON.parse(record.body);
    await processScan(id, context);
  }
};
