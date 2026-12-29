# Manic Muncher (web)

The browser version of Manic Muncher. It plays on a computer, tablet or phone from a link.

- `index.html`: the page.
- `js/game.js`: the game: both modes, menus, scores, the eating animation and the touch controls.
- `js/yard.js`: the junk planet around the board.
- `js/audio.js`: the sound. The music loops have no gap, and nothing plays until the first tap or key, because browsers require that.
- `assets/`: the pictures (white backgrounds made transparent) and the sounds as MP3s. All of it is built by `tools/build_assets.py` from the masters in `source/` (`muncher sounds/` WAVs, `muncher images/`, `game_over.png`). Put a new or changed sound or picture in `source/`, then rerun the script. A WAV whose `<name>.notes.json` beside it says `"loop": true` gets the gapless-loop treatment. The desktop game is no longer developed; `source/` was copied from it on 2026-12-29.

High scores are saved in each browser (`localStorage`), so each device keeps its own list.

**Controls:** arrows or WASD move, Space or Enter eats, P or Esc pauses, M mutes, F switches full screen. On touch screens a pad and an Eat button appear.

**On the web:** https://tjhudak.github.io/manic-muncher/ (GitHub Pages, from the repository `tjhudak/manic-muncher`, branch `main`). Publishing a new version sends every change in this folder except what `.gitignore` leaves out (`source/`, the masters, stays here). Rebuild `assets/` first if a master changed.

**Trying it locally:** browsers won't load the sounds from a page opened as a plain file, so serve the folder:

    python -m http.server 8765

Then open http://127.0.0.1:8765/

## Keeping it sharp on phones (learned 2026-12-29)

Phones scale by odd amounts (2.6x, 2.75x) and shrink the board to ~0.6, so anything off the device-pixel grid
gets resampled and goes soft. A computer or iPad hides this, so test on a phone before calling a blur fixed.

1. **Canvas size.** Size the bitmap from the canvas's exact device-pixel box (`ResizeObserver`
   `device-pixel-content-box`, else the fractional `getBoundingClientRect()`), and `dpr = canvas.width / cssWidth`.
   Not `innerWidth * devicePixelRatio`: innerWidth is rounded, the bitmap ends up 1 px off and the browser stretches
   it. Sign of this bug: blurry on load, sharp after pinching in and back out (that re-runs `layout()`).
2. **Cached layers** (`panelCanvas`: deck, holo panel, board numbers) go on screen with `blit()`, pixel for pixel.
   Never `drawImage(cache, 0, 0, PW, PH)` through the panel transform: that resamples them.
3. **Glow** on text is a `strokeText` outline behind the fill (`holoText`), never shifted copies of the text: on a
   phone the copies sit one stroke-width off and look like a blurred double edge.
4. **Bump `?v=`** on the three script tags in `index.html` after any change, or phones keep the old code.

`?debug=1` on the address shows the screen numbers (canvas size, dpr, scale) in the top-left corner.
