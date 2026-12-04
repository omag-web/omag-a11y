// Run a scan from your own computer without AWS storage:
//   node run-local.mjs https://yourtown.gov [small|large] > report.json
// Needs Chrome installed (set LOCAL_CHROME to its path) and, for the AI layer,
// AWS credentials with Bedrock access (or AI_ENABLED=false to skip AI).
import { runScan } from './scan.mjs';
import { crawlAndInspect } from './crawler.mjs';

const [url, population = 'small'] = process.argv.slice(2);
if (!url) {
  console.error('usage: node run-local.mjs <url> [small|large]');
  process.exit(1);
}
const log = (m) => console.error(m);
const allowPrivate = process.env.ALLOW_PRIVATE === 'true';
const report = await runScan(
  { id: 'local', url, population },
  {
    maxPages: Number(process.env.MAX_PAGES || 40),
    log,
    // JSON round-trip mirrors what crossing the Lambda boundary does
    crawler: async (args) => JSON.parse(JSON.stringify(await crawlAndInspect({ ...args, allowPrivate, log }))),
  },
);
process.stdout.write(JSON.stringify(report, null, 2));
