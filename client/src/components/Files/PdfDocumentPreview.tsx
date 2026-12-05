import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import { useEffect, useRef, useState } from 'react';

interface Props {
  url: string;
  name: string;
  t: (key: string) => string;
}

/** Render only document pages. No embedded plugin, PDF actions, scripts or attachment handlers. */
function Document({ url, name, t }: Props) {
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [page, setPage] = useState(1);
  const [error, setError] = useState(false);
  const [ready, setReady] = useState(false);
  const [text, setText] = useState('');
  const [width, setWidth] = useState(600);
  const container = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const el = container.current;
    if (!el) return;
    const measure = () => setWidth(Math.max(120, Math.min(1200, el.clientWidth)));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    let stopped = false;
    let task: ReturnType<(typeof import('pdfjs-dist'))['getDocument']> | undefined;
    void (async () => {
      const [engine, worker] = await Promise.all([
        import('pdfjs-dist'),
        import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
      ]);
      if (stopped) return;
      engine.GlobalWorkerOptions.workerSrc = worker.default;
      task = engine.getDocument({ url, enableXfa: false, useSystemFonts: true });
      const document = await task.promise;
      if (!stopped) setPdf(document);
    })().catch(() => {
      if (!stopped) setError(true);
    });
    return () => {
      stopped = true;
      // eslint-disable-next-line trek/no-swallowed-catch -- Worker cancellation is expected after the owner and its pixels retire.
      void task?.destroy().catch(() => {});
    };
  }, [url]);

  useEffect(() => {
    const el = canvas.current;
    if (!pdf || !el) return;
    let stopped = false;
    let render: RenderTask | undefined;
    setReady(false);
    setText('');
    setError(false);
    const context = el.getContext('2d');
    context?.clearRect(0, 0, el.width, el.height);
    void (async () => {
      const documentPage = await pdf.getPage(page);
      if (stopped) return;
      const original = documentPage.getViewport({ scale: 1 });
      // Bound both dimensions, even for unusual PDF page sizes or high-DPI screens.
      const scale = Math.min(
        (width * Math.min(devicePixelRatio || 1, 2)) / original.width,
        2048 / original.width,
        2048 / original.height
      );
      const viewport = documentPage.getViewport({ scale });
      el.width = Math.ceil(viewport.width);
      el.height = Math.ceil(viewport.height);
      render = documentPage.render({ canvas: el, viewport });
      await render.promise;
      const content = await documentPage.getTextContent();
      if (stopped) return;
      setText(
        content.items
          .map((item) => ('str' in item ? item.str : ''))
          .join(' ')
          .slice(0, 100_000)
      );
      setReady(true);
    })().catch(() => {
      if (!stopped) setError(true);
    });
    return () => {
      stopped = true;
      render?.cancel();
      context?.clearRect(0, 0, el.width, el.height);
    };
  }, [pdf, page, width]);

  return (
    <div ref={container} className="flex min-h-0 flex-1 flex-col items-center gap-3 overflow-y-auto p-3">
      {error ? <p role="status">{t('files.openError')}</p> : !ready && <p role="status">{t('common.loading')}</p>}
      <canvas
        ref={canvas}
        role="img"
        aria-label={name}
        hidden={!ready || error}
        className="h-auto max-w-full shrink-0 bg-white"
      />
      {ready && !error && <p className="sr-only">{text}</p>}
      {pdf && (
        <div className="flex shrink-0 items-center gap-3">
          <button
            type="button"
            disabled={page <= 1}
            aria-label={t('files.previousPage')}
            onClick={() => setPage(page - 1)}
          >
            <ChevronLeft size={20} />
          </button>
          <span aria-live="polite">
            {page} / {pdf.numPages}
          </span>
          <button
            type="button"
            disabled={page >= pdf.numPages}
            aria-label={t('files.nextPage')}
            onClick={() => setPage(page + 1)}
          >
            <ChevronRight size={20} />
          </button>
        </div>
      )}
    </div>
  );
}

/** Losing or changing the owner's lease removes all rendered pixels and text immediately. */
export function PdfDocumentPreview(props: Props) {
  return props.url ? <Document key={props.url} {...props} /> : null;
}
