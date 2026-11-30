import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import type { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { ResourceUpdatedNotificationSchema } from "@modelcontextprotocol/sdk/types.js";
import { roomTransport } from "../room-token";
import type { MessageEnvelope, RoomState } from "../log/types";
import type { TranscriptPage } from "../server/tools/get-transcript";
import type { OwnerCommandResult } from "../server/index";
import { LOG_RESOURCE_URI } from "../server/index";

export type ConnectionStatus = "connecting" | "connected" | "disconnected";

export interface RoomClientOptions {
  url: string;
  /**
   * The room's per-room token, from the registry entry the URL was resolved
   * from. Presented on every request — including the DELETE that ends the
   * session, without which a close would be refused and leak a session server
   * side.
   *
   * Optional only because `--connect <url>` can name a room this machine never
   * registered. A room that refuses the connection reports `disconnected` and the
   * client keeps retrying with backoff, so a missing token looks like a room that
   * is not there — which is why the CLI says so out loud rather than leaving the
   * reader to infer it from a spinner.
   */
  token?: string;
  /** How often to poll room.get_state. Roster/goal contract change rarely. */
  stateIntervalMs?: number;
  /** How often to poll room.get_transcript. */
  transcriptIntervalMs?: number;
  /**
   * Ask the room to say when its log grows, instead of asking it every second
   * (D-23). On by default and harmless against a room that cannot: the client
   * checks what the server advertises and polls exactly as before when it does
   * not, or when the subscription is refused.
   */
  subscribe?: boolean;
  /** How often to poll anyway while subscribed — a backstop for a missed notification, not the mechanism. */
  subscribedPollMs?: number;
}

export interface RoomClientEvents {
  onStateUpdate?(state: RoomState): void;
  onNewMessages?(messages: MessageEnvelope[]): void;
  onConnectionChange?(status: ConnectionStatus): void;
  /**
   * The server answered, and the answer was an error. Distinct from a
   * connection change on purpose: the room is reachable and the poll loop keeps
   * running, so reporting this as a disconnect told the operator to check the
   * network when the actual problem — usually a malformed line in their log —
   * was named in text that was being thrown away.
   */
  onToolError?(message: string): void;
}

/**
 * The server replied and the reply was an error. Carries the server's own text,
 * which used to be discarded: `callTool` ran `JSON.parse` over it, the parse
 * threw, and both poll loops caught it as a lost connection.
 */
export class ToolError extends Error {}

/** Reconnect delay ceiling. Without one, a persistent fault polls forever at 1s. */
const MAX_BACKOFF_MS = 30_000;

/**
 * Ends a session on the server as well as locally.
 *
 * `client.close()` aborts the local controller and tells the server nothing.
 * `terminateSession()` is what sends the HTTP DELETE the server needs to drop
 * its transport — and it had no callers anywhere, so every connect this client
 * ever made left a session behind that the room server retained for its whole
 * life, and that stayed a fully routable handle to the room.
 */
async function endSession(
  client: Client | undefined,
  transport: StreamableHTTPClientTransport | undefined,
): Promise<void> {
  await transport?.terminateSession().catch(() => undefined);
  await client?.close().catch(() => undefined);
}

/**
 * Follows a roomyx MCP server over HTTP for state and transcript updates.
 *
 * Polls, and — when the server says it can (D-23) — also subscribes to
 * `room://log` and polls the moment it is told the log grew, which turns the
 * poll into a backstop. Polling stays the mechanism that works against every
 * server, so a missing or refused subscription costs latency, never correctness.
 * Tracks `since_seq` locally so a reconnect never re-delivers old messages.
 */
export class RoomClient {
  private readonly url: string;
  private readonly token: string | undefined;
  private readonly stateIntervalMs: number;
  private readonly transcriptIntervalMs: number;
  private readonly subscribe: boolean;
  private readonly subscribedPollMs: number;
  private readonly events: RoomClientEvents;

  private client: Client | undefined;
  private transport: StreamableHTTPClientTransport | undefined;
  private status: ConnectionStatus = "connecting";
  private sinceSeq = 0;
  private stopped = false;
  private stateTimer: ReturnType<typeof setTimeout> | undefined;
  private transcriptTimer: ReturnType<typeof setTimeout> | undefined;
  private reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  /** This connection has a live subscription, so the polls are a backstop rather than the mechanism. */
  private pushed = false;
  /**
   * A poll is on the wire / a notification arrived while it was. The second is
   * what keeps a wake from starting a second loop beside the first — the
   * doubling this class's `generation` exists to prevent — by making the running
   * loop come round again at once instead.
   */
  private stateBusy = false;
  private transcriptBusy = false;
  private stateWake = false;
  private transcriptWake = false;
  private backoffMs: number;
  /**
   * Bumped on every disconnect. Each poll loop captures the generation it was
   * started under and exits silently once it is stale.
   *
   * Without it, one dropped connection produced two: `handleDisconnect` was
   * reachable independently from both loops, each scheduled its own
   * `connect()`, and each `connect()` started a *fresh* pair of loops without
   * stopping the running ones — so the loop count doubled per fault. Measured
   * from a single malformed log line: one connection became 510 in ten seconds.
   */
  private generation = 0;
  /** The last tool-error text reported, so a persistent fault is said once. */
  private lastToolError: string | undefined;

  constructor(options: RoomClientOptions, events: RoomClientEvents) {
    this.url = options.url;
    this.token = options.token;
    this.stateIntervalMs = options.stateIntervalMs ?? 3000;
    this.transcriptIntervalMs = options.transcriptIntervalMs ?? 1000;
    this.subscribe = options.subscribe ?? true;
    this.subscribedPollMs = options.subscribedPollMs ?? 15_000;
    this.backoffMs = this.transcriptIntervalMs;
    this.events = events;
  }

  start(): void {
    this.stopped = false;
    this.scheduleConnect(0);
  }

  async stop(): Promise<void> {
    this.stopped = true;
    this.generation += 1;
    clearTimeout(this.stateTimer);
    clearTimeout(this.transcriptTimer);
    clearTimeout(this.reconnectTimer);
    // Cleared, not just cancelled: `scheduleConnect` uses this field as its
    // single-flight token, so a client stopped with a reconnect pending could
    // never schedule another one — `start()` returned immediately and the
    // client was inert for good.
    this.reconnectTimer = undefined;
    await endSession(this.client, this.transport);
    this.client = undefined;
    this.transport = undefined;
  }

  private setStatus(status: ConnectionStatus): void {
    if (this.status === status) return;
    this.status = status;
    this.events.onConnectionChange?.(status);
  }

  /**
   * Single-flight: a reconnect already pending is not scheduled again, and the
   * handle is kept so `stop()` can cancel it. Both were missing — the timer was
   * discarded, so nothing could tell that a reconnect was already on its way.
   */
  private scheduleConnect(delayMs: number): void {
    if (this.stopped || this.reconnectTimer !== undefined) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = undefined;
      void this.connect();
    }, delayMs);
  }

  private async connect(): Promise<void> {
    if (this.stopped) return;
    this.setStatus("connecting");
    try {
      const client = new Client({ name: "roomyx-client", version: "0.1.0" });
      const transport = roomTransport(this.url, this.token);
      await client.connect(transport);
      if (this.stopped) {
        // stop() ran while this connection was in flight; this.client was
        // still undefined for it to close, so close the one it never saw.
        await endSession(client, transport);
        return;
      }
      // Close whatever we were holding before replacing it. A reconnect used
      // to drop the previous Client on the floor, leaking its socket.
      const previous = this.client;
      const previousTransport = this.transport;
      this.client = client;
      this.transport = transport;
      if (previous) void endSession(previous, previousTransport);

      this.backoffMs = this.transcriptIntervalMs;
      this.setStatus("connected");
      const generation = this.generation;
      this.stateBusy = this.transcriptBusy = this.stateWake = this.transcriptWake = false;
      // Subscribed BEFORE the first poll: a message landing between the two would
      // otherwise be seen by neither.
      this.pushed = await this.trySubscribe(client, generation);
      if (this.isStale(generation)) return;
      this.pollState(generation);
      this.pollTranscript(generation);
    } catch {
      this.setStatus("disconnected");
      this.scheduleConnect(this.backoffMs);
      this.backoffMs = Math.min(this.backoffMs * 2, MAX_BACKOFF_MS);
    }
  }

  /**
   * Subscribes to "the log grew". Any failure is "not subscribed", never a lost
   * connection: an older room has no such resource, and the polls still work.
   */
  private async trySubscribe(client: Client, generation: number): Promise<boolean> {
    if (!this.subscribe || client.getServerCapabilities()?.resources?.subscribe !== true) return false;
    try {
      client.setNotificationHandler(ResourceUpdatedNotificationSchema, (notification) => {
        if (notification.params.uri === LOG_RESOURCE_URI) this.wake(generation);
      });
      await client.subscribeResource({ uri: LOG_RESOURCE_URI });
      // The slow backstop must not make a dead server slow to notice. A transport
      // error (the push stream dropped) brings a real request forward; that request
      // is what fails, and the existing poll path turns it into a disconnect.
      client.onerror = () => this.wake(generation);
      return true;
    } catch {
      return false;
    }
  }

  /** Brings the next poll of each loop forward to now. State rides along because an edit arrives as a message. */
  private wake(generation: number): void {
    if (this.isStale(generation)) return;
    if (this.transcriptBusy) this.transcriptWake = true;
    else if (this.transcriptTimer !== undefined) {
      clearTimeout(this.transcriptTimer);
      this.transcriptTimer = undefined;
      this.pollTranscript(generation);
    }
    if (this.stateBusy) this.stateWake = true;
    else if (this.stateTimer !== undefined) {
      clearTimeout(this.stateTimer);
      this.stateTimer = undefined;
      this.pollState(generation);
    }
  }

  /**
   * Sends an owner command to the room. Not a write to the log — the server holds
   * it in the room's queue, or hands it to an embedded dispatcher and reports
   * that verdict.
   *
   * `queued` is a state, not a failure: it means the command is held and nobody
   * has read it yet, which is the normal answer for a room whose dispatcher is
   * an agent that will read the queue on its next turn.
   */
  async postOwnerCommand(kind: string, body: string): Promise<OwnerCommandResult> {
    return this.callTool<OwnerCommandResult>("room.post_owner_command", { kind, body });
  }

  private async callTool<T>(name: string, args: Record<string, unknown>): Promise<T> {
    if (!this.client) throw new Error("not connected");
    const result = await this.client.callTool({ name, arguments: args });
    const content = result.content as Array<{ type: string; text: string }> | undefined;
    const text = content?.[0]?.text;

    // `isError` was never read, so a tool-level failure arrived as prose that
    // `JSON.parse` then choked on — indistinguishable, to the caller, from the
    // transport dropping.
    if (result.isError === true) throw new ToolError(text ?? `${name} failed with no message`);
    if (text === undefined) throw new ToolError(`${name} returned no content`);

    try {
      return JSON.parse(text) as T;
    } catch {
      // Not an error result, but not JSON either. Still the server's answer,
      // not a lost connection.
      throw new ToolError(`${name} returned a response that is not JSON: ${text.slice(0, 200)}`);
    }
  }

  /**
   * A tool error leaves the loop running: the room is reachable, the poll can
   * be retried, and the operator gets the server's own text instead of a
   * connection diagnosis that is simply wrong.
   */
  private handleToolError(error: unknown, resume: () => void): boolean {
    if (!(error instanceof ToolError)) return false;
    // Reported once per distinct message, not once per poll. A tool error is
    // usually a property of the file rather than a transient — a log line the
    // reader's schema refuses stays refused — so the loop reported the same
    // sentence about eighty times a minute, each one a transcript entry
    // allocating a renderable it never freed. That is the pool exhaustion this
    // same round fixed elsewhere, re-entered through a different door.
    if (error.message !== this.lastToolError) {
      this.lastToolError = error.message;
      this.events.onToolError?.(error.message);
    }
    resume();
    return true;
  }

  private pollState(generation: number): void {
    if (this.isStale(generation)) return;
    this.stateTimer = undefined;
    this.stateBusy = true;
    const again = () => {
      this.stateBusy = false;
      const delay = this.stateWake ? 0 : this.pushed ? this.subscribedPollMs : this.stateIntervalMs;
      this.stateWake = false;
      this.stateTimer = setTimeout(() => this.pollState(generation), delay);
    };
    this.callTool<RoomState>("room.get_state", {})
      .then((state) => {
        if (this.isStale(generation)) return;
        this.lastToolError = undefined;
        this.events.onStateUpdate?.(state);
        again();
      })
      .catch((error: unknown) => {
        if (this.isStale(generation)) return;
        if (this.handleToolError(error, again)) return;
        this.handleDisconnect();
      });
  }

  private pollTranscript(generation: number): void {
    if (this.isStale(generation)) return;
    this.transcriptTimer = undefined;
    this.transcriptBusy = true;
    const again = () => {
      this.transcriptBusy = false;
      const delay = this.transcriptWake ? 0 : this.pushed ? this.subscribedPollMs : this.transcriptIntervalMs;
      this.transcriptWake = false;
      this.transcriptTimer = setTimeout(() => this.pollTranscript(generation), delay);
    };
    // No `limit`: the poll asks for what has arrived since the last one, which is
    // normally nothing to a couple of messages. The server's default only
    // matters to a caller doing a cold attach, and it pages there.
    this.callTool<TranscriptPage>("room.get_transcript", { since_seq: this.sinceSeq })
      .then((page) => {
        if (this.isStale(generation)) return;
        if (page.messages.length > 0) {
          // The cursor comes from the page rather than from `max` of what arrived:
          // the server knows which messages it actually sent, and a page is
          // bounded, so "the last seq I received" and "the cursor" are the same
          // number only by luck.
          this.sinceSeq = Math.max(this.sinceSeq, page.next_seq);
          this.events.onNewMessages?.(page.messages);
        }
        again();
      })
      .catch((error: unknown) => {
        if (this.isStale(generation)) return;
        if (this.handleToolError(error, again)) return;
        this.handleDisconnect();
      });
  }

  /** Stopped, or superseded by a later connection. */
  private isStale(generation: number): boolean {
    return this.stopped || generation !== this.generation;
  }

  private handleDisconnect(): void {
    if (this.stopped) return;
    // Bumping the generation is what stops the sibling loop, which clearing a
    // single-slot timer handle could not: after the first doubling the handle
    // belonged to a different, still-healthy loop.
    this.generation += 1;
    clearTimeout(this.stateTimer);
    clearTimeout(this.transcriptTimer);
    const previous = this.client;
    const previousTransport = this.transport;
    this.client = undefined;
    this.transport = undefined;
    if (previous) void endSession(previous, previousTransport);
    this.setStatus("disconnected");
    this.scheduleConnect(this.backoffMs);
    this.backoffMs = Math.min(this.backoffMs * 2, MAX_BACKOFF_MS);
  }
}
