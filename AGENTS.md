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
  `api.arte.tv` serves the catalogue (EMAC) and the player configuration, `www.arte.tv` the HTML
  pages read when EMAC fails, images come from `api-cdn.arte.tv` and the streams and subtitles
  from `*.akamaized.net`. `storage` keeps the recent searches.
- `main.ts`: connects the app to pivi with `defineApp`: one screen (`browse`) with a sidebar
  (search, home, live, the categories) and a navigation stack for the content (a page, a whole
  row, a collection, search). A video card's sessionId is the ARTE program id, `LIVE` the live
  channel; inside a collection the context is the collection id, which `resolveNext` uses to
  play the next episode. The edition (fr, de, en, es, it, pl) follows pivi's locale.
- `api.ts`: ARTE through the doors its website and apps use, none of which needs a key: the EMAC
  API (`api.arte.tv/api/emac/v4`) for pages, rows, search and collections, the player
  configuration and playlist (`api.arte.tv/api/player/v2`) for streams and episode order, and
  the HLS master for the quality heights and the subtitle files. Pure parsing functions, tested
  against fixtures.
- `i18n.ts`: the app's own words in the six edition languages, and the duration badge.
- `recentSearches.ts`: the last searches, per profile in the storage volume.
- `test/`: `fakeArte.ts` answers the app's requests from `test/fixtures` (shapes as ARTE sends
  them), `app.spec.ts` runs the whole app against it over the protocol and checks every message
  with the host's schemas.

## What is implemented

- Home: the live channel as the hero (what is on now), then a shelf per row of ARTE's home
  page. Rows with more than a shelf shows end in a "Show all" card, which opens the row as a grid
  that loads more pages while it scrolls.
- The categories (series, films, documentaries, current affairs, culture, discovery, history,
  science), each as a hero and its rows.
- Collections (series, magazines): title, description, a Play button and the seasons. Episodes
  play one after another (`resolveNext` reads ARTE's playlist of the collection).
- Search with results as you type, infinite scroll and recent searches.
- Playback: the version voiced in the edition's language (yt-dlp's scoring), the quality picker
  from the master's heights, and the master's subtitles (one track per language, full subtitles
  before forced or automatic ones). The live channel plays as live, in the edition's language.
- Dashboard: the live channel, then the home page's videos.
- Errors: every load has a retry; the home page retries by itself (the TV may boot before its
  network). Geoblocked, expired and age-restricted videos are refused with that reason (pivi
  logs it; its player shows a generic error).

Not implemented: an ARTE account (favourites, "continue watching"; ARTE has a device sign-in for
TVs at id.arte.tv), audio track choice (the master's alternate audio renditions are picked by
pivi's player), a detail page per video.

## Commands

- `bun install`
- `bun run dev`: run the app against a fake pivi host. Try `status`, `dashboard`, `screen main`,
  `domains`, `problems`. `bun run dev -- --exec "domains"` runs commands once and exits non-zero
  when the host would reject something.
- `bun run validate`: static checks. `bun test` (unit tests and the whole app against the fake
  ARTE), `bun run typecheck`.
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
