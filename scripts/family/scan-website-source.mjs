/** Exact reviewed public-origin metadata; never an excluded file or generic URL allowance. */
import { createHash } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { scanArtifactRoot, artifactScanFailed, formatFinding } from '../../client/tests/unit/family/secretScan.ts';

const reviewed = Object.freeze({
  file: 'docs/family-integration/evidence/trek-521/b02d3c-planner-worker.json',
  sha256: '20ae3c8721d8732c27b003cd67488137d92f3c9c45514376614831d7029d7aa1',
  lines: Object.freeze([345, 357, 369, 381, 393, 405, 417, 429, 481, 493, 505]),
});

// Two reviewed JSON evidence lines contain canonical public documentation,
// not project endpoints. Bind their complete line bytes and exact paths; do
// not extend the ordinary Markdown rule to JSON or arbitrary bare URLs.
const documentationLines = Object.freeze({
  'docs/family-integration/evidence/trek-521/b05c5c2b2c-public-cover341-local.json':
    'fe05bf4d71f78de4cf9bea31cc8546f6d2a148bef491fe5c8ead1ea03f7430fb',
  'docs/family-integration/trek-v5.2.1-delivery-plan.json':
    '62f5e818c0beeffa3967492fdb08492fe505d6999174c967ecdaf00255674105',
});

export function scanWebsiteSource(root, identity) {
  const result = scanArtifactRoot(root, identity);
  let metadata = 0, documentation = 0;
  if (identity?.repo === 'FamilyTravelSite' && identity?.kind === 'archive'
      && result.readErrors.length === 0 && result.escapes.length === 0) {
    // The ordinary classifier scans every byte first. Only these two origin
    // classifications in this exact immutable report are reviewed as public
    // metadata. Added content, another path, credentials and I/O failures retain
    // the ordinary failure behavior. No source file is rewritten or omitted.
    try {
      const body = readFileSync(path.join(root, reviewed.file));
      if (createHash('sha256').update(body).digest('hex') === reviewed.sha256) {
        result.hits = result.hits.filter((finding) => {
          const allowed = finding.cls === 'HIT' && finding.path === reviewed.file
            && ['PROD_HOST', 'SUPABASE_CO'].includes(finding.kind) && reviewed.lines.includes(finding.line);
          if (allowed) metadata++;
          return !allowed;
        });
      }
    } catch { /* The ordinary scanner already records any unreadable input. */ }
    const lines = new Map();
    result.hits = result.hits.filter((finding) => {
      if (finding.cls !== 'HIT' || finding.kind !== 'SUPABASE_CO'
          || !Object.hasOwn(documentationLines, finding.path)) return true;
      try {
        if (!lines.has(finding.path)) lines.set(finding.path,
          readFileSync(path.join(root, finding.path), 'utf8').split(/\r?\n/));
        const line = lines.get(finding.path)[finding.line - 1];
        if (typeof line === 'string'
            && createHash('sha256').update(line).digest('hex') === documentationLines[finding.path]) {
          documentation++; return false;
        }
      } catch { /* Keep ordinary findings when a reviewed input cannot be read. */ }
      return true;
    });
  }
  return { ...result, reviewedPublicMetadataOccurrences: metadata,
    reviewedPublicDocumentationOccurrences: documentation,
    reviewedPublicMetadataSha256: metadata ? reviewed.sha256 : null };
}

function argument(name) {
  const prefix = `--${name}=`;
  const found = process.argv.slice(2).find((value) => value.startsWith(prefix));
  return found?.slice(prefix.length);
}

if (process.argv[1] && pathToFileURL(realpathSync(process.argv[1])).href === import.meta.url) {
  if (argument('mode') !== 'artifact' || !argument('root')) throw Error('Explicit source artifact context required');
  const result = scanWebsiteSource(argument('root'), { repo: argument('repo'), kind: argument('kind') });
  for (const finding of result.hits) process.stderr.write(`${formatFinding(finding)}\n`);
  for (const row of result.readErrors) process.stderr.write(`READ ${row.code} ${row.path}\n`);
  for (const row of result.escapes) process.stderr.write(`ESCAPE ${row.code} ${row.path}\n`);
  if (artifactScanFailed(result)) process.exit(1);
  process.stdout.write(`artifact_scan_ok files=${result.scanned.length} reviewed_public_metadata=${result.reviewedPublicMetadataOccurrences}\n`);
}
