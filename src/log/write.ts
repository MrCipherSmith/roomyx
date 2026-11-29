import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { z } from "zod";
import { withLock } from "../lockfile";
import { MAX_SEQ, MESSAGE_KINDS, writeMessageLineSchema } from "./schema";
import type { ExperimentHeader, GoalContract, MessageEnvelope, RosterEntry } from "./types";

/**
 * Thrown when a message would not survive its own reader. Separate from a
 * generic Error so the CLI can report it as a refusal rather than a crash.
 */
export class LogWriteError extends Error {}

/**
 * Thrown when an author wrote without having seen what other participants had
 * already said. A refusal the caller can act on — re-read, then write again — and
 * not a malformed envelope, so it is its own class.
 */
export class UnreadMessagesError extends LogWriteError {}

/** The legal kinds, for an error message that says what to write instead. */
export const LEGAL_KINDS = MESSAGE_KINDS.join(", ");

function describeInvalid(error: z.ZodError): string {
  return error.issues
    .map((issue) => {
      const field = issue.path.join(".") || "message";
      if (field === "kind") return `kind must be one of: ${LEGAL_KINDS}`;
      if (field === "in_reply_to") return "in-reply-to must be a whole number of at least 1";
      if (field === "change") return issue.message;
      return `${field}: ${issue.message}`;
    })
    .join("; ");
}

/**
 * The write side of a room log, which `store.ts` reads.
 *
 * D-01 keeps one writer per *live* room. That constrains the server, not the
 * package — creating a log nobody is serving takes the writer count from zero
 * to one, and there is no race to lose. Appending to a log a dispatcher is
 * actively writing is the case that would break the invariant, so the CLI
 * checks the registry before doing it. See D-01a.
 */

export interface CreateRoomLogOptions {
  goalStatement: string;
  criteria?: string;
  roster: RosterEntry[];
  threshold?: GoalContract["threshold"];
  experiment?: ExperimentHeader;
}

export interface AppendMessageOptions {
  from: string;
  body: string;
  kind?: MessageEnvelope["kind"];
  inReplyTo?: number;
  /** Required by the edit kinds, refused on everything else — enforced by the schema. */
  change?: MessageEnvelope["change"];
  /**
   * The highest `seq` the author had seen (D-21). When given, the append is
   * refused if another participant wrote something past it, unless `allowUnread`.
   * Left out, nothing is checked: the gate is for a dispatcher that can say what
   * it showed the agent, and it must not break one that cannot.
   */
  readThrough?: number;
  /** Write despite unread messages; the gap is still recorded in `read_through`. */
  allowUnread?: boolean;
}

/** Refuses to overwrite: a room log is append-only, and clobbering one loses a session. */
export function createRoomLog(path: string, options: CreateRoomLogOptions): void {
  if (existsSync(path)) {
    throw new Error(`${path} already exists. A room log is append-only; refusing to overwrite it.`);
  }
  const goalContract: GoalContract = {
    version: 1,
    goal_statement: options.goalStatement,
    criteria: options.criteria ?? "",
    threshold: options.threshold ?? { fail_below: 60, pass_at_or_above: 80 },
  };
  mkdirSync(dirname(path), { recursive: true });
  const header = {
    type: "state",
    goal_contract: goalContract,
    roster: options.roster,
    ...(options.experiment ? { experiment: options.experiment } : {}),
  };
  writeFileSync(path, JSON.stringify(header) + "\n");
}

/**
 * `JSON.parse`, with the one thing it never says: where.
 *
 * Same shape as `parseLine` in `store.ts` — not the same function, kept local
 * here rather than imported, since the two modules read the log for different
 * reasons and `store.ts` is not touched by this change. A damaged log used to
 * make `nextSeq` throw a bare, unlocated `SyntaxError`; this names the file
 * and the line instead, the way every other failure in this package does.
 */
function parseLogLine(text: string, describe: () => string): unknown {
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`${describe()}: not valid JSON — ${error instanceof Error ? error.message : String(error)}`);
  }
}

/**
 * A recorded line's `seq`, for allocation purposes only — not validation.
 *
 * A line with no numeric `seq` at all is not a value to skip quietly: it is a
 * damaged log, and used to yield `Math.max(…, undefined) = NaN`, which then
 * made the *next* append's `validate` fail and blamed the new message for a
 * problem in an existing line. This raises a located error instead.
 *
 * A `seq` that parses fine but cannot be built on — because it is not a safe
 * integer, or because it already sits at `MAX_SEQ` so `seq + 1` would not be
 * — is different: that is a legally *recorded* value (the read schema stays
 * permissive on purpose; see `schema.ts`), just not one to allocate from. This
 * returns `undefined` for it rather than throwing, so `nextSeq` ignores it and
 * builds on whatever else the log has instead.
 */
function recordedSeqForAllocation(line: string, describeLocation: () => string): number | undefined {
  const parsed = parseLogLine(line, describeLocation);
  if (typeof parsed !== "object" || parsed === null || !("seq" in parsed) || typeof parsed.seq !== "number") {
    throw new Error(`${describeLocation()}: missing a numeric "seq"`);
  }
  const { seq } = parsed as { seq: number };
  if (!Number.isSafeInteger(seq) || seq < 1 || seq >= MAX_SEQ) return undefined;
  return seq;
}

