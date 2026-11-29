#!/usr/bin/env python3
"""Report possible modified backend excerpts. Diagnostic only; never omit or publish."""
from pathlib import Path
import argparse
import collections
import hashlib
import json
import re
import subprocess

from source_boundary import ROOT, review
from website_source_review import source_tree

MAX_TEXT_BYTES = 2_000_000
MIN_LINE_CHARS = 55
MIN_MATCH_LINES = 5
MIN_MATCH_CHARS = 500
MAX_ORIGINS_PER_LINE = 3


class GitBlobs:
    """Read immutable objects through one bounded pipe, never checkout files."""
    def __init__(self, repo):
        self.algorithm = subprocess.check_output(
            ['git', '-C', str(repo), 'rev-parse', '--show-object-format'], text=True).strip()
        if self.algorithm not in ('sha1', 'sha256'):
            raise ValueError('Unsupported Git object format')
        self.process = subprocess.Popen(['git', '-C', str(repo), 'cat-file', '--batch'],
                                        stdin=subprocess.PIPE, stdout=subprocess.PIPE)

    def text(self, meta):
        if meta['bytes'] > MAX_TEXT_BYTES:
            return None
        p = self.process
        p.stdin.write((meta['blob'] + '\n').encode())
        p.stdin.flush()
        if p.stdout.readline().decode().strip().split() != [meta['blob'], 'blob', str(meta['bytes'])]:
            raise ValueError('Git object header mismatch')
        body = p.stdout.read(meta['bytes'])
        end = p.stdout.read(1)
        digest = hashlib.new(self.algorithm, b'blob ' + str(len(body)).encode() + b'\0' + body).hexdigest()
        if len(body) != meta['bytes'] or end != b'\n' or digest != meta['blob']:
            raise ValueError('Git object contents mismatch')
        if b'\0' in body:
            return None
        try:
            return body.decode('utf8')
        except UnicodeError:
            return None

    def close(self):
        self.process.stdin.close()
        if self.process.poll() is None:
            self.process.terminate()
        self.process.wait()
        self.process.stdout.close()


def significant_lines(text):
    for number, line in enumerate(text.splitlines(), 1):
        line = ' '.join(line.split())
        if len(line) >= MIN_LINE_CHARS and len(re.findall(r'[A-Za-z_]\w*', line)) >= 6:
            yield number, line


def inspect(commit, baseline, *, repo=ROOT):
    repo = Path(repo).resolve()
    resolve = lambda ref: subprocess.check_output(
        ['git', '-C', str(repo), 'rev-parse', '--verify', '--end-of-options', ref + '^{commit}'],
        text=True).strip()
    commit, baseline = resolve(commit), resolve(baseline)
    files, previous = source_tree(repo, commit), source_tree(repo, baseline)
    boundary = review(commit, repo)
    protected = set(boundary['pending_files'])
    excluded = protected | {row['path'] for row in boundary['additional_exact_copy_paths']}
    excluded.add('.cursor/plans/existing-family-backend-integration.plan.md')
    index = collections.defaultdict(set)
    results = []
    checked = skipped = 0
    blobs = GitBlobs(repo)
    try:
        for name in sorted(protected):
            text = blobs.text(files[name])
            if text is not None:
                for _, line in significant_lines(text):
                    index[line].add(name)
        for name, meta in sorted(files.items()):
            if name in excluded:
                continue
            text = blobs.text(meta)
            if text is None:
                skipped += 1
                continue
            checked += 1
            pairs = collections.defaultdict(list)
            for number, line in significant_lines(text):
                origins = index.get(line, ())
                if len(origins) > MAX_ORIGINS_PER_LINE:
                    continue
                for origin in origins:
                    pairs[origin].append((number, line))
            for origin, matches in sorted(pairs.items()):
                distinct = sorted({line for _, line in matches})
                characters = sum(map(len, distinct))
                if len(distinct) < MIN_MATCH_LINES or characters < MIN_MATCH_CHARS:
                    continue
                old = previous.get(name)
                results.append({
                    'retained_path': name, 'retained_blob': meta['blob'], 'protected_path': origin,
                    'protected_blob': files[origin]['blob'], 'distinct_significant_lines': len(distinct),
                    'matched_characters': characters, 'retained_sample_lines': [n for n, _ in matches[:5]],
                    'matched_line_set_sha256': hashlib.sha256('\n'.join(distinct).encode()).hexdigest(),
                    'identical_to_comparison_baseline': bool(old and old == meta),
                })
    finally:
        blobs.close()
    results.sort(key=lambda row: (row['retained_path'], row['protected_path']))
    return {
        'format': 'family-source-excerpt-review-v1', 'source_commit': commit, 'comparison_baseline': baseline,
        'eligible_for_publication': False, 'publication_guard_changed': False,
        'candidate_pairs': len(results), 'candidate_paths': len({row['retained_path'] for row in results}),
        'checked_retained_text_files': checked, 'skipped_binary_invalid_utf8_or_large_files': skipped,
        'thresholds': {'maximum_text_bytes': MAX_TEXT_BYTES, 'minimum_line_characters': MIN_LINE_CHARS,
                       'minimum_distinct_matched_lines': MIN_MATCH_LINES, 'minimum_matched_characters': MIN_MATCH_CHARS,
                       'maximum_protected_origins_per_line': MAX_ORIGINS_PER_LINE},
        'matches': results,
        'limits': [
            'Heuristic candidates require manual review; no authorship or license conclusion follows.',
            'Baseline equality compares immutable bytes and mode; it does not establish publication authority.',
            'Short excerpts, rewritten/wrapped lines, escaped JSON and ignored common lines may not match.',
            'Exact whole-file copies remain the separate source_boundary.py inventory.',
            'No file is omitted, relicensed, published or declared cleared by this diagnostic.',
        ],
    }


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--commit', default='HEAD')
    parser.add_argument('--baseline', required=True)
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    result = inspect(args.commit, args.baseline)
    # Exclusive creation refuses accidental replacement of earlier evidence.
    with args.out.open('x') as output:
        json.dump(result, output, indent=2)
        output.write('\n')
    print(json.dumps({key: result[key] for key in [
        'source_commit', 'comparison_baseline', 'candidate_paths', 'candidate_pairs', 'eligible_for_publication']}))
