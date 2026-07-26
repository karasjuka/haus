# HausMeasure 📏

A voice-driven web app for capturing all the measurements in your house, **room by room**, so you can order furniture later without being there in person.

Walk through the house, press the microphone, and just say the numbers:

> "New room living room" · "Length 5 meters 20" · "Width 4 meters 20" · "Ceiling height 2 meters 50" · "Window 180 by 140" · "Door 90 by 210"

Everything is captured, organised per room, and turned into a printable/exportable summary with floor areas, window and door counts, and item sizes.

![screenshot](screenshot.png)

## Features

- 🎤 **Voice input** — hands-free measurement while you walk, using the browser's built-in speech recognition. A voice assistant reads back each confirmation.
- 🏠 **Room by room** — create rooms by voice or button; each keeps its own length, width, ceiling height, windows, doors and custom items.
- 📐 **Smart number parsing** — understands natural speech: `"four meters twenty"`, `"3 point 5 meters"`, `"120 by 80"`, feet & inches, and more.
- 📊 **Automatic totals** — floor area per room, total floor area, total windows and doors.
- ✏️ **Editable** — tap any value to correct it by hand; add items manually too.
- 💾 **Saved on your device** — data lives in your browser's local storage. Nothing is uploaded anywhere.
- 📤 **Export** — copy as text, download **JSON** or **CSV**, or **Print / Save as PDF** to hand to a furniture shop.
- 🌍 **Units** — switch the whole app between meters, centimeters, or feet & inches at any time.

## How to use it

1. Open `index.html` in **Chrome, Edge, or Safari** (these support voice input).
   - Locally: just double-click `index.html`, or run a tiny server: `python3 -m http.server` then open <http://localhost:8000>.
   - Voice input requires a microphone and works best when the page is served over `https://` or `localhost`.
2. Press **🎤 Speak** (or the space bar) and talk. Tap **?** for the full command list.
3. Turn on **Hands-free** to keep listening continuously as you move through a room.
4. When done, press **Summary** to review, print, or export everything.

## Voice commands

| Say… | Result |
|------|--------|
| `New room kitchen` | Create and switch to a room |
| `Go to living room` | Switch to an existing room |
| `Length 4 meters 20` | Set length to 4.20 m |
| `Width 3 point 5 meters` | Set width to 3.50 m |
| `Ceiling height 2 meters 40` | Set the room height |
| `Length 350` | 350 cm (bare number: small = m, large = cm) |
| `Window 120 by 80` | Add a window, width × height in cm |
| `Door 90 by 210` | Add a door |
| `Add radiator 60 by 90` | Add any custom item |
| `Note socket behind the sofa` | Add a free-text note |
| `Undo` | Remove the last thing added |
| `Read summary` | Hear the room summary aloud |

**Units understood:** meters (m), centimeters (cm), millimeters (mm), feet (ft), inches (in). Say `point` for decimals. A number spoken right after "meters" is treated as extra centimeters — so *"4 meters 20"* = 4.20 m.

## Tech

Plain HTML, CSS and JavaScript — no build step, no dependencies, no backend. It uses the standard [Web Speech API](https://developer.mozilla.org/en-US/docs/Web/API/Web_Speech_API) (`SpeechRecognition` for listening and `SpeechSynthesis` for spoken confirmations). Because it's fully static, it can be hosted on GitHub Pages or any static host, or run straight from a file.

### Files

- `index.html` — page structure
- `styles.css` — styling (responsive, works on phones)
- `app.js` — state, voice recognition, natural-language parsing, rendering, export

## Privacy

All data stays in your browser's local storage on the device you're using. There is no server and nothing is transmitted. Clearing your browser data (or using a different device/browser) will remove it — use **Export JSON** to keep a backup.
