import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '../../../tests/helpers/render';
import { PdfDocumentPreview } from './PdfDocumentPreview';

const engine = vi.hoisted(() => ({ getDocument: vi.fn(), GlobalWorkerOptions: { workerSrc: '' } }));
vi.mock('pdfjs-dist', () => engine);
vi.mock('pdfjs-dist/build/pdf.worker.min.mjs?url', () => ({ default: '/assets/pdf.worker.mjs' }));
const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};
let cancel: ReturnType<typeof vi.fn>, destroy: ReturnType<typeof vi.fn>;
let getPage: ReturnType<typeof vi.fn>, paint: ReturnType<typeof vi.fn>;
const props = { url: 'blob:checked-private-original', name: 'itinerary.pdf', t: (s: string) => s };

beforeEach(() => {
  cancel = vi.fn();
  destroy = vi.fn().mockResolvedValue(undefined);
  paint = vi.fn(() => ({ promise: Promise.resolve(), cancel }));
  getPage = vi.fn(async () => ({
    getViewport: ({ scale }: { scale: number }) => ({ width: 612 * scale, height: 792 * scale }),
    render: paint,
    getTextContent: async () => ({ items: [{ str: 'Synthetic Family Journey' }] }),
  }));
  engine.getDocument.mockReset().mockReturnValue({ promise: Promise.resolve({ numPages: 2, getPage }), destroy });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    clearRect: vi.fn(),
  } as unknown as CanvasRenderingContext2D);
});
afterEach(() => vi.restoreAllMocks());

describe('private PDF pages', () => {
  it('renders a bounded page and accessible text without an embedded plugin or active PDF actions', async () => {
    const { baseElement } = render(<PdfDocumentPreview {...props} />);
    const canvas = await screen.findByRole('img', { name: props.name });
    expect(await screen.findByText('Synthetic Family Journey')).toBeInTheDocument();
    expect(baseElement.querySelector('object,iframe,embed')).toBeNull();
    expect(Number(canvas.getAttribute('height'))).toBeLessThanOrEqual(2048);
    expect(engine.getDocument).toHaveBeenCalledWith(
      expect.objectContaining({ url: props.url, enableXfa: false })
    );
    expect(screen.getByRole('button', { name: 'files.previousPage' })).toBeDisabled();
  });

  it('moves through document pages and cancels the previous rendering', async () => {
    render(<PdfDocumentPreview {...props} />);
    await screen.findByRole('img', { name: props.name });
    fireEvent.click(screen.getByRole('button', { name: 'files.nextPage' }));
    await waitFor(() => expect(getPage).toHaveBeenCalledWith(2));
    expect(cancel).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'files.nextPage' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'files.previousPage' }));
    await waitFor(() => expect(screen.getByText('1 / 2')).toBeInTheDocument());
  });

  it('destroys a still-loading document when the preview closes', async () => {
    const parsed = deferred<unknown>();
    engine.getDocument.mockReturnValue({ promise: parsed.promise, destroy });
    const { unmount } = render(<PdfDocumentPreview {...props} />);
    await waitFor(() => expect(engine.getDocument).toHaveBeenCalled());
    unmount();
    expect(destroy).toHaveBeenCalledOnce();
    parsed.resolve({ numPages: 2, getPage });
    await Promise.resolve();
    expect(getPage).not.toHaveBeenCalled();
  });

  it('removes rendered pixels and text immediately when the private lease retires', async () => {
    const { rerender } = render(<PdfDocumentPreview {...props} />);
    await screen.findByRole('img', { name: props.name });
    rerender(<PdfDocumentPreview {...props} url="" />);
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.queryByText('Synthetic Family Journey')).toBeNull();
    expect(destroy).toHaveBeenCalledOnce();
    expect(cancel).toHaveBeenCalled();
  });

  it('does not paint a late page after its owner closes the document', async () => {
    const pending = deferred<unknown>();
    getPage.mockReturnValue(pending.promise);
    const { unmount } = render(<PdfDocumentPreview {...props} />);
    await waitFor(() => expect(getPage).toHaveBeenCalled());
    unmount();
    pending.resolve({ getViewport: vi.fn(), render: paint });
    await Promise.resolve();
    expect(paint).not.toHaveBeenCalled();
  });

  it('reports a decoding failure without leaving the old page visible', async () => {
    paint.mockImplementation(() => ({ promise: Promise.reject(new Error('invalid PDF')), cancel }));
    render(<PdfDocumentPreview {...props} />);
    expect(await screen.findByText('files.openError')).toBeInTheDocument();
    expect(screen.queryByRole('img')).toBeNull();
  });
});
