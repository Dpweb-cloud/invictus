"use client";

import React, { useEffect, useRef, useState, useCallback } from "react";
import { createPortal } from "react-dom";
import { 
  X, 
  ChevronLeft, 
  ChevronRight, 
  ZoomIn, 
  ZoomOut, 
  Maximize2, 
  Minimize2, 
  ShieldCheck, 
  Loader2,
  RotateCcw
} from "lucide-react";

declare global {
  interface Window {
    pdfjsLib?: any;
    "pdfjs-dist/build/pdf"?: any;
  }
}

interface DocumentPreviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  docUrl: string;
}

export function DocumentPreviewModal({
  isOpen,
  onClose,
  title,
  docUrl
}: DocumentPreviewModalProps) {
  const [mounted, setMounted] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const renderTaskRef = useRef<any>(null);

  const [pdfDoc, setPdfDoc] = useState<any>(null);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [numPages, setNumPages] = useState<number>(1);
  const [zoomScale, setZoomScale] = useState<number>(1.25);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 2800);
  }, []);

  // Ensure PDF.js library is loaded
  const loadPdfJsScript = useCallback((): Promise<any> => {
    return new Promise((resolve, reject) => {
      const existingLib = window.pdfjsLib || window["pdfjs-dist/build/pdf"];
      if (existingLib) {
        if (!existingLib.GlobalWorkerOptions?.workerSrc) {
          existingLib.GlobalWorkerOptions.workerSrc = "/vendor/pdfjs/pdf.worker.min.js";
        }
        return resolve(existingLib);
      }

      const existingScript = document.querySelector('script[data-pdfjs="true"]');
      if (existingScript) {
        const checkInterval = setInterval(() => {
          const lib = window.pdfjsLib || window["pdfjs-dist/build/pdf"];
          if (lib) {
            clearInterval(checkInterval);
            lib.GlobalWorkerOptions.workerSrc = "/vendor/pdfjs/pdf.worker.min.js";
            resolve(lib);
          }
        }, 50);
        setTimeout(() => {
          clearInterval(checkInterval);
          const lib = window.pdfjsLib || window["pdfjs-dist/build/pdf"];
          if (lib) resolve(lib);
          else reject(new Error("Timeout waiting for PDF.js to load"));
        }, 5000);
        return;
      }

      const script = document.createElement("script");
      script.src = "/vendor/pdfjs/pdf.min.js";
      script.setAttribute("data-pdfjs", "true");
      script.async = true;
      script.onload = () => {
        const lib = window.pdfjsLib || window["pdfjs-dist/build/pdf"];
        if (lib) {
          lib.GlobalWorkerOptions.workerSrc = "/vendor/pdfjs/pdf.worker.min.js";
          resolve(lib);
        } else {
          reject(new Error("PDF.js global object not found"));
        }
      };
      script.onerror = () => reject(new Error("Failed to load /vendor/pdfjs/pdf.min.js"));
      document.head.appendChild(script);
    });
  }, []);

  // Load document when modal opens or docUrl changes
  useEffect(() => {
    if (!isOpen || !docUrl) return;

    let isMounted = true;
    setIsLoading(true);
    setErrorMessage(null);
    setCurrentPage(1);

    Promise.all([
      loadPdfJsScript(),
      fetch(encodeURI(docUrl)).then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status} fetching document`);
        return res.arrayBuffer();
      })
    ])
      .then(([pdfjs, buffer]) => {
        const loadingTask = pdfjs.getDocument({
          data: buffer,
          disableAutoFetch: true,
          disableStream: true
        });

        return loadingTask.promise;
      })
      .then((loadedPdf: any) => {
        if (!isMounted) return;
        setPdfDoc(loadedPdf);
        setNumPages(loadedPdf.numPages);
        setIsLoading(false);
      })
      .catch((err: any) => {
        if (!isMounted) return;
        console.error("Error loading PDF document:", err);
        setErrorMessage("Unable to load document preview. Please try again.");
        setIsLoading(false);
      });

    return () => {
      isMounted = false;
      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch (_) {}
      }
    };
  }, [isOpen, docUrl, loadPdfJsScript]);

  // Render current page onto canvas
  useEffect(() => {
    if (!pdfDoc || !isOpen) return;

    let isCancelled = false;

    const renderPage = async () => {
      try {
        if (renderTaskRef.current) {
          try {
            renderTaskRef.current.cancel();
          } catch (_) {}
        }

        const page = await pdfDoc.getPage(currentPage);
        if (isCancelled || !canvasRef.current) return;

        const canvas = canvasRef.current;
        const ctx = canvas.getContext("2d", { alpha: false });
        if (!ctx) return;

        const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
        const viewport = page.getViewport({ scale: zoomScale * pixelRatio });

        canvas.height = viewport.height;
        canvas.width = viewport.width;

        canvas.style.height = `${viewport.height / pixelRatio}px`;
        canvas.style.width = `${viewport.width / pixelRatio}px`;

        const renderContext = {
          canvasContext: ctx,
          viewport: viewport,
        };

        const renderTask = page.render(renderContext);
        renderTaskRef.current = renderTask;
        await renderTask.promise;
      } catch (err: any) {
        if (err?.name !== "RenderingCancelledException") {
          console.error("Page render error:", err);
        }
      }
    };

    renderPage();

    return () => {
      isCancelled = true;
      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch (_) {}
      }
    };
  }, [pdfDoc, currentPage, zoomScale, isOpen]);

  // Keyboard navigation & anti-download shortcuts listener
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      } else if (e.key === "ArrowRight" || e.key === "PageDown") {
        setCurrentPage((p) => Math.min(numPages, p + 1));
      } else if (e.key === "ArrowLeft" || e.key === "PageUp") {
        setCurrentPage((p) => Math.max(1, p - 1));
      } else if ((e.ctrlKey || e.metaKey) && (e.key === "p" || e.key === "s")) {
        e.preventDefault();
        e.stopPropagation();
        showToast("Saving and printing are disabled for sample preview documents.");
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose, numPages, showToast]);

  // Prevent scroll propagation on body when modal is open
  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "";
    }
    return () => {
      document.body.style.overflow = "";
    };
  }, [isOpen]);

  const toggleFullscreen = () => {
    if (!containerRef.current) return;
    if (!document.fullscreenElement) {
      containerRef.current.requestFullscreen?.().catch(() => {});
      setIsFullscreen(true);
    } else {
      document.exitFullscreen?.().catch(() => {});
      setIsFullscreen(false);
    }
  };

  if (!isOpen || !mounted) return null;

  const modalContent = (
    <div 
      className="fixed inset-0 z-[99999] flex items-center justify-center bg-black/85 backdrop-blur-md p-2 sm:p-4 select-none animate-fadeIn"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        showToast("Right-click menu is disabled for protected documents.");
      }}
    >
      {/* Hide completely from print stylesheets */}
      <style>{`
        @media print {
          body, html { display: none !important; }
        }
      `}</style>

      {/* Main modal container */}
      <div 
        ref={containerRef}
        className="flex flex-col w-full max-w-6xl h-[94vh] bg-[#071A2B] text-white rounded-2xl border border-white/10 shadow-2xl overflow-hidden relative"
      >
        {/* Top Header Bar */}
        <div className="flex flex-wrap items-center justify-between px-4 sm:px-6 py-3.5 bg-[#04101C] border-b border-white/10 gap-2 shrink-0">
          {/* Document Title & Badge */}
          <div className="flex items-center gap-3 min-w-0 pr-2">
            <div className="h-8 w-8 rounded-lg bg-[#108A00]/20 flex items-center justify-center text-[#38DF25] shrink-0">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-semibold text-white truncate max-w-[240px] sm:max-w-md">
                {title}
              </h3>
              <div className="flex items-center gap-2 text-[11px] text-gray-400">
                <span className="text-[#38DF25] font-medium">Protected Sample Document</span>
                <span>•</span>
                <span>View-Only Preview</span>
              </div>
            </div>
          </div>

          {/* Center: Page Navigation (if multi-page) */}
          <div className="flex items-center gap-1 sm:gap-2 bg-white/5 border border-white/10 rounded-lg px-2 py-1">
            <button
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              disabled={currentPage <= 1 || isLoading}
              aria-label="Previous page"
              className="p-1 rounded hover:bg-white/10 disabled:opacity-30 disabled:hover:bg-transparent transition-colors cursor-pointer"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="text-xs font-mono font-medium text-gray-300 min-w-[75px] text-center">
              {numPages > 1 ? `Page ${currentPage} / ${numPages}` : "1 Page"}
            </span>
            <button
              onClick={() => setCurrentPage((p) => Math.min(numPages, p + 1))}
              disabled={currentPage >= numPages || isLoading}
              aria-label="Next page"
              className="p-1 rounded hover:bg-white/10 disabled:opacity-30 disabled:hover:bg-transparent transition-colors cursor-pointer"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          {/* Right: Zoom Controls & Close */}
          <div className="flex items-center gap-1 sm:gap-2">
            <div className="hidden sm:flex items-center gap-1 bg-white/5 border border-white/10 rounded-lg p-1">
              <button
                onClick={() => setZoomScale((z) => Math.max(0.6, Number((z - 0.2).toFixed(2))))}
                title="Zoom Out"
                className="p-1 rounded hover:bg-white/10 text-gray-300 hover:text-white transition-colors cursor-pointer"
              >
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <span className="text-[11px] font-mono px-1.5 text-gray-300 min-w-[42px] text-center">
                {Math.round(zoomScale * 100)}%
              </span>
              <button
                onClick={() => setZoomScale((z) => Math.min(2.5, Number((z + 0.2).toFixed(2))))}
                title="Zoom In"
                className="p-1 rounded hover:bg-white/10 text-gray-300 hover:text-white transition-colors cursor-pointer"
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
              <button
                onClick={() => setZoomScale(1.25)}
                title="Reset Zoom"
                className="p-1 rounded hover:bg-white/10 text-gray-400 hover:text-white transition-colors border-l border-white/10 pl-1.5 ml-0.5 cursor-pointer"
              >
                <RotateCcw className="h-3 w-3" />
              </button>
            </div>

            <button
              onClick={toggleFullscreen}
              title="Toggle Fullscreen"
              className="p-2 rounded-lg bg-white/5 border border-white/10 hover:bg-white/10 text-gray-300 hover:text-white transition-colors hidden md:inline-flex cursor-pointer"
            >
              {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            </button>

            <button
              onClick={onClose}
              title="Close (Esc)"
              className="p-2 rounded-lg bg-white/5 border border-white/10 hover:bg-red-500/20 hover:border-red-500/30 text-gray-300 hover:text-red-400 transition-colors ml-1 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Document Viewer Body / Viewport */}
        <div 
          className="flex-1 overflow-auto bg-[#030b14] flex items-center justify-center p-3 sm:p-6 relative select-none"
          style={{ cursor: zoomScale > 1.25 ? "grab" : "default" }}
        >
          {isLoading && (
            <div className="flex flex-col items-center justify-center gap-3 text-gray-400 my-auto py-20">
              <Loader2 className="h-8 w-8 animate-spin text-[#108A00]" />
              <p className="text-sm font-medium">Rendering document preview...</p>
            </div>
          )}

          {errorMessage && (
            <div className="flex flex-col items-center justify-center gap-2 text-center p-6 bg-red-950/30 border border-red-500/20 rounded-xl my-auto">
              <p className="text-red-400 font-medium text-sm">{errorMessage}</p>
              <button
                onClick={() => window.location.reload()}
                className="text-xs text-gray-400 underline hover:text-white mt-2 cursor-pointer"
              >
                Reload page
              </button>
            </div>
          )}

          {!isLoading && !errorMessage && (
            <div className="relative max-w-full inline-block shadow-2xl rounded-sm overflow-hidden border border-white/15 bg-white">
              {/* High-res rendered Canvas */}
              <canvas 
                ref={canvasRef} 
                className="block max-w-none pointer-events-none"
              />

              {/* Watermark Protection Overlay */}
              <div 
                className="absolute inset-0 pointer-events-none flex flex-col items-center justify-center gap-28 overflow-hidden select-none opacity-[0.08] dark:opacity-[0.10]"
                style={{ transform: "rotate(-25deg)" }}
              >
                <div className="text-3xl md:text-5xl font-black tracking-widest text-black whitespace-nowrap">
                  INVICTUS ENGINEERING • CONFIDENTIAL SAMPLE
                </div>
                <div className="text-3xl md:text-5xl font-black tracking-widest text-black whitespace-nowrap">
                  FOR PREVIEW ONLY • NOT FOR CONSTRUCTION
                </div>
                <div className="text-3xl md:text-5xl font-black tracking-widest text-black whitespace-nowrap">
                  INVICTUS ENGINEERING • CONFIDENTIAL SAMPLE
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer Notice */}
        <div className="px-4 py-2 bg-[#04101C] border-t border-white/10 flex items-center justify-between text-[11px] text-gray-400 shrink-0">
          <span>
            Notice: Downloading, saving, and printing are disabled for confidential technical deliverables.
          </span>
          <span className="hidden sm:inline font-mono text-gray-500">
            Press ESC to exit
          </span>
        </div>

        {/* Security Notification Toast */}
        {toastMessage && (
          <div className="absolute bottom-12 left-1/2 -translate-x-1/2 px-4 py-2 bg-[#108A00] text-white text-xs font-medium rounded-full shadow-lg border border-white/20 animate-bounce">
            {toastMessage}
          </div>
        )}
      </div>
    </div>
  );

  return createPortal(modalContent, document.body);
}
