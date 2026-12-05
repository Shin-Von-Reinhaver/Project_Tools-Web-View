# Shin Tools

[Bahasa Indonesia](README.md) | **English**

A collection of web tools that run right in your browser: PDF, images, video, audio, QR, text, daily utilities and developer tools (150 tools in 8 apps), plus a WhatsApp bot in `bot/`. Files you pick are not uploaded to a server. The site can be installed as a PWA and used offline, in Indonesian or English.

| Home | Profile | Tool list | Help (?) | Usage example |
|---|---|---|---|---|
| ![Home](docs/img/en/home.png) | ![Profile](docs/img/en/profile.png) | ![Tool list](docs/img/en/tool-list.png) | ![Help (?)](docs/img/en/help-dialog.png) | ![Usage example](docs/img/en/usage.png) |

The images above are real screenshots of the app (mobile view, default theme).

## Using the site
1. Open the home page, pick an app (e.g. **Daily Utilities**) and tap **Open**.
2. Pick a tool from the cards. Use the search box or the category filter.
3. Enter data or choose a file, check the result, then copy or download it.
4. Not sure how a tool works? Tap the round **(?)** button on the card or at the top of the tool. The help dialog shows what the tool does, an illustrated example input and result, and the steps to use it. It opens with a mouse, touch or the keyboard (Tab then Enter) and closes with Esc.

Switch theme and language (ID/EN) with the buttons in the top corner.

**Profile:** tap the profile photo on the home page. At the bottom of the panel there is an animation that starts after you tap the photo, never when the page loads. **Sound is off by default**: press **Turn sound on** if you want to hear it (low volume; the button then becomes **Mute**, and your choice is remembered after the panel is closed or the page is reloaded). Other controls: **Pause/Resume**, **Stop** and **Replay**. Closing the profile stops everything. With `prefers-reduced-motion` the animation does not start automatically (press **Play**). The video is loaded only when the profile opens and is not available offline; if it fails to load, the rest of the profile still works.

## Run on your computer
```
python3 -m http.server 8080
```
Open `http://localhost:8080` (the service worker needs `http(s)`, not `file://`).

## Project layout
```
index.html          home page (app cards, search, profile)
tools/              8 app pages (built / edited directly, see below)
assets/  sw.js  manifest.webmanifest    icons, service worker (offline), PWA
assets/profile-anim.{mp4,jpg}            profile animation (480x270 video + poster), not precached
worker.mjs  wrangler.jsonc              site API + Cloudflare configuration
bot/                WhatsApp bot + control panel (Node.js)
build/
  build.py          page builder (python3 build/build.py)
  src/js/           kit.js (shared), hub.js (tool components), apps/<tool>.js
  src/css/          kit.css, hub.css
  vendor/           bundled third-party libraries
  data.json         EN dictionary and search catalog
  test.py           UI/PWA/panel/a11y tests
docs/img/{id,en}/   README screenshots
```

## Development
Edit the **sources**, not the build output, then rebuild:
```
python3 build/build.py          # rebuild pages, kit, catalog, cache version
python3 build/build.py --check  # must pass before committing
```
- The five hub apps (Utilities, Text, Dev, QR, Audio) are built from `build/src/js/hub.js`, `build/src/js/apps/<tool>.js` and `build/src/css/hub.css`. Do not edit `tools/<tool>.html` for these five.
- `index.html` and the PDF, Image and Video pages are edited directly; `build.py` only injects the kit blocks (`kit.js`, `kit.css`) into them.
- The EN dictionary and the search catalog live in `build/data.json` (`python3 build/build.py catalog` regenerates the catalog; it needs Playwright).
- Every user-visible change goes into `CHANGELOG.md` under a `## YYYY-MM-DD` heading. The top heading becomes the version shown on the home page.
- Work directly on `main`.

**Display conventions.** Spacing uses a 6/10/14/18/24/32 px scale: 18 px page margins, 16 to 18 px between cards, primary controls at least 44 px and secondary controls at least 40 px (touch targets). Change it in `build/src/css/hub.css` (the "Kelegaan" block at the end) for the hub apps, in each PDF/Image/Video page's `polish` block, and in the "Kelegaan" block of `index.html`. The "Tata letak" tests guard these values at 320, 360 and 1280 px.

**Profile animation asset.** `assets/profile-anim.mp4` (max. 8 MB, checked by the tests) was made from a source video with:
```
ffmpeg -i source.mp4 -vf "scale=480:270:flags=lanczos,fps=24" -c:v libx264 -preset slow -crf 36 -pix_fmt yuv420p -profile:v main -c:a aac -b:a 48k -ac 2 -movflags +faststart assets/profile-anim.mp4
ffmpeg -ss 5 -i source.mp4 -frames:v 1 -vf scale=480:270 -q:v 5 assets/profile-anim.jpg
```
The source video (hundreds of MB) is not stored in the repo. `sw.js` deliberately does not precache the video (`Range` requests and `.mp4` are skipped), which keeps the offline install light.

