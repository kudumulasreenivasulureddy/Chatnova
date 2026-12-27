import { db, uuid } from "../../db.js";
import { complete } from "./aiProvider.js";

// NOTE: this app does not record/transcribe live call audio (that needs a media
// server + STT pipeline — real infrastructure, not just an API key). What IS real
// here: call metadata (participants, duration, which chat it was) plus, if the
// frontend passes one, an optional user-provided note/transcript typed during or
// after the call. The summary is generated from whatever is available.
//
// TODO(you): for real audio transcription, add server-side recording (e.g. via a
// media server like mediasoup) + a Speech-to-Text API (Whisper, Google STT), then
// pass the resulting transcript into generateCallSummary() as `transcript` — no
// other changes needed here.

function ruleBasedSummary(call, transcript) {
  const mins = Math.round((call.durationSec || 0) / 60);
  const base = `${call.callType === "video" ? "Video" : "Voice"} call, ${mins} minute(s), ${call.participants.length} participant(s).`;
  if (!transcript) {
    return {
      summary: `${base} No transcript/notes provided — add notes after your next call for a fuller AI summary, or connect an AI key for auto-summaries once call transcription is wired up.`,
      keyPoints: [],
      actionItems: [],
      followUps: [],
    };
  }
  // Extremely simple heuristic extraction from user-provided notes.
  const sentences = transcript.split(/(?<=[.!?])\s+/).filter(Boolean);
  return {
    summary: `${base} ${sentences.slice(0, 2).join(" ")}`,
    keyPoints: sentences.slice(0, 4),
    actionItems: sentences.filter((s) => /\b(will|todo|need to|action|follow up)\b/i.test(s)),
    followUps: sentences.filter((s) => /\bfollow up|next time|later\b/i.test(s)),
  };
}

export async function generateCallSummary(callId, userId, { transcript } = {}) {
  await db.read();
  const call = db.data.calls.find((c) => c.id === callId);
  if (!call || !call.participants.includes(userId)) throw new Error("Call not found");

  let result;
  if (transcript) {
    const aiText = await complete({
      system: 'Summarize this call transcript as JSON only: {"summary": "2-3 sentences", "keyPoints": ["..."], "actionItems": ["..."], "followUps": ["..."]}. JSON only, no explanation.',
      prompt: transcript,
      maxTokens: 400,
    });
    try { result = JSON.parse(aiText); } catch { result = null; }
  }
  if (!result) result = ruleBasedSummary(call, transcript);

  const record = {
    id: uuid(), callId, chatId: call.chatId,
    ...result, hadTranscript: !!transcript,
    createdAt: Date.now(),
  };
  db.data.callSummaries.push(record);
  await db.write();
  return record;
}

export async function getCallSummary(callId) {
  await db.read();
  return db.data.callSummaries.find((s) => s.callId === callId) || null;
}
