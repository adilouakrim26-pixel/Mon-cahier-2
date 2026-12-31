import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  ArrowLeft,
  Download,
  ExternalLink,
  Maximize2,
  Minimize2,
  RotateCcw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import * as pdfjsLib from 'pdfjs-dist';
import workerSrc from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { sanitizeExternalUrl } from '../lib/sanitize';
import { useBackHandler } from '../hooks/useBackHandler';

pdfjsLib.GlobalWorkerOptions.workerSrc = workerSrc;

interface PdfReaderProps {
  url?: string;
  data?: Uint8Array;
  title: string;
  fileName?: string;
  fullscreen?: boolean;
  onFullscreenChange?: (open: boolean) => void;
  footerSlot?: React.ReactNode;
}

function getGoogleDrivePreviewUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (
      !parsed.hostname.includes('drive.google.com') &&
      !parsed.hostname.includes('docs.google.com')
    ) {
      return null;
    }
    const fileMatch = parsed.pathname.match(/\/file\/d\/([^/]+)/);
    if (fileMatch && fileMatch[1]) {
      return `https://drive.google.com/file/d/${encodeURIComponent(fileMatch[1])}/preview`;
    }
    const idParam = parsed.searchParams.get('id');
    if (idParam) {
      return `https://drive.google.com/file/d/${encodeURIComponent(idParam)}/preview`;
    }
    if (parsed.pathname.includes('/preview')) {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

interface PdfPageCanvasProps {
  pdfDoc: pdfjsLib.PDFDocumentProxy;
  pageNumber: number;
  widthPx: number;
  zoom: number;
  aspectRatio: number;
  title: string;
  onVisible?: (pageNumber: number, ratio: number) => void;
  focusMode: boolean;
}

/**
 * Renders a single PDF page on its OWN dedicated canvas with strict sequential task locking
 * (never triggers "Cannot use the same canvas during multiple render() operations").
 * Uses safe Retina DPR capping so mobile browsers never crash or drop pages in HD mode.
 */
const PdfPageCanvas: React.FC<PdfPageCanvasProps> = ({
  pdfDoc,
  pageNumber,
  widthPx,
  zoom,
  aspectRatio,
  title,
  onVisible,
  focusMode,
}) => {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [inView, setInView] = useState(pageNumber <= 2);
  const [pageError, setPageError] = useState(false);
  const [rendered, setRendered] = useState(false);
  const activeTaskRef = useRef<pdfjsLib.RenderTask | null>(null);
  const renderSeqRef = useRef(0);

  // Lazy mount rendering when page approaches viewport
  useEffect(() => {
    const el = wrapperRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return;
    }
    const obs = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setInView(true);
            if (entry.intersectionRatio >= 0.35 && onVisible) {
              onVisible(pageNumber, entry.intersectionRatio);
            }
          }
        }
      },
      { rootMargin: '600px 0px', threshold: [0.01, 0.35, 0.65] }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [pageNumber, onVisible]);

  useEffect(() => {
    if (!inView || widthPx < 80) return;

    const mySeq = ++renderSeqRef.current;
    let disposed = false;

    const draw = async () => {
      // Cancel and WAIT for any previous render task on THIS canvas before starting a new one
      const prevTask = activeTaskRef.current;
      if (prevTask) {
        activeTaskRef.current = null;
        try {
          prevTask.cancel();
          await prevTask.promise.catch(() => {});
        } catch {
          // Safe cleanup
        }
      }

      if (disposed || renderSeqRef.current !== mySeq) return;
      const canvas = canvasRef.current;
      if (!canvas) return;

      try {
        setPageError(false);
        const page = await pdfDoc.getPage(pageNumber);
        if (disposed || renderSeqRef.current !== mySeq) return;

        const baseViewport = page.getViewport({ scale: 1 });
        const targetCssWidth = Math.max(220, Math.floor(widthPx * zoom));
        const scale = targetCssWidth / baseViewport.width;
        const viewport = page.getViewport({ scale });

        // Safe crisp Retina scaling capped to prevent mobile GPU/memory bitmap failures
        const rawDpr = Math.min(window.devicePixelRatio || 1, 2.25);
        const MAX_PIXELS = 12_000_000;
        const pixelCount = viewport.width * rawDpr * (viewport.height * rawDpr);
        const safeDpr =
          pixelCount > MAX_PIXELS
            ? Math.max(1, rawDpr * Math.sqrt(MAX_PIXELS / pixelCount))
            : rawDpr;

        const ctx = canvas.getContext('2d', { alpha: false });
        if (!ctx) return;

        const targetW = Math.max(1, Math.floor(viewport.width * safeDpr));
        const targetH = Math.max(1, Math.floor(viewport.height * safeDpr));

        // Double-check sequence before touching canvas dimensions
        if (disposed || renderSeqRef.current !== mySeq) return;
        canvas.width = targetW;
        canvas.height = targetH;
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;

        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, targetW, targetH);
        ctx.setTransform(safeDpr, 0, 0, safeDpr, 0, 0);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';

        const task = page.render({
          canvas,
          canvasContext: ctx,
          viewport,
        });
        activeTaskRef.current = task;
        await task.promise;
        if (activeTaskRef.current === task) activeTaskRef.current = null;
        if (!disposed && renderSeqRef.current === mySeq) {
          setRendered(true);
        }
      } catch (err: unknown) {
        const name = (err as { name?: string })?.name || '';
        const msg = err instanceof Error ? err.message : String(err);
        if (name === 'RenderingCancelledException' || /cancelled|same canvas/i.test(msg)) {
          return;
        }
        console.warn(`PDF page ${pageNumber} render issue:`, err);
        if (!disposed && renderSeqRef.current === mySeq) {
          setPageError(true);
        }
      }
    };

    void draw();

    return () => {
      disposed = true;
      const task = activeTaskRef.current;
      if (task) {
        activeTaskRef.current = null;
        try {
          task.cancel();
        } catch {
          // ignore
        }
      }
    };
  }, [pdfDoc, pageNumber, widthPx, zoom, inView]);

  const targetCssWidth = Math.max(220, Math.floor(widthPx * zoom));
  const estimatedHeight = Math.max(260, Math.floor(targetCssWidth * aspectRatio));

  return (
    <div
      ref={wrapperRef}
      data-pdf-page={pageNumber}
      style={{ width: `${targetCssWidth}px`, minHeight: rendered ? undefined : `${estimatedHeight}px` }}
      className={`relative mx-auto shrink-0 overflow-hidden bg-white ${
        focusMode
          ? 'rounded-[4px] shadow-[0_6px_30px_rgba(0,0,0,0.45)]'
          : 'rounded-[10px] shadow-[0_2px_14px_rgba(6,50,38,0.10)] dark:shadow-[0_4px_20px_rgba(0,0,0,0.4)]'
      }`}
    >
      {pageError ? (
        <div
          style={{ minHeight: `${estimatedHeight}px` }}
          className="flex flex-col items-center justify-center gap-2 bg-[#F8F5EE] p-6 text-center text-xs text-[#9C2F2F]"
        >
          <AlertCircle className="h-5 w-5" />
          <p className="font-semibold">Page {pageNumber} temporairement indisponible</p>
          <button
            type="button"
            onClick={() => {
              setPageError(false);
              setInView(false);
              window.setTimeout(() => setInView(true), 40);
            }}
            className="mt-1 inline-flex items-center gap-1.5 rounded-lg bg-[#063226] px-3 py-1.5 text-[11px] font-semibold text-white"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Réessayer</span>
          </button>
        </div>
      ) : (
        <canvas
          ref={canvasRef}
          aria-label={`Page ${pageNumber} de ${title}`}
          className="block bg-white"
        />
      )}

      {/* Subtle page number tag in bottom-right corner */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute right-2 bottom-2 rounded-md bg-black/45 px-1.5 py-0.5 font-mono-num text-[10px] font-semibold text-white tabular-nums"
      >
        {pageNumber}
      </span>
    </div>
  );
};

