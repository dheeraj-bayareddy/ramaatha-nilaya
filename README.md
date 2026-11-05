# Ramaatha Nilaya — Gruha Pravesha invitation

Single-page invitation site. No build step, no dependencies, no framework.
Open `index.html` in a browser and it works.

```
index.html          the whole site — markup, styles and script in one file
assets/
  card-english.jpg  printed card, English
  card-kannada.jpg  printed card, Kannada
  card-floral.jpg   floral edition
```

## Running it locally

The card images need a server (file:// blocks some requests in Chrome):

```bash
cd ramaatha-nilaya
python3 -m http.server 8000
# open http://localhost:8000
```

In VS Code, the **Live Server** extension does the same with one click.

## What to edit

Everything is in `index.html`. The useful anchors:

| What | Where to look |
|---|---|
| Colours | the `:root` block at the top of `<style>` |
| Fonts | the Google Fonts `<link>`, then `--display` / `--script` / `--body` / `--util` |
| Names, dates, address | plain text in the markup — search for `Manjula`, `Ramaatha`, `Bettanapalya` |
| Monogram on the doors | `<div class="medallion"><span>MS</span></div>` |
| Countdown target | `new Date('2026-11-20T08:40:00+05:30')` in the script |
| Schedule times | the `data-at` attribute on each `<li class="slot">` — the "Happening now" logic reads these |
| Maps link | the `goo.gl/maps` href in the venue section |
| Door carving | `buildLeaf()` in the script — `cols`, `rows`, and the `#rosette` / `#lotuspanel` sprites in the `<defs>` at the top |

## The 3D door (`door3d.js`)

The entrance is a WebGL door (three.js, stored locally in `assets/vendor/`) with carved teak,
brass bells and a swing-open animation. To make it appear instantly, nothing is generated while
the page loads:

| File | What it is |
|---|---|
| `assets/door-poster.jpg` | a still of the closed door, shown immediately; the live 3D fades in over it |
| `assets/tex/*.jpg` | pre-rendered wood and carving textures for the leaves, lintel and pillars |

If you change the carving or the wood in `door3d.js`, regenerate these (the page must be served
over http, for example the `python3 -m http.server` command above):

1. Open `index.html?bake=1` in headless Chrome and read the `#bake` script from the DOM; it holds the
   textures as data URLs. Save them as `assets/tex/<name>_<map|normal|disp>.jpg`.
2. Open `index.html?poster=1` in a 1080 x 1534 window and save the screenshot as `assets/door-poster.jpg`.

If WebGL isn't available, the page keeps the still image and simply fades into the invitation.

## Swapping the music

Right now the drone is synthesized in the browser with the Web Audio API
(`startDrone()` in the script) — no audio file, nothing to license.

To use a real track instead:

1. Drop your file at `assets/music.mp3`.
2. Add near the top of `<body>`:
   ```html
   <audio id="bgm" src="assets/music.mp3" loop preload="auto"></audio>
   ```
3. In `startDrone()`, replace the oscillator code with:
   ```js
   var a = document.getElementById('bgm');
   a.volume = 0.55;
   a.play();
   audio.on = true;
   return true;
   ```
   and point the `#sound` button's handler at `a.pause()` / `a.play()`.

Browsers block audio until the user interacts, which is why it starts on the
door tap. Keep it that way.

## Wiring up the RSVP form

The form currently shows a thank-you and sends nothing. For real submissions,
the quickest route is [Formspree](https://formspree.io) (free tier):

1. Create a form, copy the endpoint.
2. Give the inputs `name` attributes: `name="name"`, `name="count"`, `name="message"`.
3. Replace the submit handler's body with:
   ```js
   e.preventDefault();
   if (document.getElementById('website').value) return;   // honeypot
   fetch('https://formspree.io/f/YOUR_ID', {
     method: 'POST',
     headers: { Accept: 'application/json' },
     body: new FormData(this)
   }).then(() => { /* show the .sent block */ });
   ```

Keep the hidden `#website` input — bots fill it, people don't, and the check
drops those submissions.

## Deploying

Any static host. Drag the folder onto [Netlify Drop](https://app.netlify.com/drop),
or push to GitHub and turn on Pages. Nothing needs to be compiled.

## Accessibility notes already handled

- `prefers-reduced-motion` turns off the petals, flips, swaying and kolam drawing
- The door responds to Enter and Space, not just taps
- Focus outlines are visible on every control
- Safe-area insets are respected, so it sits correctly on notched phones
