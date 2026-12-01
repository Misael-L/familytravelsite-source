import { fireEvent, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { stayTestId as id, stayWebsiteFixture } from '../../../tests/helpers/familyStayManagement';
import { render } from '../../../tests/helpers/render';
import type { QueuedMutation } from '../../db/offlineDb';
import { FamilyStayCancellation } from './FamilyStayCancellation';
import { checkedStayOutcome, stayManagementOriginal, type StayManagementOriginal } from './stayManagementProtocol';
import { stayResultText } from './stayWorkspaceUi';
const original = (kind: 'review_creation' | 'review_change'): StayManagementOriginal =>
  stayManagementOriginal.parse({
    format: 'family.stay-website-original.v1',
    source_url: 'https://fixture.invalid',
    kind,
    command: {
      format: kind === 'review_creation' ? 'family.stay-create-review.v1' : 'family.stay-change-review.v1',
      scope: stayWebsiteFixture().scope,
      operation_id: id(51),
      proposal_id: id(52),
      command_sha256: 'a'.repeat(64),
      accept: true,
      note: 'Original decision',
    },
  });
const outcome = (kind: 'review_creation' | 'review_change', version = 2, status = 'cancelled') => ({
  format: `family.stay-${kind === 'review_creation' ? 'create' : 'change'}-review-outcome.v${version}`,
  current_scope: stayWebsiteFixture().scope,
  operation_id: id(51),
  proposal_id: id(52),
  status,
  acknowledgement: null,
});
it.each(['review_creation', 'review_change'] as const)(
  'accepts explicit v2 %s cancellation and preserves historical strict v1 outcomes',
  (kind) => {
    expect(checkedStayOutcome(original(kind), outcome(kind)).status).toBe('cancelled');
    expect(checkedStayOutcome(original(kind), outcome(kind, 1, 'unknown')).status).toBe('unknown');
    expect(() => checkedStayOutcome(original(kind), outcome(kind, 1, 'cancelled'))).toThrow();
  }
);
it.each(['review_creation', 'review_change'] as const)(
  'refuses a %s outcome for another original, Trip or person',
  (kind) => {
    const result = outcome(kind);
    for (const changed of [
      { ...result, proposal_id: id(53) },
      { ...result, operation_id: id(53) },
      { ...result, current_scope: { ...result.current_scope, trip_id: id(53) } },
      { ...result, current_scope: { ...result.current_scope, person_id: id(53) } },
      { ...result, extra: 'unknown field' },
      { ...result, status: 'committed' },
    ])
      expect(() => checkedStayOutcome(original(kind), changed)).toThrow();
  }
);
it.each(['review_creation', 'review_change'] as const)(
  'confirms a %s attempt cancellation separately from its Family proposal',
  (kind) => {
    const p = original(kind),
      row: QueuedMutation = {
        id: p.command.operation_id,
        tripId: 1,
        method: 'POST',
        url: `/trips/${p.command.scope.trip_id}/family/stay-management/commands`,
        body: p,
        createdAt: 1,
        status: 'pending',
        attempts: 0,
        lastError: null,
        retentionPolicy: 'family-original-v1',
        schemaVersion: 6,
        buildVersion: 'unit',
      };
    const confirm = vi.fn(),
      dismiss = vi.fn();
    render(<FamilyStayCancellation row={row} busy={false} dismiss={dismiss} confirm={confirm} />);
    expect(screen.getByRole('region', { name: 'Confirm Family review cancellation' })).toHaveTextContent(
      'proposal remains pending'
    );
    expect(confirm).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Keep original operation' }));
    expect(dismiss).toHaveBeenCalledOnce();
    expect(confirm).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm original review cancellation' }));
    expect(confirm).toHaveBeenCalledOnce();
  }
);
it('uses wording that distinguishes review-attempt cancellation from proposal withdrawal', () => {
  expect(stayResultText('review_cancelled')).toContain('proposal was not decided');
  expect(stayResultText('cancelled')).toContain('operation was withdrawn');
});
