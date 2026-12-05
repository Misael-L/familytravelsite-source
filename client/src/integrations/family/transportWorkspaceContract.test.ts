import { expect, it } from 'vitest';
import wire from '../../../tests/helpers/fixtures/transportWorkspaces.json';
import { transportFormWorkspace, transportReviewWorkspace } from './transportWorkspaceContract';
const other = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
it.each(['create', 'update'] as const)('preserves real coherent %s metadata and context', (kind) => {
  expect(transportFormWorkspace.parse(wire[kind])).toEqual(wire[kind]);
});
it('preserves real review data and author redaction', () => {
  expect(transportReviewWorkspace.parse(wire.review)).toEqual(wire.review);
  expect(wire.review.own_originals).toEqual([]);
});
it.each(['scope', 'revision', 'days', 'roster', 'eligibility', 'duplicate'] as const)(
  'refuses mismatched form %s',
  (kind) => {
    const w = structuredClone(wire.create);
    if (kind === 'scope') w.scope.family_id = other;
    if (kind === 'revision') w.revision++;
    if (kind === 'days') w.days[0].day_index = 2;
    if (kind === 'roster') w.people = [];
    if (kind === 'eligibility') w.people[0].active = false;
    if (kind === 'duplicate') w.people.push(w.people[0]);
    expect(transportFormWorkspace.safeParse(w).success).toBe(false);
  }
);
it.each(['scope', 'days', 'author', 'duplicates'] as const)('refuses mismatched review %s', (kind) => {
  const w = structuredClone(wire.review);
  if (kind === 'scope') w.view.scope.person_id = other;
  if (kind === 'days') w.days[0].trip_id = other;
  if (kind === 'author') w.people = [];
  if (kind === 'duplicates') w.people.push(w.people[0]);
  expect(transportReviewWorkspace.safeParse(w).success).toBe(false);
});

it('restores the exact author original across a different sign-in without rewriting its scope', () => {
  const changed = structuredClone(wire.author_review);
  changed.scope.session_id = other;
  changed.view.scope.session_id = other;
  const w = transportReviewWorkspace.parse(changed);
  expect(w.own_originals).toHaveLength(1);
  expect(w.own_originals[0].command.scope.session_id).not.toBe(w.scope.session_id);
});
it.each(['actor', 'intent', 'operation', 'duplicate'] as const)('refuses an unbound author original: %s', (kind) => {
  const w = structuredClone(wire.author_review),
    o = w.own_originals[0];
  if (kind === 'actor') o.command.scope.person_id = other;
  if (kind === 'intent') o.command.document.header.title = 'Changed';
  if (kind === 'operation') o.command.operation_id = other;
  if (kind === 'duplicate') w.own_originals.push(o);
  expect(transportReviewWorkspace.safeParse(w).success).toBe(false);
});
