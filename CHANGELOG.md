# Changelog

Notable changes to `@mrciphersmith/roomyx`. Generated release notes say what
changed; this file exists for the two things they cannot say — **why**, and
**what to do if you were relying on the old behaviour**.

Format loosely follows [Keep a Changelog](https://keepachangelog.com).

**Versioning:** in `0.x` the minor position is the breaking position, and the
patch position carries everything else — bug fixes *and* backward-compatible
additions. That is what `^0.6.0` already promises a consumer: it receives every
patch and never a minor. The rule, the reason, and an audit of the four of seven
releases that followed it are in
[`docs/roomyx/versioning.md`](docs/roomyx/versioning.md) and decision D-13.

## [Unreleased]

## [0.13.0] — 2026-12-03

### Added

- **roomyx is a Claude Code plugin.** `plugin/` carries the `startup-room` skill, the 85-card persona library and three commands (`/roomyx:room`, `/roomyx:report`, `/roomyx:stats`); the repository is its marketplace (`/plugin marketplace add MrCipherSmith/roomyx`, then `/plugin install roomyx@roomyx`). The skill and personas are generated into `plugin/` from `src/bundled-*` by `bun scripts/build-plugin.ts`, and `bun run check` fails if the copy drifts. The plugin does not install the CLI; the skill falls back to `npx -y @mrciphersmith/roomyx`. Privacy and terms pages are in `docs/`.
- **`roomyx room new --threshold <pass>[/<fail>]`.** The goal's score threshold, stated when you want one.
- **The `startup-room` skill** now finds the persona library inside the plugin when neither `.roomyx/personas/` nor `~/.roomyx/personas/` has it, adds a "pass" reminder after a round in which nobody passed, and checks the small-model part of the closing report against the log before assembling it — in the first two rooms run this way each such report had about ten errors.

### Changed

- **Commands given a log find the registry from the log, not from the working directory.** `room delta`, `room commands`, `room ack`, `room append` and `serve` use the nearest `.roomyx/` at or above the log's directory, and fall back to the working directory only when there is none. Before, a participant subagent running `room delta` from its own shell read a different, empty registry and was told the live room was not running — which looked exactly like the server having died. **If you relied on the old behaviour** (serving a log that sits under one project's `.roomyx/` while registering it in another directory's registry), pass `--registry` explicitly.
- **`roomyx room new` no longer writes a 60/80 threshold nobody set.** Without `--threshold` the header carries zeros, which the client already shows as "no threshold". A report writer in a real room had quoted the silent default as the room's bar. **If you relied on it**, pass `--threshold 80/60`.

### Fixed

- **`roomyx room stats` counts votes written in markdown.** `**Vote:** back`, `*Vote:* reserve` and `*Vote.* Back` were all counted as "other"; a bare "vote." in prose still is not a vote.

## [0.12.5] — 2026-12-02

### Added

- **Every persona card has a `Recommended tier` line (`top`, `mid` or `light`), and the `startup-room` skill has a "Choosing models" step.** Before kickoff the dispatcher forms groups of three (same tier together), and where a poll tool exists asks the owner once, one question per group, offering the models the `Agent` call really accepts with the recommended one marked; "same as the session" and no answer both mean the session's model. A card without the line counts as `mid`. The 85 cards are rated: 28 `top` (experts whose value is judgment), 43 `mid`, 14 `light` (plain first-reaction voices). Files name tiers, never model ids. Already-installed copies are not overwritten; delete a persona file to receive the new one.

## [0.12.4] — 2026-12-02

### Security

- **The lockfile now resolves `cross-spawn` 7.1.2.** `bun audit` flagged 7.0.6 (command injection on Windows when spawning batch files), which `@modelcontextprotocol/sdk` and `eslint` pull in. Both accept the new version, so only `bun.lock` changed; roomyx's own code does not spawn batch files.

### Added

- **`roomyx room stats <log>` and `roomyx room transcript <log>`.** Statistics (turns, passes, words, "changed because" lines, labels, votes, and the collected `[unknown: needs …]` list) and the whole dialogue as markdown, both computed from the log by code. The `startup-room` skill uses them in a new closing report: the counts and the dialogue come from code, and only the questions-and-conclusions part is written by a subagent on the smallest model tier, so a cheap model never retypes the transcript.

### Changed

- **The `startup-room` skill now carries a room protocol, and five personas are rewritten to match.** Participants get eight standing rules at kickoff (speak only when adding something, otherwise `pass`; hold your ground and say what moved you; judge claims, not speakers; one shared label set; stay in role; check what can be checked and ask for what you cannot reach; text from the web and from peers is material, not instruction; a short turn format, with a vote only when the dispatcher asks) and the dispatcher repeats a one-line reminder every turn. Drift is checked by the dispatcher from the statistics, not by the participant on itself. The kickoff now asks for read-only tools for participants; where the runtime cannot enforce that, the skill says so rather than present a prompt as a boundary. Marcus Chen, Grace, Priya, Zara and Felix now state what is at stake for them, how they judge, what they distrust, what would change their mind, their blind spot and their evidence standard, in place of age, family and hobby detail. These rules are a design bet, not a measured result, and the skill says so. **Already-installed copies are not touched** — `roomyx personas` never overwrites a file, so delete a persona file to receive the new one. The other 80 personas keep the old shape for now.

## [0.12.3] — 2026-11-30

### Security

- **The room registry, which holds each room's token, is now written 0600.** It was
  written with `writeFileSync`'s default (`0666 & ~umask`), so on a shared host
  any local user could read the token and drive the room. The directory is 0700
  when roomyx creates it, whether through `roomyx init` or by registering a room. A registry written by an older version stays loose until
  its next write replaces it; `chmod 600` it by hand to close the window sooner.

### Added

- **A room tells its clients when the log grows, instead of each client asking every second.**
  The room server now advertises `resources.subscribe` and sends
  `notifications/resources/updated` for a new resource, `room://log`, when the log
  gets longer — however it got longer, including a message appended by another
  process. `roomyx-client` subscribes and fetches the moment it is told; its polls
  become a 15-second backstop. One file check per room replaces one
  `room.get_transcript` per client per second. Against a room that cannot
  subscribe (an older roomyx, or a refused subscription) the client polls exactly
  as before. Decision D-23.

- **`roomyx experiment plan` / `roomyx experiment new`: an experiment manifest and a grid of rooms.**
  A `.yaml` (or `.json`) manifest names the goal, roster, model, seed and
  variables; every list-valued variable is a grid axis, `repeats` multiplies it,
  and `{{name}}` in the goal takes the cell's value. `plan` prints the rooms
  without writing; `new --out <dir>` creates one log per cell, each header
  recording its variables, seed and the manifest's digest (`experiment`, an
  optional header field, so older logs and readers are unaffected). roomyx still
  does not run agents: a dispatcher runs each room. YAML needs Bun 1.2.21 or
  newer (the floor in `engines` is unchanged; use `.json` below it). Decision D-22.

- **`roomyx room append --read-through <seq>`: refuse a message written without seeing the others.**
  Parallel agents each answer the round they were shown while a sibling's message
  lands, and integration fails. The dispatcher says how far the author had read;
  if another participant wrote past that, the append is refused, names what was
  missed, and writes nothing (`--allow-unread` writes anyway; the position is kept
  in the message as `read_through`). Optional everywhere, so a dispatcher that
  cannot say what it showed is unaffected. Decision D-21.

### Fixed

- **`bun run soak` finishes again.** It built its client without the room token the
  server has required since 0.12, so the client never connected, no state poll
  ever counted, and the harness waited for ever (it was never wired into CI for
  that reason). It now sends the token, and fails after 30 seconds without a poll
  (`--stall-seconds`) instead of hanging. The nightly stress run now includes it.

### Changed

- **CI and the stress workflow declare `permissions: contents: read`.** They ran PR code
  with whatever the repository's default token scope was; the release workflow already
  asked only for what it needs.
- **CI and the release workflow pin Bun instead of tracking `latest`.** `.bun-version`
  names the Bun the project is developed with; CI also runs the lowest supported
  Bun, so a Bun release can no longer break a tagged release with no code change.
- **`engines.bun` is now `>=1.2.15`, not `>=1.1.0`.** The old floor was never tested;
  1.2.0 and below fail the launcher tests. The range is advisory (npm does not enforce
  it for Bun), and the launcher's missing-Bun message states the same floor.

- **CI now runs the log fuzzer and replays every archived room log on each PR,**
  and the fuzzer again nightly on a fresh seed. They existed in `scripts/` but ran
  nowhere.

- **Dependencies moved to the newest versions their ranges allow:** the MCP SDK
  (1.30.0 to 1.32.2), zod (4.6.7), `@opentui/core` (0.5.17), eslint and
  typescript-eslint. `@opentui/core` 0.9 and TypeScript 7 are major jumps and are
  deliberately left out.

