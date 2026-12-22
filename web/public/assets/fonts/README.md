# 標題字型：LINE Seed TW（SIL OFL 1.1，`web/` 已是完整字型，2026-09-25 起）

來源 https://seed.line.me/index_tw.html ，LY Corporation 與華康共同製作，可商用。頁尾已註明出處，授權全文
在 `lineseed-tw-OFL.txt`。

**`web/`（正式官網／後台）用的是完整字型**（Bold 700、ExtraBold 800 各 13,915 字），不再是子集；官方
zip 為 `LINE_Seed_TW.zip`（ver02，Version 1.400），sha256 記在 `web/app/generated/font-manifest.json` 的
`source.sha256`。OFL 第 3 條不允許修改版（子集、轉檔都算）沿用保留名稱，字型檔內部名稱已改為
`Ivy Heading TW`，保留著作權／版本／OFL 網址（name ID 0、5、14）；CSS 的 `font-family` 仍叫
`'LINE Seed TW'`（這是呈現給使用者的樣式名稱，不是字型內部名稱，不影響授權）。

**凍結原型**（根目錄 `index.html`／`app.js`／`styles.css`，`63a0c05` 之後不再修改）仍用舊的 737 字子集
`lineseed-bd.woff`（Bold）／`lineseed-eb.woff`（ExtraBold）；那 737 字的清單現在只留在
`scripts/data/lineseed-site-chars.txt`（給 `web/` 的 site 分片用，見下），不再是 `chars-bd.txt`／
`chars-eb.txt`——後兩者已改成 `web/` 完整字型的 cmap（見下）。原型檔本身不受這次改動影響，也不會再補字。

- `chars-bd.txt`／`chars-eb.txt`：`web/` 完整字型的 cmap 字表（各 13,915 字，內容相同），後台
  `useTitleFontCoverage` 的缺字提示讀這兩份——因為是完整字型，能提示到的缺字只剩罕見字（Ext-B 區）與
  emoji，一般中文字不會再缺。
- 內文維持系統字（PingFang TC / 微軟正黑體 / Noto Sans CJK），引言不用標題字型。
- **2026-11-03 字型統一**：全站標題（含首頁分校資訊與校名、預約頁校名、入學護照的印章、環境頁）一律 LINE Seed；
  標題 700，800 只用在重點字（首屏「新發現」、30 週年大標）。明體與環境頁圓體已退場，見下方「已退場的字型」。

## 分片切法與首屏預載（`scripts/subset-critical-fonts.py`）

兩個字重各切成 108 片互斥 `unicode-range` 分片，聯集＝完整字型 cmap（不含空白字元，見下）：

1. **critical**：首屏用字（fixture 首頁主標＋五校名保底 ∪ `web/app/generated/first-screen-chars.json`
   實際量到的首屏用字），只有首屏真的用到的字重才預載。2026-12-21 起首頁標語的關鍵字是 ExtraBold，
   **兩個字重的 critical 都預載**（12,164＋11,924 bytes）。
2. **page**（2026-10-05 起）：`web/app/generated/page-font-chars.json`（`scripts/page-font-chars.cjs`
   從正式站各頁收集的 LINE Seed 用字）扣掉 critical，依「哪幾頁的哪個字重用到」分組：同一批頁面
   一起用到的字切在同一片，英數標點固定一片。inline 進 `font-subsets.css`。原本依字頻切，每頁都要抓
   4 片共約 160 KB 的 site 分片、內頁再加 5–10 片 common（/about 約 387 KB、/anniversary 約 525 KB）；
   改後每頁 3–8 片、33–72 KB（`web/tests/title-fonts.spec.ts` 擋每頁 100 KB）。
3. **site**：`scripts/data/lineseed-site-chars.txt`（以 `854e410` 為準的 737 字舊子集用字）扣掉
   critical 與 page，依字頻切片，同樣 inline（後台常改回舊文案）。
4. **其餘**：完整字型剩下的字依 Google Fonts 繁中字頻層級（`scripts/data/noto-sans-tc-frequency-tiers.json`，
   常用到罕用）排序切片，每片目標約 40 KB、上限 60 KB，寫進帶內容雜湊的
   `subsets/lineseed-extended-<hash>.css`，由 `web/app/plugins/title-font-slices.client.ts`
   在瀏覽器執行時掛上（不阻塞渲染，也不讓每頁 HTML 多幾十 KB 的 unicode-range）。

**LINE Seed 的 `@font-face` 只有這兩個來源**：`web/app/assets/css/font-subsets.css`（inline，700 的
page＋site 與兩個字重的 critical）與 `web/public/assets/fonts/subsets/lineseed-extended-<hash>.css`（其餘 700、
800 分片，檔尾再宣告一次兩個 critical，共約 200 個 `@font-face`）。`styles.css`／任何其他檔案不能再另外宣告
LINE Seed 的 `@font-face`（`web/tests/title-fonts.spec.ts` 會擋；兩份都留瀏覽器會重複下載同一批字）。
`web/app/generated/font-manifest.json` 記錄來源、`preload[]`（兩個 critical）與各字重的片數／
位元組數，`nuxt.config.ts` 用 `...fontManifest.preload` 預載。