/** The next `seq`, derived from the log rather than tracked separately. */
export function nextSeq(path: string): number {
  if (!existsSync(path)) return 1;
  const lines = readFileSync(path, "utf8")
    .split("\n")
    .filter((line) => line.trim().length > 0);
  let max = 0;
  // slice(1): the header line is not a message and carries no `seq`.
  lines.slice(1).forEach((line, index) => {
    // +2: 1-indexed lines, plus the header line already consumed — matches
    // the numbering `store.ts` reports for the same lines.
    const seq = recordedSeqForAllocation(line, () => `Invalid "message" line ${index + 2} in ${path}`);
    if (seq !== undefined && seq > max) max = seq;
  });
  return max + 1;
}

/**
 * Writes several messages as one unit: either every one of them lands with
 * consecutive `seq`, or none does.
 *
 * Half a batch is worse than a refused one. A dispatcher posting a turn's
 * messages gets no second chance to notice a gap — the log is append-only and
 * the transcript is read as the record of what was said, so a batch that wrote
 * its first two lines and rejected the third has silently dropped a turn from
 * the middle of a conversation.
 */
export function appendMessages(
  path: string,
  batch: AppendMessageOptions[],
): (MessageEnvelope & { type: "message" })[] {
  if (batch.length === 0) return [];
  return withLock(path, () => {
    if (!existsSync(path)) {
      throw new Error(`${path} does not exist. Create it with \`roomyx room new\` first.`);
    }
    // Allocated and validated as one set, before a single byte is written.
    const base = nextSeq(path);
    const built = batch.map((options, index) => buildMessage(base + index, options));
    for (const message of built) validate(message);
    // Against the log as it was BEFORE this batch: the messages of one batch are
    // posted together and none of them is "unread" by another (D-21).
    checkRead(path, base, batch);
    // All-or-nothing covers every failure this function can SEE: a bad envelope
    // in the batch throws before the first byte. It does NOT cover an I/O failure
    // partway through the appends below — a full disk or a signal mid-loop leaves
    // the earlier lines written. Making that atomic would mean writing a
    // temporary file and renaming it, which the append-only contract rules out:
    // the log is appended to in place by design, and a rename would replace the
    // file a live reader has open. Stated rather than left implied, because
    // "atomic" without a stated bound is the claim a later reader would trust.
    for (const message of built) appendFileSync(path, JSON.stringify(message) + "\n");
    return built;
  });
}

export function appendMessage(path: string, options: AppendMessageOptions): MessageEnvelope & { type: "message" } {
  // Delegates to the batch path rather than assembling the envelope again.
  //
  // It used to have its own inline construction and its own `writeMessage`, and
  // the two copies had already drifted: this one silently dropped `change`, so an
  // edit appended one message at a time was written without the thing that made
  // it an edit — valid by the schema, accepted, and never applied. Fixing that
  // instance by adding one spread would have left the class: two places building
  // one envelope. There is now one implementation, and the only thing this
  // function adds is the single-message shape of the answer.
  const written = appendMessages(path, [options]);
  const first = written[0];
  if (first === undefined) {
    throw new Error(`${path}: appending one message produced nothing. This is a bug: report it.`);
  }
  return first;
}

function buildMessage(seq: number, options: AppendMessageOptions): MessageEnvelope & { type: "message" } {
  return {
    type: "message",
    seq,
    from: options.from,
    body: options.body,
    ...(options.kind ? { kind: options.kind } : {}),
    ...(options.inReplyTo !== undefined ? { in_reply_to: options.inReplyTo } : {}),
    ...(options.change !== undefined ? { change: options.change } : {}),
    ...(options.readThrough !== undefined ? { read_through: options.readThrough } : {}),
  };
}

/**
 * D-21: refuses a message written without sight of what others had already said.
 *
 * Parallel agents fail on integration because each answers the round it was
 * shown while a sibling's message lands in the meantime. The dispatcher knows
 * what it showed each agent, the log knows what exists; this is the one place
 * both are present, under the same lock that allocates `seq`.
 */
function checkRead(path: string, base: number, batch: AppendMessageOptions[]): void {
  if (batch.every((options) => options.readThrough === undefined)) return;
  const recorded: { seq: number; from: string }[] = [];
  for (const line of readFileSync(path, "utf8").split("\n").slice(1)) {
    if (line.trim().length === 0) continue;
    const parsed = JSON.parse(line) as { seq?: unknown; from?: unknown };
    if (typeof parsed.seq === "number" && typeof parsed.from === "string") recorded.push({ seq: parsed.seq, from: parsed.from });
  }
  for (const options of batch) {
    const through = options.readThrough;
    if (through === undefined) continue;
    if (through >= base) {
      throw new LogWriteError(`read-through ${through} is past the end of the log (last seq ${base - 1}): nobody can have read what does not exist yet`);
    }
    if (options.allowUnread === true) continue;
    const unread = recorded.filter((m) => m.seq > through && m.from !== options.from);
    if (unread.length > 0) {
      const list = unread.map((m) => `#${m.seq} (${m.from})`).join(", ");
      throw new UnreadMessagesError(
        `${options.from} has read through #${through}, but ${list} came after. Show ${options.from} what it missed and write again, or pass --allow-unread to write anyway.`,
      );
    }
  }
}

function validate(message: MessageEnvelope & { type: "message" }): void {
  const parsed = writeMessageLineSchema.safeParse(message);
  if (!parsed.success) throw new LogWriteError(describeInvalid(parsed.error));
}


/** `id:Name,id2:Name2` — the shape the CLI takes and the log stores. */
export function parseRoster(spec: string): RosterEntry[] {
  return spec
    .split(",")
    .filter(Boolean)
    .map((pair) => {
      const [id, name] = pair.split(":");
      return { id: id ?? "", name: name ?? id ?? "" };
    });
}
