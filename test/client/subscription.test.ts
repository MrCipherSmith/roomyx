import { afterEach, describe, expect, test } from "bun:test";
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RoomClient } from "../../src/client/mcp-client";
import { appendMessage } from "../../src/log/write";
import { serveMcpOverHttp } from "../../src/server/http-transport";
import type { McpHttpTransportHandle } from "../../src/server/http-transport";
import { LogWatcher } from "../../src/server/log-watcher";
import { serve } from "../../src/server/serve";
import type { ServeHandle } from "../../src/server/serve";

const FIXTURE = join(import.meta.dir, "..", "fixtures", "sample-room.jsonl");

let dir: string;
let handle: ServeHandle | undefined;
let plain: McpHttpTransportHandle | undefined;
let client: RoomClient | undefined;

afterEach(async () => {
  await client?.stop();
  client = undefined;
  await handle?.close();
  handle = undefined;
  await plain?.close();
  plain = undefined;
  if (dir) rmSync(dir, { recursive: true, force: true });
});

function room(): string {
  dir = mkdtempSync(join(tmpdir(), "roomyx-subscription-"));
  const path = join(dir, "room.jsonl");
  copyFileSync(FIXTURE, path);
  return path;
}

function waitFor(predicate: () => boolean, timeoutMs = 3000): Promise<void> {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const check = () => {
      if (predicate()) return resolve();
      if (Date.now() - start > timeoutMs) return reject(new Error("waitFor timed out"));
      setTimeout(check, 10);
    };
    check();
  });
}

describe("room log subscriptions (D-23)", () => {
  test("a message appended by another process reaches a client that polls every minute, within a second", async () => {
    const path = room();
    handle = await serve(path, { port: 0 });
    const seen: number[] = [];
    client = new RoomClient(
      // A minute: only a push can explain a delivery inside the test's window.
      { url: handle.url, token: handle.token, stateIntervalMs: 60_000, transcriptIntervalMs: 60_000, subscribedPollMs: 60_000 },
      { onNewMessages: (messages) => seen.push(...messages.map((m) => m.seq)) },
    );
    client.start();
    await waitFor(() => seen.length >= 4);

    appendMessage(path, { from: "a", body: "pushed" });
    await waitFor(() => seen.includes(5), 1500);
    expect(seen).toEqual([1, 2, 3, 4, 5]);
  });

  test("a burst of appends is delivered once each and in order", async () => {
    const path = room();
    handle = await serve(path, { port: 0 });
    const seen: number[] = [];
    client = new RoomClient(
      { url: handle.url, token: handle.token, stateIntervalMs: 60_000, transcriptIntervalMs: 60_000, subscribedPollMs: 60_000 },
      { onNewMessages: (messages) => seen.push(...messages.map((m) => m.seq)) },
    );
    client.start();
    await waitFor(() => seen.length >= 4);

    for (let i = 0; i < 20; i++) appendMessage(path, { from: "a", body: `m${i}` });
    await waitFor(() => seen.length === 24, 3000);
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(seen).toEqual(Array.from({ length: 24 }, (_, i) => i + 1));
  });

  test("a server that cannot subscribe is polled as before", async () => {
    const path = room();
    // A room as an older roomyx served it: the two tools, no watcher, no resource.
    const { createRoomMcpServer } = await import("../../src/server/index");
    plain = await serveMcpOverHttp({
      createMcpServer: () => createRoomMcpServer(path),
      commandLabel: "test",
      defaultPort: 0,
      port: 0,
    });
    const seen: number[] = [];
    client = new RoomClient(
      { url: plain.url, stateIntervalMs: 20, transcriptIntervalMs: 20, subscribedPollMs: 60_000 },
      { onNewMessages: (messages) => seen.push(...messages.map((m) => m.seq)) },
    );
    client.start();
    await waitFor(() => seen.length >= 4);

    appendMessage(path, { from: "a", body: "polled" });
    await waitFor(() => seen.includes(5), 1500);
  });

  test("subscribe: false polls even against a room that could push", async () => {
    const path = room();
    handle = await serve(path, { port: 0 });
    const seen: number[] = [];
    client = new RoomClient(
      { url: handle.url, token: handle.token, stateIntervalMs: 20, transcriptIntervalMs: 20, subscribe: false, subscribedPollMs: 60_000 },
      { onNewMessages: (messages) => seen.push(...messages.map((m) => m.seq)) },
    );
    client.start();
    await waitFor(() => seen.length >= 4);
    appendMessage(path, { from: "a", body: "polled" });
    await waitFor(() => seen.includes(5), 1500);
  });
});

describe("LogWatcher", () => {
  test("reports growth once per append, nothing for a quiet file, and nothing after the last listener leaves", async () => {
    const path = room();
    const watcher = new LogWatcher(path, 20);
    let calls = 0;
    const off = watcher.on(() => calls++);

    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(calls).toBe(0);

    appendMessage(path, { from: "a", body: "x" });
    await waitFor(() => calls >= 1);
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(calls).toBe(1);

    off();
    writeFileSync(path, "x", { flag: "a" });
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(calls).toBe(1);
    watcher.close();
  });

  test("a client that closes releases its listener", async () => {
    const path = room();
    handle = await serve(path, { port: 0 });
    const c = new RoomClient(
      { url: handle.url, token: handle.token, stateIntervalMs: 60_000, transcriptIntervalMs: 60_000 },
      {},
    );
    c.start();
    await new Promise((resolve) => setTimeout(resolve, 300));
    await c.stop();
    // A write after every client is gone must not throw inside the server.
    appendMessage(path, { from: "a", body: "after" });
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(handle.port).toBeGreaterThan(0);
  });
});
