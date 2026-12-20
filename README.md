# [Tune Book](https://tunes.jcb1973.dev)

Search by title or key, then select a tune. Choose Mandolin or Guitar in the player. Your browser remembers the instrument. If a tune only has one recording, it plays that version without changing your preference. Use the instrument filter to see only tunes recorded on that instrument.

Uncheck “Autoplay?” to wait until you press Play melody. Your browser remembers the setting.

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

Back up an existing database before upgrading. At startup the service moves existing audio into the recordings table as mandolin melodies in one transaction. Tune IDs, audio links and revisions stay the same. The previous server needs the previous database layout.

## Editing and tests

The public site is read-only. The local MCP server uses the production endpoint and needs the matching private credential. Set `TUNE_INBOX` to the folder containing new takes and `FFMPEG` to the executable if it is outside PATH.

Use `list_tunes` to check the title and key. For a new entry use `add_tune` with `instrument` set to `mandolin` (the default) or `guitar`. For another melody in the same key use `add_recording` with the current tune ID, revision and instrument. Both recordings share the chart. For a different key, create a separate entry with its own chart. Use `replace_recording` to update one instrument and specify which one when both are present.

Run `npm ci && npm test` in `mcp/` with FFmpeg installed. Tests use a temporary database and credential.

Run `node snapshot.mjs` from the repository root to refresh the published MP3s and chords from the live site. Review the diff and remove obsolete filenames after renames. This snapshot omits database IDs and revisions.