**每個字重在兩支 CSS 裡的最後一段一定是 critical**（2026-12-22）。WebKit 算行高時，字型檔沒有空白字形就改用同字重
最後宣告的那一段，並馬上下載它；不是 critical 的話，每頁會白抓用不到的分片，下載期間行高還會先換成後備字型。
extended 檔尾那兩段看起來重複，不要刪：網址和 inline 的一樣，不會重複下載。

重切指令（需 fontTools 4.63.0＋Brotli；預設讀 `output/fonts-src/LINE_Seed_TW.zip`——`output/` 已
gitignore，沒有就下載，也可用 `--zip` 指定已下載的檔案）：

```sh
node scripts/page-font-chars.cjs   # 先收集各頁用字（預設讀正式站，只送 GET），改頁面文案或後台內容大改後重跑
uv run --no-project --with 'fonttools[woff]==4.63.0' python scripts/subset-critical-fonts.py [--zip PATH]
```

收字腳本只連指定的網站：第三方統計一律擋下，讀場次由腳本自己回假資料，不在後台「場次使用情況」留下查詢紀錄。
後台關閉中的頁面沿用字表裡原本的字；`--check` 只比對、不寫檔（2026-12-22）。

沒重跑 `page-font-chars.cjs` 不會缺字：新出現的字落在依字頻切的 common 分片，只是那一頁會多抓幾片。

重跑會核對每片 cmap、每字字寬與 halt 值跟官方 OTF 一致，並拿凍結原型的 `assets/fonts/lineseed-bd.woff`／
`lineseed-eb.woff`（737 字子集，`app.js`／`index.html` 專用，未受這次影響）逐字比對；完成後刪掉
`subsets/` 裡沒用到的舊雜湊檔。空白字元刻意不放進字形（避免改變既有標題行寬），critical 的
unicode-range 仍含 `U+20`，讓它成為 CSS 的 first available font（決定行框高度）；WebKit 要字型檔
真的有空白字形才算，靠的是上面的宣告順序。

**已刪除**：舊的 737 字子集 `lineseed-bd.woff(2)`／`lineseed-eb.woff(2)`（`subsets/lineseed-bd-critical-*`／
`lineseed-bd-remaining-*`）與 `scripts/optimize-site-fonts.py`。`scripts/check-font-coverage.py` 是給
凍結原型用的舊工具，不受這次改動影響。

## 已退場的字型（2026-11-03 字型統一）

使用者要求前台字型統一成首屏「在常春藤每一天都有新發現」的 LINE Seed TW：標題一律 LINE Seed，內文、小標籤、按鈕用系統字。
下列字型的字檔、`@font-face`、產生腳本、manifest 與測試已刪除；要追溯原檔看 `8c230fd4`（刪除前最後一版 main）。

- **分校明體** `Ivy Campus Serif`（Noto Serif TC 500 三個子集 `noto-serif-tc-500-{campus,visit,admission}.woff`，2026-09-22／23）：
  首頁「分校資訊」與五校校名、預約頁選中校名改 LINE Seed 700。`chars-serif.txt` 一併刪除，後台「校名」「首頁五校區塊標題」改讀 `chars-bd.txt`。
- **入學護照明體** `Ivy Passport Serif`（Noto Serif TC 600／900 分片 `admission/`，`scripts/subset-admission-fonts.py`、`admission-font-chars.cjs`，2026-09-28）：
  印章與券根改 LINE Seed 700（原本 Black 900；試過 800，本頁多一組 ExtraBold 分片會超過每頁 100 KB）；12–14px 的小標改系統字 600。LINE Seed 沒有「・」（U+30FB），印章外圈的「・」由系統字補。
- **環境頁圓體與手寫字** Chiron GoRound TC 400／700／800、芫荽 Iansui（`environment/`，約 13.7 MB，`scripts/subset-environment-fonts.py`、`environment-font-chars.cjs`，2026-09-28 起）：
  標題與積木上的名稱、數字改 LINE Seed 700（原本 800 的也降到 700），內文、小標籤、按鈕改系統字。
  `chars-environment.txt`／`chars-environment-text.txt` 刪除，後台環境頁的標題、章名、五顆心、名稱類欄位改讀 `chars-bd.txt`，內文類欄位不再提示。
- 統一後各頁 LINE Seed 用字變了，`page-font-chars.json` 用本機新版畫面讀正式站發布內容重量（`NUXT_WEBSITE_API_INTERNAL_BASE=https://web-production-04caa.up.railway.app`、`NUXT_PUBLIC_CONTENT_MODE=live`、只送 GET），再重跑 `subset-critical-fonts.py`。
- `web/tests/site-structure.spec.ts` 的「字型統一」測試擋這些字型名稱與字檔再出現。

## LINE Seed TW 原始檔與標點（2026-09-23 查證；ver02 已於 2026-09-25 取得並換上完整字型，見上）

