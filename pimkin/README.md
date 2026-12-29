# Pimkin

An upside-down merge game for the browser. Fire balloon critters at the ceiling, squish matching pairs into bigger ones, and keep the pile above the flags. Each level ends with a swirl. Eleven pimkins to meet, up to King Pimkin.

It runs in the browser, installs to the home screen on Android and iPhone, plays full screen and works offline. Drawing is WebGL2; there are no runtime dependencies.

## Run and build

    npm install
    npm run dev        # play while editing
    npm run build      # writes the site to dist/
    npm run preview    # serve dist/ locally

To publish on GitHub Pages, copy everything inside `dist/` to the folder the game is served from. All paths are relative, so any folder works. Installed copies pick up a new version the next time they show the title screen.

## Install and share

- Android: Chrome offers to install, or use Install on the title screen.
- iPhone and iPad: open in Safari, then Share, Add to Home Screen. The title screen has a guide.
- An installed iPhone app keeps its own storage. Progress is handed over from Safari with a cookie; if that fails, use "Move progress between devices" in the album.
- Share on the end screen opens the phone's own share menu with a poster and a challenge link. The link starts the same balloons and shows the score to beat. Browsers without a share menu get copy and save buttons.

## Blood WASM build

Pimkin also ships with a full WebAssembly version written in [Blood](https://blood-lang.org/) (`blood/`), running the rules/physics, procedural audio synthesis + waltz sequencer, fairground WebGL2 quad/balloon batching, and game loop inside `public/pimkin.wasm` (499 KB raw / 168 KB gzipped) with a thin browser host (`src/wasm-host.js`).

- Play it in the browser with `?wasm=1` or flip **Blood WASM engine** in Settings. Saves in `localStorage` carry over between JS and Blood WASM.
- Rebuild the `.wasm` module: `npm run build:wasm` (requires `blood` and `wasm-ld`).
- Run Blood unit tests: `cd blood && blood test pimkin_core`.
- Run JS + Blood WASM parity and save-interop tests: `npm test`.

## Where things are

| File | What it does |
| --- | --- |
| `src/engine.js` | The rules and physics. No drawing, no browser code |
| `src/main.js` | Screens, input, game loop, reactions to engine events |
| `src/scene.js`, `src/gl.js` | The fairground scene and the WebGL2 renderer |
| `src/art.js` | The characters, props and icons, painted once at start |
| `src/sound.js` | Sounds and the waltz, computed at start |
| `src/share.js`, `src/save.js`, `src/pwa.js`, `src/sw.js` | Sharing, saves and transfer codes, install and updates, offline |
| `blood/core/`, `blood/wasm/` | Blood workspace: pure engine, audio synth, scene batcher, game loop, and WASM FFI |
| `src/wasm-host.js`, `src/engine-wasm.js`, `tools/build-wasm.mjs` | Thin browser host for `pimkin.wasm`, headless `World` wrapper, and WASM build script |
| `tools/make-images.mjs` | Redraws the app icons, link preview and install screenshots |

## Controls

- Mouse: move to aim, click to fire, right-click to swap (or cancel an armed power)
- Touch: drag to aim, let go to fire, tap the pimkin on the cart to swap, drag down to the grass to cancel
- Keys: arrows/A/D aim (Shift for fine aim), Space fires, X swaps, 1 to 6 use powers (and 1 to 3 pick charms), P pauses, B toggles music, M silences everything

## Sound

Out of the box only merges, pops, powers, level ups and the end of a run make a sound. Settings (title and pause screens) has switches for those, for extra sounds such as the cannon and bumps, for music and for vibration, plus a volume slider.

## Powers

Tap a power to ready it and a panel says how to use it, with a Cancel button. Tap an empty one, or open "What powers do" from the pause screen, for a short animated demo. You can also shoot falling parachute crates mid-air for an instant catch and bonus points.

## What keeps a run interesting

- Bank shots: bounce a shot off the wall into a match for 1.5× points and double streak charge.
- Golden pimkins: shimmering gold critters pay 3× points, advance the swirl faster, and drop a bonus parachute.
- Fever Time: five merging shots in a row lights up the sky and cannon for double points.
- Charms: pick one of three from 15 build-defining charms (including Ricochet, Magnet, Midas Touch, Chain Lightning, and Super Swirl).
- 2-Min Blitz: fast-paced arcade rush with quicker reloads, extra golden pimkins, and its own best score.
- Daily run: same pimkins in the same order for everyone, saved separately from the normal run.
- Goals & Album: small goals pay out powers; meet all eleven pimkins and earn up to three stars each.

## Tuning

Difficulty lives in `TUNE` and `levelRules` near the top of `src/engine.js`. Bots play the real engine to show the curve:

    node tools/playtest.mjs 16 500                      # games per bot, max shots
    node tools/playtest.mjs 16 500 casual '{"climb":18}'  # one bot, with an override

Add `?seed=5` to the URL for a repeatable game.

## Tests

    npm test                                              # rules match the original game, saves and transfer codes
    npm run build && CHROME=/path/to/chrome node tests/browser.mjs chromium
    WEBKIT=/path/to/playwright/webkit node tests/browser.mjs webkit

`tests/golden.json` holds results recorded from the original version. If you change the rules on purpose, that test is expected to fail and needs new recordings.

Fonts: Chango and Grandstander, SIL Open Font License.
