import Head from "next/head";
import { Geist, Geist_Mono } from "next/font/google";
import {
  useCallback,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
} from "react";
import styles from "@/styles/Home.module.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

type Paragraph = {
  id: number;
  text: string;
  wordCount: number;
  characterCount: number;
};

type StructuredDocument = {
  fileName: string;
  mimeType: string;
  plainText: string;
  metadata: {
    paragraphs: number;
    words: number;
    characters: number;
    originalSize: number;
  };
  paragraphs: Paragraph[];
};

type ConvertedFile = {
  json: StructuredDocument;
  csv: string;
};

type ApiResponse = {
  files: ConvertedFile[];
};

const formatBytes = (size: number): string => {
  if (!size) {
    return "0 B";
  }

  const units = ["B", "KB", "MB", "GB", "TB"];
  const exponent = Math.min(
    Math.floor(Math.log(size) / Math.log(1024)),
    units.length - 1
  );
  const value = size / 1024 ** exponent;

  return `${value.toFixed(exponent === 0 ? 0 : 1)} ${units[exponent]}`;
};

const fileKey = (file: File) =>
  `${file.name}-${file.size}-${file.lastModified}-${file.type}`;

export default function Home() {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [queuedFiles, setQueuedFiles] = useState<File[]>([]);
  const [results, setResults] = useState<ConvertedFile[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  const totalQueuedSize = useMemo(
    () => queuedFiles.reduce((total, file) => total + file.size, 0),
    [queuedFiles]
  );

  const handleFiles = useCallback((incoming: FileList | File[]) => {
    const files =
      incoming instanceof FileList ? Array.from(incoming) : [...incoming];

    if (files.length === 0) {
      return;
    }

    setQueuedFiles((previous) => {
      const existing = new Set(previous.map(fileKey));
      const next = files.filter((file) => {
        const key = fileKey(file);
        if (existing.has(key)) {
          return false;
        }
        existing.add(key);
        return true;
      });
      return [...previous, ...next];
    });
    setError(null);
  }, []);

  const handleInputChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      if (!event.target.files) {
        return;
      }
      handleFiles(event.target.files);
      event.target.value = "";
    },
    [handleFiles]
  );

  const handleRemoveFile = useCallback((target: File) => {
    setQueuedFiles((previous) =>
      previous.filter((file) => fileKey(file) !== fileKey(target))
    );
  }, []);

  const handleDrop = useCallback(
    (event: DragEvent<HTMLLabelElement>) => {
      event.preventDefault();
      setIsDragging(false);
      if (event.dataTransfer.files?.length) {
        handleFiles(event.dataTransfer.files);
      }
    },
    [handleFiles]
  );

  const handleDragOver = useCallback((event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    setIsDragging(true);
  }, []);

  const handleDragLeave = useCallback((event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    const related = event.relatedTarget as Node | null;
    if (related && event.currentTarget.contains(related)) {
      return;
    }
    setIsDragging(false);
  }, []);

  const handleSubmit = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (queuedFiles.length === 0) {
        setError("Add at least one document to convert.");
        return;
      }

      setIsSubmitting(true);
      setError(null);

      try {
        const formData = new FormData();
        queuedFiles.forEach((file) => {
          formData.append("documents", file);
        });

        const response = await fetch("/api/convert", {
          method: "POST",
          body: formData,
        });

        if (!response.ok) {
          const payload = (await response.json().catch(() => null)) as
            | { error?: string }
            | null;
          throw new Error(payload?.error ?? "Conversion failed");
        }

        const data = (await response.json()) as ApiResponse;
        setResults(data.files);
        setQueuedFiles([]);
      } catch (conversionError) {
        const message =
          conversionError instanceof Error
            ? conversionError.message
            : "Conversion failed";
        setError(message);
        setResults([]);
      } finally {
        setIsSubmitting(false);
      }
    },
    [queuedFiles]
  );

  const handleDownload = useCallback(
    (file: ConvertedFile, type: "json" | "csv") => {
      const content =
        type === "json" ? JSON.stringify(file.json, null, 2) : file.csv;

      const blob = new Blob([content], {
        type: type === "json" ? "application/json" : "text/csv",
      });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      const extension = type === "json" ? "json" : "csv";
      link.href = url;
      link.download = `${
        file.json.fileName || "document"
      }-structured.${extension}`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(url);
    },
    []
  );

  const resetResults = useCallback(() => {
    setResults([]);
  }, []);

  const acceptedExtensions = useMemo(
    () => [".pdf", ".docx", ".txt", ".md", ".markdown", ".csv", ".json"],
    []
  );

  return (
    <>
      <Head>
        <title>DocMorph | Document to JSON & CSV</title>
        <meta
          name="description"
          content="Upload documents and instantly convert them into structured JSON and CSV ready for APIs, analytics, and automation."
        />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <link rel="icon" href="/favicon.ico" />
      </Head>
      <div
        className={`${styles.page} ${geistSans.variable} ${geistMono.variable}`}
      >
        <main className={styles.container}>
          <header className={styles.header}>
            <span className={styles.badge}>DocMorph</span>
            <h1 className={styles.title}>
              Convert any document into clean JSON and CSV.
            </h1>
            <p className={styles.subtitle}>
              Drop PDFs, Word docs, Markdown, or spreadsheets and get instant
              structured data that&apos;s ready for pipelines, APIs, and BI
              tools.
            </p>
          </header>

          <section className={styles.uploadSection}>
            <form onSubmit={handleSubmit} className={styles.form}>
              <input
                ref={inputRef}
                className={styles.fileInput}
                type="file"
                name="documents"
                accept={acceptedExtensions.join(",")}
                multiple
                onChange={handleInputChange}
              />

              <label
                htmlFor="documents"
                className={`${styles.dropzone} ${
                  isDragging ? styles.dragging : ""
                }`}
                onDragOver={handleDragOver}
                onDragEnter={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
                onClick={() => inputRef.current?.click()}
              >
                <div className={styles.dropzoneContent}>
                  <svg
                    className={styles.icon}
                    xmlns="http://www.w3.org/2000/svg"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={1.5}
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M9 17v-6m0 0L7 13m2-2l2 2m4-3v6m0 0l-2-2m2 2 2-2m-6-8h6a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h6z"
                    />
                  </svg>
                  <div className={styles.dropzoneText}>
                    <strong>Drag & drop files here</strong>
                    <span>or click to browse your library</span>
                  </div>
                  <p className={styles.helperText}>
                    Supported: {acceptedExtensions.join(", ")}
                  </p>
                </div>
              </label>

              {queuedFiles.length > 0 && (
                <div className={styles.fileList}>
                  <div className={styles.fileListHeader}>
                    <h2>Ready to convert</h2>
                    <button
                      type="button"
                      className={styles.linkButton}
                      onClick={() => setQueuedFiles([])}
                    >
                      Clear all
                    </button>
                  </div>
                  <ul>
                    {queuedFiles.map((file) => (
                      <li key={fileKey(file)} className={styles.fileItem}>
                        <div>
                          <p className={styles.fileName}>{file.name}</p>
                          <span className={styles.fileMeta}>
                            {file.type || "Unknown type"} ·{" "}
                            {formatBytes(file.size)}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveFile(file)}
                          className={styles.removeButton}
                        >
                          Remove
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className={styles.actions}>
                <div className={styles.summary}>
                  <span>{queuedFiles.length} files queued</span>
                  <span>{formatBytes(totalQueuedSize)}</span>
                </div>
                <div className={styles.actionButtons}>
                  {results.length > 0 && (
                    <button
                      type="button"
                      onClick={resetResults}
                      className={styles.secondaryButton}
                    >
                      Reset results
                    </button>
                  )}
                  <button
                    type="submit"
                    className={styles.primaryButton}
                    disabled={isSubmitting || queuedFiles.length === 0}
                  >
                    {isSubmitting ? "Converting…" : "Convert files"}
                  </button>
                </div>
              </div>
            </form>
            {error && <p className={styles.error}>{error}</p>}
          </section>

          <section className={styles.resultsSection}>
            <h2>Conversion results</h2>
            {results.length === 0 ? (
              <div className={styles.emptyState}>
                <h3>No conversions yet</h3>
                <p>
                  Upload documents to see live JSON and CSV previews with
                  download-ready files.
                </p>
              </div>
            ) : (
              <div className={styles.resultGrid}>
                {results.map((file, index) => (
                  <article
                    className={styles.resultCard}
                    key={`${file.json.fileName}-${index}`}
                  >
                    <header className={styles.resultHeader}>
                      <div>
                        <h3>{file.json.fileName}</h3>
                        <span>{file.json.mimeType}</span>
                      </div>
                      <div className={styles.metadata}>
                        <span>{file.json.metadata.paragraphs} paragraphs</span>
                        <span>{file.json.metadata.words} words</span>
                        <span>
                          {formatBytes(file.json.metadata.originalSize)}
                        </span>
                      </div>
                    </header>
                    <div className={styles.preview}>
                      <h4>JSON preview</h4>
                      <pre>
                        {JSON.stringify(
                          {
                            metadata: file.json.metadata,
                            sample: file.json.paragraphs.slice(0, 3),
                          },
                          null,
                          2
                        )}
                      </pre>
                    </div>
                    <div className={styles.preview}>
                      <h4>CSV preview</h4>
                      <pre>
                        {file.csv.split("\n").slice(0, 6).join("\n")}
                      </pre>
                    </div>
                    <div className={styles.downloadActions}>
                      <button
                        type="button"
                        className={styles.secondaryButton}
                        onClick={() => handleDownload(file, "json")}
                      >
                        Download JSON
                      </button>
                      <button
                        type="button"
                        className={styles.primaryButton}
                        onClick={() => handleDownload(file, "csv")}
                      >
                        Download CSV
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        </main>
      </div>
    </>
  );
}
