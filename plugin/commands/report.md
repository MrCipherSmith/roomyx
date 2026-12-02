---
description: Build the closing report for a finished roomyx room
argument-hint: <path to room.jsonl>
---

Produce the closing report for the room log at `$ARGUMENTS`, following the **Closing report** section of the `startup-room` skill: statistics and the dialogue by code (`roomyx room stats`, `roomyx room transcript`), questions and conclusions by a subagent on the smallest model tier, that text checked against the log, then one assembled report. If the owner asked for an artifact and the runtime can publish one, publish it.
