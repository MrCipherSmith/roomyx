# roomyx privacy policy

roomyx runs on your machine. It has no server of its own, no account, no telemetry and no analytics.

**What it stores, and where.** Room logs, the room registry, room history and the persona library are plain files on your disk: by default under `.roomyx/` in your project and `~/.roomyx/` in your home directory. You can read, move or delete them at any time. Nothing is sent to the roomyx authors.

**Network.** `roomyx serve` listens on `127.0.0.1` only, unless you pass `--host` together with `--acknowledge-non-loopback`. The room's MCP server is protected by a per-room token kept in the registry file (written with mode 0600). roomyx itself makes no outbound requests.

**The agents you run.** Participants in a room are subagents of your own AI coding assistant (for example Claude Code). What they read, fetch or send is governed by that assistant, its model provider and your settings, not by roomyx. If a room's participants browse the web, they do so through your assistant's tools.

**Installing.** Installing the plugin or the npm package downloads it from the registry you install from (the Claude plugin marketplace, GitHub or npm), under that service's terms.

Questions: https://github.com/MrCipherSmith/roomyx/issues
