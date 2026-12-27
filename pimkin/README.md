# Pimkin

An upside-down merge game for the browser. Fire balloon critters at the ceiling, squish matching pairs into bigger ones, and keep the pile above the flags. Each level ends with a swirl. Eleven pimkins to meet, up to King Pimkin.

The whole game is `index.html`: no build step, no dependencies, fonts embedded. To host it on GitHub Pages, push this folder and turn on Pages for the branch.

## Controls

- Mouse: move to aim, click to fire, right-click to swap (or cancel an armed power)
- Touch: drag to aim, let go to fire, tap the pimkin on the cart to swap, drag down to the grass to cancel
- Keys: arrows/A/D aim (Shift for fine aim), Space fires, X swaps, 1 to 6 use powers (and 1 to 3 pick charms), P pauses, B toggles music, M mutes

## Powers

Tap a power to ready it and a panel says how to use it, with a Cancel button. Tap an empty one, or open "What powers do" from the pause screen, for a short animated demo. You can also shoot falling parachute crates mid-air for an instant catch and bonus points.

## What keeps a run interesting

- Bank shots: bounce a shot off the wall into a match for 1.5× points and double streak charge.
- Golden pimkins: shimmering gold critters pay 3× points, advance the swirl faster, and drop a bonus parachute.
- Fever Time: five merging shots in a row lights up the sky and cannon for double points and an extra music layer.
- Charms: pick one of three from 15 build-defining charms (including Ricochet, Magnet, Midas Touch, Chain Lightning, and Super Swirl).
- 2-Min Blitz: fast-paced arcade rush with quicker reloads, extra golden pimkins, and its own best score.
- Daily run: same pimkins in the same order for everyone, saved separately from the normal run.
- Goals & Album: small goals pay out powers; meet all eleven pimkins and earn up to three stars each.

## Tuning

Difficulty lives in `TUNE` and `levelRules` near the top of the engine script. Bots play the real engine to show the curve:

    node tools/playtest.mjs 16 500                      # games per bot, max shots
    node tools/playtest.mjs 16 500 casual '{"climb":18}'  # one bot, with an override

Add `?seed=5` to the URL for a repeatable game.

Fonts: Chango and Grandstander, SIL Open Font License.