- 原始檔取自 `https://seed.line.me/src/images/fonts/LINE_Seed_TW.zip`（ver02，OFL 1.1，含 OTF／TTF／WOFF2）。2026-09-23 查證時先與當時的 737 字子集逐字比對字寬 0 差異；2026-09-25 已直接用它產出上方的完整字型（100 片切法），這個歷史查證紀錄保留供追溯。
- 原始字型的 `halt` 只涵蓋「」『』（），「，」「。」是置中字形（墨色約 0.40–0.59em），完整字型也一樣無法靠字型收逗號句號。括號的 halt 值：「 XPlacement −320／XAdvance −500、（ −283／−500；`web/app/utils/paperPrints.ts` 的 canvas 標題照這組數值收行首括號，換標題字型時要重查。

## 入學資訊頁補字（2026-09-24；此節描述的 737 字子集已於 2026-09-25 由上方完整字型取代）

歷史紀錄：`lineseed-bd.woff` 曾在 2026-09-24 從 725 字擴充到 737 字（入學資訊頁新增 12 字：二冊囉寶曲月楚註貝退遲部）。2026-09-25 起 `web/` 已改用完整字型，不再需要逐次擴充子集補字；`chars-bd.txt`／`chars-eb.txt` 已是完整 cmap。凍結原型仍停在 737 字子集（見上），不會再補。

## 開場片頭倒數數字（2026-09-23）

- `oswald-700-leader.woff2`：Oswald 700，只含 0–9（1,560 bytes），CSS 名稱 `Ivy Leader`。字形接近 Academy leader 的粗黑體，只給 `web/app/utils/entranceCurtain.ts` 用 `FontFace` 畫進倒數字表；載入失敗會退回 Helvetica Neue／Arial。
- 來源：Google Fonts CSS API `family=Oswald:wght@700&text=0123456789` 的 woff2 子集，自行託管，瀏覽時不連第三方。OFL 1.1 授權附於 `oswald-700-leader-OFL.txt`（[原始出處](https://github.com/google/fonts/tree/main/ofl/oswald)）。
- 只用於 Nuxt `web/`，不加入凍結的根目錄原型與打包器。

## 頁首品牌字型（2026-09-16）

- 中文「常春藤教育機構」使用 Noto Sans TC 600，檔案 `noto-sans-tc-600-brand.woff`。
- 30 週年版（`index.html?anni=a|b|c#/home`）的「週年」兩字另切 `noto-sans-tc-600-anni.woff`（同家族同字重，`unicode-range:U+5E74,U+9031`），來源是 Google Fonts 的 `NotoSansTC[wght].ttf` 用 fontTools instancer 定在 wght 600 後 `pyftsubset --text=週年`。
- 品牌英文與導覽英文使用 Source Sans 3 400，檔案 `source-sans-3-400-brand.woff`；2026-09-17 擴充為 ASCII U+0020–U+007E，涵蓋大小寫英文、數字與基本標點。
- 來源為 [Google Fonts CSS API](https://developers.google.com/fonts/docs/css2)，分別指定上述 family、字重與 `text` 取得用字子集，再以 FontTools 轉為 WOFF。英文子集擴充時已確認既有品牌字元的字寬不變。
- 原始授權：[Noto Sans TC](https://github.com/google/fonts/tree/main/ofl/notosanstc)、[Source Sans 3](https://github.com/google/fonts/tree/main/ofl/sourcesans3)。OFL 授權全文保存在各字型旁的 `*-OFL.txt`。
- `python3 package_preview.py` 會將這兩個子集內嵌到 `brand-fonts.css`，供 `index.html` 使用，並一併內嵌到單檔預覽。這能避免直接開啟本機 HTML 時，字型檔請求受到 file URL 的跨來源限制。
- 中文字型只用於 `.brand-name`；英文字型用於 `.brand-english` 與 `.header-en`，其他標題繼續使用 LINE Seed TW。中文品牌文案或英文非 ASCII 用字更動時需重新產生對應子集。
- **woff2（2026-10-20 起）**：三個品牌子集各有同名 `.woff2`，`styles.css` 的 `@font-face` 先給 woff2、woff 留作退路，`nuxt.config.ts` 預載的是 woff2（brand 3,580 → 2,700、anni 1,852 → 1,228、Source Sans 10,512 → 8,164 bytes）。woff2 只是由 woff 換殼（字形與 cmap 不變），補字時照上面的步驟先產 woff，再轉 woff2，並把兩種檔各自的 sha256 前 8 碼更新到 `?v=`：

  ```sh
  uv run --with fonttools --with brotli python -c "
  import sys; from fontTools.ttLib import TTFont
  for n in sys.argv[1:]:
      f = TTFont(n); f.flavor = 'woff2'; f.save(n[:-5] + '.woff2')
  " noto-sans-tc-600-brand.woff noto-sans-tc-600-anni.woff source-sans-3-400-brand.woff
  shasum -a 256 *-brand.woff2 *-anni.woff2 | cut -c1-8
  ```

  轉完用 fontTools 比對 woff 與 woff2 的 `getBestCmap()` 與 `getGlyphOrder()` 相同。凍結原型與 `package_preview.py` 仍只用 woff。
