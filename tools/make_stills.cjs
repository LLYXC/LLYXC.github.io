// Takes the still pictures the site shows before, or instead of, its 3D objects:
//   assets/scene-still.webp, scene-still-build.webp, scene-still-know.webp, scene-still-wire.webp   (home page, one per theme)
//   assets/vignette-bootcamp.webp, vignette-join.webp                                                (inner pages)
// Run it again whenever the look of a 3D object changes (buildings, colours, camera angles, where people stand),
// otherwise the pictures and the name labels placed over them no longer match the live scene.
//
// Needs: the local preview running (bundle exec jekyll serve), Google Chrome, Node, and the playwright-core package, e.g.
//   npm install --prefix /tmp/pw playwright-core
//   NODE_PATH=/tmp/pw/node_modules node tools/make_stills.cjs
// Other addresses: BASE=http://127.0.0.1:4000  CHROME=/path/to/chrome
//
// Each picture is the object's own canvas with nothing over it, taken with "reduce motion" on, so the camera is at rest:
// that is exactly the pose the pages use when they place labels over a still picture.
const { chromium } = require('playwright-core');
const fs = require('fs'), path = require('path');
const BASE = process.env.BASE || 'http://127.0.0.1:4000';
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const OUT = path.join(__dirname, '..', 'assets');

// The home scene is asked for one thing it never shows by itself: the whole workflow path at once, without the travelling
// light, no failure rings and no scanning sheet. The steps and the failure notes run live over the picture, so the picture
// must not freeze one moment of them. scene.js has no switch for this; the line below is added to the copy of it that this browser loads.
const RENDER = '  if(renderer) renderer.render(scene,cam);\n  if(!drawn)';
const HOOK = "  lead.visible=false; leadGlow.arr[1]=-999; leadGlow.geo.attributes.position.needsUpdate=true; wfArcs.forEach(a=>a.geo.setDrawRange(0,Infinity)); fails.forEach(f=>f.ring.visible=false); scan.visible=false;\n";

async function shot(page, selector, file) {
  const png = await page.locator(selector).screenshot({ omitBackground: true });
  const out = await page.evaluate(async b64 => {
    const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; c.getContext('2d').drawImage(img, 0, 0);
    return { w: img.width, h: img.height, webp: c.toDataURL('image/webp', .82) };
  }, png.toString('base64'));
  const buf = Buffer.from(out.webp.split(',')[1], 'base64');
  fs.writeFileSync(path.join(OUT, file), buf);
  console.log(file.padEnd(28), out.w + 'x' + out.h, Math.round(buf.length / 1024) + ' KB');
}

(async () => {
  const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
  const fail = msg => { console.error(msg); process.exitCode = 1; };

  // Home page. A scene box of 1044x700 is the scene's own shape (34.6 x 23.2 world units), so a picture of it, shown
  // "contain", lands exactly where the live scene draws itself at any window size.
  for (const mode of ['overview', 'build', 'know', 'wire']) {
    const page = await browser.newPage({ viewport: { width: 1500, height: 900 }, deviceScaleFactor: 1.5, reducedMotion: 'reduce' });
    page.on('pageerror', e => fail('page error (' + mode + '): ' + e.message));
    await page.route('**/assets/scene.js*', async route => {
      const res = await route.fetch(); const src = await res.text();
      if (!src.includes(RENDER)) { fail('scene.js has changed: the line this tool hooks into is gone. Update RENDER in tools/make_stills.cjs.'); return route.abort(); }
      await route.fulfill({ response: res, body: src.replace(RENDER, HOOK + RENDER) });
    });
    await page.goto(BASE + '/' + (mode === 'overview' ? '' : '#' + mode), { waitUntil: 'networkidle' });
    await page.addStyleTag({ content: '.hero{display:block}.stage{position:static;width:1044px;height:800px;min-height:0}.cap{height:100px;flex:none;overflow:hidden}#labels,.legend,.hud{display:none!important}' });
    await page.waitForSelector('#stage.live', { timeout: 30000 }); await page.waitForTimeout(2500);
    await shot(page, '#gl', 'scene-still' + (mode === 'overview' ? '' : '-' + mode) + '.webp');
    await page.close();
  }

  // Inner pages. Each object fits a box of its own shape (bootcamp 15.2 x 10.8 units, join 13.8 x 10.4).
  for (const [kind, w, h] of [['bootcamp', 563, 400], ['join', 531, 400]]) {
    const page = await browser.newPage({ viewport: { width: 1300, height: 900 }, deviceScaleFactor: 2, reducedMotion: 'reduce' });
    page.on('pageerror', e => fail('page error (' + kind + '): ' + e.message));
    await page.goto(BASE + '/' + kind + '/', { waitUntil: 'networkidle' });
    await page.addStyleTag({ content: `.vig{width:${w}px!important;height:${h + 26}px!important;min-height:0!important}.v-labels,.vig-cap{display:none!important}` });
    await page.waitForSelector('.vig.live', { timeout: 30000 }); await page.waitForTimeout(1500);
    await shot(page, '.vig canvas', 'vignette-' + kind + '.webp');
    await page.close();
  }
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