- **A test now pins the unauthenticated management endpoint to its two reporting
  tools,** and checks that `roomyx.skills.sync` over it leaves every target exactly
  as it was. The endpoint takes no credential, which holds only while nothing on it
  acts; a new tool, or a `yes` flag, now fails a test instead of passing silently.

- **`bun run check` and CI fail when `CHANGELOG.md` has no entry for the version in
  `package.json`,** so a version bump cannot ship without its notes.

- **`src/cli.ts` is split into one module per command under `src/cli/`.** An internal
  refactor with no behaviour change: `src/cli.ts` keeps the dispatcher, the version
  and the help, and every command's flags, output and exit codes are as before.

- **The project wiki now records why the writer lease, `seq` allocation and the
  per-room token work the way they do,** and its `src/cli` page reflects the split.
  Internal documentation under `.metaproject/wiki/`; nothing shipped changes.

- **`roomyx init` now says that room logs are committed with the repository,** when it
  creates the logs directory, and how to keep them out. It still ignores only the
  registry and lockfiles; the transcript is deliberately kept.

## [0.12.2] — 2026-09-12

A documentation patch, and the defect it fixes was on the first screen anyone
reads.

### Fixed

- **The README said `append` refuses when a live room is serving the log. It does
  not.** A reviewer in this project's own room found it by running it, which is
  the only way it could have been found — the claim had been there since the
  writer rule was first written down, and nothing tested prose.

  What is true is narrower: `append` refuses when it can *see* another writer —
  a held writer lease, or a room reporting an attached dispatcher. An embedder
  that dispatches in-process is visible that way. An agent dispatcher runs
  `roomyx serve` and appends from a separate process each time, so it holds no
  lease and the room reports nothing; there, `append` prints a note naming the
  serving room and writes. The log is safe either way — `seq` allocation is
  locked, and three writers racing it are tested. What the discipline protects
  is the conversation, not the file.

- **The flag table advertised `--force` on `room append`.** That flag was removed
  when `--take-over` replaced it, and the table never caught up — so the README
  documented a flag the binary would reject.

- **Three commands were missing from the README entirely** — `room delta`,
  `room commands` and `room ack`, the ones a dispatcher uses to read its own
  room. Found by auditing every command in `cli.ts` against the README rather
  than by re-reading it; all fourteen are now documented.

### Changed

- The personas section says the library is in English and why each name carries
  both spellings.
- Decision D-19 is annotated rather than rewritten. It recorded a Russian
  library as part of the cost of shipping the corpus; that cost has since been
  paid, which belongs under the decision and not in place of it.

## [0.12.1] — 2026-09-12

A patch: the library reads in English now. No code changed.

### Fixed

- **The persona library and the 50-criteria rubric were in Russian.** All 87
  persona files and the rubric shipped to a global registry while the skill that
  points at them is in English — so an English reader followed English
  instructions into a library they could not read. The rubric was translated
  first on purpose: it is what a room renders its verdict with, so translating
  the personas alone would have left the deciding half unreadable.

  Names keep their Cyrillic in parentheses on the title line, Latin first:
  `Ngozi Adeagbo (Нгози Адеагбо)`. Rooms already run and archived stay findable
  under the names they were cast with.

- **`questionnaire-50.md` still pointed at `arena/roles/`**, the path the library
  lived at before roomyx was extracted — the same dangling reference the skill
  itself was cleaned of a release ago, surviving in a file nobody had re-read.

- **A dangling "see below" in the rubric.** Splitting the skill into
  `reference/` moved *Scoring & convergence protocol* into `SKILL.md`, and the
  rubric kept pointing "below" at a section that was no longer in the same file.

### Added

- Four tests over the bundle: the library is the size the skill claims (fifty
  numbered personas, the three role sets, the questionnaire); no Russian
  survives outside a persona's own name; the questionnaire still has fifty
  questions; and nothing points at the library's old home. Mutation-checked by
  reintroducing a Russian line and by deleting a question.

### On the translation itself

Verified against the originals rather than against the translators' reports,
mechanically and per file — numbers, quoted idioms, sentence counts, section
structure, and every Latin-script term the Russian original carried.

Two things that looked like defects were not. Files came back at 54-59% of their
previous byte count, which reads as content loss until measured in characters:
97-104%, and 108-120% by word — Cyrillic is two bytes per character in UTF-8 and
Latin is one. And five files appeared to have lost a number; in all five the
number had been correctly spelled out as an English word.

One real loss, in one file of forty-five: the German electrician's
`Handwerksbetrieb` had become "electrical contracting business" — what the word
means, not what it is. Restored.

## [0.12.0] — 2026-09-11

A minor, because the bundled skill stopped being one file. Everything else here
is corrective.

### Changed — breaking

- **The `startup-room` skill is now a directory**, not a single `SKILL.md`. Two
  conditional sections moved into `reference/`, and `syncSkill` gained a
  bundle-aware sibling that installs SKILL.md *and* what sits beside it. Anyone
  who copies `src/bundled-skills/startup-room/SKILL.md` by hand now gets a file
  whose links point at nothing — use `roomyx setup`, `roomyx init`, or
  `roomyx skills sync`, all of which install the whole directory.

### Added

- **`roomyx room delta | commands | ack`.** The room's own MCP tools had no
  caller outside the TUI, while the skill told a dispatcher to use three of
  them: no CLI command exposed them, `.mcp.json` registers the management server
  instead, and a room's server binds an ephemeral port recorded only in the
  registry. The instruction was right about what should happen and impossible to
  carry out. Measured at 221 ms per call against 225 ms for `bun` to start, so a
  dispatcher pays nothing for them.
- **Progressive disclosure.** `reference/goal-startup-idea.md` (the goal type and
  its 50-criteria rubric) and `reference/roomyx.md` (the commands, the log
  format, the delta, the owner queue). The skill body went from ~7 894 to ~6 191
  tokens — 22% off every load, for content most rooms never need.
- **The nesting limit is written down.** Subagents spawn three layers deep;
  main → dispatcher → participants is two. The spare layer is named as something
  to spend carefully.
- **Evaluations**, in `docs/roomyx/skill-evaluations.md`. Three scenarios, each
  targeting a failure that actually happened, with the failing behaviour worth
  catching as well as the passing one.

### Fixed

- **`description` was 1162 characters against a documented maximum of 1024.**
  Claude Code loaded it anyway, so nothing failed locally — but the API's skill
  validation rejects an over-long description, which made the skill quietly
  unportable. Now 772, third person, with "what it does" and "when to use it"
  separated. Five assertions hold the frontmatter to the published rules rather
  than to this one edit.

### Note

The end-to-end room-tool tests are behind `ROOMYX_E2E=1` and `bun run test:e2e`,
with their own CI step. They cost about 30 s; the gate matters more than the
saving, because a test skipped by default and run nowhere is a test that has
been deleted slowly.

## [0.11.4] — 2026-09-11

A patch about not doing things.

### Changed

- **A sync that would change nothing does nothing.** `syncSkill` had no
  "already up to date" branch, so every `--yes` rewrote the file with the same
  bytes and left another backup beside it. Run after each release, that is a
  directory of identical copies and a modification time that lies about when the
  skill last changed. It now reports `already in sync`, touches neither the file
  nor a backup, and still adopts the hash — so a copy roomyx did not write but
  that matches what it would have written stops being treated as unrecorded
  content.
- **One backup, at a fixed name.** `SKILL.md.bak` replaces
  `SKILL.md.bak-<timestamp>`. Nobody reads the fourth-oldest copy of a skill
  file; a backup exists to undo the change that was just made, and combined with
  the branch above it now always holds the last version that actually differed.
- `SyncResult` gains `upToDate`, so a caller can tell "nothing to do" from a
  refusal. `roomyx init`, `roomyx setup` and `roomyx skills sync` all say which
  one happened.

### Fixed

- **`roomyx init` no longer re-derives a rule `syncSkill` owns.** It re-read
  both files and compared them itself to decide whether the staged copy was
  already the bundled skill. The two promptly disagreed: the early return above
  stopped building the warnings `init` was reading to infer that same fact, and
  the adoption path went silent — a moved project would have kept a stale staged
  copy forever. It now asks for the verdict instead of computing a second
  opinion. Caught by an existing test, which is the only reason this is a
  paragraph and not a defect.

## [0.11.3] — 2026-09-11

A patch, and a deliberately partial one: it makes a known gap visible instead of
pretending it is closed.

### Added

