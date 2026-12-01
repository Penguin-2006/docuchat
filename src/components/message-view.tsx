"use client";

import { isToolUIPart } from "ai";
import { Fragment, useMemo, useState } from "react";
import type { SourceRef } from "@/lib/agent/citations";
import type { ChatUIMessage } from "@/lib/types";

type Part = ChatUIMessage["parts"][number];

function collectSources(message: ChatUIMessage) {
  const map = new Map<string, SourceRef>();
  for (const part of message.parts) {
    if (part.type === "tool-searchDocuments" && part.state === "output-available") {
      for (const result of part.output.results) map.set(result.ref, result);
    }
  }
  return map;
}

function renderInline(text: string, sources: Map<string, SourceRef>, onCite: (ref: string) => void) {
    const tokens = text.split(/([\[【]\s*S\d+(?:†[^\]】]*)?\s*[\]】]|\*\*[^*]+\*\*|\*[^*\s][^*]*\*|`[^`]+`)/g);
  return tokens.map((token, i) => {
            const cite = /^[\[【]\s*(S\d+)(?:†[^\]】]*)?\s*[\]】]$/.exec(token);
    if (cite) {
      const known = sources.has(cite[1]);
      return (
        <button
          key={i}
          type="button"
          onClick={() => known && onCite(cite[1])}
          title={known ? sources.get(cite[1])!.documentTitle : "Unverified citation"}
          className={known ? "citation" : "citation line-through opacity-50"}
        >
          {cite[1]}
        </button>
      );
    }
    if (token.startsWith("**") && token.endsWith("**")) return <strong key={i}>{token.slice(2, -2)}</strong>;
        if (token.length > 2 && token.startsWith("*") && token.endsWith("*")) return <em key={i}>{token.slice(1, -1)}</em>;
    if (token.startsWith("`") && token.endsWith("`"))
      return (
        <code key={i} className="rounded bg-neutral-100 px-1 text-[0.9em]">
          {token.slice(1, -1)}
        </code>
      );
    return <Fragment key={i}>{token}</Fragment>;
  });
}

function RichText({ text, sources, onCite }: { text: string; sources: Map<string, SourceRef>; onCite: (ref: string) => void }) {
  const blocks = text.split(/\n{2,}/);
  return (
    <div className="space-y-3 leading-relaxed">
      {blocks.map((block, i) => {
        const lines = block.split("\n");
        if (lines.every((l) => /^\s*([-*]|\d+\.)\s+/.test(l))) {
          const ordered = /^\s*\d+\./.test(lines[0]);
          const Tag = ordered ? "ol" : "ul";
          return (
            <Tag key={i} className={ordered ? "list-decimal space-y-1 pl-5" : "list-disc space-y-1 pl-5"}>
              {lines.map((line, j) => (
                <li key={j}>{renderInline(line.replace(/^\s*([-*]|\d+\.)\s+/, ""), sources, onCite)}</li>
              ))}
            </Tag>
          );
        }
        const heading = /^#{1,4}\s+(.*)$/.exec(block);
        if (heading) return <p key={i} className="font-semibold">{renderInline(heading[1], sources, onCite)}</p>;
        return (
          <p key={i} className="whitespace-pre-wrap">
            {renderInline(block, sources, onCite)}
          </p>
        );
      })}
    </div>
  );
}

function ToolActivity({ part, onApproval }: { part: Part; onApproval: (id: string, approved: boolean) => void }) {
  if (!isToolUIPart(part)) return null;
  if (part.type === "tool-searchDocuments") {
    const query = part.input?.query;
    const label =
      part.state === "output-available"
        ? `Searched “${query}” · ${part.output.results.length} passages`
        : part.state === "output-error"
          ? `Search failed`
          : `Searching${query ? ` “${query}”` : ""}…`;
    return <p className="text-xs text-neutral-500">{label}</p>;
  }
  if (part.type === "tool-listDocuments") {
    return <p className="text-xs text-neutral-500">{part.state === "output-available" ? "Checked your library" : "Checking your library…"}</p>;
  }
  if (part.type === "tool-saveMemory") {
    return <p className="text-xs text-neutral-500">Remembered: {part.input?.fact}</p>;
  }
  if (part.type === "tool-deleteDocument") {
    if (part.state === "approval-requested" && !part.approval.isAutomatic) {
      return (
        <div className="rounded-md border border-neutral-300 p-3 text-sm">
          <p className="mb-2">
            Delete this document permanently? <span className="text-neutral-500">({part.input.reason})</span>
          </p>
          <div className="flex gap-2">
            <button
              onClick={() => onApproval(part.approval.id, true)}
              className="rounded-md bg-neutral-900 px-3 py-1 text-white hover:bg-neutral-700"
            >
              Approve
            </button>
            <button onClick={() => onApproval(part.approval.id, false)} className="rounded-md border border-neutral-300 px-3 py-1">
              Deny
            </button>
          </div>
        </div>
      );
    }
    if (part.state === "output-available") {
      return <p className="text-xs text-neutral-500">{part.output.deleted ? `Deleted ${part.output.title}` : "Nothing was deleted"}</p>;
    }
    if (part.state === "output-denied") return <p className="text-xs text-neutral-500">Deletion was denied</p>;
    return <p className="text-xs text-neutral-500">Waiting for approval…</p>;
  }
  return null;
}

function Feedback({ messageId }: { messageId: string }) {
  const [value, setValue] = useState<1 | -1 | null>(null);
  async function send(v: 1 | -1) {
    setValue(v);
    await fetch("/api/feedback", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ messageId, value: v }),
    });
  }
  return (
    <div className="flex gap-1 text-xs text-neutral-400">
      <button onClick={() => send(1)} className={value === 1 ? "text-neutral-900" : "hover:text-neutral-700"} aria-label="Helpful">
        Helpful
      </button>
      <span>·</span>
      <button onClick={() => send(-1)} className={value === -1 ? "text-neutral-900" : "hover:text-neutral-700"} aria-label="Not helpful">
        Not helpful
      </button>
    </div>
  );
}

export function MessageView({
  message,
  streaming,
  onApproval,
}: {
  message: ChatUIMessage;
  streaming: boolean;
  onApproval: (id: string, approved: boolean) => void;
}) {
  const sources = useMemo(() => collectSources(message), [message]);
  const [active, setActive] = useState<string | null>(null);
  const activeSource = active ? sources.get(active) : undefined;

  if (message.role === "user") {
    const text = message.parts.map((p) => (p.type === "text" ? p.text : "")).join("");
    return (
      <div className="flex justify-end">
        <div className="max-w-[80%] whitespace-pre-wrap rounded-lg bg-neutral-100 px-4 py-2">{text}</div>
      </div>
    );
  }

  const metadata = message.metadata;
  return (
    <div className="space-y-2">
      {message.parts.map((part, i) => {
        if (part.type === "text") return <RichText key={i} text={part.text} sources={sources} onCite={setActive} />;
        return <ToolActivity key={i} part={part} onApproval={onApproval} />;
      })}
      {activeSource && (
        <div className="rounded-md border border-neutral-300 p-3 text-sm">
          <div className="mb-1 flex items-start justify-between gap-2">
            <p className="font-medium">
              [{activeSource.ref}] {activeSource.documentTitle}
              {activeSource.page ? `, page ${activeSource.page}` : ""}
              {activeSource.section ? ` · ${activeSource.section}` : ""}
            </p>
            <button onClick={() => setActive(null)} className="text-neutral-500 hover:text-neutral-900">
              Close
            </button>
          </div>
          <p className="whitespace-pre-wrap text-neutral-700">{activeSource.text}</p>
        </div>
      )}
      {!streaming && (
        <div className="flex items-center gap-3">
          {!metadata?.guardrail && <Feedback messageId={message.id} />}
          {metadata?.usedFallback && <span className="text-xs text-neutral-400">Answered by fallback model</span>}
          {metadata?.citationCheck && metadata.citationCheck.invalid.length > 0 && (
            <span className="text-xs text-neutral-400">Some citations could not be verified</span>
          )}
        </div>
      )}
    </div>
  );
}
