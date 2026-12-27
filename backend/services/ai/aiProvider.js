// Single integration point for a real LLM call. Every AI feature service in this
// module calls `aiProvider.complete()` first, and falls back to a rule-based/heuristic
// implementation if no key is configured — so the whole AI module works locally with
// zero setup, and automatically gets smarter the moment a real key is added. No other
// file needs to change when you add a key.
//
// TODO(you): set ONE of these in backend/.env to go from rule-based -> real LLM:
//   ANTHROPIC_API_KEY=sk-ant-...      (recommended — this app is built by/for Claude)
//   OPENAI_API_KEY=sk-...
//   GEMINI_API_KEY=...
//
// If more than one is set, Anthropic is preferred, then OpenAI, then Gemini.

const PROVIDER = process.env.ANTHROPIC_API_KEY ? "anthropic"
  : process.env.OPENAI_API_KEY ? "openai"
  : process.env.GEMINI_API_KEY ? "gemini"
  : null;

export function isAIConfigured() {
  return PROVIDER !== null;
}

export function activeProvider() {
  return PROVIDER || "none (rule-based fallback active)";
}

/**
 * complete({ system, prompt, maxTokens }) -> string | null
 * Returns null if no provider is configured — callers MUST handle that by falling
 * back to their own rule-based logic (see e.g. services/ai/summaryService.js).
 */
export async function complete({ system = "", prompt, maxTokens = 500 }) {
  if (!PROVIDER) return null;

  try {
    if (PROVIDER === "anthropic") {
      const r = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "x-api-key": process.env.ANTHROPIC_API_KEY,
          "content-type": "application/json",
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model: "claude-sonnet-4-6",
          max_tokens: maxTokens,
          system: system || undefined,
          messages: [{ role: "user", content: prompt }],
        }),
      });
      const data = await r.json();
      return data.content?.[0]?.text ?? null;
    }

    if (PROVIDER === "openai") {
      const r = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, "content-type": "application/json" },
        body: JSON.stringify({
          model: "gpt-4o-mini",
          max_tokens: maxTokens,
          messages: [
            ...(system ? [{ role: "system", content: system }] : []),
            { role: "user", content: prompt },
          ],
        }),
      });
      const data = await r.json();
      return data.choices?.[0]?.message?.content ?? null;
    }

    if (PROVIDER === "gemini") {
      const r = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${process.env.GEMINI_API_KEY}`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text: (system ? system + "\n\n" : "") + prompt }] }],
          }),
        }
      );
      const data = await r.json();
      return data.candidates?.[0]?.content?.parts?.[0]?.text ?? null;
    }
  } catch (e) {
    console.error(`[aiProvider] ${PROVIDER} call failed, falling back to rule-based:`, e.message);
    return null;
  }

  return null;
}
