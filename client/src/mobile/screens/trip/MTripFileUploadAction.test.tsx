import { fireEvent, render, screen } from '@testing-library/react';
import { FileUploadPrimaryPill } from './MTripShellParts';

describe('mobile Files upload permission readiness', () => {
  it('waits for permission, opens the picker when ready, and stops again on revocation', () => {
    const open = vi.fn();
    const planner = { t: () => 'Upload', canUploadFiles: false };
    const view = render(<FileUploadPrimaryPill planner={planner} onClick={open} />);
    const button = screen.getByRole('button', { name: 'Upload' });
    expect(button).toBeDisabled();
    fireEvent.click(button);
    expect(open).not.toHaveBeenCalled();

    view.rerender(<FileUploadPrimaryPill planner={{ ...planner, canUploadFiles: true }} onClick={open} />);
    expect(button).toBeEnabled();
    fireEvent.click(button);
    expect(open).toHaveBeenCalledTimes(1);

    view.rerender(<FileUploadPrimaryPill planner={planner} onClick={open} />);
    expect(button).toBeDisabled();
    fireEvent.click(button);
    expect(open).toHaveBeenCalledTimes(1);
  });
});
