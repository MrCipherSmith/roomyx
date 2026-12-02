import type { MessageEnvelope, RosterEntry } from "./types";

export interface ParticipantStats {
  id: string;
  name?: string;
  messages: number;
  passes: number;
  wordsTotal: number;
  wordsMean: number;
  changedBecause: number;
  /** Bracket labels such as `[sourced: …]`, keyed by the lower-cased label word. */
  labels: Record<string, number>;
  /** `Vote:` lines by value; anything that is not back/against/reserve counts as `other`. */
  votes: { back: number; against: number; reserve: number; other: number };
  mentions: number;
}

export interface MessageExtreme {
  seq: number;
  from: string;
  words: number;
}

export interface RoomStats {
  messages: number;
  participants: ParticipantStats[];
  longest: MessageExtreme | null;
  shortest: MessageExtreme | null;
  unknownNeeds: { seq: number; from: string; text: string }[];
  changedBecause: { seq: number; from: string; text: string }[];
}

const PASS = /^\s*pass\s*(\([^)]*\))?\s*[.!]?\s*$/i;
const CHANGED_BECAUSE = /changed because[^\n]*/gi;
const LABEL = /\[([a-z][a-z ]{0,30}?)(?::[^\]]*)?\](?!\()/gi;
const UNKNOWN_NEEDS = /\[unknown:\s*needs\s+([^\]]+)\]/gi;
// `Vote: back`, plus the markdown forms participants write: `**Vote:** back`,
// `*Vote:* back`, `*Vote.* Back`. A bare "vote." in prose is not a vote line.
const VOTE = /(?:\bVote[*_]*\s*:|[*_]{1,2}Vote\.[*_]{1,2})\s*([^\n]*)/gi;
const MENTION = /@\p{L}[\p{L}\p{N}_-]*/gu;
const SENTENCE_CAP = 300;

function countWords(body: string): number {
  return body.split(/\s+/).filter(Boolean).length;
}

function voteValue(rest: string): keyof ParticipantStats["votes"] {
  const word = rest.replace(/^[\s*_]+/, "").toLowerCase().match(/^[a-z]+/)?.[0];
  return word === "back" || word === "against" || word === "reserve" ? word : "other";
}

function empty(id: string, name?: string): ParticipantStats {
  return {
    id,
    ...(name === undefined ? {} : { name }),
    messages: 0,
    passes: 0,
    wordsTotal: 0,
    wordsMean: 0,
    changedBecause: 0,
    labels: {},
    votes: { back: 0, against: 0, reserve: 0, other: 0 },
    mentions: 0,
  };
}

/**
 * Deterministic counts over a room's messages. Pure: no file, no clock, no
 * model. The log carries no timestamps and no round concept, so there is no
 * span and no per-round breakdown to report; inventing either would be a guess.
 */
export function computeRoomStats(messages: MessageEnvelope[], roster: RosterEntry[] = []): RoomStats {
  const byId = new Map<string, ParticipantStats>();
  for (const entry of roster) byId.set(entry.id, empty(entry.id, entry.name));

  const unknownNeeds: RoomStats["unknownNeeds"] = [];
  const changedBecause: RoomStats["changedBecause"] = [];
  let longest: MessageExtreme | null = null;
  let shortest: MessageExtreme | null = null;
  let counted = 0;

  for (const message of messages) {
    if (typeof message.from !== "string") continue;
    counted += 1;
    const body = typeof message.body === "string" ? message.body : "";
    const stats = byId.get(message.from) ?? empty(message.from);
    byId.set(message.from, stats);

    const words = countWords(body);
    stats.messages += 1;
    stats.wordsTotal += words;
    if (PASS.test(body)) stats.passes += 1;
    stats.mentions += body.match(MENTION)?.length ?? 0;

    for (const match of body.matchAll(CHANGED_BECAUSE)) {
      stats.changedBecause += 1;
      changedBecause.push({ seq: message.seq, from: message.from, text: match[0].trim().slice(0, SENTENCE_CAP) });
    }
    for (const match of body.matchAll(LABEL)) {
      const label = match[1]!.trim().toLowerCase();
      stats.labels[label] = (stats.labels[label] ?? 0) + 1;
    }
    for (const match of body.matchAll(UNKNOWN_NEEDS)) {
      unknownNeeds.push({ seq: message.seq, from: message.from, text: match[1]!.trim() });
    }
    for (const match of body.matchAll(VOTE)) stats.votes[voteValue(match[1]!)] += 1;

    const extreme = { seq: message.seq, from: message.from, words };
    if (longest === null || words > longest.words) longest = extreme;
    if (shortest === null || words < shortest.words) shortest = extreme;
  }

  const participants = [...byId.values()];
  for (const p of participants) p.wordsMean = p.messages === 0 ? 0 : Math.round((p.wordsTotal / p.messages) * 10) / 10;

  return { messages: counted, participants, longest, shortest, unknownNeeds, changedBecause };
}

export function renderRoomStats(stats: RoomStats): string {
  const lines: string[] = [`messages: ${stats.messages}`];
  if (stats.longest) lines.push(`longest: seq ${stats.longest.seq} from ${stats.longest.from} (${stats.longest.words} words)`);
  if (stats.shortest) lines.push(`shortest: seq ${stats.shortest.seq} from ${stats.shortest.from} (${stats.shortest.words} words)`);

  lines.push("", "participants:");
  for (const p of stats.participants) {
    const label = p.name ? `${p.id} (${p.name})` : p.id;
    const labels = Object.entries(p.labels)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, count]) => `${key}=${count}`)
      .join(" ");
    const votes = `back=${p.votes.back} against=${p.votes.against} reserve=${p.votes.reserve} other=${p.votes.other}`;
    lines.push(
      `  ${label}: ${p.messages} messages, ${p.passes} passes, ${p.wordsTotal} words (mean ${p.wordsMean}), ` +
        `${p.changedBecause} changed-because, ${p.mentions} mentions`,
      `    labels: ${labels || "none"}`,
      `    votes: ${votes}`,
    );
  }

  lines.push("", `unknown, needs a check (${stats.unknownNeeds.length}):`);
  for (const item of stats.unknownNeeds) lines.push(`  seq ${item.seq} ${item.from}: ${item.text}`);
  lines.push("", `changed because (${stats.changedBecause.length}):`);
  for (const item of stats.changedBecause) lines.push(`  seq ${item.seq} ${item.from}: ${item.text}`);
  return lines.join("\n");
}
