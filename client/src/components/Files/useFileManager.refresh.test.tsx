import { expect, it, vi } from 'vitest';
import { render } from '../../../tests/helpers/render';
import { useFileManager } from './useFileManager';

it('keeps native attachment controls waiting for the actual parent reload', async () => {
  let finish!: () => void;
  const onUpdate = vi.fn(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      })
  );
  let current!: ReturnType<typeof useFileManager>;
  function Surface() {
    current = useFileManager({ tripId: 1, files: [], places: [], onUpdate, onUpload: vi.fn(), onDelete: vi.fn() });
    return null;
  }
  render(<Surface />);
  let settled = false;
  const pending = current.refreshFiles().then(() => {
    settled = true;
  });
  await Promise.resolve();
  expect(onUpdate).toHaveBeenCalledExactlyOnceWith(0, {});
  expect(settled).toBe(false);
  finish();
  await pending;
  expect(settled).toBe(true);
});
