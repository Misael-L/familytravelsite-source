import { useTranslation } from '../../i18n';
import { isFamilyFrontendActive } from './runtime';

export default function FamilyLegalLink({ className = '' }: { className?: string }) {
  const { t } = useTranslation();
  if (!isFamilyFrontendActive()) return null;
  return (
    <div className={className}>
      <a href="/legal/index.html" target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
        {t('settings.about.licenses')}
      </a>
    </div>
  );
}
