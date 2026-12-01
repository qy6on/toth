import { clampSummary } from "./enrich.js";
import type { FileRow } from "./types.js";
import { readFileText } from "./git.js";

export interface LlmProvider {
  summarize(input: {
    path: string;
    kind: string;
    role: string;
    exports: string;
    preview: string;
  }): Promise<{ summary: string; role?: string }>;
}

/** OpenAI-compatible chat completions (OPENAI_API_KEY + optional OPENAI_BASE_URL / OPENAI_MODEL). */
export function createOpenAiProvider(): LlmProvider | null {
  const key = process.env.OPENAI_API_KEY;
  if (!key) return null;
  const base = (process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
  const model = process.env.OPENAI_MODEL || "gpt-4o-mini";

  return {
    async summarize(input) {
      const body = {
        model,
        temperature: 0,
        messages: [
          {
            role: "system",
            content:
              "You write one-line repo atlas summaries for coding agents. Reply with JSON only: {\"summary\":\"...\",\"role\":\"optional-slug\"}. summary <= 120 chars. No markdown.",
          },
          {
            role: "user",
            content: `path: ${input.path}\nkind: ${input.kind}\nrole: ${input.role}\nexports: ${input.exports}\n---\n${input.preview}`,
          },
        ],
        response_format: { type: "json_object" },
      };
      const res = await fetch(`${base}/chat/completions`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${key}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        throw new Error(`LLM HTTP ${res.status}: ${await res.text()}`);
      }
      const json = (await res.json()) as {
        choices?: { message?: { content?: string } }[];
      };
      const raw = json.choices?.[0]?.message?.content ?? "{}";
      const parsed = JSON.parse(raw) as { summary?: string; role?: string };
      return {
        summary: clampSummary(parsed.summary || input.role),
        role: parsed.role,
      };
    },
  };
}

export async function enrichWithLlm(
  root: string,
  rows: FileRow[],
  provider: LlmProvider,
): Promise<FileRow[]> {
  const out: FileRow[] = [];
  for (const row of rows) {
    const preview = readFileText(root, row.path, 4_000).split(/\r?\n/).slice(0, 80).join("\n");
    try {
      const r = await provider.summarize({
        path: row.path,
        kind: row.kind,
        role: row.role,
        exports: row.exports,
        preview,
      });
      out.push({
        ...row,
        summary: r.summary,
        role: r.role ? r.role.slice(0, 40) : row.role,
      });
    } catch {
      out.push(row);
    }
  }
  return out;
}
