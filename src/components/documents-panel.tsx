"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type DocumentRow = {
  id: string;
  title: string;
  status: "queued" | "processing" | "ready" | "failed";
  progress: number;
  chunkCount: number;
  error: string | null;
};

export function DocumentsPanel() {
  const [docs, setDocs] = useState<DocumentRow[]>([]);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async () => {
    const res = await fetch("/api/documents", { cache: "no-store" });
    if (res.ok) setDocs((await res.json()).documents);
  }, []);

  useEffect(() => {
    refresh();
    window.addEventListener("documents-changed", refresh);
    return () => window.removeEventListener("documents-changed", refresh);
  }, [refresh]);

  const busy = docs.some((d) => d.status === "queued" || d.status === "processing");
  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(refresh, 2000);
    return () => clearInterval(timer);
  }, [busy, refresh]);

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    setError(null);
    setUploading(true);
    for (const file of Array.from(files)) {
      const body = new FormData();
      body.append("file", file);
      const res = await fetch("/api/documents", { method: "POST", body });
      if (!res.ok) setError(`${file.name}: ${(await res.json().catch(() => ({}))).error ?? "Upload failed"}`);
    }
    setUploading(false);
    if (input.current) input.current.value = "";
    refresh();
  }

  async function remove(id: string) {
    setConfirming(null);
    await fetch(`/api/documents/${id}`, { method: "DELETE" });
    refresh();
  }

  return (
    <div className="border-b border-neutral-200 px-4 py-3">
      <div className="mb-2 flex items-center justify-between">
        <p className="text-xs font-medium uppercase text-neutral-500">Documents</p>
        <button
          onClick={() => input.current?.click()}
          disabled={uploading}
          className="rounded-md border border-neutral-300 px-2 py-1 text-xs hover:bg-neutral-50 disabled:opacity-50"
        >
          {uploading ? "Uploading…" : "Upload"}
        </button>
        <input
          ref={input}
          type="file"
          multiple
          accept=".pdf,.docx,.md,.txt"
          className="hidden"
          onChange={(e) => upload(e.target.files)}
        />
      </div>
      {error && <p className="mb-2 text-xs text-red-600">{error}</p>}
      {docs.length === 0 && <p className="text-xs text-neutral-500">Upload a PDF, DOCX, Markdown or text file.</p>}
      <ul className="max-h-56 space-y-1 overflow-y-auto">
        {docs.map((doc) => (
          <li key={doc.id} className="group text-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate" title={doc.title}>
                {doc.title}
              </span>
              {confirming === doc.id ? (
                <span className="flex shrink-0 gap-1 text-xs">
                  <button onClick={() => remove(doc.id)} className="text-red-600 hover:underline">
                    Delete
                  </button>
                  <button onClick={() => setConfirming(null)} className="text-neutral-500 hover:underline">
                    Cancel
                  </button>
                </span>
              ) : (
                <button
                  onClick={() => setConfirming(doc.id)}
                  className="shrink-0 text-xs text-neutral-400 opacity-0 hover:text-neutral-700 group-hover:opacity-100"
                >
                  Remove
                </button>
              )}
            </div>
            <p className="text-xs text-neutral-500">
              {doc.status === "ready" && `${doc.chunkCount} chunks indexed`}
              {doc.status === "queued" && "Queued"}
              {doc.status === "processing" && `Indexing… ${doc.progress}%`}
              {doc.status === "failed" && <span className="text-red-600">Failed: {doc.error}</span>}
            </p>
            {doc.status === "processing" && (
              <div className="mt-1 h-1 w-full rounded bg-neutral-200">
                <div className="h-1 rounded bg-neutral-700 transition-all" style={{ width: `${doc.progress}%` }} />
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
