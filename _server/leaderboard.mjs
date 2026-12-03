import { getChallenge, maxAttempts, replaySession, today } from "./pigments.js";

export const leaderboardPath = "/api/daily-leaderboard";
const writeScore = `INSERT INTO daily_scores (day, participant, label, score, completed_at)
  VALUES (?, ?, ?, ?, ?) ON CONFLICT (day, participant) DO UPDATE SET
    score = excluded.score, completed_at = excluded.completed_at
  WHERE excluded.score > daily_scores.score`;
const readStandings = `SELECT label, score FROM daily_scores WHERE day = ?
  ORDER BY score DESC, completed_at ASC, participant ASC LIMIT 100`;
const json = (body, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

async function readSubmission(request) {
  if (!request.headers.get("content-type")?.includes("application/json") || !request.body) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 2048) {
      await reader.cancel();
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
  try { return JSON.parse(text + decoder.decode()); }
  catch { return null; }
}

export async function dailyLeaderboard(request, db, now = new Date()) {
  if (!db) return json({ error: "The shared leaderboard is not connected yet." }, 503);
  const day = today(now);
  if (request.method !== "GET" && request.method !== "POST") {
    return json({ error: "Use GET or POST." }, 405);
  }
  try {
    if (request.method === "POST") {
      if (request.headers.get("Origin") !== new URL(request.url).origin) {
        return json({ error: "Submit from the Daily leaderboard page." }, 403);
      }
      const body = await readSubmission(request);
      if (typeof body?.participant !== "string" ||
          !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(body.participant)) {
        return json({ error: "The submission is invalid." }, 400);
      }
      if (body.day !== day) return json({ error: "The Daily color has changed. Play the new round first." }, 409);
      const { attempts } = replaySession({ attempts: body.attempts }, getChallenge("color", day).hex);
      if (!Array.isArray(body.attempts) || attempts.length === 0 ||
          attempts.length !== body.attempts.length || new Set(attempts.map(({ hex }) => hex)).size !== attempts.length) {
        return json({ error: `Submit one to ${maxAttempts} different scored Daily mixes.` }, 400);
      }
      const bytes = new TextEncoder().encode(`${day}:${body.participant}`);
      const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
      const tag = Array.from(digest.slice(0, 4), byte => byte.toString(16).padStart(2, "0")).join("").toUpperCase();
      const score = attempts.reduce((sum, attempt) => sum + Math.round(attempt.score * 10), 0);
      await db.prepare(writeScore).bind(day, body.participant, `Mixer ${tag}`, score, now.getTime()).run();
    }
    const { results } = await db.prepare(readStandings).bind(day).all();
    return json({ day, entries: results.map(({ label, score }, index) => ({ rank: index + 1, label, score: score / 10 })) });
  } catch {
    return json({ error: "The shared leaderboard is temporarily unavailable." }, 503);
  }
}