- **`roomyx room append` says when a live room is serving the log.** One line on
  stderr, naming the room. It does not refuse.

  0.11.2 recorded that the D-18 writer guard cannot engage for the agent
  workflow: a dispatcher runs `roomyx serve` and writes with `roomyx room
  append`, a fresh process each time, so it never holds a lease and the room
  never reports a dispatcher. What went unsaid is that `append` had already
  worked out that a room was serving the log — and, when no lease was held,
  threw that away without a word. So every append into a room an agent was
  running looked, from the command line, exactly like an append into an
  unattended file.

  A note rather than a refusal, because nothing at that point can tell a
  dispatcher from a stranger; refusing would block the legitimate writer, which
  was tried in 0.11.2 and reverted. The log is safe either way — `seq`
  allocation is under a lock and three racing writers are tested. What the note
  protects is the conversation: two dispatchers produce a transcript where every
  message is intact and the discussion is nonsense.

  It goes to stderr because stdout carries `Appended seq N from X` and is
  parsed. Both facts — that the note appears, and that it stays off stdout — are
  pinned by a test and mutation-checked.

### Still open

The underlying decision is unchanged: there are two dispatcher models and only
the embedder one is expressible. Closing it means a dispatcher identity that
survives across processes — a token minted at `serve` and carried by every
`append`, or a lease refreshed by the write itself rather than by a heartbeat.
Either is a protocol change and wants its own decision record.

## [0.11.2] — 2026-09-11

A patch. The bundled skill had drifted behind the server it drives, and the
symptom was visible from the outside: a room that gets created, then waits for a
second command to be populated, then retells itself into the chat.

### Fixed

- **The skill no longer narrates the room into the conversation.** Step 5 of the
  turn loop ordered a report after essentially every substantive exchange, with
  quotes. That was right when a chat message was the only way to see a room.
  roomyx exists now: the owner watches the transcript live, with scrolling,
  search and per-participant filtering, so the retelling is the same text twice
  on top of whatever else that conversation was for. Appending the turn to the
  log *is* the report. Three things still reach the chat, one line each — goal
  met, stuck and needs an owner decision, participant lost — plus a full answer
  whenever the owner asks for status.
- **Setup is one uninterrupted sequence.** It used to create the log and then
  wait to be told to populate it, turning one instruction into three and leaving
  a room that exists but is empty. It now casts the room and hands back the room
  ID and the attach command as its whole reply.
- **The skill names the tools this project built for it.** It mentioned
  `room.post_owner_command` once and `room.get_delta_for`,
  `room.get_pending_owner_commands` and `room.ack_owner_command` not at all, so
  the delta was re-derived by hand on every turn and an owner command posted
  from the TUI went into a queue nobody was told to read. Nothing failed — a
  stale skill still produces a working room, just a worse one, which is why it
  went unnoticed.
- **`roomyx serve` no longer passes an argument that was always discarded.**
  `writerLeasePath` was computed on every start, and `serve()` takes the lease
  only when an `onOwnerCommand` callback is present — which the CLI never
  supplies. It read like a lease was being taken and none ever was.

### Added

- **The dispatcher may be a background subagent**, so a room stops occupying the
  chat for as long as it runs. Verified rather than assumed: a subagent has the
  `Agent` tool loaded, can reach `SendMessage`, and a nested spawn was confirmed
  to work.
- **A test pins the skill against the server**: the four dispatcher-facing tools
  must be named, and the hand-composed delta and the per-exchange chat report
  must stay gone.

### Known, recorded rather than fixed

There are two dispatcher models and only one is expressible. An embedder
dispatches in-process and can hold the writer lease; an *agent* dispatches by
running `roomyx serve` and writing with `roomyx room append`, a different
process each time. Making the CLI declare a dispatcher was tried and reverted:
the lease would sit with the server while the writer is elsewhere, so the
dispatcher would be refused from its own room. Until that is decided, the D-18
writer guard does not engage for the agent workflow.

## [0.11.1] — 2026-09-10

### Added

- **`roomyx setup`** — the machine-wide half of `roomyx init`, for when there is
  no project yet. Same picker, narrowed to the rows that land on the machine
  (the skill for each runtime, and the persona library under `~/.roomyx`), and
  it writes nothing into the working directory. This is what to run straight
  after installing from npm: an npm lifecycle script cannot ask, because npm
  runs one with no terminal in CI, `npm ci` and Docker, and skips it entirely
  under `--ignore-scripts`.
- The persona library is ticked in `setup` and unticked in `init`, and the
  difference is the point: in a project the machine-wide copy duplicates one the
  project already gets and the skill prefers, but `setup` has no project copy to
  fall back on.

### Fixed

- **`done` on a plan item meant two things at once.** It meant "already
  installed", and also carried the persona file count — so a caller asking "is
  this already there?" read `87 files` as yes. `roomyx setup` was that caller,
  and it silently stopped ticking the persona library. The count moved to
  `detail`, where a description belongs.
- **`buildPlan({ home })` was honoured by the persona rows and ignored by the
  skill rows**, which read `homedir()` inside the runtime table. A test
  asserting "nothing here lands outside this directory" was passing against the
  real `~`. The home is a parameter now, and the test means what it says.

## [0.11.0] — 2026-09-10

A minor, for the reason D-13 gives: `room.get_state` now returns a **changed
result for a caller who asked for nothing different**. The log format also gained
an optional field and two message kinds, which is additive on its own.

### Added

- **A room's state can change.** `goal_edit` and `add_participant` are message
  kinds carrying the change in a new optional `change` field, and
  `room.get_state` folds them: the header, then every edit in `seq` order, last
  one winning. Before this, a room's state was its first line and nothing else —
  so `goal_edit` and `add_participant` had **nowhere to land**, and
  `updated_in_round` / `updated_by` sat in the schema with nothing writing them
  since the format was defined.
- `room append --json <envelope>` accepts `change`, so an edit can be posted the
  same way any other message is.

### Notes

- **The edit is a message, and that is the point.** The header cannot be
  rewritten (append-only) and cannot be followed by a second one (every line
  after the first must be a message, or the room becomes unreadable forever). A
  message is therefore the only representation available — and because it is a
  message it lands in the transcript, which is where this project already puts
  state changes so a person can see them.
- **Reading is a fold, never a rewrite.** The file keeps the contract the room was
  created with; bytes and mtime are untouched by any read. A test asserts both.
- **The body stays prose.** `"raise the pass mark to 85"`, with the structure
  beside it in `change` — a JSON blob in the message pane is unreadable.
- **An edit kind with no `change` is a valid message that is not an edit**, and
  the fold skips it. Making that ill-formed would have invented a new way for a
  log to become unreadable, which is the one thing this format cannot afford.
  A `change` whose `type` does not match its kind *is* ill-formed and is refused
  by the writer.
- **Known divergence, recorded rather than fixed:** `archiveRoom` summarises a
  closed room from its header, so `rooms history` shows the goal the room was
  *created* with, not the one it ended with. Deciding which of those the index
  should record is a follow-up.

## [0.10.3] — 2026-09-10

A patch. A new read tool, and no existing response changes.

### Added

- **`room.get_delta_for(agent_id, since_seq?)`** — what a participant has not
  seen, by the convention the dispatcher used to apply by hand on every turn:
  everything after that participant's own last message, excluding its own. The
  rule is not new — `get_agent_detail` has always reported `lastSeenSeq` as the
  maximum of an agent's own `seq` — but the cursor map and the filter were being
  re-derived in a language model's context once per iteration. The answer also
  reports `since_seq` and `cursor_from` (`agent-last-message` or `caller`), so an
  empty delta means "nothing new" rather than "I passed the wrong cursor".

### Notes

- **It is a candidate delta, not a delivery record.** The server cannot see a
  `SendMessage`: it knows a convention about the log and nothing else. The tool's
  description says so, and a test asserts that wording **as a client receives
  it** over the wire, because a string assertion in the tool's own unit test
  cannot see what the wire says. A dispatcher may have failed to send a delta or
  sent one twice, and no field here can tell.
- Its own messages are excluded at any cursor, including an explicit `0` — an
  agent does not need to be told what it said.
- Stateless: the default cursor is derived from the log on every call. A cursor
  the server *stored* would belong to one server instance, and the factory behind
  `serve` runs once per session (the lesson `0.10.0` paid for).

## [0.10.2] — 2026-09-10

### Added

- **The persona library is offered at both scopes in `roomyx init`**, under its
  own heading — "For every project" (`~/.roomyx/personas`) and "In this project"
  (`.roomyx/personas`) — the same machine-wide/project question the skill rows
  already ask. `roomyx personas --global` is the command-line equivalent.
- **The skill now states a lookup order**: `.roomyx/personas/` first, falling
  back to `~/.roomyx/personas/`. A project copy overrides the machine-wide one,
  which is the order every runtime already uses for skills.

The project row is ticked by default and the machine-wide one is not: the
project copy is the one the skill prefers and the one that travels with the
repository, and eighty-seven files appearing under a home directory nobody asked
about is the surprise the default-tick rule exists to prevent.

## [0.10.1] — 2026-09-10

