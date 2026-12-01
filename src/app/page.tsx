import Link from "next/link";
import { redirect } from "next/navigation";
import { getUser } from "@/lib/auth";

export default async function Home() {
  const user = await getUser();
  if (user) redirect("/chat");
  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col justify-center gap-6 px-6">
      <h1 className="text-4xl font-semibold tracking-tight">DocuChat</h1>
      <p className="text-lg text-neutral-600">
        Upload PDFs, Word files or notes and ask questions about them. Every answer streams in with citations you can
        click to see the exact passage it came from.
      </p>
      <ul className="list-disc space-y-1 pl-5 text-neutral-600">
        <li>Hybrid search: Postgres full-text + pgvector, fused with reciprocal rank fusion</li>
        <li>Agentic retrieval: the model rewrites queries and searches again when needed</li>
        <li>Guardrails for prompt injection and personal data, plus human approval for deletes</li>
        <li>Traced with Langfuse and measured with an automated eval suite</li>
      </ul>
      <div>
        <Link href="/sign-in" className="inline-block rounded-md bg-neutral-900 px-4 py-2 text-white hover:bg-neutral-700">
          Get started
        </Link>
      </div>
    </main>
  );
}
