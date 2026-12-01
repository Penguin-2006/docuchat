import { z } from "zod";

const optional = z.string().optional().transform((v) => (v && v.length > 0 ? v : undefined));

const schema = z.object({
  DATABASE_URL: z.string().min(1),
  BETTER_AUTH_SECRET: optional,
  BETTER_AUTH_URL: optional,
  GITHUB_CLIENT_ID: optional,
  GITHUB_CLIENT_SECRET: optional,
  GROQ_API_KEY: optional,
  GOOGLE_GENERATIVE_AI_API_KEY: optional,
  COHERE_API_KEY: optional,
  CHAT_MODEL: z.string().default("openai/gpt-oss-120b"),
  FALLBACK_MODEL: z.string().default("openai/gpt-oss-20b"),
  FAST_MODEL: z.string().default("openai/gpt-oss-20b"),
  GUARD_MODEL: z.string().default("meta-llama/llama-prompt-guard-2-86m"),
  EMBEDDING_MODEL: z.string().default("gemini-embedding-001"),
  EMBEDDING_DIMENSIONS: z.coerce.number().int().default(768),
  INGEST_MODE: z.enum(["inngest", "inline"]).default("inngest"),
  LANGFUSE_PUBLIC_KEY: optional,
  LANGFUSE_SECRET_KEY: optional,
  TOOL_APPROVAL_SECRET: optional,
  DAILY_MESSAGE_LIMIT: z.coerce.number().int().default(60),
  MAX_DOCUMENTS_PER_USER: z.coerce.number().int().default(20),
  MAX_UPLOAD_MB: z.coerce.number().default(4),
  PROMPT_GUARD_THRESHOLD: z.coerce.number().default(0.8),
  USD_TO_INR: z.coerce.number().default(88),
});

export type Env = z.infer<typeof schema>;

let cached: Env | undefined;

export function env(): Env {
  if (!cached) cached = schema.parse(process.env);
  return cached;
}