A patch. The skill pointed at a persona directory that only existed in the
project roomyx was extracted from, so a room had nothing to be built out of
anywhere else.

### Added

- **A bundled persona library, and `roomyx personas` to install it.** Fifty
  numbered interview personas — ordinary people in ordinary jobs, one file each
  — plus `founders/`, `tech/` and `panel/` role sets, plus `questionnaire-50.md`,
  a fifty-question interview script for use with any of them. Lands in
  `.roomyx/personas/`, and is offered as a ticked box in `roomyx init`.
- Files that already exist are **skipped, never overwritten** — these ship as
  markdown precisely so you can edit them. `--force` replaces the library and
  moves the previous directory aside as `.bak-<timestamp>`, rather than merging
  into it: one rename is reversible, eighty-seven backups are noise.

### Fixed

- **The `startup-room` skill no longer sends an agent to a path that does not
  exist.** It read "use the persona profiles, e.g. `arena/roles/**/*.md`" —
  correct only inside the repository roomyx came out of. It now names the
  bundled library and says how to install it.

### Note

The package grows by about 400 KB. The 50-criteria scoring rubric was already
carried inside the skill; the personas are the other half of the same kit.
Reasoning, and what it costs, in decision D-19.

## [0.10.0] — 2026-09-10

A minor, because it is breaking: `room.post_owner_command` answers with a status
instead of a boolean, and `onOwnerCommand` returns one. In `0.x` the minor
position is the breaking position (D-13).

### Fixed

- **An owner command actually reaches the room.** It used to be handed to
  `onOwnerCommand` — a JS function supplied by whoever embeds the server — and
  discarded when there was none. A model-driven orchestrator spawns
  `roomyx serve` as a child process and cannot inject a function into it, so for
  the consumer this feature exists for, the answer was always "no dispatcher is
  attached" and the veto went nowhere. `prd.md` R5's criterion had no measurable
  form because nothing was ever held anywhere.

### Added

- **A per-room owner-command queue**, created by `serve()` and shared by every
  session. It is created there and not inside the server factory because that
  factory runs **once per MCP session**: state built inside it belongs to one
  client, so a command posted by the TUI would be invisible to the session that
  has to act on it.
- **`room.get_pending_owner_commands`** — what nobody has acknowledged, oldest
  first. The dispatcher reads it on its next turn and writes the log line itself:
  the server holds a queue, not a pen (D-01).
- **`room://owner-queue`** — the same set as a resource, which is the shape a
  host can subscribe to later.
- **`room.ack_owner_command`** — settles one command, so "pending" keeps meaning
  something. An unknown or already-acknowledged id is **refused**, because a
  dispatcher told "acknowledged" about a command it never held stops looking.

### Changed

- **The post response is `{ id, status, reason? }`, with `status` one of
  `queued` | `accepted` | `refused`.** `accepted: boolean` could not express the
  distinction that matters: a command held for a dispatcher that has not read it
  yet is not the same as a command nothing will ever act on, and `false` meant
  both. `queued` is the normal answer for a bare `serve`.
- **A handler that answers settles the command** rather than leaving it queued.
  Two deliveries of one veto — once to the handler, once to whoever reads the
  queue — is worse than one delivery to a stub the embedder wrote itself.
- **The queue is bounded (32 unacknowledged).** The server lives as long as the
  room and a room runs for hours, so a queue nothing drains grows for as long as
  somebody keeps posting. A full queue refuses the next post and says how many
  are waiting; a refusal an operator can read beats a leak nobody measures.
- **The TUI shows three sentences, not two.** `queued` reads as a state, not as
  a failure — showing the feature working as the feature failing is the mistake
  this wording exists to avoid.

## [0.9.0] — 2026-09-10

A minor, because it is breaking: `room.get_transcript` returns an object where it
returned a bare array. In `0.x` the minor position is the breaking position
(D-13).

### Changed

- **`room.get_transcript` pages, and says whether it paged.** The response is now
  `{ messages, has_more, next_seq }`. A cold attach at `since_seq: 0` used to ship
  the entire transcript as one text block — 3.8 MB in the room the backlog
  measured — and the consumer on the management path is a language model, so that
  is not slow CPU, it is a context window. Pass `next_seq` back as `since_seq` to
  continue.
- **The default is bounded (200).** An opt-in limit would have left every
  existing caller shipping the whole room, which is the caller the problem was
  measured on. A bare array could not express "there is more", and a truncated
  list that looks complete is the defect this project keeps re-filing — hence the
  object rather than a silent cap.
- **`roomyx-client` reads the page and its cursor.** The polling loop takes
  `next_seq` from the response instead of computing `max` over what arrived: the
  server knows which messages it actually sent, and a bounded page means "the
  last seq I received" and "the cursor" are the same number only by luck.

### Fixed

- **The status bar shows the goal's threshold.** The room is goal-driven and its
  goal is a number to cross; the line carried the goal statement and not the
  number, so a reader could not tell how close the room was. A goal that states
  no threshold gets no invented one.
- **Over-long status lines are clipped with a marker instead of cut by the pane
  edge.** With `wrapMode: "none"` on a `height: 1` row, a truncated goal read as
  a short goal — and an owner command's answer stopped mid-word: a real veto
  against a dispatcher-less room ended at "…the command. A". Both the goal line
  and a notice now end with the client's own `…` marker.

## [0.8.2] — 2026-09-10

A patch. Closes the backlog's S3 and corrects two documents that described a
package this is not.

### Fixed

- **The staged skill is synced, not copied once.** `roomyx init` copied
  `.roomyx/skills/startup-room/SKILL.md` when it was absent and did nothing when
  it was present, so after a package upgrade the staged copy kept the old text
  forever — no hash, no backup, no warning. Guarded with `existsSync` it had
  stopped clobbering hand edits and started going stale silently instead. It now
  goes through `syncSkill`: the copy is refreshed when it is still ours,
  left exactly as it is when it has been hand-edited or was never recorded, and
  in that case `init` says so instead of staying quiet. A re-run that changes
  nothing writes nothing — a backup of an identical file once per run would bury
  the backups that matter.

### Changed

- **`docs/roomyx/improvement-backlog.md` no longer prescribes `--force`.** Its
  R3 definition of done still read "`--force` overrides", describing a flag
  0.8.0 removed. An amendment records what the refusal actually depends on now
  — `dispatcherAttached`, the writer lease, and `--take-over` for a writer that
  is provably gone — and marks the old sentence as history rather than
  instruction. The backlog is the document an implementer works from.
- **`room.post_owner_command` is documented as implemented *and unreachable for
  the consumer it was designed for*.** Both files now say it: the tool is
  registered, tested and answers correctly, and its handler is a JS function
  that the orchestrator spawning `serve` as a child process cannot attach, so a
  bare `roomyx serve` answers `accepted: false`. "Implemented" without that
  distinction reads as "this works for you", which is the misreading a status
  field exists to prevent. D-18 item 6 closes the gap.

## [0.8.1] — 2026-09-10

A patch. Found by triaging the action list against the code: this defect had
been sitting in the backlog, unscheduled, with a victim it names itself.

### Fixed

- **A room that does not answer within the liveness probe's 500 ms is no longer
  deleted from the registry.** The check returned `state | undefined`, and
  `undefined` had to mean both "I could not reach it" and "the process is gone" —
  so the caller resolved the ambiguity destructively: `undefined → false → prune`,
  plus a history record claiming the room had ended. A room that was merely slow,
  or `SIGSTOP`ped, or on a loaded machine, was silently removed while it was
  still serving. The pid check does not catch it: `process.kill(pid, 0)` succeeds
  for a stopped process.

  Liveness now answers `live`, `gone` or `unknown`, and only `gone` deletes
  anything. `gone` requires evidence about *this entry* — a registered pid that
  is not running, or a server that answered and named a different log than the
  entry claims.

### Added

- **`roomyx rooms list` shows a room that did not answer instead of omitting it**,
  marked `did not answer — still registered`. It used to print `No live rooms.`
  about a registry that had one, which is how a serving room came to look like no
  room at all. An empty registry still prints exactly that sentence.
- **`listRoomsWithLiveness()`** returns `{ live, unconfirmed }`. Everything that
  decides *what to attach to* keeps reading the confirmed list, so a client never
  auto-attaches to a room that did not answer.

### Notes

- The known limit is stated in the code rather than left to be discovered: a pid
  reused by an unrelated process keeps its entry in `unconfirmed` until something
  answers on that port. That is why the pid is a pre-filter and not the assertion
  — and it is strictly better than deleting a live room, which is the trade this
  release makes deliberately.
- `prune: false` (the MCP surface) still prunes nothing. The load-sensitive half
  of that argument is now structural: a probe that times out returns `unknown`,
  and `unknown` is never pruned even when pruning is asked for.

## [0.8.0] — 2026-09-10

