// API Lambda (HTTP API, payload v2):
//   POST /scans       start a scan  {url, email, population: "small"|"large", orgName?}
//   GET  /scans/{id}  status, plus the report once it's done
import { randomUUID } from 'node:crypto';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, PutCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { S3Client, GetObjectCommand } from '@aws-sdk/client-s3';
import { SQSClient, SendMessageCommand } from '@aws-sdk/client-sqs';
import { normalizeUrl, assertPublicHost } from './safeurl.mjs';

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const s3 = new S3Client({});
const sqs = new SQSClient({});
const { TABLE_NAME, BUCKET_NAME, QUEUE_URL } = process.env;
const PER_IP_PER_DAY = Number(process.env.PER_IP_PER_DAY || 5);
const PER_SITE_PER_DAY = Number(process.env.PER_SITE_PER_DAY || 3);
const PER_EMAIL_PER_DAY = Number(process.env.PER_EMAIL_PER_DAY || 3);
const GLOBAL_PER_DAY = Number(process.env.GLOBAL_PER_DAY || 300);
const TURNSTILE_SECRET = process.env.TURNSTILE_SECRET || '';

/** Cloudflare Turnstile bot check. Skipped when no secret is configured. */
async function passesBotCheck(token, ip) {
  if (!TURNSTILE_SECRET) return true;
  if (!token || typeof token !== 'string' || token.length > 4096) return false;
  try {
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ secret: TURNSTILE_SECRET, response: token, remoteip: ip }),
      signal: AbortSignal.timeout(8000),
    });
    const data = await res.json();
    return data.success === true;
  } catch (e) {
    console.error('turnstile check failed', e);
    return false;
  }
}
const RETENTION_DAYS = Number(process.env.RETENTION_DAYS || 548); // ~18 months

const json = (statusCode, body) => ({ statusCode, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'strict-transport-security': 'max-age=63072000; includeSubDomains', 'content-security-policy': "default-src 'none'; frame-ancestors 'none'", 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer' }, body: JSON.stringify(body) });

/** Atomically bumps a daily counter; returns false if it's over the limit. */
async function underLimit(key, limit) {
  const day = new Date().toISOString().slice(0, 10);
  try {
    await ddb.send(new UpdateCommand({
      TableName: TABLE_NAME,
      Key: { id: `limit#${key}#${day}` },
      UpdateExpression: 'ADD hits :one SET #ttl = :ttl',
      ConditionExpression: 'attribute_not_exists(hits) OR hits < :max',
      ExpressionAttributeNames: { '#ttl': 'ttl' },
      ExpressionAttributeValues: { ':one': 1, ':max': limit, ':ttl': Math.floor(Date.now() / 1000) + 2 * 86400 },
    }));
    return true;
  } catch (e) {
    if (e.name === 'ConditionalCheckFailedException') return false;
    throw e;
  }
}

async function startScan(event) {
  let body;
  try {
    body = JSON.parse(event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString() : event.body || '{}');
  } catch {
    return json(400, { error: 'Invalid request.' });
  }
  if (body.website) return json(200, { id: randomUUID() }); // honeypot field filled in by a bot

  const ip = event.requestContext?.http?.sourceIp || 'unknown';
  if (!(await passesBotCheck(body.turnstileToken, ip))) {
    return json(400, { error: 'Please complete the "verify you are human" check and try again.' });
  }

  let url;
  try {
    url = normalizeUrl(body.url);
    await assertPublicHost(url.hostname);
  } catch (e) {
    return json(400, { error: e.code === 'ENOTFOUND' ? `We couldn't find ${body.url}. Check the spelling.` : e.message });
  }

  const email = String(body.email || '').trim().slice(0, 200);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json(400, { error: 'Please check the email address.' });
  const population = body.population === 'large' ? 'large' : 'small';
  const orgName = String(body.orgName || '').trim().slice(0, 120) || null;

  const site = url.hostname.replace(/^www\./, '');
  if (!(await underLimit(`ip#${ip}`, PER_IP_PER_DAY))) return json(429, { error: 'You\'ve reached today\'s limit of scans. Please try again tomorrow.' });
  if (!(await underLimit(`site#${site}`, PER_SITE_PER_DAY))) return json(429, { error: `${site} has already been scanned several times today. Please try again tomorrow.` });
  if (email && !(await underLimit(`email#${email.toLowerCase()}`, PER_EMAIL_PER_DAY))) return json(429, { error: 'That email address has already received several reports today. Please try again tomorrow.' });
  if (!(await underLimit('global', GLOBAL_PER_DAY))) return json(429, { error: 'The checker is busy today. Please try again tomorrow.' });

  const id = randomUUID();
  const now = new Date().toISOString();
  await ddb.send(new PutCommand({
    TableName: TABLE_NAME,
    Item: {
      id, url: url.href, site, email: email || null, population, orgName, ip,
      status: 'queued', progress: 'Waiting to start', createdAt: now, updatedAt: now,
      ttl: Math.floor(Date.now() / 1000) + RETENTION_DAYS * 86400,
    },
  }));
  await sqs.send(new SendMessageCommand({ QueueUrl: QUEUE_URL, MessageBody: JSON.stringify({ id }) }));
  return json(202, { id });
}

async function getScan(id) {
  if (!/^[0-9a-f-]{36}$/i.test(id || '')) return json(404, { error: 'Report not found.' });
  const { Item } = await ddb.send(new GetCommand({ TableName: TABLE_NAME, Key: { id } }));
  if (!Item) return json(404, { error: 'Report not found.' });
  const out = { id, site: Item.site, url: Item.url, status: Item.status, progress: Item.progress, createdAt: Item.createdAt, updatedAt: Item.updatedAt };
  if (Item.status === 'done' && Item.reportKey) {
    const obj = await s3.send(new GetObjectCommand({ Bucket: BUCKET_NAME, Key: Item.reportKey }));
    out.report = JSON.parse(await obj.Body.transformToString());
  }
  return json(200, out);
}

export const handler = async (event) => {
  try {
    const method = event.requestContext?.http?.method;
    if (method === 'POST' && event.rawPath === '/scans') return await startScan(event);
    if (method === 'GET' && event.rawPath.startsWith('/scans/')) return await getScan(event.pathParameters?.id);
    return json(404, { error: 'Not found' });
  } catch (e) {
    console.error(e);
    return json(500, { error: 'Something went wrong on our end. Please try again.' });
  }
};