## Tests
Install once: `pip install playwright==1.63.0 && python3 -m playwright install chromium && (cd bot && npm ci)`
```
python3 build/build.py --check                     # build output matches the sources
python3 build/test.py [ui] [pwa] [panel] [a11y]    # no name = all
cd bot && npm test                                 # bot tests
```
The bot tests build their own small image and video fixtures with ffmpeg in a temporary directory (removed afterwards), so no personal files are needed. Set `TEST_IMG`, `TEST_VID`, `TEST_VID_NOISY` or `TEST_VID_AUDIO` to use your own files. Without ffmpeg only the media tests are skipped (the reason is printed); without `sharp` only the `sharp`-specific test is skipped and the ffmpeg fallback is still tested.

`ui`: every tool opens without errors, roomy and consistent layout (spacing, touch targets, no overlap at 320/360/1280 px), the profile panel (animation starts only after the tap, pause/resume, stop, replay, mute, keyboard, language, reduced motion, rejected audio, failed video, cleanup on close), help buttons and keyboard, no nested interactive elements, no overflow from 320 to 1280 px, offline. `pwa`: service worker and updates. `panel`: bot panel (does not connect to WhatsApp). `a11y`: contrast in every theme, axe WCAG A/AA, keyboard, focus.

## Deploy
The site runs on Cloudflare Workers and is deployed automatically from `main` through Workers Builds (`npx wrangler deploy`). The `build/`, `bot/` and `docs/` folders are not deployed (`.assetsignore`).

To restrict the site API (`/api/*`):
1. Create a long random key (e.g. `openssl rand -hex 24`).
2. Cloudflare → Workers & Pages → `tools-web-view` → Settings → Variables and Secrets → add a **Secret** named `API_KEY` with that key → Deploy.
3. In `bot/.env` set `WEB_API_KEY=<the same key>`.

`ALLOWED_ORIGIN` is already set in `wrangler.jsonc` (the site address without a trailing slash); use the same value in `bot/.env` for the bot. This key is not a Cloudflare API token.

## WhatsApp bot on Termux
```
pkg update -y && pkg upgrade -y
pkg install -y git nodejs-lts ffmpeg tmux
git clone https://github.com/Shin-Von-Reinhaver/Project_Tools-Web-View.git
cd Project_Tools-Web-View/bot && npm install --omit=optional --no-audit --no-fund
termux-wake-lock && npm start
```
`git` is required (one bot dependency is fetched from GitHub). `--omit=optional` skips `sharp`: it is not available on Termux/Android, and the bot then uses ffmpeg for stickers, resize, compression and image-to-PDF automatically. No sudo, systemd or Docker is needed; all temporary files use Termux's `$TMPDIR`.
The first time, enter the bot's WhatsApp number in the terminal, then link it in WhatsApp → Linked devices → Link with phone number. Afterwards just run `npm start`. Type `.menu` for the command list. On a PC/server you need Node.js 20+ and ffmpeg.

Optional settings in `bot/.env` (format `NAME=value`):

| Name | Purpose |
|---|---|
| `OWNER_NUMBER` | owner number (international format without +); empty = the linked number |
| `OWNER_TOKEN` | API/panel login key (min. 16 characters); empty = generated automatically |
| `PORT`, `PREFIX`, `BOT_NAME` | port (3000), command prefix (.), bot name |
| `PAIR_NUMBER` | bot number for automatic pairing code |
| `OPEN_BROWSER` | `0` = do not open the panel automatically (Termux) |
| `TUNNEL` | `1` = free HTTPS address through Cloudflare (needs `cloudflared`) |
| `ALLOWED_ORIGIN` | site allowed to call the API (your site address) |
| `WEB_API`, `WEB_API_KEY` | site API address for `.tourl`, `.pendek`, `.kurs` |

## Notes
- Never commit or paste `bot/.env`, `bot/data/`, tokens or API keys into chats/issues. If one leaks: change `OWNER_TOKEN`, revoke the GitHub/Cloudflare token and remove the bot's device in WhatsApp → Linked devices. Report vulnerabilities through GitHub: Security → Report a vulnerability.
- WhatsApp does not support unofficial bots; use a spare number.

## License
MIT (`LICENSE`) applies only to code written for this project. Rights to `assets/` remain with their owners.

**Status of the profile animation asset (`assets/profile-anim.mp4` and `.jpg`): distribution rights are not verified.** The video contains music and artwork; the creators and rights holders of both are not known, and there is no source, attribution or license information in the repo or in the file metadata. This asset is **not** covered by the MIT license and must not be treated as free to reuse. For now it is kept as it is; the repository owner needs to confirm the distribution rights (or replace it with an asset of their own) before the site is used more widely. Replacing it only means overwriting those two files (see "Profile animation asset"). Third-party libraries (JsBarcode, Terser, jsQR, qrcode-generator, js-beautify, pdf.js, pdf-lib, etc.) keep their own licenses; `lamejs` is LGPL-3.0.
