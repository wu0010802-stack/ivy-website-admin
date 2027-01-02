// 把全片的字一格一格算成透明底 PNG。node text.cjs <h|v> <輸出資料夾> <起> <迄> [只算這幾格，逗號分隔]
const { chromium } = require('playwright'), fs = require('fs'), path = require('path');
const [k, out, a, b, only] = [process.argv[2], process.argv[3], +process.argv[4], +process.argv[5], process.argv[6]];
const OUT = path.join(__dirname, '../../../output/anniversary-film/v2'), v = k === 'v';
(async () => {
  fs.mkdirSync(out, { recursive: true });
  const POS = JSON.parse(fs.readFileSync(`${OUT}/cache/pos-${k}.json`));
  const br = await chromium.launch({ args: ['--allow-file-access-from-files', '--force-color-profile=srgb'] });
  const list = only ? only.split(',').map(Number) : Array.from({ length: b - a }, (_, i) => a + i), N = only ? 1 : 3;
  let done = 0, skip = 0;
  await Promise.all(Array.from({ length: N }, async (_, w) => {
    const p = await br.newPage({ viewport: v ? { width: 1080, height: 1920 } : { width: 1920, height: 1080 } });
    p.on('pageerror', e => { console.error('page', e.message); process.exitCode = 1 });
    await p.addInitScript(P => { window.POS = P }, POS);
    await p.goto('file://' + path.join(__dirname, 'text.html') + (v ? '?v=1' : ''));
    await p.evaluate(async () => { for (const f of [330, 1000, 1500, 1700, 3700, 3830, 4100]) window.seek(f); await document.fonts.ready });
    await p.waitForTimeout(400);
    for (let i = w; i < list.length; i += N) {
      const f = list[i];
      if (!await p.evaluate(f => window.active(f), f)) { skip++; continue }
      await p.evaluate(f => window.seek(f), f);
      await p.screenshot({ path: `${out}/${String(f).padStart(4, '0')}.png`, omitBackground: true }); done++;
    }
  }));
  await br.close(); console.log(k, 'text', done, '格，空白', skip);
})();
