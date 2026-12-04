// Run a scan from your own computer without AWS storage:
//   node run-local.mjs https://yourtown.gov [small|large] > report.json
// Needs Chrome installed (set LOCAL_CHROME to its path) and, for the AI layer,
// AWS credentials with Bedrock access (or AI_ENABLED=false to skip AI).
import { runScan } from './scan.mjs';

const [url, population = 'small'] = process.argv.slice(2);
if (!url) {
  console.error('usage: node run-local.mjs <url> [small|large]');
  process.exit(1);
}
const report = await runScan(
  { id: 'local', url, population },
  {
    deadline: Date.now() + 10 * 60 * 1000,
    maxPages: Number(process.env.MAX_PAGES || 40),
    log: (m) => console.error(m),
    allowPrivate: process.env.ALLOW_PRIVATE === 'true',
  },
);
process.stdout.write(JSON.stringify(report, null, 2));
