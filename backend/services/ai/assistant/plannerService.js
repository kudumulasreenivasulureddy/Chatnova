import { complete } from "../aiProvider.js";

// Spec section 12: "Do not claim real-time prices or availability unless connected to
// a real external service." This never was and isn't connected to one — every itinerary/
// budget number here is an AI estimate or rule-based placeholder, clearly labeled as such.

export async function planTrip({ destination, days, budget, interests }) {
  const aiText = await complete({
    system: 'Generate a trip plan as JSON only: {"itinerary": [{"day": 1, "activities": ["..."]}], "budgetEstimate": "rough range, e.g. \'₹15,000–₹25,000 (estimate, not live pricing)\'", "packingChecklist": ["..."], "notes": "..."}. JSON only, no explanation.',
    prompt: `Plan a ${days}-day trip to ${destination || "a destination of your choice"}. Budget: ${budget || "flexible"}. Interests: ${interests || "general sightseeing"}.`,
    maxTokens: 700,
  });

  if (aiText) {
    try { return { ...JSON.parse(aiText), aiGenerated: true }; }
    catch { /* fall through to rule-based */ }
  }

  // Rule-based fallback — still genuinely useful (a real generic template), just not
  // personalized without an AI key.
  const itinerary = Array.from({ length: Number(days) || 3 }, (_, i) => ({
    day: i + 1,
    activities: i === 0
      ? ["Arrive, check in, explore the neighborhood, casual dinner"]
      : i === (Number(days) || 3) - 1
      ? ["Final sightseeing, souvenir shopping, departure"]
      : ["Morning: major attraction", "Afternoon: local food/market", "Evening: relax or optional activity"],
  }));

  return {
    itinerary,
    budgetEstimate: "Add an AI API key for a personalized estimate — rough default: ₹3,000–₹6,000/day for a mid-range trip (not live pricing).",
    packingChecklist: ["Weather-appropriate clothing", "Chargers & adapters", "ID/travel documents", "Basic medicine kit", "Reusable water bottle"],
    notes: "This is a generic template (no AI key configured) — add ANTHROPIC_API_KEY/OPENAI_API_KEY/GEMINI_API_KEY for a real personalized plan.",
    aiGenerated: false,
  };
}

export async function planEvent({ title, description, guestCount, budget }) {
  const aiText = await complete({
    system: 'Generate an event plan as JSON only: {"schedule": [{"time": "...", "item": "..."}], "taskList": ["..."], "budgetBreakdown": [{"category": "...", "estimate": "..."}], "notes": "..."}. JSON only.',
    prompt: `Plan an event: "${title}". ${description || ""}. Approx ${guestCount || "unspecified"} guests. Budget: ${budget || "flexible"}.`,
    maxTokens: 600,
  });

  if (aiText) {
    try { return { ...JSON.parse(aiText), aiGenerated: true }; }
    catch { /* fall through */ }
  }

  return {
    schedule: [{ time: "T-2 weeks", item: "Send invites" }, { time: "T-1 week", item: "Confirm headcount & venue" }, { time: "Day of", item: "Setup, host, cleanup" }],
    taskList: ["Book venue", "Send invitations", "Arrange catering", "Confirm guest list", "Prepare decorations"],
    budgetBreakdown: [{ category: "Venue", estimate: "varies" }, { category: "Food", estimate: "varies" }, { category: "Decor", estimate: "varies" }],
    notes: "Generic template (no AI key configured).",
    aiGenerated: false,
  };
}
