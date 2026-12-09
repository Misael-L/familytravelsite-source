import { useTranslation } from '../../i18n';

/** Persistent explanation while this mounted form holds an unconfirmed result. */
export function ExpenseSaveProblem({ stage }: { stage: 'upload' | 'save' | null }) {
  const { t } = useTranslation();
  if (!stage) return null;
  return (
    <div role="alert" className="rounded-xl border border-edge bg-surface-secondary p-3 text-sm text-content-secondary">
      {t(stage === 'upload' ? 'costs.receiptUploadUnconfirmed' : 'costs.saveUnconfirmed')}
    </div>
  );
}
