# Landing page

One static page. No build step, no outside requests. Published at https://faultline-pool.netlify.app.

    python3 -m http.server 4210 -d .

Then open http://127.0.0.1:4210. Add `?still` to see the version shown when WebGL2 is missing.

- `main.js` holds the story, the words and `DEMO_URL`. `npm run site` puts this page and the demo in one folder and fills `DEMO_URL` in. Until then the demo links stay hidden.
- `glass.glsl.js` is the picture. `stage.js` runs it, lowers the resolution on slow devices, and handles reduced motion.
- `page.js` runs the navigation and section headlines. `sections.js` runs the parts below the hero.
- The hero has three layouts: wide, narrow (a phone upright) and side by side (a phone on its side, or any very short window). The rules at the top of `main.js` and in `style.css` must stay the same.
- The footer keeps the name sealed in glass; it clears under the pointer or a finger.
- All suppliers and numbers are made up. The page acts out the idea; it is not connected to the real build.
- `faultline-logo.js` draws the coin and `opening.js` plays it once when the page opens. `node ../scripts/logo.mjs` writes the still versions.
- `docs/` is the documentation page. It takes its colours and type from `style.css`. Its demo links work once `npm run site` has put the demo beside it.
- `card.png` is the picture shown when somebody shares the link.
- Tested in headless Chromium with software drawing only. **Not yet tried on a real phone.**
