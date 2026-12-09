import familyEnglish from '@family/shared-compat/i18n/en';
import trekEnglish from '@trek/shared/i18n/en';
import { renderRecoveryMessage, type RecoveryText } from '../../src/integrations/family/retainedRecoveryMessages';
const messages = { ...familyEnglish, ...trekEnglish };
export const recoveryEnglish = (value: RecoveryText | undefined): string =>
  value === undefined
    ? ''
    : renderRecoveryMessage(value, (key, params) => {
        const template = messages[key];
        let text = typeof template === 'string' ? template : key;
        for (const [name, value] of Object.entries(params ?? {}))
          text = text.split('{' + name + '}').join(String(value));
        return text;
      });
