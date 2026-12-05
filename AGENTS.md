# ARTE, a pivi app

This is an app for pivi, a TV box. It is a small program that the pivi host runs in a sandbox and
talks to over JSON-RPC on stdin/stdout. It sends data (home cards, screens as a tree of nodes)
and answers requests. The host renders everything.

**Read `node_modules/@pivi/sdk/skills/pivi-app/SKILL.md` first.** It is the guide to building a
pivi app, and `node_modules/@pivi/sdk/skills/pivi-app/references/protocol.md` is the exact
protocol. The comments in `node_modules/@pivi/sdk/src/*.ts` are the specification of every field.

## Files

- `manifest.json`: what the app is, which features it implements, and which hosts it may reach
  (`network.domains`). Every host the app contacts must be listed, or it fails silently in pivi.
  `www.arte.tv` serves the catalogue pages, `api.arte.tv` the player configuration and images
  come from `api-cdn.arte.tv`; the streams live on `*.akamaized.net`.
- `main.ts`: connects the app to pivi with `defineApp`: the home catalogue, search, and the
  playback session (a card's sessionId is the ARTE program id, which `resolveStream` maps to the
  player configuration). The edition (fr, de, en, es, it, pl) follows pivi's locale.
- `api.ts`: ARTE through the same two doors its website uses: the server-rendered catalogue
  pages of www.arte.tv and the player configuration of api.arte.tv, which yt-dlp and streamlink
  also use. The version voiced in the browsed edition is picked by scoring the stream version
  codes the way yt-dlp's ARTE extractor does. The endpoints and shapes were verified against
  the live site.

## What is implemented

The home catalogue page, search, and playback: the player configuration's HLS master plays
through pivi's player with its variant heights as the quality picker, livestreams (like the
ARTE live channel) play as live, and everything is anonymous. Switching pivi's language
switches the edition.

Not implemented: category pages beyond home (ARTE's category cards are not part of the home
page's HTML), subtitle tracks (ARTE burns most subtitles into its streams and hides the rest
inside the HLS playlists, which pivi's player does not read), collections (RC- programs like
series), sign-in (ARTE has no account).

## Commands

- `bun install`
- `bun run dev`: run the app against a fake pivi host. Try `status`, `dashboard`, `screen main`,
  `domains`, `problems`. `bun run dev -- --exec "domains"` runs commands once and exits non-zero
  when the host would reject something.
- `bun run validate`: static checks. `bun test`, `bun run typecheck`.
- `bun run image`: bundle the app and build its image from `Containerfile` with buildah
  (or podman).
- `bun run publish -- <registry>/<repository>`: build and push to any OCI registry, tagged with
  the manifest version and `latest`.

## Tools for agents

`pivi-app mcp` serves the dev harness as MCP tools (validate, start, status, screen, event,
stream, domains, problems, logs, build), registered for Claude Code in `.mcp.json`.
`bun run dev -- --preview` also shows the screens in a browser.

## Rules

- The app is bundled into one file with tsdown and runs on Node (`Containerfile`), and
  `bun run dev` runs that same bundle on Node. Use web standards and `node:` built-ins: no
  `Bun.*`, no `Deno.*`. Bun is the package manager and test runner, not an API.
- Never write to stdout: it is the protocol channel. Use `app.log` or `console.error`.
- Declare a feature for every handler you add, and add every contacted host to `network.domains`.
- Run `bun run dev` and check `problems` and `domains` after every change that touches the network
  or what the app publishes.
