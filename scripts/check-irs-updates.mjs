#!/usr/bin/env node
/**
 * Checks official IRS web pages for upcoming tax-year COLA / bracket releases
 * (401(k)/IRA limits, HSA limits, federal tax brackets & standard deductions).
 *
 * Usage:
 *   node scripts/check-irs-updates.mjs
 *   node scripts/check-irs-updates.mjs --target-year=2027
 *
 * Outputs JSON to stdout and, when GITHUB_OUTPUT is set, writes:
 *   found=true|false
 *   target_year=<YYYY>
 *   report_path=<path to markdown summary>
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const IRS_SOURCES = [
  {
    name: 'IRS 401(k)/IRA COLA page',
    url: 'https://www.irs.gov/retirement-plans/cola-increases-for-dollar-limitations-on-benefits-and-contributions',
  },
  {
    name: 'IRS Newsroom — Current Month Releases',
    url: 'https://www.irs.gov/newsroom/news-releases-for-current-month',
  },
  {
    name: 'IRS Newsroom',
    url: 'https://www.irs.gov/newsroom',
  },
];

const TAX_KEYWORDS = [
  /401\s*\(?k\)?/i,
  /inflation\s+adjustment/i,
  /standard\s+deduction/i,
  /tax\s+bracket/i,
  /health\s+savings\s+account/i,
  /\bhsa\b/i,
  /\bira\b/i,
  /\bcola\b/i,
  /cost[\s-]of[\s-]living/i,
  /rev\.?\s*proc\.?/i,
  /dollar\s+limitation/i,
];

function detectLatestSupportedYear() {
  const files = [
    path.join(ROOT, 'lib/tax/brackets.ts'),
    path.join(ROOT, 'lib/tax/contribution-limits.ts'),
  ];
  let maxYear = 2026;
  for (const file of files) {
    if (!fs.existsSync(file)) continue;
    const content = fs.readFileSync(file, 'utf8');
    const matches = [...content.matchAll(/year:\s*(20\d{2})/g)];
    for (const m of matches) {
      const y = Number(m[1]);
      if (Number.isFinite(y) && y > maxYear) maxYear = y;
    }
  }
  return maxYear;
}

function parseTargetYearArg(fallbackYear) {
  const arg = process.argv.find((a) => a.startsWith('--target-year='));
  if (!arg) return fallbackYear;
  const parsed = Number(arg.split('=')[1]);
  return Number.isFinite(parsed) && parsed >= 2025 ? parsed : fallbackYear;
}

function stripTags(html) {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractMatchingLinks(html, baseUrl, targetYear) {
  const yearRe = new RegExp(`\\b${targetYear}\\b`);
  const results = [];
  const seen = new Set();

  const anchorRe = /<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let match;
  while ((match = anchorRe.exec(html)) !== null) {
    const rawHref = match[1].trim();
    const text = stripTags(match[2]);
    if (!text || text.length < 12) continue;

    // Look at the anchor text + small surrounding snippet for context
    const start = Math.max(0, match.index - 120);
    const end = Math.min(html.length, match.index + match[0].length + 220);
    const context = stripTags(html.slice(start, end));

    const hasYear = yearRe.test(text) || yearRe.test(context);
    const hasKeyword = TAX_KEYWORDS.some((re) => re.test(text) || re.test(context));
    if (!hasYear || !hasKeyword) continue;

    let absUrl;
    try {
      absUrl = new URL(rawHref, baseUrl).toString();
    } catch {
      continue;
    }

    if (seen.has(absUrl)) continue;
    seen.add(absUrl);

    results.push({
      title: text.slice(0, 180),
      url: absUrl,
    });
  }

  return results;
}

async function fetchHtml(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'EliteCapitalEngine-TaxWatch/1.0 (+https://github.com/elitefamilynutrition-hue/Elite-Financial-Engine)',
        Accept: 'text/html,application/xhtml+xml',
      },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

function buildMarkdownReport({ latestSupported, targetYear, findings, errors }) {
  const lines = [
    `## IRS Tax Year ${targetYear} Release Check`,
    '',
    `- Current latest supported tax year in repo: **${latestSupported}**`,
    `- Target upcoming tax year scanned: **${targetYear}**`,
    `- Matching IRS links found: **${findings.length}**`,
    '',
  ];

  if (findings.length > 0) {
    lines.push('### Matching IRS Releases');
    for (const f of findings) {
      lines.push(`- [${f.title}](${f.url}) *(via ${f.source})*`);
    }
    lines.push('');
    lines.push('### Files to update (human-reviewed PR — do not auto-merge)');
    lines.push(`- \`lib/tax/brackets.ts\` — add \`TABLE_${targetYear}\` to \`FEDERAL_TAX_TABLES\``);
    lines.push(`- \`lib/tax/contribution-limits.ts\` — add \`LIMITS_${targetYear}\` to \`CONTRIBUTION_LIMITS_BY_YEAR\``);
    lines.push('- `lib/tax/brackets.test.ts` & `lib/tax/contribution-limits.test.ts` — add assertions for the new year');
    lines.push('');
    lines.push('### Verification checklist');
    lines.push('- [ ] Cross-check Single, MFJ, MFS, and Head of Household brackets against the IRS Rev. Proc. PDF');
    lines.push('- [ ] Cross-check 401(k), catch-up (50+ and 60–63), IRA, and HSA self/family ceilings');
    lines.push('- [ ] Run `npm test && npx tsc --noEmit && npm run build`');
  }

  if (errors.length > 0) {
    lines.push('', '### Fetch warnings');
    for (const e of errors) {
      lines.push(`- ${e.source}: ${e.message}`);
    }
  }

  return lines.join('\n');
}

async function main() {
  const latestSupported = detectLatestSupportedYear();
  const targetYear = parseTargetYearArg(latestSupported + 1);

  const findings = [];
  const errors = [];
  const globalSeen = new Set();

  for (const src of IRS_SOURCES) {
    try {
      const html = await fetchHtml(src.url);
      const links = extractMatchingLinks(html, src.url, targetYear);
      for (const link of links) {
        if (globalSeen.has(link.url)) continue;
        globalSeen.add(link.url);
        findings.push({ ...link, source: src.name });
      }
    } catch (err) {
      errors.push({
        source: src.name,
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }

  const found = findings.length > 0;
  const report = buildMarkdownReport({ latestSupported, targetYear, findings, errors });
  const reportPath = path.join(ROOT, '.irs-tax-report.md');

  if (process.env.GITHUB_OUTPUT) {
    fs.writeFileSync(reportPath, report, 'utf8');
    const out = [
      `found=${found ? 'true' : 'false'}`,
      `target_year=${targetYear}`,
      `report_path=${reportPath}`,
    ].join('\n') + '\n';
    fs.appendFileSync(process.env.GITHUB_OUTPUT, out, 'utf8');
  }

  console.log(
    JSON.stringify(
      {
        latestSupported,
        targetYear,
        found,
        findingsCount: findings.length,
        findings: findings.slice(0, 15),
        errors,
      },
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
