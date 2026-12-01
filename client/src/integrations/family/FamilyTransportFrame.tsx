import { Route as RouteIcon, X } from 'lucide-react';
import { useId, type ReactNode } from 'react';
import { DialogShell } from '../../components/shared/DialogShell';
import MSheet from '../../mobile/components/MSheet';
import { FormSheetBody, FormSheetFooter, FormSheetHeader } from '../../mobile/screens/trip/sheets/PlSheetChrome';
import { transportButton } from './transportFormStyles';
export function FamilyTransportFrame({
  phone,
  title,
  close,
  submit,
  label,
  disabled,
  children,
  draft,
}: {
  phone: boolean;
  title: string;
  close: () => void;
  submit: () => void;
  label: string;
  disabled: boolean;
  children: ReactNode;
  draft: unknown;
}) {
  const id = useId();
  if (phone)
    return (
      <MSheet open ariaLabel={title} onClose={close} form wideWidth="large" discardGuard={draft}>
        <FormSheetHeader title={title} icon={RouteIcon} closeLabel="Close transport editor" onClose={close} />
        <FormSheetBody>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (!disabled) submit();
            }}
          >
            {children}
          </form>
        </FormSheetBody>
        <FormSheetFooter
          onCancel={close}
          cancelLabel="Cancel"
          onSubmit={submit}
          submitLabel={label}
          submitDisabled={disabled}
        />
      </MSheet>
    );
  return (
    <DialogShell
      labelledBy={id}
      width="wide"
      align="top"
      onClose={close}
      discardGuard={draft}
      header={
        <header className="flex items-center justify-between gap-3 border-b border-edge px-6 py-4">
          <div className="flex items-center gap-3">
            <RouteIcon size={24} aria-hidden="true" />
            <h2 id={id} className="text-xl font-semibold">
              {title}
            </h2>
          </div>
          <button type="button" className={transportButton} onClick={close} aria-label="Close transport editor">
            <X size={20} aria-hidden="true" />
          </button>
        </header>
      }
      footer={
        <div className="flex justify-end gap-2 border-t border-edge px-6 py-4">
          <button type="button" className={transportButton} onClick={close}>
            Cancel
          </button>
          <button type="button" className={transportButton} disabled={disabled} onClick={submit}>
            {label}
          </button>
        </div>
      }
      onSubmit={(e) => {
        e.preventDefault();
        if (!disabled) submit();
      }}
    >
      {children}
    </DialogShell>
  );
}
