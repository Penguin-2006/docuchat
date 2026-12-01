import type { InferUITools, UIMessage } from "ai";
import type { AgentTools } from "@/lib/agent/tools";
import type { CitationCheck } from "@/lib/agent/citations";

export type ChatMetadata = {
  traceId?: string;
  model?: string;
  usedFallback?: boolean;
  latencyMs?: number;
  guardrail?: "prompt_injection" | "too_long" | "rate_limited";
  citationCheck?: CitationCheck;
};

export type ChatUIMessage = UIMessage<ChatMetadata, never, InferUITools<AgentTools>>;
