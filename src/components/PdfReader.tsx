import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Maximize,
  Moon,
  RotateCcw,
  Sun,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import * as pdfjsLib from 'pdfjs-dist';
import workerSrc from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { sanitizeExternalUrl } from '../lib/sanitize';
import { useBackHandler } from '../hooks/useBackHandler';
import { InstallMotionIcon, TriSpinLoader } from './MicroMotions';

pdfjsLib.GlobalWorkerOptions.workerSrc = workerSrc;

interface PdfReaderProps {
  url?: string;
  data?: Uint8Array;
  title: string;
  fileName?: string;
  fullscreen?: boolean;
  onFullscreenChange?: (open: boolean) => void;
  footerSlot?: React.ReactNode;
  initialPage?: number;
  onPageChange?: (page: number, numPages: number) => void;
  isPageBookmarked?: (page: number) => boolean;
  onTogglePageBookmark?: (page: number) => void;
  grayscale?: boolean;
  initialZoom?: number;
  initialFitMode?: 'page' | 'width';
  initialNightPdf?: boolean;
  onReaderPrefsChange?: (prefs: { zoom: number; fitMode: 'page' | 'width'; nightPdf: boolean }) => void;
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
  grayscale?: boolean;
  nightPdf?: boolean;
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
  grayscale,
  nightPdf,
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
          ? 'rounded-[4px] shadow-[0_6px_28px_rgba(0,0,0,0.42)]'
          : 'rounded-[8px] shadow-[0_2px_12px_rgba(29,37,33,0.08)] dark:shadow-[0_4px_18px_rgba(0,0,0,0.4)]'
      }`}
    >
      {pageError ? (
        <div
          style={{ minHeight: `${estimatedHeight}px` }}
          className="flex flex-col items-center justify-center gap-2 bg-[var(--surface-warm)] p-6 text-center text-xs text-[var(--mistake)]"
        >
          <AlertCircle className="h-5 w-5" strokeWidth={1.8} />
          <p className="font-semibold">Page {pageNumber} temporairement indisponible</p>
          <button
            type="button"
            onClick={() => {
              setPageError(false);
              setInView(false);
              window.setTimeout(() => setInView(true), 40);
            }}
            className="mt-1 inline-flex items-center gap-1.5 rounded-[10px] bg-[var(--cours)] px-3 py-1.5 text-[11px] font-semibold text-white dark:text-[#0E1511]"
          >
            <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.8} />
            <span>Réessayer</span>
          </button>
        </div>
      ) : (
        <canvas
          ref={canvasRef}
          aria-label={`Page ${pageNumber} de ${title}`}
          className={`block bg-white transition-[filter] duration-150 ${
            grayscale ? 'grayscale contrast-[1.08]' : ''
          } ${nightPdf ? 'invert-[0.88] hue-rotate-180 contrast-[0.94]' : ''}`}
        />
      )}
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
  initialPage,
  onPageChange,
  isPageBookmarked,
  onTogglePageBookmark,
  grayscale,
  initialZoom = 1,
  initialFitMode = 'page',
  initialNightPdf = false,
  onReaderPrefsChange,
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
  const [zoom, setZoom] = useState(() => Math.max(0.75, Math.min(2.8, initialZoom)));
  const [fitMode, setFitMode] = useState<'page' | 'width'>(initialFitMode);
  const [nightPdf, setNightPdf] = useState(initialNightPdf);
  const [loading, setLoading] = useState(true);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [internalFullscreen, setInternalFullscreen] = useState(false);
  const [containerWidth, setContainerWidth] = useState(360);
  const [livePinchScale, setLivePinchScale] = useState(1);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [resumedBannerPage, setResumedBannerPage] = useState<number | null>(null);
  const didResumeScrollRef = useRef(false);

  const fullscreen =
    controlledFullscreen !== undefined ? controlledFullscreen : internalFullscreen;

  const setFullscreen = useCallback(
    (next: boolean) => {
      if (controlledFullscreen === undefined) setInternalFullscreen(next);
      onFullscreenChange?.(next);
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

  const [exitNudge, setExitNudge] = useState(false);

  // Lock accidental back navigation while fullscreen is active; nudge the Liquid Glass X button instead
  useEffect(() => {
    if (!fullscreen || typeof window === 'undefined') return;
    const guardState = { __mcFullscreenLock: true };
    try {
      window.history.pushState(guardState, '');
    } catch {
      // ignore
    }
    const onPopState = () => {
      try {
        window.history.pushState(guardState, '');
      } catch {
        // ignore
      }
      setExitNudge(false);
      window.requestAnimationFrame(() => setExitNudge(true));
      window.setTimeout(() => setExitNudge(false), 620);
    };
    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('popstate', onPopState);
    };
  }, [fullscreen]);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const visibilityMapRef = useRef<Map<number, number>>(new Map());
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;

  const pinchRef = useRef<{
    active: boolean;
    startDist: number;
    currentScale: number;
  }>({ active: false, startDist: 0, currentScale: 1 });
  const lastTapRef = useRef<{ time: number; x: number; y: number }>({ time: 0, x: 0, y: 0 });
  const singleTapTimerRef = useRef<number | null>(null);

  // Smoothly update zoom while preserving viewport scroll ratio (no jump, no clipping)
  const applyZoom = useCallback((nextZoomOrUpdater: number | ((prev: number) => number)) => {
    const el = scrollContainerRef.current;
    const prevZoom = zoomRef.current;
    const rawNext =
      typeof nextZoomOrUpdater === 'function'
        ? nextZoomOrUpdater(prevZoom)
        : nextZoomOrUpdater;
    const clamped = Math.max(0.75, Math.min(2.8, Number(rawNext.toFixed(2))));
    if (clamped === prevZoom) return;

    if (el && el.scrollWidth > 0 && el.scrollHeight > 0) {
      const centerRatioX = (el.scrollLeft + el.clientWidth / 2) / Math.max(1, el.scrollWidth);
      const centerRatioY = (el.scrollTop + el.clientHeight / 2) / Math.max(1, el.scrollHeight);
      setZoom(clamped);
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          const targetEl = scrollContainerRef.current;
          if (!targetEl) return;
          targetEl.scrollLeft = Math.max(0, centerRatioX * targetEl.scrollWidth - targetEl.clientWidth / 2);
          targetEl.scrollTop = Math.max(0, centerRatioY * targetEl.scrollHeight - targetEl.clientHeight / 2);
        });
      });
    } else {
      setZoom(clamped);
    }
  }, []);

  // Native 2-finger pinch-to-zoom & double-tap zoom inside PDF scroll surface
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el || mode !== 'canvas') return;

    const getTouchDistance = (t1: Touch, t2: Touch) =>
      Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        const dist = getTouchDistance(e.touches[0], e.touches[1]);
        if (dist > 10) {
          pinchRef.current = { active: true, startDist: dist, currentScale: 1 };
        }
      } else if (e.touches.length === 1) {
        pinchRef.current.active = false;
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 2 && pinchRef.current.active) {
        e.preventDefault();
        const dist = getTouchDistance(e.touches[0], e.touches[1]);
        const ratio = dist / Math.max(1, pinchRef.current.startDist);
        const minScale = 0.75 / zoomRef.current;
        const maxScale = 2.8 / zoomRef.current;
        const clampedRatio = Math.max(minScale, Math.min(maxScale, ratio));
        pinchRef.current.currentScale = clampedRatio;
        setLivePinchScale(clampedRatio);
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (pinchRef.current.active && e.touches.length < 2) {
        const finalScale = pinchRef.current.currentScale;
        pinchRef.current = { active: false, startDist: 0, currentScale: 1 };
        setLivePinchScale(1);
        if (Math.abs(finalScale - 1) > 0.04) {
          applyZoom((z) => z * finalScale);
        }
        return;
      }

      // Double-tap zoom (100% <-> 175%) OR delayed single-tap toggle for control bar
      if (e.touches.length === 0 && e.changedTouches.length === 1) {
        const t = e.changedTouches[0];
        const now = Date.now();
        const dt = now - lastTapRef.current.time;
        const moveDist = Math.hypot(t.clientX - lastTapRef.current.x, t.clientY - lastTapRef.current.y);
        if (dt > 40 && dt < 280 && moveDist < 28) {
          if (singleTapTimerRef.current) {
            window.clearTimeout(singleTapTimerRef.current);
            singleTapTimerRef.current = null;
          }
          lastTapRef.current = { time: 0, x: 0, y: 0 };
          applyZoom((z) => (z > 1.2 ? 1 : 1.75));
        } else {
          lastTapRef.current = { time: now, x: t.clientX, y: t.clientY };
          if (singleTapTimerRef.current) window.clearTimeout(singleTapTimerRef.current);
          singleTapTimerRef.current = window.setTimeout(() => {
            singleTapTimerRef.current = null;
            if (!fullscreen) {
              setControlsVisible((v) => !v);
            }
          }, 290);
        }
      }
    };

    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd, { passive: true });
    el.addEventListener('touchcancel', onTouchEnd, { passive: true });

    return () => {
      if (singleTapTimerRef.current) window.clearTimeout(singleTapTimerRef.current);
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchEnd);
    };
  }, [mode, fullscreen, loading, applyZoom]);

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

  // Persist zoom, fit mode, and comfortable night mode across lessons/sessions
  useEffect(() => {
    onReaderPrefsChange?.({ zoom, fitMode, nightPdf });
  }, [zoom, fitMode, nightPdf, onReaderPrefsChange]);

  // Reset per-document state when source changes (keeping saved zoom/fit/night preferences!)
  useEffect(() => {
    setCurrentPage(1);
    setLivePinchScale(1);
    setErrorText(null);
    setLoading(true);
    setPdfDoc(null);
    setNumPages(0);
    setResumedBannerPage(null);
    didResumeScrollRef.current = false;
    visibilityMapRef.current.clear();
    setMode(!hasBinaryData && drivePreviewUrl ? 'iframe' : 'canvas');
  }, [safeUrl, hasBinaryData, data, drivePreviewUrl]);

  // Measure scroll viewport width cleanly for edge-to-edge or page-fitted crisp rendering
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const measure = () => {
      const pad = fitMode === 'width' ? 2 : 8;
      const cap = fitMode === 'width' ? 1400 : fullscreen ? 1120 : 920;
      const w = Math.max(240, Math.min(el.clientWidth - pad, cap));
      setContainerWidth(w);
    };
    measure();
    const raf = window.requestAnimationFrame(measure);
    if (typeof ResizeObserver === 'undefined') {
      return () => window.cancelAnimationFrame(raf);
    }
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => {
      window.cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [fullscreen, fitMode, mode, loading]);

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

  // Scroll once to initialPage when document finishes loading
  useEffect(() => {
    if (loading || !pdfDoc || numPages <= 0 || didResumeScrollRef.current) return;
    const target = initialPage && initialPage > 1 ? Math.min(initialPage, numPages) : 1;
    didResumeScrollRef.current = true;
    if (target <= 1) return;
    setCurrentPage(target);
    setResumedBannerPage(target);
    const t = window.setTimeout(() => {
      const container = scrollContainerRef.current;
      const el = container?.querySelector(`[data-pdf-page="${target}"]`) as HTMLElement | null;
      if (el) {
        el.scrollIntoView({ behavior: 'auto', block: 'start' });
      }
    }, 120);
    return () => window.clearTimeout(t);
  }, [loading, pdfDoc, numPages, initialPage]);

  // Emit page progress to parent
  useEffect(() => {
    if (numPages > 0 && currentPage >= 1 && onPageChange) {
      onPageChange(currentPage, numPages);
    }
  }, [currentPage, numPages, onPageChange]);

  const jumpToPageOne = useCallback(() => {
    setResumedBannerPage(null);
    setCurrentPage(1);
    const container = scrollContainerRef.current;
    if (container) {
      container.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  const jumpToPageNumber = useCallback(
    (targetPage: number) => {
      if (numPages <= 0) return;
      const clamped = Math.max(1, Math.min(numPages, targetPage));
      setCurrentPage(clamped);
      const container = scrollContainerRef.current;
      const el = container?.querySelector(`[data-pdf-page="${clamped}"]`) as HTMLElement | null;
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    },
    [numPages]
  );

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

  // Focus Mode: LITERALLY ONLY the lesson pages + end-of-lesson exercises prompt + ONE exit button!
  if (fullscreen && typeof document !== 'undefined') {
    return createPortal(
      <div
        className="fixed inset-0 z-[120] flex h-dvh w-screen flex-col bg-[#101613] text-[#EEF3EF]"
        role="dialog"
        aria-modal="true"
        aria-label={`Mode Focus — ${title}`}
      >
        {/* Floating Liquid Glass X Exit Button ONLY */}
        <button
          type="button"
          onClick={() => setFullscreen(false)}
          aria-label="Fermer le mode plein écran"
          style={{ top: 'max(14px, env(safe-area-inset-top))' }}
          className={`liquid-glass-exit-dark fixed end-3.5 z-30 flex h-11 w-11 items-center justify-center rounded-full ${
            exitNudge ? 'mc-exit-nudge' : ''
          }`}
        >
          <X className="h-5 w-5" strokeWidth={2.2} />
        </button>

        {mode === 'canvas' ? (
          <div
            ref={scrollContainerRef}
            className="h-full w-full overflow-auto overscroll-contain py-3"
            style={{
              WebkitOverflowScrolling: 'touch',
              touchAction: 'pan-x pan-y',
            }}
          >
            {loading ? (
              <div className="flex h-full min-h-[300px] flex-col items-center justify-center gap-3">
                <TriSpinLoader size={28} className="text-[#D4AF6A]" />
                <p className="text-xs font-medium text-white/75">Ouverture du cours…</p>
              </div>
            ) : errorText ? (
              <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-sm text-[#FF9B9B]">
                <AlertCircle className="h-6 w-6" />
                <p>{errorText}</p>
              </div>
            ) : (
              <div
                style={{
                  transform: livePinchScale !== 1 ? `scale(${livePinchScale})` : undefined,
                  transformOrigin: 'top center',
                }}
                className="mx-auto min-w-full w-max space-y-2.5 px-1 pb-8"
              >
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
                      grayscale={grayscale}
                      nightPdf={nightPdf}
                    />
                  ))}

                {/* Suggestion at the very end of the lesson to jump straight into QCM exercises */}
                {footerSlot && (
                  <div className="mx-auto mt-4 w-full max-w-[760px] px-3 pb-8">
                    {footerSlot}
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
          <iframe
            src={iframeSrc}
            title={`Lecteur PDF — ${title}`}
            className="h-full w-full border-0 bg-white"
            allow="autoplay; fullscreen"
            referrerPolicy="no-referrer"
          />
        )}
      </div>,
      document.body
    );
  }

  // Standard Embedded Full-Height Reader (continuous vertical scroll + zoom/page capsule, NO duplicate Focus button!)
  return (
    <div className="relative flex h-full min-h-0 flex-1 flex-col bg-[#EDE8DD] dark:bg-[#0D1310]">
      {mode === 'canvas' ? (
        <div
          ref={scrollContainerRef}
          className="min-h-0 flex-1 overflow-auto overscroll-contain pt-2 pb-[calc(96px+env(safe-area-inset-bottom))]"
          style={{
            WebkitOverflowScrolling: 'touch',
            touchAction: 'pan-x pan-y',
          }}
        >
          {loading ? (
            <div className="flex h-full min-h-[300px] flex-col items-center justify-center gap-3 p-6">
              <TriSpinLoader size={26} className="text-[var(--primary)]" />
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
            <div
              style={{
                transform: livePinchScale !== 1 ? `scale(${livePinchScale})` : undefined,
                transformOrigin: 'top center',
              }}
              className="mx-auto min-w-full w-max space-y-2.5 px-1"
            >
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
                    grayscale={grayscale}
                    nightPdf={nightPdf}
                  />
                ))}

              {footerSlot && (
                <div className="mx-auto mt-3 w-full max-w-[780px] px-3 pb-4">{footerSlot}</div>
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

      {/* Removable resume-at-page notice */}
      {resumedBannerPage !== null && mode === 'canvas' && (
        <div className="pointer-events-none absolute inset-x-0 top-2.5 z-20 flex justify-center px-3">
          <div className="pointer-events-auto flex items-center gap-2 rounded-full border border-[var(--outline)] bg-[var(--surface)]/95 px-3 py-1.5 text-[11px] font-semibold text-[var(--ink)] shadow-md backdrop-blur-md">
            <span>Vous êtes revenu à la page {resumedBannerPage}</span>
            <button
              type="button"
              onClick={jumpToPageOne}
              className="rounded-full bg-[var(--primary-soft)] px-2 py-0.5 font-bold text-[var(--primary)] hover:opacity-85"
            >
              Page 1
            </button>
            <button
              type="button"
              onClick={() => setResumedBannerPage(null)}
              aria-label="Fermer l’avis"
              className="flex h-5 w-5 items-center justify-center rounded-full text-[var(--subtle)] hover:text-[var(--ink)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Sleek Single-Line Floating Zoom & Page Capsule (tap page to toggle visibility) */}
      <div
        style={{ bottom: 'max(10px, env(safe-area-inset-bottom))' }}
        className={`pointer-events-none absolute inset-x-0 z-10 flex justify-center px-3 transition-all duration-200 ${
          controlsVisible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-3'
        }`}
      >
        <div
          style={{ boxShadow: 'var(--shadow-float)' }}
          className={`flex items-center gap-0.5 rounded-full border border-[var(--outline)] bg-[var(--surface-warm)]/96 px-2 py-1.5 backdrop-blur-md sm:gap-1 sm:px-2.5 ${
            controlsVisible ? 'pointer-events-auto' : 'pointer-events-none'
          }`}
        >
          {mode === 'canvas' && numPages > 0 && (
            <>
              <button
                type="button"
                onClick={() => jumpToPageNumber(currentPage - 1)}
                disabled={currentPage <= 1}
                aria-label="Page précédente"
                title="Page précédente"
                className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--ink)] hover:bg-[var(--ink)]/8 active:scale-95 disabled:opacity-35"
              >
                <ChevronLeft className="h-4 w-4 rtl:rotate-180" />
              </button>
              <span className="px-1 font-mono-num text-[11px] font-bold text-[var(--primary)] tabular-nums whitespace-nowrap">
                {currentPage}/{numPages}
              </span>
              <button
                type="button"
                onClick={() => jumpToPageNumber(currentPage + 1)}
                disabled={currentPage >= numPages}
                aria-label="Page suivante"
                title="Page suivante"
                className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--ink)] hover:bg-[var(--ink)]/8 active:scale-95 disabled:opacity-35"
              >
                <ChevronRight className="h-4 w-4 rtl:rotate-180" />
              </button>

              <div className="mx-0.5 h-4 w-px bg-[var(--outline)]/70" />

              <button
                type="button"
                onClick={() => applyZoom((z) => z - 0.25)}
                disabled={zoom <= 0.75}
                aria-label="Dézoomer"
                className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--ink)] hover:bg-[var(--ink)]/8 active:scale-95 disabled:opacity-35"
              >
                <ZoomOut className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => applyZoom(1)}
                title="Réinitialiser le zoom (100%)"
                className="min-w-[38px] font-mono-num text-[11px] font-bold text-[var(--ink)] tabular-nums"
              >
                {Math.round(zoom * 100)}%
              </button>
              <button
                type="button"
                onClick={() => applyZoom((z) => z + 0.25)}
                disabled={zoom >= 2.8}
                aria-label="Zoomer"
                className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--ink)] hover:bg-[var(--ink)]/8 active:scale-95 disabled:opacity-35"
              >
                <ZoomIn className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={() => setFitMode((f) => (f === 'page' ? 'width' : 'page'))}
                aria-label={fitMode === 'width' ? 'Ajuster à la page' : 'Ajuster à la largeur'}
                title={fitMode === 'width' ? 'Vue page' : 'Pleine largeur'}
                className={`flex h-8 w-8 items-center justify-center rounded-full transition active:scale-95 ${
                  fitMode === 'width'
                    ? 'bg-[var(--primary-soft)] text-[var(--primary)]'
                    : 'text-[var(--ink)] hover:bg-[var(--ink)]/8'
                }`}
              >
                <Maximize className="h-3.5 w-3.5" />
              </button>

              <button
                type="button"
                onClick={() => setNightPdf((n) => !n)}
                aria-label={nightPdf ? 'Désactiver le mode lecture nuit' : 'Mode lecture nuit confortable'}
                title={nightPdf ? 'Fond papier blanc' : 'Fond nuit reposant'}
                className={`flex h-8 w-8 items-center justify-center rounded-full transition active:scale-95 ${
                  nightPdf
                    ? 'bg-[var(--primary-soft)] text-[var(--primary)]'
                    : 'text-[var(--ink)] hover:bg-[var(--ink)]/8'
                }`}
              >
                {nightPdf ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
              </button>

              {onTogglePageBookmark && (
                <button
                  type="button"
                  onClick={() => onTogglePageBookmark(currentPage)}
                  aria-label={
                    isPageBookmarked?.(currentPage)
                      ? 'Retirer la page des favoris'
                      : 'Enregistrer cette page'
                  }
                  title={
                    isPageBookmarked?.(currentPage)
                      ? 'Page enregistrée'
                      : 'Enregistrer cette page'
                  }
                  className={`flex h-8 w-8 items-center justify-center rounded-full transition active:scale-95 ${
                    isPageBookmarked?.(currentPage)
                      ? 'bg-[var(--primary-soft)] text-[var(--primary)]'
                      : 'text-[var(--ink)] hover:bg-[var(--ink)]/8'
                  }`}
                >
                  <Bookmark
                    className="h-4 w-4"
                    fill={isPageBookmarked?.(currentPage) ? 'currentColor' : 'none'}
                  />
                </button>
              )}
            </>
          )}

          {hasBinaryData ? (
            <>
              <div className="mx-1 h-4 w-px bg-[var(--outline)]/70" />
              <button
                type="button"
                onClick={handleDownloadBinary}
                aria-label="Télécharger le PDF"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--gold-soft)] text-[var(--gold-ink)] active:scale-95"
              >
                <InstallMotionIcon size={15} status="idle" />
              </button>
            </>
          ) : safeUrl ? (
            <>
              <div className="mx-1 h-4 w-px bg-[var(--outline)]/70" />
              <a
                href={safeUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Ouvrir le PDF externe"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--gold-soft)] text-[var(--gold-ink)]"
              >
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
};