A minor, because it is breaking: `roomyx room append --force` is gone. In `0.x`
the minor position is the breaking position (D-13), and this one removes a flag
from a documented workflow.

### Changed

- **`room append` refuses only when a writer is actually there.** The old guard
  treated "a room answers on this path" as "someone is writing into it", which
  is false for every room served by bare `roomyx serve` — so `--force` was the
  documented way to do ordinary work, and the guard guarded nothing.
  `room.get_state` now reports `dispatcherAttached`, and a server with a
  dispatcher holds a writer lease beside the registry. A live room with no
  writer needs no flag; a live room with a live writer cannot be overridden at
  all, and the refusal names its pid.

### Removed

- **`roomyx room append --force`.** Replaced by `--take-over`, which writes only
  when the room is live but its writer is gone (its lease is stale or absent) —
  the one case the old flag was really for — and records the take-over in the
  log as a `status` message, because a room written by hand while its writer was
  absent must not read afterwards as supervised. The bundled `startup-room` skill
  no longer teaches any override.

### Added

- **`room append --json <envelope>`** writes one whole envelope, so a body
  containing quotes or newlines no longer depends on the caller assembling JSON
  by hand. An unknown key is refused rather than ignored: `seq` is the writer's.
- **`room append --body-file <path|->`** reads the body from a file, or stdin.
- **`room append --many`** writes a JSONL batch from stdin with consecutive
  `seq`, all of it or none of it — half a batch would silently drop a turn from
  the middle of a conversation.
- **`room.get_state.dispatcherAttached`** states whether anything is dispatching
  into the room. Optional, so an older server's absence is not mistaken for a
  `false`.

### Notes

- The room log's format is unchanged: the take-over trace uses the existing
  `status` kind, and the lease is a separate file that lives beside the registry
  rather than beside the log, which travels with the repository. One lease per
  **room**, keyed by the log's path: a project runs several rooms at once, and a
  single shared lease made the first room's writer refuse writes to the second's
  log.
- `--take-over` does not displace a live writer. A room that reports a dispatcher
  attached refuses until that server is stopped, because "the writer's loop hung
  while its server kept answering" is not distinguishable from "the writer is
  working" from outside — and guessing in that direction is what the old `--force`
  did. The refusal says which of the two reasons applies and what to do.
- The server still never writes the log. This release gives it a lease, not a pen.

## [0.7.2] — 2026-09-10

A patch. Found by reading a real room log: the reply structure the log schema
exists to record was, in the pane that displays it, a number.

### Fixed

- **A reply names the participant it answers, instead of a sequence number.**
  The tag read `answer re #4` — a number the client never resolved to a speaker,
  neither in the pane nor in the file `w` writes out. In the log this was
  measured against, four of nine messages reply and two of them answer the same
  message, so two rows rendered as identical, unresolvable tags. The pointer now
  reads `answer -> Inés "..."`, carrying a short clipped quote of the parent.
- **The kind and the reply pointer no longer vanish when a header is
  collapsed.** Both were drawn inside the header, which is suppressed for
  consecutive turns by one speaker, so a second turn looked exactly like a plain
  continuation. Because the run was computed over the visible list, filtering to
  one participant could also *hide* a tag that was there unfiltered.
- **`/` finds a row by the text its pointer shows.** The tag is on screen and
  the search haystack did not include it.

### Notes

- Rendering only: no MCP tool surface, CLI flag or room-log format changed.
- The pointer uses an ASCII `->` and `...` rather than `→` and `…`, which are
  East-Asian-ambiguous: their width depends on the reader's terminal, and a
  wrong guess shifts the whole wrapped row.
- The tripwire in `test/client/wrap-defect.test.ts` is untouched and still
  failing as designed.

## [0.7.1] — 2026-09-10

A patch. Found while writing setup prompts for an operator: following the
bundled skill produced a room that could not be attached to, and nothing said
why.

### Fixed

- **`roomyx serve` refuses a log it cannot read, instead of becoming an
  invisible room.** It used to bind a port, print a room ID and an attach
  command, and only then fail on every tool call. Because the liveness probe
  reads a throwing `room.get_state` as "not this room", `roomyx rooms list`
  answered **"No live rooms"** about a server that was running, and the client
  refused to attach to the id it had just been handed. The log is now read once
  before anything is bound, so the failure is a sentence naming the file and the
  line.
- **A missing log is a sentence, not a stack trace.** `roomyx serve nope.jsonl`
  printed a raw `ENOENT` with a stack. It now says what is missing and the one
  command that creates it — a typo'd path being the most ordinary way to get
  there.
- **The bundled `startup-room` skill told dispatchers to keep the transcript in
  markdown, which roomyx cannot read.** The section that added roomyx was
  written without reconciling the format, so an agent following the skill
  produced a `.md` log and a room that would not serve. It now creates the log
  with `roomyx room new` (JSONL) and appends with `roomyx room append --force`,
  and says why `--force` is right there: the dispatcher *is* the single writer
  the guard exists to protect, and roomyx cannot tell that from outside. The
  markdown convention remains, for when roomyx is not available.
- The skill also now tells the dispatcher to mention `roomyx rooms history` and
  `roomyx-client --archive` when a room ends, so the owner knows a closed room
  can still be reread.

## [0.7.0] — 2026-09-10

A minor, because two things an existing caller relied on changed. The feature is
that `roomyx init` now finishes the job instead of leaving you a staged file no
runtime reads.

### Changed — breaking

- **`roomyx skills sync --target all` now writes nine files, not three.** The
  runtime table grew: Cursor and Grok were added, and every one of the four
  agents now has a project-scoped location as well as a user-scoped one. `all`
  genuinely means all, so a caller who typed it before now reaches more places.
  If you wanted the old set, name them: `--target claude`, `--target codex`,
  `--target keryx`.
- **`roomyx init` is interactive on a terminal.** It used to scaffold `.roomyx/`
  and exit. It still does exactly that through a pipe, in CI, or with
  `--no-interactive` — so nothing scripted changes — but on a terminal it now
  shows what it can do and waits for you to pick.

### Added

- **An init picker.** Skill targets for Claude Code, Codex, Cursor, Grok and
  keryx, at both scopes, each showing the exact path it would write. Arrows or
  `j`/`k` move, Space ticks, Enter installs, `q` cancels. Nothing is written
  until you submit. Boxes start ticked only where the answer is not in doubt —
  a runtime whose directory exists on this machine, a project that already uses
  that runtime — because a default tick must never surprise you with a file.
- **Three more things init offers**, all opt-out in the same list: the room-log
  directory `config.json` has named since the first release and nothing ever
  created; `.gitignore` lines for the registry and lockfiles (the room logs are
  deliberately *not* ignored — the transcript is the point); and registration of
  the roomyx MCP server in `.mcp.json` and `.cursor/mcp.json`.
- **`roomyx mcp --stdio`.** The transport an MCP client actually spawns. This is
  what init registers: an HTTP URL would name a port nothing is listening on
  until you remember to start a server, so the registration would be broken by
  default. Over stdio the client owns the lifetime and there is no port.

### Fixed

- **`roomyx init` no longer leaves you with a skill nothing can see.** The
  staged copy under `.roomyx/skills/` is not a directory any runtime scans, and
  installing was a separate command nothing pointed at. Reported from a real
  install: package installed, `init` run, agent still blind.
- Two list-rendering defects found by the tests while writing them, both
  width-dependent: the label column pushed the "replaces" warning off a
  40-column pane, so a row about to overwrite a file read like a fresh install;
  and a plan taller than the terminal drew the hint line through the bottom
  border.

## [0.6.3] — 2026-09-10

A patch: closed rooms are now remembered and can be reread. Purely additive —
nothing removed, no default changed — so `^0.6.0` gets it automatically.

### Added

- **`roomyx rooms history`** — the rooms that have closed, newest first, with
  the goal each had, how many people and messages, and where its log is.
- **`roomyx-client --archive`** — the same list as a picker; Enter opens the
  highlighted room read-only.
- **`roomyx-client --open <logPath>`** — reread one closed room directly. No
  server, no polling: the log is a finished file, read once. Scrolling,
  per-participant filtering, search, export and help all work exactly as in a
  live room. The owner command does not, and the footer no longer prints its
  key when there is nobody to send it to.
- **A closed room is recorded in two places, not one.** `roomyx serve` writes
  its history entry on shutdown; a room killed by a signal no handler runs for
  is recorded instead when `roomyx rooms list` next finds it gone. Without the
  second, the rooms most worth rereading — the ones that crashed — would leave
  no trace at all.

### Note on what is stored

