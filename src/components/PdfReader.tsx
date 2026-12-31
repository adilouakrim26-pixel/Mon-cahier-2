import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Maximize2,
  Minimize2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import * as pdfjsLib from 'pdfjs-dist';
import workerSrc from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { sanitizeExternalUrl } from '../lib/sanitize';

pdfjsLib.GlobalWorkerOptions.workerSrc = workerSrc;

interface PdfReaderProps {
  url?: string;
  data?: Uint8Array;
  title: string;
  fileName?: string;
}

function getGoogleDrivePreviewUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (!parsed.hostname.includes('drive.google.com') && !parsed.hostname.includes('docs.google.com')) {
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

export const PdfReader: React.FC<PdfReaderProps> = ({ url, data, title, fileName }) => {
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
  const [pageNum, setPageNum] = useState(1);
  const [pageInput, setPageInput] = useState('1');
  const [numPages, setNumPages] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [loading, setLoading] = useState(true);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [fullscreen, setFullscreen] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const renderTaskRef = useRef<pdfjsLib.RenderTask | null>(null);

  // Reset state when source changes
  useEffect(() => {
    setPageNum(1);
    setPageInput('1');
    setZoom(1);
    setErrorText(null);
    setLoading(true);
    setPdfDoc(null);
    setMode(!hasBinaryData && drivePreviewUrl ? 'iframe' : 'canvas');
  }, [safeUrl, hasBinaryData, data, drivePreviewUrl]);

  // Escape exits fullscreen PDF mode
  useEffect(() => {
    if (!fullscreen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFullscreen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [fullscreen]);

  // Load PDF document via Mozilla PDF.js (supports BOTH direct Uint8Array bytes AND URLs)
  useEffect(() => {
    if (mode !== 'canvas') return;
    if (!hasBinaryData && !safeUrl) return;

    let cancelled = false;
    setLoading(true);
    setErrorText(null);

    const loadingTask = hasBinaryData && data
      ? pdfjsLib.getDocument({
          // Clone buffer so pdf.js worker transfer doesn't detach caller's Uint8Array
          data: data.slice(0),
        })
      : pdfjsLib.getDocument({
          url: safeUrl!,
          withCredentials: false,
        });

    loadingTask.promise
      .then((doc) => {
        if (cancelled) {
          void doc.cleanup();
          return;
        }
        setPdfDoc(doc);
        setNumPages(doc.numPages);
        setPageNum(1);
        setPageInput('1');
        setLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        console.warn('PDF.js render issue:', err);
        if (safeUrl) {
          setMode('iframe');
        } else {
          setErrorText('Impossible d’ouvrir ce fichier PDF en haute définition.');
        }
        setLoading(false);
      });

    return () => {
      cancelled = true;
      void loadingTask.destroy().catch(() => {});
    };
  }, [safeUrl, hasBinaryData, data, mode]);

  // Render active page on HiDPI Retina canvas
  const renderPage = useCallback(async () => {
    if (!pdfDoc || !canvasRef.current || !containerRef.current || mode !== 'canvas') return;

    try {
      if (renderTaskRef.current) {
        renderTaskRef.current.cancel();
        renderTaskRef.current = null;
      }

      const page = await pdfDoc.getPage(pageNum);
      const baseViewport = page.getViewport({ scale: 1 });
      const availableWidth = Math.max(260, containerRef.current.clientWidth - 20);
      const fitScale = availableWidth / baseViewport.width;
      const effectiveScale = fitScale * zoom;
      const dpr = Math.min(window.devicePixelRatio || 1, 3); // razor-sharp retina quality up to 3x

      const viewport = page.getViewport({ scale: effectiveScale });
      const canvas = canvasRef.current;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      canvas.width = Math.floor(viewport.width * dpr);
      canvas.height = Math.floor(viewport.height * dpr);
      canvas.style.width = `${Math.floor(viewport.width)}px`;
      canvas.style.height = `${Math.floor(viewport.height)}px`;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';

      const task = page.render({
        canvas,
        canvasContext: ctx,
        viewport,
      });
      renderTaskRef.current = task;
      await task.promise;
      renderTaskRef.current = null;
    } catch (err: unknown) {
      const name = (err as { name?: string })?.name;
      if (name !== 'RenderingCancelledException') {
        console.warn('PDF page render error:', err);
        setErrorText('Impossible d’afficher cette page en haute définition.');
      }
    }
  }, [pdfDoc, pageNum, zoom, mode]);

  useEffect(() => {
    void renderPage();
  }, [renderPage]);

  // Re-render crisply on container width change (resize / fullscreen / rotate)
  useEffect(() => {
    if (mode !== 'canvas' || !containerRef.current || typeof ResizeObserver === 'undefined') return;
    let raf = 0;
    const ro = new ResizeObserver(() => {
      if (raf) window.cancelAnimationFrame(raf);
      raf = window.requestAnimationFrame(() => void renderPage());
    });
    ro.observe(containerRef.current);
    return () => {
      if (raf) window.cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [mode, renderPage]);

  const goToPage = (target: number) => {
    const clamped = Math.max(1, Math.min(numPages || 1, target));
    setPageNum(clamped);
    setPageInput(String(clamped));
  };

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

  if (!hasBinaryData && !safeUrl) {
    return (
      <div className="rounded-2xl border border-[var(--outline-soft)] bg-[var(--surface-variant)]/45 p-8 text-center text-sm text-[var(--subtle)]">
        Contenu PDF indisponible.
      </div>
    );
  }

  const iframeSrc = drivePreviewUrl || safeUrl || '';

  return (
    <div
      className={
        fullscreen
          ? 'fixed inset-0 z-50 flex flex-col bg-[#06120E] text-[#FFFEFA]'
          : 'overflow-hidden rounded-[22px] border border-[var(--outline-soft)] bg-[var(--surface-variant)]/35'
      }
    >
      {/* Clean High-Quality Reader Toolbar */}
      <div
        style={fullscreen ? { paddingTop: 'max(10px, env(safe-area-inset-top))' } : undefined}
        className={`flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2.5 sm:px-4 ${
          fullscreen
            ? 'border-white/12 bg-[#063226] text-[#FFFEFA]'
            : 'border-[var(--outline-soft)] bg-[var(--surface)] text-[var(--ink)]'
        }`}
      >
        {/* Canvas Mode Pagination & Zoom */}
        {mode === 'canvas' && numPages > 0 ? (
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() => goToPage(pageNum - 1)}
              disabled={pageNum <= 1}
              aria-label="Page précédente"
              className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--ink)]/6 transition hover:bg-[var(--ink)]/12 disabled:opacity-35 dark:bg-white/10"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>

            <div className="flex items-center gap-1 px-1 font-mono-num text-xs font-semibold tabular-nums">
              <input
                type="text"
                inputMode="numeric"
                aria-label="Numéro de page"
                value={pageInput}
                onChange={(e) => setPageInput(e.target.value.replace(/[^\d]/g, ''))}
                onBlur={() => {
                  const n = Number.parseInt(pageInput, 10);
                  if (!Number.isNaN(n)) goToPage(n);
                  else setPageInput(String(pageNum));
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    const n = Number.parseInt(pageInput, 10);
                    if (!Number.isNaN(n)) goToPage(n);
                  }
                }}
                className="h-8 w-10 rounded-lg border border-[var(--outline)]/60 bg-transparent text-center outline-none focus:border-[var(--primary)]"
              />
              <span className="opacity-70">/ {numPages}</span>
            </div>

            <button
              type="button"
              onClick={() => goToPage(pageNum + 1)}
              disabled={pageNum >= numPages}
              aria-label="Page suivante"
              className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--ink)]/6 transition hover:bg-[var(--ink)]/12 disabled:opacity-35 dark:bg-white/10"
            >
              <ChevronRight className="h-4 w-4" />
            </button>

            <div className="mx-1 hidden h-5 w-px bg-current/15 sm:block" />

            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.6, Number((z - 0.2).toFixed(2))))}
              aria-label="Dézoomer"
              className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--ink)]/6 transition hover:bg-[var(--ink)]/12 dark:bg-white/10"
            >
              <ZoomOut className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setZoom(1)}
              className="min-h-[36px] rounded-xl px-1.5 font-mono-num text-xs font-semibold tabular-nums hover:bg-[var(--ink)]/8 dark:hover:bg-white/10"
              title="Ajuster à la largeur"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(2.6, Number((z + 0.2).toFixed(2))))}
              aria-label="Zoomer"
              className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--ink)]/6 transition hover:bg-[var(--ink)]/12 dark:bg-white/10"
            >
              <ZoomIn className="h-4 w-4" />
            </button>
          </div>
        ) : (
          <p className="truncate text-xs font-semibold opacity-85">
            Lecteur PDF · {title}
          </p>
        )}

        {/* Right Actions: Fullscreen & Download/External */}
        <div className="ml-auto flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setFullscreen((f) => !f)}
            aria-label={fullscreen ? 'Quitter le plein écran' : 'Plein écran'}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-[var(--ink)]/6 px-2.5 text-xs font-semibold transition hover:bg-[var(--ink)]/12 dark:bg-white/10"
          >
            {fullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            <span className="hidden sm:inline">{fullscreen ? 'Réduire' : 'Plein écran'}</span>
          </button>

          {hasBinaryData ? (
            <button
              type="button"
              onClick={handleDownloadBinary}
              aria-label="Télécharger le PDF"
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-[var(--gold-soft)] px-2.5 text-xs font-semibold text-[var(--gold-ink)] transition hover:opacity-90"
            >
              <Download className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">PDF</span>
            </button>
          ) : safeUrl ? (
            <a
              href={safeUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Ouvrir le PDF dans un nouvel onglet"
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-[var(--gold-soft)] px-2.5 text-xs font-semibold text-[var(--gold-ink)] transition hover:opacity-90"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Externe</span>
            </a>
          ) : null}
        </div>
      </div>

      {/* Viewer Surface */}
      {mode === 'canvas' ? (
        <div
          ref={containerRef}
          className={`relative overflow-auto p-2.5 sm:p-4 ${
            fullscreen ? 'flex-1 bg-[#0B1713]' : 'max-h-[72dvh] min-h-[380px]'
          }`}
        >
          {loading ? (
            <div className="flex min-h-[320px] flex-col items-center justify-center gap-3">
              <div className="h-7 w-7 animate-spin rounded-full border-2 border-[var(--primary)] border-t-transparent" />
              <p className="text-xs font-medium text-[var(--subtle)]">
                Chargement haute définition du PDF…
              </p>
            </div>
          ) : errorText ? (
            <div className="flex min-h-[260px] flex-col items-center justify-center gap-2 text-center text-sm text-[var(--danger)]">
              <AlertCircle className="h-6 w-6" />
              <p>{errorText}</p>
            </div>
          ) : (
            <div className="flex justify-center">
              <canvas
                ref={canvasRef}
                className="rounded-xl bg-white shadow-lg"
                aria-label={`Page ${pageNum} de ${title}`}
              />
            </div>
          )}
        </div>
      ) : (
        <div
          className={`relative w-full bg-white ${
            fullscreen ? 'flex-1' : 'h-[72dvh] min-h-[460px]'
          }`}
        >
          <iframe
            src={iframeSrc}
            title={`Lecteur PDF — ${title}`}
            className="h-full w-full border-0"
            allow="autoplay; fullscreen"
            referrerPolicy="no-referrer"
          />
        </div>
      )}
    </div>
  );
};
