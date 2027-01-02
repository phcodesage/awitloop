# Awitloop

**Turn any TV into a karaoke room. Phones are the songbook.**

*awit* (Filipino: song) + *loop*. Put Awitloop on the big screen, everyone scans the QR code, and songs play back to back. Every screen stays on the same line of lyrics.

**Live:** https://awitloop.pages.dev

| Route | What it is |
| --- | --- |
| `/` | Landing page. Start a room or join with a code |
| `/r/CODE` | Host console for a laptop: player on the left, songbook on the right |
| `/tv` | Open on a smart TV. Creates a room and shows a QR code, so you never type on the TV |
| `/tv/CODE` | Full-screen TV stage view |
| `/CODE` | Phone remote (the short link in the QR code): search (including voice), queue, reorder, skip |

## What's fixed compared to the usual web karaoke apps

These come straight from user feedback on similar apps:

| Complaint | What Awitloop does |
| --- | --- |
| "Songs are out of sync across users" | The room keeps one server clock. Each screen estimates its offset from that clock (NTP-style, using the lowest-latency ping) and seeks whenever it drifts more than 150 ms. The seek lead is learned per device, so slow TVs land on time too. In testing, two screens stayed within **~2 ms** of each other. |
| "Skip button is non-functional" | Skip is a room action carrying the id of the song the sender saw. If two people tap at once, only one song gets skipped. A Durable Object alarm also advances the queue if every screen is asleep. |
| "Can't type the letter *u* in search" | Keyboard shortcuts ignore key presses in text fields, and the YouTube player's own shortcuts are disabled (`disablekb`). |
| "Video won't play on LG" / "Doesn't work on Samsung TV" | There's a legacy build (Chromium 53+) for webOS/Tizen browsers. The stage page has a "Press OK to start" screen, because TVs block sound until a button is pressed. It also handles the remote's media keys. |
| "Song chosen from phone didn't show on TV" | Every change sends a full, versioned snapshot over WebSocket. Clients reconnect automatically. If the socket can't connect at all (some Wi-Fi networks and TV browsers block it), screens poll every 2 seconds and phones send their taps over plain HTTP, so the room keeps working. |
| "Screen is half" | The stage view is sized in `vw`/`vh` and fills any panel edge to edge. |
| "Queued song takes minutes to start" | Changes are pushed, not polled. New songs start 1.2 s after they're queued, which gives every screen time to buffer. |
| Songs that silently never play | Search drops uploads that block embedding (Sing King and others) before anyone can queue them. If one gets through anyway, it's skipped and a toast says why. |
| "Light theme not working as intended" | Both themes define every color token. Light mode follows your system setting, and the toggle is remembered. |
| "Voice search next patch" | Voice search is built in, using the Web Speech API (en-PH / fil-PH). |
| "The YouTube player is visible" | Player chrome is hidden: no controls, no related videos, no annotations, `youtube-nocookie` host. |

## Slow internet

**Video quality** (on the video in the host view, or behind your name on a phone) applies to every screen in the room: Auto, 1080p, 720p or 480p. YouTube no longer accepts quality requests from embedded players and picks by player size, so Awitloop sizes the player to match and scales it to fit. Auto also watches for stalls: two within a minute, or one long one, lowers the limit, and it climbs back after a few smooth minutes. YouTube itself goes below 480p when it has to.

## Updates

Each build is stamped and served as `/version.json`. Open pages and installed apps check it every few minutes and whenever they come back to the front, then reload once nobody is touching the screen. A screen that is playing a song waits for the song to end, and a TV waits until the room has been quiet for 10 minutes.

## Install it on a phone

Awitloop is an installable web app (PWA). A few seconds after a phone opens the landing page or a room, a small card offers to install it:

- **Android (Chrome, Edge, Samsung Internet):** one tap. Other Android browsers get the menu steps.
- **iPhone / iPad:** the Share → Add to Home Screen steps, since iOS has no install button for websites.
- **Inside Facebook, Messenger, Instagram or TikTok:** those browsers can't install apps, so it explains how to open the page in a real one.

"Not now" hides the card for 7 days. "Install app" stays available on the landing page and behind your name in the room. One-tap install and offline start need HTTPS (or `localhost`), so they don't work over a plain `http://192.168…` address.

## Stack

- **Cloudflare Workers** serve the static app and the `/api/*` routes.
- **Durable Objects** (SQLite-backed, WebSocket Hibernation): one object per room is the single source of truth for queue and playback.
- **Search** goes through YouTube's InnerTube endpoint, so no API key is needed. Results are cached at the edge, and each video is checked for embeddability.
- **Frontend**: Vite + vanilla TypeScript, about 21 KB gzipped, with `@vitejs/plugin-legacy` for old TV browsers.

## Design

The UI follows [Musico](https://musico.framer.website/): ink black `#0b0b0b`, ember orange `#dc6d28`, Inter Display with Fragment Mono for readouts, pill buttons, and Musico's orange gradient band. On top of that there's one signature element, a **warm-foil laser disc**. It's the play button (it spins while a song plays) and the brand mark, and on idle screens it holds the join QR code on its center label. Light mode uses Musico's `#f5f5f5` and white.

The YouTube player is sized taller than its frame, so the video letterboxes inside it and YouTube's title bar and "More videos" strip fall in the cropped area. A transparent shield keeps hover from bringing them back.

```
phone ─┐                       ┌─ TV stage (/tv/CODE)
phone ─┼── WebSocket ── Room ──┼─ host console (/r/CODE)
phone ─┘   (Durable Object)    └─ any other screen
```

Clients never advance the queue on their own. They send intents (`add`, `skip`, `seek`, `ended`…) and render the snapshot that comes back.

## Develop

```bash
npm install
npm run build          # typecheck + vite build → dist/
npx wrangler dev       # worker + assets on http://localhost:8787
# or, for frontend hot reload, run `npx wrangler dev` and `npm run dev` side by side
```

Deploy:

```bash
npm run deploy                                   # the Worker (API, rooms, assets)
cd pages && npx wrangler pages deploy --branch main   # the awitloop.pages.dev front door
```

Search works without a key. If YouTube starts refusing the Worker's keyless requests (it answers 403 at times), search falls back to reading the results page, and then to the official YouTube Data API if you give it a key:

```bash
npx wrangler secret put YOUTUBE_API_KEY   # optional; free tier covers about 100 uncached searches a day
```

`awitloop.pages.dev` is a tiny Pages project (`pages/dist/_worker.js`) that passes every request, including WebSocket upgrades, to the Worker over a service binding. Page loads on the long `*.workers.dev` address redirect to it (`CANONICAL_HOST` in `wrangler.jsonc`).

Handy for debugging sync: open the browser console on any playing screen and run `__awitloop.drift()`. It returns the number of seconds this screen is ahead of (+) or behind (−) the room.

## Keyboard (host console)

`Space` play/pause · `←`/`→` ±10 s · `N` skip · `S` stop · `F` fullscreen · `/` focus search

## FAQ

- **Internet?** Yes. Songs stream from YouTube.
- **Mic?** Use whatever you have. Awitloop handles songs and lyrics.
- **Which TVs?** Any TV with a browser: LG webOS, Samsung Tizen, Android TV, or a laptop over HDMI.

## License

MIT. Songs play through the YouTube embedded player. Awitloop isn't affiliated with YouTube.