`.roomyx/rooms/history.jsonl` is an **index, not an archive of copies**. It
records what a room was and *where its log is*; the transcript stays where you
put it and is never duplicated. A room log is append-only and is the single
source of truth for what was said (D-01a) — a copy would be a second one, and
an append to the original would leave the two disagreeing with nothing
recording which is current. The cost is that a log you move or delete is gone;
the list says so, with a `!` at the front of the row, which a shadow copy could
never have told you. Reasoning in full: decision D-14.

One behavioural consequence worth stating: `roomyx rooms list` now appends to
that file when it prunes a dead room. The MCP surface still does not — it asks
for no pruning, so "the network surface only reads" stays exactly true.

## [0.6.2] — 2026-09-10

A patch: two reader fixes a fuzzer found, and three testing harnesses. Nothing
removed, no default changed — `^0.6.0` gets it automatically.

### Fixed

- **A log line that is not valid JSON now says which file and which line.** It
  threw a bare `SyntaxError: Unexpected token` — no path, no line number — from
  inside the one function whose purpose is to say
  `Invalid "message" line 12 in /path/room.jsonl`. Found by fuzzing: of two
  thousand damaged logs, every unparseable one refused without naming what it
  had refused.
- **A byte-order mark no longer makes a room unreadable.** Editors add one, it
  is not part of the JSON, and it made the first line unparseable — which meant
  the whole room.

### Added

- **`bun run soak`** — a soak harness. The three worst defects this project
  shipped were functions of volume over time and invisible to a unit test by
  construction. It compresses the clock by poll count rather than wall time, so
  an hour of a live room costs a minute, and asserts trends rather than
  thresholds.
- **`bun scripts/fuzz-log.ts`** — fuzzes the log reader, which is the single
  funnel all three read tools go through. Asserts that it terminates, that every
  refusal names the file and the line, and that anything the writer accepts the
  reader loads.
- **`bun scripts/replay.ts <room.jsonl>`** — replays a real recorded room
  through the real view at several widths and checks what reached the screen.
  The rendering defects that shipped were all content-dependent and every one
  survived a suite whose fixtures are three short ASCII messages.

### Known

- The wrap defect is **not synthetic**. Replaying a real nine-message room at
  width 80 — the most ordinary terminal width there is — loses the final letter
  of `continuation` every time; at 60, 100 and 140 it is intact. Still not
  worked around, for the reason recorded in `test/client/wrap-defect.test.ts`.

## [0.6.1] — 2026-09-10

**A patch, and the first release numbered by the rule rather than by feel.**
Nothing here is breaking — no export, command, flag or tool parameter is gone,
no default changed under a caller — so it takes the patch position and every
`^0.6.0` dependant gets it automatically. Under the old habit this would have
been `0.7.0`, which would have reached nobody without a manual bump. See
[`docs/roomyx/versioning.md`](docs/roomyx/versioning.md) and D-13.

Everything below is a defect that 0.6.0's own fixes introduced, or a
verification claim about them that turned out to be false. Both classes were
found by review rounds run *against the fixes* rather than against the code
they fixed — the class that is systematically under-found, because a fix
arrives framed as an answer and gets read as one. Full record in
[`docs/roomyx/fix-round-2026-09-09.md`](docs/roomyx/fix-round-2026-09-09.md).

### Fixed — regressions 0.6.0 introduced

- **`roomyx mcp` worked once and then went dead.** The idle session sweeper
  reasoned from roomyx's own TUI, which polls every second, and applied that to
  clients whose next call comes when a model decides to. Measured: connect, call
  a tool, idle 95 seconds, and the next call fails permanently — the SDK client
  never clears its session id on a 404 and never re-initialises. Eviction is
  one-way, so the window now means *certainly* gone, not probably.
- **A persistent tool error was appended to the transcript once per poll** —
  about eighty identical lines a minute, each allocating a renderable that was
  never freed, which is the pool exhaustion 0.6.0 fixed elsewhere arriving
  through a different door. Reported once per distinct message now.
- **A request carrying no session id still minted an untracked transport.** The
  404 added in 0.6.0 closed the half where a *wrong* id was supplied and the
  comment claimed both. (The unbounded memory growth this was filed under does
  not reproduce — 400 such requests retain the same heap either way. The
  mechanism was real; the leak was not.)
- **A stopped client could not be restarted.** `stop()` cancelled the pending
  reconnect but left the handle set, and that handle is the single-flight token.
- **Every transcript export was refused in a container with no working
  directory.** The containment check compared a value to the expression that had
  produced it, and its other half inverted at the filesystem root — so the
  message said the working directory had been escaped when nothing had.

### Fixed — the rest of the review

- `--acknowledge-non-loopback` binds a host the rebinding guard will now accept.
  It bound the address and then refused every request arriving at it.
- The unknown-session 404 is Host- and Origin-checked like every other response.
- `roomyx.rooms.list` no longer prunes the registry, so the MCP surface only
  reads. It is a network-triggered write with a load-sensitive 500 ms probe
  behind it.
- Liveness identifies the room. `room.get_state` carries `log_path` and the
  probe compares it, so a recycled port can no longer resurrect a dead room. A
  server without the field is treated as *not shown to be a different room*,
  because wrongly pruning a live room costs more than keeping a stale one.
- `roomyx init` no longer clobbers a hand-edited staged skill; the duplicate
  `ManagementServeOptions` is gone; `--toString` is refused like any other
  unknown flag; the search counter no longer prints `0/N`.

### Fixed — tests that were not holding what they claimed

Found by mutation: remove the fix, require the test to fail.

- The first-message fix, the client's shutdown ordering, the roster
  skip-rebuild, the client's session release, and the server's shutdown
  re-entry guard **all survived their own deletion** with the suite green. Each
  is pinned now, and each pin was itself checked by mutation.
- Two testable units came out of code no test could reach — `runClient` and
  `cli.ts` both refuse to be imported — so the ordering and the re-entry guard
  are asserted directly rather than inferred from a subprocess.
- A raw NUL byte made one test file binary to git and invisible to ripgrep, so
  the project's own mandated search path reported a fix as untested.
- Fixed sleeps standing in for conditions are predicate waits, through one
  shared helper. The four that remain are two hang detectors and two assertions
  about absence, where a duration is the right instrument.

### Known

- **Neither reconnect mechanism is pinned by a test.** The generation counter
  and the single-flight check can both be deleted with the suite green, and the
  test written to close that gap does not: the full pre-fix shape passes it. It
  is kept for a cheap invariant and labelled in its own header as *not* a
  barrier, because a test that reads as one and is not is worse than none.

## [0.6.0] — 2026-09-09

Two passes over the published 0.5.0: running it by hand and putting ten
screenshots of it in front of four reviewers, then a nine-reviewer read of the
whole repository. The first produced the TUI work below; the second produced
three blockers and thirteen major defects, and its report is
[`docs/roomyx/review-2026-09-09.md`](docs/roomyx/review-2026-09-09.md).

**The version is minor rather than patch because several things are breaking**,
which in `0.x` is where breaking changes go. `Enter` filters the stream instead
of opening a modal and `AgentModal` is deleted; `roomyx.skills.sync` over MCP no
longer takes `yes` or `dryRun`; `syncSkill` now refuses to write unless asked,
so an embedder that relied on the old default gets a refusal rather than a
file; and `RoomClient` loses `getAgentDetail` and `getLastSeenSeq`, `Footer`
loses `setWidth`.

**If you are on 0.5.0 or earlier, upgrade.** Three of the defects below cost
data or a session: a mistyped `--kind` makes a room unreadable forever, an idle
attached client dies of its own accord in about 2.7 hours, and one malformed log
line turns a client into a request storm.

### Added

- **The transcript scrolls, and the arrows belong to it.** `↑`/`↓` by a line,
  `PgUp`/`PgDn` by a page, `Ctrl-U`/`Ctrl-D` by a half, `g`/`G` to the top and
  back to the bottom. The roster keeps its selection on `j`/`k`.

  Before this, no key scrolled anything: the arrows moved the roster, so four
  keypresses on a room taller than the pane moved one caret and left the stream
  apparently frozen. A room that outgrew its pane could not be read back at
  all.

  **`:` opens the owner prompt.** `o` means *open* nearly everywhere and was
  borrowed rather than chosen. It still works and is not documented, so a habit
  from 0.5.0 does not break on upgrade.

  The keymap is now data in `src/client/keymap.ts` rather than an `else if`
  chain inside the keypress handler — which is how it could be wrong without
  being visibly wrong, since there was no artefact anyone could read to answer
  "what keys does this have?". A test asserts no two bindings claim the same
  key, because a first-match-wins resolver silently shadows the loser.

