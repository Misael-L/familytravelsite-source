/** Keep payer-to-recipient order intact for mixed-direction names. */
export function FinancialTransferFlow({ from, to }: { from: string; to: string }) {
  return (
    <bdi dir="ltr">
      <bdi>{from}</bdi> → <bdi>{to}</bdi>
    </bdi>
  );
}
