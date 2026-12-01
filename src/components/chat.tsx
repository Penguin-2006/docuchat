"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, lastAssistantMessageIsCompleteWithApprovalResponses } from "ai";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { ChatUIMessage } from "@/lib/types";
import { MessageView } from "./message-view";

const SUGGESTIONS = [
  "Summarise my latest document in five bullet points",
  "What are the key dates and deadlines mentioned?",
  "Which documents do I have, and what is each about?",
];

export function Chat({ chatId, initialMessages }: { chatId: string; initialMessages: ChatUIMessage[] }) {
  const router = useRouter();
  const [input, setInput] = useState("");
  const bottom = useRef<HTMLDivElement>(null);

  const { messages, sendMessage, status, error, stop, regenerate, addToolApprovalResponse, clearError } =
    useChat<ChatUIMessage>({
      id: chatId,
      messages: initialMessages,
      transport: new DefaultChatTransport({
        api: "/api/chat",
        prepareSendMessagesRequest: ({ messages: all, id }) => ({
          body: { id, message: all[all.length - 1] },
        }),
      }),
      sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithApprovalResponses,
      onFinish: () => {
        router.refresh();
        window.dispatchEvent(new Event("documents-changed"));
      },
    });

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const busy = status === "submitted" || status === "streaming";

  function submit(text: string) {
    const trimmed = text.trim();
    if (!trimmed || busy) return;
    clearError();
    sendMessage({ text: trimmed });
    setInput("");
  }

  return (
    <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-3xl space-y-6 px-6 py-8">
          {messages.length === 0 && (
            <div className="space-y-4 pt-16 text-center">
              <h2 className="text-xl font-semibold">Ask anything about your documents</h2>
              <p className="text-sm text-neutral-500">Upload files on the left, then try one of these.</p>
              <div className="flex flex-wrap justify-center gap-2">
                {SUGGESTIONS.map((s) => (
                  <button
                    key={s}
                    onClick={() => submit(s)}
                    className="rounded-full border border-neutral-300 px-3 py-1.5 text-sm text-neutral-700 hover:bg-neutral-50"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}
          {messages.map((message, index) => (
            <MessageView
              key={message.id}
              message={message}
              streaming={busy && index === messages.length - 1}
              onApproval={(id, approved) => addToolApprovalResponse({ id, approved })}
            />
          ))}
          {status === "submitted" && <p className="text-sm text-neutral-500">Thinking…</p>}
          {error && (
            <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {friendlyError(error.message)}{" "}
              <button onClick={() => regenerate()} className="underline">
                Retry
              </button>
            </div>
          )}
          <div ref={bottom} />
        </div>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit(input);
        }}
        className="border-t border-neutral-200 px-6 py-4"
      >
        <div className="mx-auto flex max-w-3xl gap-2">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                submit(input);
              }
            }}
            rows={1}
            maxLength={4000}
            placeholder="Ask a question about your documents…"
            className="min-h-[42px] flex-1 resize-none rounded-md border border-neutral-300 px-3 py-2 focus:border-neutral-500 focus:outline-none"
          />
          {busy ? (
            <button type="button" onClick={() => stop()} className="rounded-md border border-neutral-300 px-4 hover:bg-neutral-50">
              Stop
            </button>
          ) : (
            <button
              type="submit"
              disabled={!input.trim()}
              className="rounded-md bg-neutral-900 px-4 text-white hover:bg-neutral-700 disabled:opacity-40"
            >
              Send
            </button>
          )}
        </div>
      </form>
    </div>
  );
}

function friendlyError(message: string) {
  try {
    const parsed = JSON.parse(message) as { error?: string };
    if (parsed.error) return parsed.error;
  } catch {}
  return message || "Something went wrong.";
}
