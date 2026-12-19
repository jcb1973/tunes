# Tune Book

Keep the practice flow simple. The user picks a tune and reveals the melody and chords independently. Switching tunes must stop playback and reset the play button.

- The public page is in `app/index.html`. Run the SQLite service from `app/`. Keep the existing server mount for `Trimmed MP3s` working alongside the repository’s `mp3/` directory.
- Use the `tune_book` MCP tools for library edits. Read the current ID and revision first. Ask John before any live change, including uploads and restarts. On a conflict, read the entry again before continuing.
- Preserve original recordings. Use the supplied title and key, trim silence at both ends and keep internal pauses. Use simple bluegrass backup chords in the recorded key.
- After publishing, refresh the snapshot as described in README.md. Only published MP3s belong in Git. Keep raw takes, credentials and databases private.
- Run the local MCP tests before committing changes. Check playback and tune selection in a browser after page changes.
- Read `~/src/infra/README.md` before deployment work. Pushing this repository does not deploy the site. Preserve the live SQLite database.
