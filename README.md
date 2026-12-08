# OMAG Website Accessibility Checker

A free tool for OMAG members. A town enters its website address and gets a plain-language report on what to fix to meet the ADA Title II web rule (WCAG 2.1 AA), with the easiest wins first.

- **Member pages:** `docs/`, served from S3 through CloudFront at `web-audit.omag.org` (security headers, compression, caching). GitHub Pages also publishes a copy at omag-web.github.io/omag-a11y.
- **Sample report (no backend needed):** `report.html?id=sample`
- **Backend:** AWS (stack `omag-a11y`, us-east-1), deployed by GitHub Actions on every push to `main`

## How it works

```
Member's browser ──POST /scans──▶ API Lambda ──▶ DynamoDB (scan record) + SQS
                                                        │
                                   Scanner Lambda (container, headless Chrome) ◀─┘
                                     1. Crawl up to 40 pages, run axe-core on each   ← AUTOMATED CHECK
                                     2. Download linked PDFs, test for text / tags   ← AUTOMATED CHECK
                                     3. GPT-6 Luna on Bedrock: review alt text vs image ← AI SUGGESTION
                                        and sort failing PDFs into now/soon/archive
                                        Bedrock: 2–3 sentence plain-language overview
                                     4. Save report JSON to S3, email the link (SES)
Member's browser ──GET /scans/{id}──▶ API Lambda ──▶ status, then the report
```

The AI layer is optional. If Bedrock is off (`AI_ENABLED=false`) or a model call fails, the report still includes every automated finding. Anything the AI produced is labeled **AI suggestion** on the report.

| Folder | What's in it |
|---|---|
| `backend/scanner/` | Scanner Lambda (Docker image): `crawl.mjs` (Chrome + axe), `pdf.mjs`, `ai.mjs`, `report.mjs`, `rules.mjs` (the plain-language wording for each check) |
| `backend/api/` | API Lambda: start a scan, read status/report, rate limits |
| `docs/` | Member pages: `index.html` (start), `report.html` (report), `styles.css` |
| `template.yaml` | All AWS resources (SAM) |
| `.github/workflows/deploy.yml` | Deploys the backend, then the pages |

## One-time setup

1. **Create the repo** `omag-web/omag-a11y` and push this folder to `main`.
2. **AI model:** `openai.gpt-6-luna` for both text and image review, called through Bedrock's OpenAI-compatible `bedrock-mantle` endpoint and signed with the Lambda's IAM role, so no API key is stored. Run one prompt with it in the Bedrock console's Workbench first so that its one-time first-use step happens. To change models, edit `TextModelId` / `VisionModelId` in `template.yaml`.
3. **Deploy role for GitHub Actions.** Its exact policies live in `infra/deploy-role-policy.json` (permissions, limited to resources named `omag-a11y*`) and `infra/deploy-role-trust.json` (only this repo can use it). Background: The workflow assumes `arn:aws:iam::237264540272:role/omag-a11y-deploy`: an IAM role that GitHub's OIDC provider can assume for `repo:omag-web/omag-a11y:ref:refs/heads/main`, with permission to deploy CloudFormation/SAM stacks (CloudFormation, Lambda, ECR, IAM role creation, DynamoDB, S3, SQS, API Gateway, Budgets). If Pip's workflow already uses an OIDC role, add this repo to that role's trust policy.
4. **Repo variables** (Settings › Secrets and variables › Actions › Variables):
   - `FROM_EMAIL`: an SES-verified sender, such as `noreply@omag.org`. Leave it unset to skip emails. SES starts in sandbox mode and can only send to verified addresses until you request production access.
   - `HOSTED_ZONE_ID`: the omag.org Route 53 zone ID. The workflow uses it to point `web-audit.omag.org` at GitHub Pages.
   - Optional: `SITE_URL` (default `https://web-audit.omag.org`), `AI_ENABLED` (`true`/`false`).
5. **GitHub Pages:** Settings › Pages › Source: *GitHub Actions*. Custom domain: `web-audit.omag.org`, with Enforce HTTPS on.
6. **Budget:** the stack creates a $25/month budget that emails `mburleson@omag.org` at 80% actual and 100% forecasted. It filters on the stack-name tag, so in Billing › Cost allocation tags, activate `aws:cloudformation:stack-name`.
7. Push to `main`. Then check: open `https://web-audit.omag.org/report.html?id=sample`, and run a real scan of omag.org.

## Staff dashboard

`admin.html` is OMAG's internal dashboard: which member towns have checked their sites, whether each is improving since its first scan, who to follow up with, the most common problems across members, recent scans, and a CSV export.

- Sign-in is a Cognito user pool (`omag-a11y-admins`), admin-created accounts only, optional authenticator-app MFA. The first admin (`AdminEmail` in `template.yaml`) gets an email invite on the first deploy.
- Add staff in the AWS console: Cognito › User pools › omag-a11y-admins › Users › Create user (send an email invitation).
- Data comes from `GET /admin/scans`, which API Gateway only serves with a valid sign-in. `AdminFunction` can only read the scans table and reports.

## Limits and safety

- **Chrome is isolated.** `CrawlerFunction` is the only code that opens scanned sites or parses their PDFs, and its role has no AWS permissions beyond its own logs. `ScannerFunction` (DynamoDB, S3, Bedrock, SES) never runs untrusted content.
- AI text is filtered before it reaches a report: links and web addresses are stripped, lengths are capped, and an overview that claims compliance is dropped.
- Optional bot check: set the repo variable `TURNSTILE_SITE_KEY` and the secret `TURNSTILE_SECRET` (Cloudflare Turnstile, free) and the start page requires it.

- Up to 40 pages and 150 PDFs per scan, max 3 scans running at once (queued beyond that).
- 5 scans per IP per day, 3 per site per day, and 300 per day in total, and 3 report emails per address per day. Change these with the API function's environment variables `PER_IP_PER_DAY`, `PER_SITE_PER_DAY` and `GLOBAL_PER_DAY`.
- The scanner refuses addresses that resolve to private or internal networks (SSRF protection), on every page and PDF host.
- Site content sent to the AI is fenced as data. The model is told never to follow instructions inside it.
- Reports and scan records are kept for 18 months, then deleted automatically.
- Report links use random IDs. Anyone with a link can view that report, and reports aren't listed or indexed anywhere.

## Running a scan from your computer

```bash
cd backend/scanner
npm install
# Uses AWS credentials for Bedrock; set AI_ENABLED=false to skip the AI layer
LOCAL_CHROME="C:/Program Files/Google/Chrome/Application/chrome.exe" node run-local.mjs https://yourtown.gov small > report.json
```

To preview the pages, serve `docs/` (`npx serve docs` or `python -m http.server 8000` from `docs/`) and open `report.html?id=sample`.

## Changing the wording

Each automated check's title, "why it matters" and "how to fix" text lives in `backend/scanner/rules.mjs`, keyed by axe-core rule ID. A check that isn't listed there falls back to axe's own wording. PDF wording is in `report.mjs`.

---
This report is a risk-reduction tool from OMAG, not a legal certification of compliance.
