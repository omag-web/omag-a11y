// Admin Lambda (read-only), behind a Cognito sign-in on the HTTP API:
//   GET /admin/scans   every scan with its summary, for the staff dashboard
// Its role can only read the scans table and saved reports.
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, ScanCommand, GetCommand } from '@aws-sdk/lib-dynamodb';
import { S3Client, GetObjectCommand } from '@aws-sdk/client-s3';

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const s3 = new S3Client({});
const { TABLE_NAME, BUCKET_NAME } = process.env;

const json = (statusCode, body) => ({ statusCode, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'strict-transport-security': 'max-age=63072000; includeSubDomains', 'content-security-policy': "default-src 'none'; frame-ancestors 'none'", 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer' }, body: JSON.stringify(body) });

/** Compact per-finding summary; matches what the scanner stores when a scan finishes. */
function summarize(report) {
  return report.findings.map((f) => ({ r: f.ruleId, t: f.title, e: f.effort || null, n: f.pdfCount || f.pageCount || 0, s: f.source }));
}

// Scans saved before the dashboard existed have no stored summary; read it from the report.
async function backfill(item) {
  try {
    const obj = await s3.send(new GetObjectCommand({ Bucket: BUCKET_NAME, Key: item.reportKey }));
    return summarize(JSON.parse(await obj.Body.transformToString()));
  } catch {
    return [];
  }
}

async function listScans() {
  const items = [];
  let ExclusiveStartKey;
  do {
    const res = await ddb.send(new ScanCommand({
      TableName: TABLE_NAME,
      ExclusiveStartKey,
      FilterExpression: 'attribute_exists(createdAt)', // skips the rate-limit counters
      ProjectionExpression: 'id, site, #u, orgName, population, email, #s, progress, createdAt, updatedAt, stats, findingSummary, aiUsage, reportKey',
      ExpressionAttributeNames: { '#s': 'status', '#u': 'url' },
    }));
    items.push(...(res.Items || []));
    ExclusiveStartKey = res.LastEvaluatedKey;
  } while (ExclusiveStartKey);

  const missing = items.filter((i) => i.status === 'done' && !i.findingSummary && i.reportKey).slice(0, 60);
  await Promise.all(missing.map(async (i) => { i.findingSummary = await backfill(i); }));

  return items
    .map(({ reportKey, ...rest }) => rest)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

export const handler = async (event) => {
  try {
    if (event.requestContext?.http?.method === 'GET' && event.rawPath === '/admin/scans') {
      const who = event.requestContext?.authorizer?.jwt?.claims?.email || 'unknown';
      console.log('admin scans viewed by', who);
      const [scans, pricing] = await Promise.all([
        listScans(),
        ddb.send(new GetCommand({ TableName: TABLE_NAME, Key: { id: 'config#pricing' } })).then((r) => r.Item || null).catch(() => null),
      ]);
      return json(200, { scans, pricing, generatedAt: new Date().toISOString() });
    }
    return json(404, { error: 'Not found' });
  } catch (e) {
    console.error(e);
    return json(500, { error: 'Something went wrong loading the dashboard.' });
  }
};
