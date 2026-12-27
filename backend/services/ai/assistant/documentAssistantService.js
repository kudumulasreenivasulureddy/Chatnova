import fs from "fs/promises";
import path from "path";
import { complete } from "../aiProvider.js";

const ALLOWED_EXTS = [".txt", ".md", ".csv"];
// TODO(you): PDF/Word text extraction needs a parsing library not installed by default
// (e.g. `npm install pdf-parse` for PDFs, `mammoth` for .docx). Once installed, add
// extraction branches below for those extensions — everything else in this service
// (the AI operations themselves) stays the same regardless of how the text was extracted.
const MAX_CHARS = 20000; // keep prompts bounded — also a basic cost-control measure

async function extractText(filePath, ext) {
  if (!ALLOWED_EXTS.includes(ext)) {
    throw new Error(`Unsupported document type "${ext}" for AI analysis. Supported: ${ALLOWED_EXTS.join(", ")}. PDF/Word support requires an additional library — see the TODO in this file.`);
  }
  const raw = await fs.readFile(filePath, "utf-8");
  return raw.slice(0, MAX_CHARS);
}

const OPERATIONS = {
  summarize: "Summarize this document in 3-6 sentences.",
  explain: "Explain this document in plain, simple language, as if to someone unfamiliar with the topic.",
  extract: "Extract the most important points from this document as a bulleted list.",
  questions: "Generate 5 thoughtful questions someone might ask after reading this document.",
};

export async function analyzeDocument(fileUrl, operation) {
  if (!OPERATIONS[operation]) throw new Error(`Unknown operation: ${operation}. Supported: ${Object.keys(OPERATIONS).join(", ")}`);

  const filename = path.basename(fileUrl);
  const ext = path.extname(filename).toLowerCase();
  const filePath = path.join(process.cwd(), "uploads", filename);

  const text = await extractText(filePath, ext);
  const aiText = await complete({ system: OPERATIONS[operation], prompt: text, maxTokens: 500 });

  return {
    operation,
    result: aiText || `(Rule-based fallback — no AI key configured) First 300 characters: ${text.slice(0, 300)}...`,
  };
}

export async function draftFromDocument(fileUrl, mode) {
  const filename = path.basename(fileUrl);
  const ext = path.extname(filename).toLowerCase();
  const filePath = path.join(process.cwd(), "uploads", filename);
  const text = await extractText(filePath, ext);

  if (mode === "notes") {
    const aiText = await complete({ system: "Summarize this document into note content (bulleted, concise).", prompt: text, maxTokens: 400 });
    return { title: filename, content: aiText || text.slice(0, 500) };
  }
  if (mode === "tasks") {
    const aiText = await complete({
      system: 'Extract action items from this document as JSON only: {"tasks": [{"title": "...", "due": "date phrase or null"}]}. JSON only, max 5 tasks.',
      prompt: text, maxTokens: 300,
    });
    try { return JSON.parse(aiText).tasks || []; } catch { return []; }
  }
  throw new Error(`Unknown draft mode: ${mode}`);
}
