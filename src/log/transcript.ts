import type { MessageEnvelope, RoomState } from "./types";

/**
 * The whole dialogue as markdown, with every body verbatim. Deterministic, so a
 * report can embed it instead of asking a model to retype it. Messages carry no
 * timestamp, so the heading has a name and a seq and nothing else.
 */
export function renderTranscript(state: Pick<RoomState, "goal_contract" | "roster">, messages: MessageEnvelope[]): string {
  const names = new Map(state.roster.map((entry) => [entry.id, entry.name]));
  const goal = state.goal_contract.goal_statement.split("\n")[0]!.trim();
  const out: string[] = [`# Room: ${goal}`, ""];

  if (state.roster.length > 0) {
    out.push("Roster: " + state.roster.map((entry) => `${entry.name} (${entry.id})`).join(", "), "");
  }
  for (const message of messages) {
    out.push(`### ${names.get(message.from) ?? message.from} · #${message.seq}`, "", message.body ?? "", "");
  }
  return out.join("\n");
}