export const PdfReader: React.FC<PdfReaderProps> = ({
  url,
  data,
  title,
  fileName,
  fullscreen: controlledFullscreen,
  onFullscreenChange,
  footerSlot,
}) => {
  const safeUrl = useMemo(() => (url ? sanitizeExternalUrl(url) : null), [url]);
  const drivePreviewUrl = useMemo(
    () => (safeUrl ? getGoogleDrivePreviewUrl(safeUrl) : null),
    [safeUrl]
  );

  const hasBinaryData = Boolean(data && data.byteLength > 0);
  const [mode, setMode] = useState<'canvas' | 'iframe'>(() =>
    !hasBinaryData && drivePreviewUrl ? 'iframe' : 'canvas'
  );
  const [pdfDoc, setPdfDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [aspectRatio, setAspectRatio] = useState(1.414); // standard A4 default
  const [zoom, setZoom] = useState(1);
  const [loading, setLoading] = useState(true);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [internalFullscreen, setInternalFullscreen] = useState(false);
  const [barsVisible, setBarsVisible] = useState(true);
  const [containerWidth, setContainerWidth] = useState(360);

  const fullscreen =
    controlledFullscreen !== undefined ? controlledFullscreen : internalFullscreen;

  const setFullscreen = useCallback(
    (next: boolean) => {
      if (controlledFullscreen === undefined) setInternalFullscreen(next);
      onFullscreenChange?.(next);
      if (next) setBarsVisible(true);
      // Optional native fullscreen API (fails silently inside iframes/WebAPK; CSS fixed inset-0 guarantees Focus Mode)
      try {
        if (next && document.documentElement.requestFullscreen) {
          void document.documentElement.requestFullscreen().catch(() => {});
        } else if (!next && document.fullscreenElement && document.exitFullscreen) {
          void document.exitFullscreen().catch(() => {});
        }
      } catch {
        // Ignore safely
      }
    },
    [controlledFullscreen, onFullscreenChange]
  );

  // Android / Phone hardware Back button cleanly exits Focus Mode FIRST
  useBackHandler(fullscreen, 'pdf_focus', () => setFullscreen(false));

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const visibilityMapRef = useRef<Map<number, number>>(new Map());

  // Escape exits fullscreen focus mode
  useEffect(() => {
    if (!fullscreen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFullscreen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [fullscreen, setFullscreen]);

  // Lock background page scroll while Focus Mode is active
  useEffect(() => {
    if (!fullscreen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [fullscreen]);

  // Reset state when source changes
  useEffect(() => {
    setCurrentPage(1);
    setZoom(1);
    setErrorText(null);
    setLoading(true);
    setPdfDoc(null);
    setNumPages(0);
    visibilityMapRef.current.clear();
    setMode(!hasBinaryData && drivePreviewUrl ? 'iframe' : 'canvas');
  }, [safeUrl, hasBinaryData, data, drivePreviewUrl]);

  // Measure scroll viewport width cleanly for edge-to-edge crisp page fitting
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const measure = () => {
      const pad = fullscreen ? 12 : 8;
      const w = Math.max(240, Math.min(el.clientWidth - pad, fullscreen ? 1100 : 920));
      setContainerWidth(w);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [fullscreen, mode, loading]);

  // Load PDF document via PDF.js
  useEffect(() => {
    if (mode !== 'canvas') return;
    if (!hasBinaryData && !safeUrl) return;

    let cancelled = false;
    setLoading(true);
    setErrorText(null);

    const loadingTask =
      hasBinaryData && data
        ? pdfjsLib.getDocument({ data: data.slice(0) })
        : pdfjsLib.getDocument({ url: safeUrl!, withCredentials: false });

    loadingTask.promise
      .then(async (doc) => {
        if (cancelled) {
          void doc.cleanup();
          return;
        }
        try {
          const p1 = await doc.getPage(1);
          const vp = p1.getViewport({ scale: 1 });
          if (vp.width > 0 && vp.height > 0 && !cancelled) {
            setAspectRatio(vp.height / vp.width);
          }
        } catch {
          // Keep A4 default
        }
        if (cancelled) return;
        setPdfDoc(doc);
        setNumPages(doc.numPages);
        setCurrentPage(1);
        setLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        console.warn('PDF.js load issue:', err);
        if (safeUrl) {
          setMode('iframe');
        } else {
          setErrorText('Impossible d’ouvrir ce fichier PDF.');
        }
        setLoading(false);
      });

    return () => {
      cancelled = true;
      void loadingTask.destroy().catch(() => {});
    };
  }, [safeUrl, hasBinaryData, data, mode]);

  // Track which page is most visible during smooth vertical scroll
  const handlePageVisible = useCallback((pageNo: number, ratio: number) => {
    visibilityMapRef.current.set(pageNo, ratio);
    let bestPage = pageNo;
    let bestRatio = -1;
    for (const [p, r] of visibilityMapRef.current.entries()) {
      if (r > bestRatio) {
        bestRatio = r;
        bestPage = p;
      }
    }
    setCurrentPage(bestPage);
  }, []);

  const handleDownloadBinary = () => {
    if (!data || data.byteLength === 0) return;
    const copy = new Uint8Array(data.byteLength);
    copy.set(data);
    const blob = new Blob([copy.buffer], { type: 'application/pdf' });
    const blobUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = (fileName || `${title}.pdf`).replace(/[^\w.\-\u00C0-\u024F\s]/g, '_');
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1500);
  };

  const pagesArray = useMemo(
    () => Array.from({ length: numPages }, (_, i) => i + 1),
    [numPages]
  );

  if (!hasBinaryData && !safeUrl) {
    return (
      <div className="flex h-full min-h-[260px] items-center justify-center p-6 text-center text-sm text-[var(--subtle)]">
        Contenu PDF indisponible.
      </div>
    );
  }

  const iframeSrc = drivePreviewUrl || safeUrl || '';

  // Focus Mode: pure full-screen distraction-free reading surface portaled to document.body
  if (fullscreen && typeof document !== 'undefined') {
    return createPortal(
      <div
        className="fixed inset-0 z-[120] flex h-dvh w-screen flex-col bg-[#0D1311] text-[#FFFEFA]"
        role="dialog"
        aria-modal="true"
        aria-label={`Mode lecture plein écran — ${title}`}
      >
        {/* Minimal Floating Top Bar (tap document to show/hide) */}
        <div
          style={{ paddingTop: 'max(8px, env(safe-area-inset-top))' }}
          className={`absolute inset-x-0 top-0 z-20 flex items-center justify-between gap-2 bg-[#06271E]/95 px-3 pb-2.5 shadow-lg backdrop-blur-md transition-transform duration-200 ${
            barsVisible ? 'translate-y-0' : '-translate-y-full pointer-events-none'
          }`}
        >
          <button
            type="button"
            onClick={() => setFullscreen(false)}
            aria-label="Retour au cours"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/10 text-white active:scale-95"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>

          <div className="min-w-0 flex-1 px-1">
            <p className="truncate text-sm font-bold leading-tight text-white">{title}</p>
            {mode === 'canvas' && numPages > 0 && (
              <p className="font-mono-num text-[11px] text-[#E1EFE7]/75 tabular-nums">
                Page {currentPage} / {numPages}
              </p>
            )}
          </div>

          {hasBinaryData ? (
            <button
              type="button"
              onClick={handleDownloadBinary}
              aria-label="Télécharger le PDF"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#D4AF6A]/20 text-[#F2D79A] active:scale-95"
            >
              <Download className="h-4.5 w-4.5" />
            </button>
          ) : safeUrl ? (
            <a
              href={safeUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Ouvrir le PDF externe"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#D4AF6A]/20 text-[#F2D79A]"
            >
              <ExternalLink className="h-4.5 w-4.5" />
            </a>
          ) : null}

          <button
            type="button"
            onClick={() => setFullscreen(false)}
            aria-label="Quitter le plein écran"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/12 text-white active:scale-95"
          >
            <Minimize2 className="h-4.5 w-4.5" />
          </button>
        </div>

        {/* Continuous Vertical Scroll Canvas inside Focus Mode */}
        {mode === 'canvas' ? (
          <div
            ref={scrollContainerRef}
            onClick={() => setBarsVisible((v) => !v)}
            className="h-full w-full overflow-auto overscroll-contain pt-16 pb-20"
            style={{ WebkitOverflowScrolling: 'touch' }}
          >
            {loading ? (
              <div className="flex h-full min-h-[300px] flex-col items-center justify-center gap-3">
                <div className="h-8 w-8 animate-spin rounded-full border-2 border-[#D4AF6A] border-t-transparent" />
                <p className="text-xs font-medium text-white/75">Ouverture plein écran…</p>
              </div>
            ) : errorText ? (
              <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-sm text-[#FF9B9B]">
                <AlertCircle className="h-6 w-6" />
                <p>{errorText}</p>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-3 px-1.5 pb-6">
                {pdfDoc &&
                  pagesArray.map((p) => (
                    <PdfPageCanvas
                      key={p}
                      pdfDoc={pdfDoc}
                      pageNumber={p}
                      widthPx={containerWidth}
                      zoom={zoom}
                      aspectRatio={aspectRatio}
                      title={title}
                      onVisible={handlePageVisible}
                      focusMode
                    />
                  ))}
              </div>
            )}
          </div>
        ) : (
          <iframe
            src={iframeSrc}
            title={`Lecteur PDF — ${title}`}
            className="h-full w-full border-0 bg-white pt-14"
            allow="autoplay; fullscreen"
            referrerPolicy="no-referrer"
          />
        )}

        {/* Slim Floating Focus Zoom Pill (bottom center, single line) */}
        {mode === 'canvas' && numPages > 0 && (
          <div
            style={{ bottom: 'max(14px, env(safe-area-inset-bottom))' }}
            className={`absolute left-1/2 z-20 flex -translate-x-1/2 items-center gap-1 rounded-full border border-white/15 bg-[#06271E]/92 px-2 py-1.5 shadow-2xl backdrop-blur-md transition-transform duration-200 ${
              barsVisible ? 'translate-y-0' : 'translate-y-24 pointer-events-none'
            }`}
          >
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.7, Number((z - 0.25).toFixed(2))))}
              aria-label="Dézoomer"
              className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white active:scale-95"
            >
              <ZoomOut className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setZoom(1)}
              className="min-w-[48px] px-1 font-mono-num text-xs font-bold text-[#F2D79A] tabular-nums"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(2.5, Number((z + 0.25).toFixed(2))))}
              aria-label="Zoomer"
              className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white active:scale-95"
            >
              <ZoomIn className="h-4 w-4" />
            </button>
            <div className="mx-1 h-4 w-px bg-white/20" />
            <span className="px-1.5 font-mono-num text-xs font-semibold text-white/85 tabular-nums whitespace-nowrap">
              {currentPage}/{numPages}
            </span>
          </div>
        )}
      </div>,
      document.body
    );
  }

  // Standard Embedded Full-Height Reader (internal continuous scroll + slim 1-line bar)
  return (
    <div className="relative flex h-full min-h-0 flex-1 flex-col bg-[#E9E4D8] dark:bg-[#0B1410]">
      {mode === 'canvas' ? (
        <div
          ref={scrollContainerRef}
          className="min-h-0 flex-1 overflow-auto overscroll-contain pt-2 pb-20"
          style={{ WebkitOverflowScrolling: 'touch' }}
        >
          {loading ? (
            <div className="flex h-full min-h-[300px] flex-col items-center justify-center gap-3 p-6">
              <div className="h-7 w-7 animate-spin rounded-full border-2 border-[var(--primary)] border-t-transparent" />
              <p className="text-xs font-medium text-[var(--subtle)]">
                Chargement haute définition du cours…
              </p>
            </div>
          ) : errorText ? (
            <div className="flex h-full min-h-[260px] flex-col items-center justify-center gap-2 p-6 text-center text-sm text-[var(--danger)]">
              <AlertCircle className="h-6 w-6" />
              <p>{errorText}</p>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-2.5 px-1">
              {pdfDoc &&
                pagesArray.map((p) => (
                  <PdfPageCanvas
                    key={p}
                    pdfDoc={pdfDoc}
                    pageNumber={p}
                    widthPx={containerWidth}
                    zoom={zoom}
                    aspectRatio={aspectRatio}
                    title={title}
                    onVisible={handlePageVisible}
                    focusMode={false}
                  />
                ))}

              {footerSlot && (
                <div className="mt-3 w-full max-w-[780px] px-3 pb-4">{footerSlot}</div>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="min-h-0 flex-1 bg-white">
          <iframe
            src={iframeSrc}
            title={`Lecteur PDF — ${title}`}
            className="h-full w-full border-0"
            allow="autoplay; fullscreen"
            referrerPolicy="no-referrer"
          />
        </div>
      )}

      {/* Sleek Single-Line Floating Control Capsule (NEVER wraps onto 2+ lines!) */}
      <div
        style={{ bottom: 'max(10px, env(safe-area-inset-bottom))' }}
        className="pointer-events-none absolute inset-x-0 z-10 flex justify-center px-3"
      >
        <div className="pointer-events-auto flex items-center gap-1 rounded-full border border-[var(--outline)]/80 bg-[var(--surface)]/95 px-2 py-1.5 shadow-[0_8px_28px_rgba(6,50,38,0.18)] backdrop-blur-md">
          {mode === 'canvas' && numPages > 0 && (
            <>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(0.75, Number((z - 0.25).toFixed(2))))}
                aria-label="Dézoomer"
                className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--ink)] hover:bg-[var(--ink)]/8 active:scale-95"
              >
                <ZoomOut className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setZoom(1)}
                className="min-w-[44px] font-mono-num text-[11px] font-bold text-[var(--ink)] tabular-nums"
              >
                {Math.round(zoom * 100)}%
              </button>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(2.4, Number((z + 0.25).toFixed(2))))}
                aria-label="Zoomer"
                className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--ink)] hover:bg-[var(--ink)]/8 active:scale-95"
              >
                <ZoomIn className="h-4 w-4" />
              </button>

              <div className="mx-1 h-4 w-px bg-[var(--outline)]/70" />

              <span className="px-1.5 font-mono-num text-[11px] font-bold text-[var(--primary)] tabular-nums whitespace-nowrap">
                {currentPage} / {numPages}
              </span>

              <div className="mx-1 h-4 w-px bg-[var(--outline)]/70" />
            </>
          )}

          {hasBinaryData ? (
            <button
              type="button"
              onClick={handleDownloadBinary}
              aria-label="Télécharger le PDF"
              className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--gold-soft)] text-[var(--gold-ink)] active:scale-95"
            >
              <Download className="h-3.5 w-3.5" />
            </button>
          ) : safeUrl ? (
            <a
              href={safeUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Ouvrir le PDF externe"
              className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--gold-soft)] text-[var(--gold-ink)]"
            >
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          ) : null}

          <button
            type="button"
            onClick={() => setFullscreen(true)}
            aria-label="Mode plein écran Focus"
            className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--primary)] px-3 text-[11px] font-bold text-[var(--on-primary)] active:scale-95 whitespace-nowrap"
          >
            <Maximize2 className="h-3.5 w-3.5" />
            <span>Focus</span>
          </button>
        </div>
      </div>
    </div>
  );
};