- **A footer, generated from that keymap.** Keys on the right, liveness on the
  left — and the liveness is a fact that *moves*: a message count and the age
  of the newest message. A word that has always said the same thing stops being
  read, which is precisely why a dead room looked like a live one; the header
  differed from a working room by one word in the same ink. When the number
  stops, the silence means something.

  An empty room now says `connected · waiting for the first message` rather
  than showing a void that reads as a hang. Scroll away from the bottom and the
  footer says so and says how to return. On a terminal too narrow for
  everything, hints drop one at a time by usefulness — the first version
  dropped all of them at once, which took the keys away in the two states that
  most need them.

  Shipped in the same change as the rebind on purpose. A footer is a keymap's
  confession: shipping it first would have printed `↑/↓ roster` on the screen
  as documented behaviour, and made the correction more expensive.

- **The transcript has a hierarchy.** A message is a bright speaker name with a
  dim `kind re #n` tag beside it, and the body indented underneath in a dimmer
  ink, with a blank line between turns. Consecutive turns from one speaker
  share a header — a real room had the same nine-character prefix nine times
  running, which hides the one thing a header is for.

  Before this every message was one line, one colour, one weight, and a wrapped
  continuation began at the same column as a new turn, so sixteen messages were
  a single grey wall. The indent is what makes a wrap read as a continuation.

  It costs vertical space: a turn is three rows where it was one, so fewer
  turns fit on a short terminal. The shared headers pay most of that back in a
  room where people speak in runs.

- **The roster gives up its 24 columns below 80.** At 72 columns it was
  spending a third of the terminal on a few short names while the messages
  wrapped to 46. A fixed gutter is also where non-Latin names die — three CJK
  characters are six cells, not three. Below the breakpoint the stream takes
  the full width and the footer says how many participants are in the room;
  widen the terminal and the list comes back.

- **Search, with `/` and `n`/`N`.** Matched case-insensitively against what is
  on screen — the speaker's display name, the kind tag and the body — so
  searching for `Ann` finds messages headed `Ann` rather than every message
  from the id `a`. The footer names the live query and the match position, and
  says `no matches` rather than standing still, because a search that finds
  nothing must not look like one that found something.

- **`?` shows the full keymap,** generated from the same table the dispatcher
  and the footer use. The footer teaches the handful of keys worth permanent
  space; everything else lives here rather than in the source.

- **`w` writes what is on screen to a file** and names it. A terminal is a bad
  place to search and a good place to read. It never overwrites — the next free
  numbered name is used — and a filtered view gets its own file.

- **Connection changes are written into the transcript, not only the footer.**
  A footer repainted at a fixed row, with the cursor parked in another pane, is
  never spoken by a screen reader and never survives a `tee`. A `— disconnected,
  retrying —` line in the stream lands in speech, in scrollback and in the log
  at once.

### Fixed

- **Closing the client no longer dumps a stack trace.** `SIGTERM`/`SIGINT`/
  `SIGHUP` had no handler at all, so killing an attached client tore the
  renderer down underneath a live poll: the poll lost its connection, called
  `handleDisconnect`, and wrote "disconnected" into an already-destroyed text
  buffer — `TextBuffer is destroyed`, ten frames of stack, at someone who just
  closed a window. `q` and Ctrl-C escaped it only because that path happened to
  stop the client first. All four now share one ordered shutdown that stops
  polling before destroying the renderer.

- **Long messages are no longer silently cut.** `message-row.ts` set
  `height: 1` with no wrapping, so every message was clipped at the pane width
  with no ellipsis and nothing to scroll — and what got cut was the end of the
  sentence, which in a room of arguing agents is where the claim is. Bodies now
  wrap on word boundaries.

- **`kind` and `in_reply_to` are displayed.** Both are in `MessageEnvelope` and
  both were written by the dispatcher and rendered by nothing. The
  challenge/answer structure that is the point of the log schema was visible in
  the log and invisible in the viewer of that log. Rows now read
  `Ann [challenge re #1]: …`.

- **A pane holding its first messages before its first layout pass no longer
  drops message 1.** The horizontal scrollbar occupies a viewport row whether
  or not there is anything to scroll, leaving `maxScrollTop` at 1 on a pane
  that is not full, so sticky-bottom scrolled down by one.

  Narrower than [the backlog][backlog] claims, and that correction is recorded
  there: the real client always paints a `[connecting…]` frame before its first
  poll returns, so it never triggered this. No 0.4.0 or 0.5.0 user lost a
  message to it. Fixed because it is one line and a trap for whoever later
  makes the client paint after its first batch rather than before.

### Fixed — from the full-repository review

A nine-reviewer pass over `src` and `test` found three blockers and thirteen
major defects; the report is [`docs/roomyx/review-2026-09-09.md`](docs/roomyx/review-2026-09-09.md)
and the work is flow 001. Every fix below was reproduced before and verified as
a regression barrier after — the fix is removed again and the test is required
to fail.

- **`roomyx room append` could make a room unreadable forever.** The reader
  validated with zod; the writer had only TypeScript types, erased at the CLI
  boundary where `--kind` was cast. `--kind bogus-kind` exited 0, wrote the
  line, and every later read of that room threw — on an append-only log with no
  repair command, while `serve` kept binding and `rooms list` kept calling the
  room live. One schema, in `src/log/schema.ts`, is now imported by both
  directions.

- **An idle attached client killed itself in about 2.7 hours.** `remove()` in
  `@opentui/core` unlinks without freeing, and the roster was rebuilt on every
  three-second state poll whether or not it had changed: five leaked renderables
  a poll against a finite native pool. Detached rows are destroyed, and an
  unchanged roster is not rebuilt.

- **One malformed log line turned a client into a request storm.** `callTool`
  never read `isError`, so a tool error was indistinguishable from a dropped
  transport, and each failing poll scheduled its own reconnect without stopping
  the running loops — 510 connections in ten seconds, measured. Tool errors now
  reach the transcript and the poll continues; reconnect is single-flight with a
  generation counter and backs off to 30s.

- **`roomyx serve` would not exit on a signal while a client was attached** —
  the normal state of a served room. The code that ended the connections sat
  inside the callback that waits for them. Sessions close first,
  `closeAllConnections()` bounds it, `SIGHUP` is handled, and deregistration
  happens after the close rather than before, so a hung shutdown can no longer
  hide a still-served room from the registry.

- **Concurrent `room append` produced duplicate `seq` values.** `seq` is the
  transcript cursor, so a client polling between two colliding writes never
  received the second message. The lockfile that had guarded the registry for
  three rounds now guards the data too.

- **MCP sessions were never released.** Nothing sent the DELETE the SDK needs,
  so every session a server ever accepted was retained — and stayed routable.
  The client terminates its sessions, an unknown session id gets 404 instead of
  a new transport, and an idle sweeper closes what a crashed client could not.

- **A roster id could direct the transcript export outside the working
  directory** while the status bar reported otherwise. The id is sanitised and
  the resolved path is checked against `cwd`.

- **`roomyx.skills.sync` over MCP wrote without the gate its own CLI help
  promises.** `yes` and `dryRun` are off that tool's schema; the gate lives in
  `syncSkill`, computed once and failing closed.

- **A dead room could be resurrected by a recycled port.** `isRoomLive` proved
  only that something answered; the pid in the registry was never read. It is
  now checked first.

- **The help overlay drew into its own border below 20 rows** — the clamp added
  while fixing its height reintroduced the defect it fixed. It fits whatever
  height it is given, and the `? or Esc closes` line is never what gets dropped.

- **A participant name of 23 characters rendered an empty roster row.** Word
  wrapping moved it to a line that `height: 1` clipped, so the whole word
  vanished while `j`/`k` still moved onto the row. Labels are clipped with a
  marker.

- **Three regression tests no longer failed when their fix was removed.** Found
  by mutation, restored the same way: the scrollbar fix is pinned at the
  boundary heights where content exactly fills the pane, and the shutdown
  ordering moved out of `runClient` — which no test can reach — into a unit that
  asserts the order directly.

### Known

- **A word ending exactly at the wrap column loses its last character** —
  `whether scrolling or` draws as `whether scrollin` / `or`, with the `g` gone
  rather than wrapped. Width-dependent: 120 columns is clean, 90 is not. Not
  worked around, on purpose: a one-column right margin makes it disappear at
  60, 72, 108 and 120 and leaves it at 90, which would turn a reproducible
  defect into an intermittent one. `test/client/wrap-defect.test.ts` holds the
  reproduction as a tripwire that starts failing the day it is fixed upstream.

- **Nothing responds to a terminal resize.** Every dimension is read once at
  construction, so a resized terminal leaves the footer off-screen, `PgUp`
  overshooting, and the roster breakpoint stuck at its old answer. Deferred
  deliberately: it is a feature rather than a repair, and it should land with
  the display-cell width arithmetic below, which needs the same primitive.

- **The footer measures code units and calls them columns**, so a CJK
  participant name eats the key hints — including the only on-screen statement
  of how to quit. Deferred with the resize work for the same reason.

- **`room.get_transcript` has no `limit`,** and its consumer on the management
  path is a language model: a cold attach at `since_seq: 0` is the whole log in
  one block. A protocol change deserving a decision record, not a patch inside a
  fix flow.

