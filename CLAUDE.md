# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

HausMeasure — a single-page, dependency-free web app for capturing house measurements room by room using the browser's voice input, so furniture can be ordered remotely. Plain HTML/CSS/JS, no build step, no backend, no framework. See `README.md` for the user-facing feature list and voice command reference.

## Running & developing

There is no build, bundler, or package manifest. To run it, serve the directory over HTTP and open `index.html`:

```bash
python3 -m http.server 8000   # then open http://localhost:8000
```

Serving over `localhost` (or `https`) matters: the Web Speech API blocks microphone access on `file://` in most browsers. Voice features require Chrome, Edge, or Safari — Firefox lacks `SpeechRecognition`.

There is no test suite or linter configured. `node_modules/` is gitignored and only appears if Playwright was installed ad hoc for manual browser smoke tests; it is not a project dependency. `node --check app.js` is a quick syntax sanity check.

## Architecture

All application logic is in `app.js`, wrapped in one IIFE. `index.html` is static structure (including the help/summary modals) and `styles.css` is presentation. There is no module system — everything shares one closure scope.

**Central state.** A single `state` object (`rooms`, `activeRoomId`, `unit`, `lastAction`) is the source of truth. Every mutation calls `save()` (writes to `localStorage` under `hausmeasure.v1`) and then `render()`. There is no diffing — `render()` rebuilds the room list and active-room detail from scratch each time and re-wires DOM event listeners. Keep this mutate → save → render cycle intact when adding features.

**Units — the key invariant.** *All lengths are stored internally in centimeters.* `state.unit` (`m` / `cm` / `ftin`) only affects display. `formatLen()` / `formatArea()` convert cm → display at render time; `parseTypedLength()` / `parseLengthPhrase()` convert user input → cm. Never store display units in `state`.

**Number/unit parsing** (the trickiest part) lives in `wordsToNumber()` and `parseLengthPhrase()`. It handles spoken forms speech recognizers emit — word-numbers, `"point"` decimals, `"4 meters 20"` (trailing number = smaller unit), and common misrecognitions (see the `SMALL` map). When no unit is spoken, callers pass the sentinel default `"auto"`, which applies a magnitude heuristic: a value `< 30` is treated as meters, otherwise centimeters. This is what makes `"length 4"` → 4 m but `"length 350"` → 350 cm.

**Command interpreter.** `interpret(rawText)` is the core dispatcher for both voice and (potential) typed commands. It is an **ordered** cascade of regex matches — room commands first, then dimensions, then two-dimension items (`X by Y`), then notes, then single-dimension items. Order matters: the dimension regex must run before the generic item regex or `"length 4"` would be captured as an item. It returns `{ ok, msg }`; `handleFinal()` surfaces `msg` as a toast, status line, and spoken confirmation. Undo works via `state.lastAction`, which each mutating branch sets.

**Voice I/O.** `initRecognition()` wraps `SpeechRecognition`; `speak()` wraps `SpeechSynthesis` for confirmations. `continuous`/hands-free mode restarts recognition in the `onend` handler. All speech APIs are feature-detected and degrade gracefully when absent.

**Localization note.** Command keywords, the `SMALL` word→number map, unit words, and `recognition.lang` are all English-oriented. Adding another language (e.g. German) means touching all of those, not just `recognition.lang`.
