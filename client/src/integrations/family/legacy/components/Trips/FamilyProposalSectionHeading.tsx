import type { ReactNode } from 'react';
import { fs } from '../../../../../components/shared/DialogShell';

export default function SectionHeading({
  icon,
  children,
  hint,
}: {
  icon: ReactNode;
  children: ReactNode;
  hint: string;
}) {
  return (
    <div className="flex items-start gap-2.5">
      <span
        className="grid size-8 shrink-0 place-items-center rounded-[10px] bg-surface-card text-content-muted shadow-sm"
        aria-hidden
      >
        {icon}
      </span>
      <div className="min-w-0">
        <h3 className="m-0 font-semibold text-content" style={fs(13, 'body')}>
          {children}
        </h3>
        <p className="m-0 mt-0.5 leading-normal text-content-faint" style={fs(11.5)}>
          {hint}
        </p>
      </div>
    </div>
  );
}
