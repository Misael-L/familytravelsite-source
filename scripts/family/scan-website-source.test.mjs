import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { scanWebsiteSource } from './scan-website-source.mjs';
import { scanArtifactRoot, artifactScanFailed } from '../../client/tests/unit/family/secretScan.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const name = 'docs/family-integration/evidence/trek-521/b02d3c-planner-worker.json';
const body = readFileSync(path.join(root, name));
const identity = { repo: 'FamilyTravelSite', kind: 'archive' };
function fixture(t, content = body, filename = name) {
  const folder = mkdtempSync(path.join(os.tmpdir(), 'family-source-metadata-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const file = path.join(folder, filename); mkdirSync(path.dirname(file), { recursive: true }); writeFileSync(file, content);
  return folder;
}

test('ordinary scan still flags all22 public-origin occurrences; exact review changes only those findings', (t) => {
  const folder = fixture(t), ordinary = scanArtifactRoot(folder, identity), reviewed = scanWebsiteSource(folder, identity);
  assert.equal(ordinary.hits.length, 22); assert.equal(artifactScanFailed(ordinary), true);
  assert.equal(reviewed.reviewedPublicMetadataOccurrences, 22); assert.equal(artifactScanFailed(reviewed), false);
  assert.deepEqual(reviewed.scanned, ordinary.scanned);
  assert.deepEqual(readFileSync(path.join(folder, name)), body);
});
test('a changed byte or appended content requires a new review', (t) => {
  const result = scanWebsiteSource(fixture(t, Buffer.concat([body, Buffer.from('\n')])), identity);
  assert.equal(result.reviewedPublicMetadataOccurrences, 0); assert.equal(result.hits.length, 22);
});
test('same bytes at another path have no exception', (t) => {
  const result = scanWebsiteSource(fixture(t, body, 'docs/other-report.json'), identity);
  assert.equal(result.reviewedPublicMetadataOccurrences, 0); assert.equal(result.hits.length, 22);
});
test('dist and another repository retain the ordinary origin refusal', (t) => {
  const folder = fixture(t);
  for (const context of [{ repo: 'FamilyTravelSite', kind: 'dist' }, { repo: 'FamilyTravelApp', kind: 'archive' }]) {
    const result = scanWebsiteSource(folder, context);
    assert.equal(result.reviewedPublicMetadataOccurrences, 0); assert.equal(artifactScanFailed(result), true);
  }
});
test('a valid reviewed report cannot conceal a production URL in another file', (t) => {
  const folder = fixture(t);
  writeFileSync(path.join(folder, 'extra.json'), JSON.stringify({ origin: JSON.parse(body).actual_API_write_requests[0].origin }));
  const result = scanWebsiteSource(folder, identity);
  assert.equal(result.reviewedPublicMetadataOccurrences, 22);
  assert.equal(artifactScanFailed(result), true); assert.ok(result.hits.every((finding) => finding.path === 'extra.json'));
});
test('credential findings in another file are never reviewed as public-origin metadata', (t) => {
  const folder = fixture(t);
  writeFileSync(path.join(folder, 'extra.json'), JSON.stringify({ key: 'sb_secret_' + 'z'.repeat(32) }));
  const result = scanWebsiteSource(folder, identity);
  assert.equal(result.reviewedPublicMetadataOccurrences, 22); assert.equal(artifactScanFailed(result), true);
  assert.ok(result.hits.some((finding) => finding.path === 'extra.json' && finding.kind !== 'PROD_HOST'));
});
test('an escaping link or invalid artifact identity is still refused', (t) => {
  const folder = fixture(t); symlinkSync(path.join(root, name), path.join(folder, 'linked.json'));
  const result = scanWebsiteSource(folder, identity);
  assert.equal(result.reviewedPublicMetadataOccurrences, 0); assert.equal(artifactScanFailed(result), true);
  assert.equal(artifactScanFailed(scanWebsiteSource(folder, { repo: 'unreviewed', kind: 'archive' })), true);
});

const docReferences = [
  'docs/family-integration/evidence/trek-521/b05c5c2b2c-public-cover341-local.json',
  'docs/family-integration/trek-v5.2.1-delivery-plan.json',
];
const changelog = ['https://', 'supabase', '.com/changelog.md'].join('');
for (const file of docReferences) {
  const line = readFileSync(path.join(root, file), 'utf8').split(/\r?\n/)
    .find(value => value.includes(changelog));
  assert(line, 'known documentation evidence line exists');
  test(`only the exact reviewed documentation line is classified: ${file}`, t => {
    const folder = fixture(t, '\n\n' + line + '\n', file);
    const raw = scanArtifactRoot(folder, identity), reviewed = scanWebsiteSource(folder, identity);
    assert.equal(raw.hits.length, 1); assert.equal(artifactScanFailed(raw), true);
    assert.equal(reviewed.reviewedPublicDocumentationOccurrences, 1);
    assert.equal(artifactScanFailed(reviewed), false);
    assert.deepEqual(reviewed.scanned, raw.scanned);
    assert.equal(readFileSync(path.join(folder, file), 'utf8'), '\n\n' + line + '\n');
  });
  test(`changed line, query, or appended credentials still refuse: ${file}`, t => {
    for (const changed of [line + ' ', line.replace('.md', '.md?token=private'),
      line + ' sb_secret_' + 'z'.repeat(32)]) {
      const result = scanWebsiteSource(fixture(t, changed, file), identity);
      assert.equal(result.reviewedPublicDocumentationOccurrences, 0);
      assert.equal(artifactScanFailed(result), true);
    }
  });
  test(`adjacent credentials and unreviewed project URLs remain findings: ${file}`, t => {
    const extra = ['sb_secret_' + 'z'.repeat(32), ['https://fixture.', 'supabase', '.co/rest/v1'].join('')].join('\n');
    const result = scanWebsiteSource(fixture(t, line + '\n' + extra, file), identity);
    assert.equal(result.reviewedPublicDocumentationOccurrences, 1);
    assert.equal(artifactScanFailed(result), true); assert.ok(result.hits.length >= 2);
  });
  test(`same line at another path, in dist or another repo is refused: ${file}`, t => {
    assert.equal(artifactScanFailed(scanWebsiteSource(fixture(t, line, 'docs/other.json'), identity)), true);
    const folder = fixture(t, line, file);
    for (const context of [{repo:'FamilyTravelSite',kind:'dist'}, {repo:'FamilyTravelApp',kind:'archive'}]) {
      const result = scanWebsiteSource(folder, context);
      assert.equal(result.reviewedPublicDocumentationOccurrences, 0);
      assert.equal(artifactScanFailed(result), true);
    }
  });
}
