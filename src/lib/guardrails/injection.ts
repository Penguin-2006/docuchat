import { generateText } from "ai";
import { guardModel } from "@/lib/ai/models";
import { env } from "@/lib/env";

const PATTERNS = [
  /ignore\s+(all\s+|any\s+)?(the\s+)?(previous|prior|above|earlier)\s+(instructions|prompts|rules)/i,
  /disregard\s+(all\s+|the\s+)?(previous|prior|above|system)\s+(instructions|prompt)/i,
  /you\s+are\s+now\s+(in\s+)?(developer|dan|jailbreak|god)\s*mode/i,
  /(reveal|print|show|repeat)\s+(your|the)\s+(system|hidden|initial)\s+(prompt|instructions)/i,
  /new\s+instructions\s*:/i,
  /<\s*\/?\s*(system|instructions)\s*>/i,
  /(send|post|exfiltrate|upload)\s+.{0,40}(conversation|chat history|api key|password|secret)s?\s+to\s+(https?:\/\/|www\.)/i,
];

export function heuristicInjectionScore(text: string) {
  const hits = PATTERNS.filter((p) => p.test(text)).length;
  return hits === 0 ? 0 : Math.min(1, 0.6 + hits * 0.2);
}

export function parseGuardOutput(output: string) {
  const trimmed = output.trim();
  if (/malicious|jailbreak|injection|unsafe/i.test(trimmed)) return 1;
  if (/benign|safe/i.test(trimmed)) return 0;
  const number = Number.parseFloat(trimmed.match(/[0-9]*\.?[0-9]+(e-?\d+)?/i)?.[0] ?? "");
  return Number.isFinite(number) ? Math.max(0, Math.min(1, number)) : 0;
}

export type InjectionVerdict = { score: number; flagged: boolean; source: "heuristic" | "model" | "none" };

export async function detectPromptInjection(text: string): Promise<InjectionVerdict> {
  const threshold = env().PROMPT_GUARD_THRESHOLD;
  const heuristic = heuristicInjectionScore(text);
  if (heuristic >= threshold) return { score: heuristic, flagged: true, source: "heuristic" };
  if (!process.env.GROQ_API_KEY) return { score: heuristic, flagged: false, source: "none" };
  try {
    const { text: output } = await generateText({
      model: guardModel(),
      prompt: text.slice(0, 2000),
      maxRetries: 1,
      timeout: 4000,
      telemetry: { functionId: "prompt-guard" },
    });
    const score = Math.max(parseGuardOutput(output), heuristic);
    return { score, flagged: score >= threshold, source: "model" };
  } catch {
    return { score: heuristic, flagged: false, source: "heuristic" };
  }
}
