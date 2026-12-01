import Link from "next/link";
import { and, count, eq, sql } from "drizzle-orm";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { chunks, documents, feedback, guardrailEvents, usageEvents } from "@/lib/db/schema";
import { env } from "@/lib/env";

export const dynamic = "force-dynamic";

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-md border border-neutral-200 p-4">
      <p className="text-xs uppercase text-neutral-500">{label}</p>
      <p className="mt-1 text-2xl font-semibold">{value}</p>
      {hint && <p className="mt-1 text-xs text-neutral-500">{hint}</p>}
    </div>
  );
}

export default async function StatsPage() {
  const user = await requireUser();
  const chatScope = and(eq(usageEvents.userId, user.id), eq(usageEvents.kind, "chat"));

  const [[usage], guardrails, [fb], [library]] = await Promise.all([
    db
      .select({
        turns: count(),
        p50: sql<number>`coalesce(percentile_cont(0.5) within group (order by ${usageEvents.latencyMs}), 0)`,
        p95: sql<number>`coalesce(percentile_cont(0.95) within group (order by ${usageEvents.latencyMs}), 0)`,
        ttft: sql<number>`coalesce(percentile_cont(0.5) within group (order by ${usageEvents.firstTokenMs}), 0)`,
        avgCost: sql<number>`coalesce(avg(${usageEvents.costUsd}), 0)`,
        avgInput: sql<number>`coalesce(avg(${usageEvents.inputTokens}), 0)`,
        avgOutput: sql<number>`coalesce(avg(${usageEvents.outputTokens}), 0)`,
        avgSteps: sql<number>`coalesce(avg(${usageEvents.steps}), 0)`,
        fallbacks: sql<number>`count(*) filter (where ${usageEvents.usedFallback})`,
      })
      .from(usageEvents)
      .where(chatScope),
    db
      .select({ kind: guardrailEvents.kind, total: count() })
      .from(guardrailEvents)
      .where(eq(guardrailEvents.userId, user.id))
      .groupBy(guardrailEvents.kind),
    db
      .select({
        up: sql<number>`count(*) filter (where ${feedback.value} = 1)`,
        down: sql<number>`count(*) filter (where ${feedback.value} = -1)`,
      })
      .from(feedback)
      .where(eq(feedback.userId, user.id)),
    db
      .select({ docs: sql<number>`count(distinct ${documents.id})`, chunks: count(chunks.id) })
      .from(documents)
      .leftJoin(chunks, eq(chunks.documentId, documents.id))
      .where(eq(documents.userId, user.id)),
  ]);

  const turns = Number(usage.turns);
  const up = Number(fb.up);
  const down = Number(fb.down);
  const avgCost = Number(usage.avgCost);
  const inr = avgCost * env().USD_TO_INR;

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-4xl space-y-8 px-6 py-8">
        <div className="flex items-center justify-between">
          <h1 className="text-2xl font-semibold">Usage and quality</h1>
          <Link href="/chat" className="text-sm text-neutral-600 hover:underline">
            Back to chat
          </Link>
        </div>
        <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label="Questions answered" value={String(turns)} />
          <Stat label="Latency p50" value={`${(Number(usage.p50) / 1000).toFixed(1)} s`} />
          <Stat label="Latency p95" value={`${(Number(usage.p95) / 1000).toFixed(1)} s`} />
          <Stat label="Time to first token" value={`${(Number(usage.ttft) / 1000).toFixed(1)} s`} hint="median" />
          <Stat
            label="Cost per query"
            value={`₹${inr.toFixed(3)}`}
            hint={`$${avgCost.toFixed(5)} at Groq paid-tier prices (free tier used)`}
          />
          <Stat
            label="Tokens per query"
            value={`${Math.round(Number(usage.avgInput))} / ${Math.round(Number(usage.avgOutput))}`}
            hint="input / output"
          />
          <Stat label="Agent steps" value={Number(usage.avgSteps).toFixed(1)} hint="average per answer" />
          <Stat label="Fallback model used" value={String(usage.fallbacks)} hint="times" />
          <Stat
            label="User feedback"
            value={up + down ? `${Math.round((up / (up + down)) * 100)}% helpful` : "—"}
            hint={`${up} helpful · ${down} not helpful`}
          />
          <Stat label="Documents" value={String(library.docs)} hint={`${library.chunks} chunks indexed`} />
        </section>
        <section>
          <h2 className="mb-3 font-semibold">Guardrail events</h2>
          {guardrails.length === 0 ? (
            <p className="text-sm text-neutral-500">No guardrail has fired yet.</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-neutral-200 text-left">
                  <th className="py-2 font-medium">Guardrail</th>
                  <th className="py-2 font-medium">Count</th>
                </tr>
              </thead>
              <tbody>
                {guardrails.map((g) => (
                  <tr key={g.kind} className="border-b border-neutral-100">
                    <td className="py-2">{g.kind.replaceAll("_", " ")}</td>
                    <td className="py-2">{g.total}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </div>
    </div>
  );
}