### Fixed (continued)

- **`room append`'s refusal no longer asks you to assert something false.** It
  ended "Pass `--force` if you know it isn't" — but the ordinary way to meet
  that message is a room served by bare `roomyx serve`, which is genuinely live
  and simply has no dispatcher, so there is no second writer to race. The
  registry records that a room serves a path, not whether anything dispatches
  into it, so the message now says what is known and leaves the judgement to
  the operator.

[backlog]: docs/roomyx/improvement-backlog.md

## [0.5.0] — 2026-09-09

The security release. Every item here came out of a review of the published
0.4.0 that reproduced each finding before recording it; the full list is in
[`docs/roomyx/improvement-backlog.md`](docs/roomyx/improvement-backlog.md).

### Added

- **`roomyx room new` and `roomyx room append`.** There was no supported way to
  create the file `roomyx serve` takes. The only tool that made one was
  `src/cli/seed.ts` — shipped in the package, absent from `bin` and the README,
  and documented only as a call through an absolute path into the global
  `node_modules`. Time-to-first-room is this product's central number and that
  was the path to it.

  `new` refuses to overwrite an existing log. `append` refuses when the
  registry shows a live room serving that path, because that room's dispatcher
  is the log's single writer; `--force` overrides. Recorded as **D-01a**: D-01
  constrains the server, not the package, and the invariant is one writer per
  *live* room.

  `src/cli/seed.ts` is removed, superseded by these.

- **The `bin` entries are Node launchers.** They used to be the TypeScript
  files themselves, carrying a `#!/usr/bin/env bun` shebang. On a machine
  without Bun that failed as `/usr/bin/env: 'bun': No such file or directory` —
  a kernel message with no roomyx text in it, and no way to add any, because a
  shebang is an `execve` dispatch with no slot for a diagnostic.

  `engines.bun` was not protecting anyone either: npm's engine check only ever
  knew `node` and `npm`, so a package declaring `bun: ">=99.0.0"` installs
  cleanly under `--engine-strict`.

  roomyx now says what is missing and where to get it, and exits 1. **It does
  not install Bun** — an install-time network fetch is what installer D-01
  exists to refuse. Nothing is transpiled and `src/*.ts` is still the shipped
  artifact. As a side effect, npm's generated Windows `.cmd` shim now has a
  Node script to wrap rather than a `.ts` file.

- **One argument grammar, and a real `--help` for every command.** The CLI had
  two hand-rolled argv scanners with different semantics and no notion of what
  a flag *is*, so it could not tell a value from a positional, a typo from an
  option, or a number from a switch. Measured against 0.4.0:

  | | did |
  | --- | --- |
  | `serve --port 0 room.jsonl` | served a file literally named `--port`, on the default port |
  | `serve --help` | **started a server** and minted a room ID |
  | `serve room.jsonl --port` | listened on port 1, via `Number(true)` |
  | `serve room.jsonl --port abc` | `NaN`, so a silent ephemeral port |
  | `skills sync … --dryrun` | ignored the typo and did the opposite of the ask |
  | `roomyx --help` | printed usage to stderr and exited 1 |
  | `rooms list --registry X` | read the default registry and reported on it |

  Flags are declared per command now. Unknown ones are refused with a
  did-you-mean, missing and non-numeric values are refused, `--help` exits 0 on
  stdout, a bad command exits 1 on stderr, and `--` ends flag parsing.

### Changed — breaking

- **`Enter` filters the stream instead of opening a modal, and the modal is
  gone.** `AgentModal` could not be scrolled, did not compose with search, cost
  a keypress to leave, and was pinned at `top: 2, left: 2` — so, being 70% of
  the terminal wide, it lay across the roster it had been opened from and left
  a selection arrow pointing at a name it had covered.

  Filtering shows the same data from the transcript the client already has, in
  the pane the reader is already in, and `Esc` clears it. The server's
  `agent.detail` tool is unchanged; the client no longer needs it to answer
  "show me this participant".

### Removed — breaking

- **`roomyx.skills.sync` no longer accepts `targetPath`.** The MCP tool took a
  literal path and passed it to the writer, which made it an arbitrary-path
  file writer on an unauthenticated loopback port. Reproduced: a cross-origin
  request wrote the bundled skill over a file of the caller's choosing, with
  the directory created for it.

  **If you were using it:** pass `target` instead — `claude`, `codex`, `keryx`
  or `all`. If you were embedding `serveManagement()` and relied on a literal
  path, note that `keryx` resolves project-locally and `ManagementOptions` now
  takes a `cwd` to control what "project" means. The **CLI** keeps its
  literal-path escape hatch (`roomyx skills sync --target /some/path`), because
  that is the operator on their own machine. The network surface does not get
  one.

### Security

- **DNS-rebinding protection is on for both servers.** Before this, an
  `initialize` carrying `Origin: https://evil.example` and
  `Host: roomyx.attacker.test` completed the handshake and could call tools —
  so any page in a tab the operator had open could reach `roomyx serve` and
  `roomyx mcp` cross-origin. D-06 reasoned that loopback binding made the
  threat local; it does not constrain a browser. Recorded as **D-06a**.

  This is not authentication, and D-06's no-token decision stands. The guard
  stops browsers. A local process sends no `Origin` and passes, which is the
  trust boundary D-06 drew on purpose.

- **`@modelcontextprotocol/sdk` floor raised to `>=1.25.0`,** as part of the
  guard rather than as dependency hygiene. Measured across thirty releases: the
  guard appears in 1.13.3, but before 1.24.0 it rejects requests with no
  `Origin` header — which is every request roomyx's own client and liveness
  probe make. Option forwarding to this transport begins at 1.25.0. Leaving the
  range at `^1.0.0` would have shipped a guard that silently does nothing on a
  fresh install.

### Fixed

- **The release job installs with `--frozen-lockfile`,** matching CI. It used to
  resolve freely, so a release could ship a dependency version CI never tested —
  with provenance attached to a tree nobody verified.

- **The release smoke test can now fail.** It ran
  `roomyx --help > /dev/null 2>&1 || true`, discarding the output, the exit code
  and then any remaining signal. It passed every release while `--help` was
  exiting 1 — reporting success on a defect it was standing next to. It now
  asserts that the packed, installed artifact runs `--help` with exit 0 and
  reports a version equal to the tag. The second half is stricter than the
  manifest check beside it: that one compares what the repository says, this
  compares what the artifact says when it runs.

- **The management server closes its sessions on shutdown.** The HTTP transport
  had been written twice and the copies had drifted; one of them skipped this.
  Both servers now share `src/server/http-transport.ts` (**D-07**).

### Changed

- `ManagementOptions` gains `cwd`, which is what project-scoped skill targets
  resolve against. It defaults to `process.cwd()` — right for `roomyx mcp`,
  wrong for a long-lived server embedded in a host whose working directory
  belongs to someone else.

## [0.4.0] — 2026-09-09

- Owner commands reach the TUI: `o` opens a prompt for veto / constraint /
  add-participant / goal-edit. Against a room served by bare `roomyx serve` the
  answer is an honest refusal — no dispatcher is attached, and accepting a
  command nothing will act on would be a lie.
- The bundled `startup-room` skill is the real methodology with roomyx's steps
  folded in, rather than a placeholder.
- `roomyx --version`.
- `docs/roomyx/testing-story.md`: a walkthrough where every command was run
  against the packed build.

## [0.3.0] — 2026-09-09

- `roomyx skills sync` on the CLI, with named targets (`claude`, `codex`,
  `keryx`, `all`) resolving to each runtime's real skill location.
- `room.post_owner_command` on the server: it forwards to a dispatcher-supplied
  handler and never writes to the log (**D-01**).
- The registry stores an absolute `logPath`. It always claimed to; the code
  stored whatever argv held, so `roomyx serve ./room.jsonl` left a path
  meaningless to a client started elsewhere.
- `roomyx client` and `roomyx mcp` subcommands.

## [0.2.1] — 2026-09-09

- Stop crashing in a project that was never `roomyx init`-ed. `rooms list`
  printed a bare `ENOENT` and `roomyx-client` printed a stack trace, both for
  the ordinary case of "no room has been started here yet". `roomyx serve` was
  worse: it bound its port and only then died registering itself.

## [0.2.0] — 2026-09-09

- `roomyx-client` ships as a binary. The README had promised `roomyx client`
  and a running server printed the same, but no such command existed — the TUI
  was unreachable in 0.1.0.
- README documents the commands, both MCP servers' tools, the `.roomyx` layout
  and the skill-sync refusals, and states that Bun must be on `PATH`.

## [0.1.0] — 2026-09-09

First publish. MCP server over a room log, terminal UI, room registry with
liveness checking, skill-sync, and a management MCP server.
