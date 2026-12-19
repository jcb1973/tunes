# [Tune Book](https://tunes.jcb1973.dev)

Search by title or key, then select a tune. Uncheck “Autoplay?” to wait until you press Play melody. Your browser remembers the setting.

Press Space to play or pause. Reset takes you back to the start without changing whether the tune is playing or paused. Open Chords for suggested A and B parts.

## Run locally

Use Node.js 24 or later. From the repository root, create a local editing credential once.

```sh
mkdir -p data
(umask 077 && node -e "require('fs').writeFileSync('data/.creds', 'token=' + require('crypto').randomBytes(32).toString('hex'), {flag:'wx'})")
cd app
node server.mjs
```

Open [localhost:3000](http://localhost:3000). The server listens on all interfaces. On first run it loads the MP3s in `mp3/` and their chords in `app/charts.json` into `data/book.db`. Subsequent edits live in SQLite. Keep a database backup.

## Editing and tests

The public site is read-only. The local MCP server uses the production endpoint and needs the matching private credential. Set `TUNE_INBOX` to the folder containing new takes and `FFMPEG` to the executable if it is outside PATH.

Run `npm ci && npm test` in `mcp/` with FFmpeg installed. Tests use a temporary database and credential.

Run `node snapshot.mjs` from the repository root to refresh the published MP3s and chords from the live site. Review the diff and remove obsolete filenames after renames. This snapshot omits database IDs and revisions.
