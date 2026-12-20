# Graveyard Shift

A browser-based, round-based zombie survival game.

## Play

Open [GraveyardShift_Game.html](GraveyardShift_Game.html) in a modern desktop browser. If the browser restricts local-file features, serve the repository with a local HTTP server and open the file through that server.

The game is currently maintained as a standalone HTML build. It may load browser libraries or other resources from external sources, so an internet connection may be required.

## Project contents

- `GraveyardShift_Game.html` — the game, including its interface and gameplay code.
- `CHANGELOG.md` — notable project and gameplay changes.
- `.github/workflows/` — automated checks for pull requests and pushes to `main`.

## Making changes

1. Create a feature branch from `main`.
2. Make a focused change and test it in a browser.
3. Open a pull request into `main`.
4. Check the automated workflow and manually test gameplay before merging.

Keep gameplay changes separate from repository housekeeping when practical. Do not merge old, diverged branches without reviewing their full diffs against the current `main`.

## Testing

The repository workflow checks the syntax of inline JavaScript in the HTML game file. This is a useful early warning, not a replacement for browser testing. After gameplay changes, manually test the affected game mode, controls, and relevant device layouts.

## Credits

Vibe-coded with help from Claude, ChatGPT, and Gemini.
