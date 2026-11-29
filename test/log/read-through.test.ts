import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appendMessage, appendMessages, createRoomLog, UnreadMessagesError } from "../../src/log/write";
import { loadRoomLog } from "../../src/log/store";

let dir: string;
let log: string;

function room(): void {
  dir = mkdtempSync(join(tmpdir(), "roomyx-read-through-"));
  log = join(dir, "room.jsonl");
  createRoomLog(log, { goalStatement: "g", roster: [{ id: "a", name: "A" }, { id: "b", name: "B" }] });
}

afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("read_through (D-21)", () => {
  test("an author who saw everything writes, and the position is recorded", () => {
    room();
    appendMessage(log, { from: "a", body: "one" });
    const written = appendMessage(log, { from: "b", body: "two", readThrough: 1 });
    expect(written.read_through).toBe(1);
    expect(loadRoomLog(log).messages[1]?.read_through).toBe(1);
  });

  test("refuses an author who missed another participant's message, and writes nothing", () => {
    room();
    appendMessage(log, { from: "a", body: "one" });
    appendMessage(log, { from: "a", body: "two" });
    const before = readFileSync(log, "utf8");
    expect(() => appendMessage(log, { from: "b", body: "late", readThrough: 1 })).toThrow(UnreadMessagesError);
    expect(readFileSync(log, "utf8")).toBe(before);
  });

  test("the error names what was missed and who said it", () => {
    room();
    appendMessage(log, { from: "a", body: "one" });
    expect(() => appendMessage(log, { from: "b", body: "x", readThrough: 0 })).toThrow("#1 (a)");
  });

  test("the author's own later messages are not unread", () => {
    room();
    appendMessage(log, { from: "a", body: "one" });
    appendMessage(log, { from: "b", body: "two" });
    expect(() => appendMessage(log, { from: "b", body: "three", readThrough: 1 })).not.toThrow();
  });

  test("allowUnread writes anyway and still records how far the author had read", () => {
    room();
    appendMessage(log, { from: "a", body: "one" });
    const written = appendMessage(log, { from: "b", body: "blind", readThrough: 0, allowUnread: true });
    expect(written.read_through).toBe(0);
  });

  test("a read_through past the end of the log is refused even with allowUnread", () => {
    room();
    appendMessage(log, { from: "a", body: "one" });
    expect(() => appendMessage(log, { from: "b", body: "x", readThrough: 5, allowUnread: true })).toThrow("past the end");
  });

  test("without read_through nothing is checked, as before", () => {
    room();
    appendMessage(log, { from: "a", body: "one" });
    expect(() => appendMessage(log, { from: "b", body: "x" })).not.toThrow();
  });

  test("messages of one batch do not count as unread by each other", () => {
    room();
    appendMessage(log, { from: "a", body: "one" });
    const written = appendMessages(log, [
      { from: "a", body: "parallel a", readThrough: 1 },
      { from: "b", body: "parallel b", readThrough: 1 },
    ]);
    expect(written.map((m) => m.seq)).toEqual([2, 3]);
  });

  test("one stale message refuses the whole batch", () => {
    room();
    appendMessage(log, { from: "a", body: "one" });
    appendMessage(log, { from: "a", body: "two" });
    const before = readFileSync(log, "utf8");
    expect(() =>
      appendMessages(log, [
        { from: "a", body: "fine", readThrough: 2 },
        { from: "b", body: "stale", readThrough: 1 },
      ]),
    ).toThrow(UnreadMessagesError);
    expect(readFileSync(log, "utf8")).toBe(before);
  });
});
