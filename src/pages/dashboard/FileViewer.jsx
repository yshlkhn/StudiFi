import { useParams, useNavigate } from "react-router-dom";
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import FileStudyPanel from "@/components/learning/FileStudyPanel";
import { Document, Page, pdfjs } from "react-pdf";
import workerSrc from "pdfjs-dist/build/pdf.worker.min.mjs?url";

pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;

export default function FileViewer() {
  const { fileId } = useParams();
  const navigate = useNavigate();

  const [file, setFile] = useState(null);
  const [url, setUrl] = useState(null);
  const [numPages, setNumPages] = useState(null);
  const [pageWidth, setPageWidth] = useState(675);
  const scrollRef = useRef(null);

  // fit the PDF pages to the available width (phones, narrow windows)
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      setPageWidth(Math.max(240, Math.min(675, Math.floor(entry.contentRect.width) - 32)));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [url]);

  // used by the study panel's page links
  const jumpToPage = (page) => {
    const container = scrollRef.current;
    const target = container?.querySelector(`[data-page="${page}"]`);
    if (!container || !target) return;
    container.scrollTo({ top: target.offsetTop - container.offsetTop - 16, behavior: "smooth" });
    if (window.innerWidth < 1024) container.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const onPDFLoad = ({ numPages }) => {
    setNumPages(numPages);
  };

  // Fetch file
  useEffect(() => {
    if (!fileId) return;

    const fetchFile = async () => {
      const { data, error } = await supabase
        .from("files")
        .select("*")
        .eq("id", fileId)
        .single();

      if (error) {
        console.error("Failed to fetch file:", error);
        return;
      }

      setFile(data);

      // Generate signed URL for the stored PDF
      const { data: signed, error: signedError } =
        await supabase.storage
          .from("study-files")
          .createSignedUrl(data.file_path, 60 * 60);

      if (signedError) {
        console.error(
          "Failed to create signed URL:",
          signedError,
        );
        return;
      }

      setUrl(signed?.signedUrl || null);
    };

    fetchFile();
  }, [fileId]);

  // Refresh signed URL before expiration
  useEffect(() => {
    if (!file) return;

    const refreshUrl = async () => {
      const { data: signed, error } =
        await supabase.storage
          .from("study-files")
          .createSignedUrl(
            file.file_path,
            60 * 60,
          );

      if (error) {
        console.error(
          "Failed to refresh signed URL:",
          error,
        );
        return;
      }

      setUrl(signed?.signedUrl || null);
    };

    const interval = setInterval(
      refreshUrl,
      50 * 60 * 1000,
    );

    return () => clearInterval(interval);
  }, [file]);

  return (
    <div className="min-h-screen bg-brand-primary px-5 py-6 lg:px-12">

      {/* Header */}
      <div className="mb-4">
        <button
          onClick={() => navigate(-1)}
          className="group flex items-center gap-2 text-sm text-brand-secondary hover:text-[#f5ba65] transition"
        >
          <svg
            className="w-4 h-4 group-hover:-translate-x-1 transition"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeWidth={2}
              d="M15 19l-7-7 7-7"
            />
          </svg>

          <span className="group-hover:underline">
            Go Back
          </span>
        </button>
      </div>

      {/* File name */}
      <div className="text-left mb-2">
        <h1 className="text-white font-semibold text-xs sm:text-lg">
          {file?.name || "Loading..."}
        </h1>
      </div>

      {/* Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">

        {/* ============================= */}
        {/* PDF VIEWER */}
        {/* ============================= */}

        <div className="lg:col-span-2 bg-linear-to-b from-white/5 to-white/2 rounded-md sm:rounded-lg md:rounded-xl lg:rounded-2xl border border-white/10 overflow-hidden flex flex-col">

          {/* Toolbar */}
          <div className="flex items-center justify-between px-4 py-3 border-b border-white/10 bg-[#0f1e35]/50">

            <div className="flex items-center gap-2 text-xs text-white/60">

              <svg
                className="w-4 h-4 text-[#f5ba65]"
                fill="currentColor"
                viewBox="0 0 20 20"
              >
                <path d="M4 3a2 2 0 100 4h12a2 2 0 100-4H4z" />

                <path
                  fillRule="evenodd"
                  d="M3 8h14v7a2 2 0 01-2 2H5a2 2 0 01-2-2V8zm5 3a1 1 0 011-1h2a1 1 0 110 2H9a1 1 0 01-1-1z"
                  clipRule="evenodd"
                />
              </svg>

              PDF Preview
            </div>

            {url && (
              <a
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs text-brand-secondary hover:text-[#f5ba65] hover:underline transition"
              >
                Download
              </a>
            )}

          </div>

          {/* PDF Viewer */}
          <div className="flex-1">

            {url ? (
              <div ref={scrollRef} className="relative bg-[#e5e7eb] h-[80vh] overflow-y-auto py-8">

                <Document
                  file={url}
                  onLoadSuccess={onPDFLoad}
                  loading={
                    <div className="flex items-center justify-center h-[80vh] text-gray-500">
                      Loading PDF...
                    </div>
                  }
                  error={
                    <div className="flex items-center justify-center h-[80vh] text-red-500">
                      Failed to load PDF
                    </div>
                  }
                >

                  <div className="flex flex-col items-center gap-6">

                    {Array.from(
                      {
                        length: numPages || 0,
                      },
                      (_, index) => (
                        <div
                          key={`page_${index + 1}`}
                          data-page={index + 1}
                          className="bg-white shadow-xl rounded-sm overflow-hidden"
                        >

                          <Page
                            pageNumber={index + 1}
                            width={pageWidth}
                            className="mx-auto"
                            renderTextLayer={false}
                            renderAnnotationLayer={false}
                          />

                        </div>
                      ),
                    )}

                  </div>

                </Document>

              </div>
            ) : (

              <div className="flex items-center justify-center h-[80vh]">
                <p className="text-white/40 animate-pulse">
                  Loading PDF...
                </p>
              </div>

            )}

          </div>
        </div>

        {/* ============================= */}
        {/* STUDY PANEL: chat, summary, quiz */}
        {/* ============================= */}

        {file ? (
          <FileStudyPanel file={file} onJumpToPage={jumpToPage} />
        ) : (
          <div className="bg-white/5 border border-white/10 rounded-xl h-[80vh]" />
        )}

      </div>
    </div>
  );
}