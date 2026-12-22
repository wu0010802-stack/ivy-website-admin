# 常春藤 30 週年紀念影片《長成自己喜歡的樣子》第二版

2026-12-22。整支重做（使用者看過三張定格與 10 秒動態試片後：「好 幫我整隻都重做」）。第一版在 [`../anniversary-film-20261110/`](../anniversary-film-20261110/)，配樂沿用同一份總譜。
創意、分鏡、字與出處見 [`TREATMENT.md`](TREATMENT.md)，檔案規格與發布前要確認的事見 [`DELIVERY.md`](DELIVERY.md)。

主片 1920×1080、直式 1080×1920，30 fps、2 分 24 秒（4320 格），90 BPM（一拍 20 格、一小節 80 格）。

## 成品與影格都不進版控

輸出全部在 `output/anniversary-film/`（已 gitignore）：成品 `final-v2/`、片段 `v2/seg-{h,v}/`、實拍影格 `v2/shots-{h,v}/`、字 `v2/text-{h,v}/`、快取 `v2/cache/`。
**這個資料夾只放程式和文件，沒有孩子的影像**（repo 是公開的，要不要、怎麼放由使用者決定，見 DELIVERY.md）。

## 怎麼做的

| 檔案 | 做什麼 |
|---|---|
| `film/timeline.py` | 第一、二幕的鏡頭：星環轉到哪一年、環多大、哪棟校舍從哪裡進場。所有時間都在這裡 |
| `film/campus_data.py`、`campus.py` | 五校 247 扇窗、57 格走廊拱廊的手標座標；把白天的校舍圖改成「天還沒亮、燈先亮」，每扇窗自己的開燈時間 |
| `film/sky.py`、`homes.py`、`orbs.py`、`act12.py` | 會轉的星空與星軌、校園之間的透天厝街坊、一年一屆的照片燈籠、第一幕合成 |
| `film/city_build.py`、`city_act.py`、`geo.py` | 高雄真實街道（OpenStreetMap）變成夜裡的燈，從五校往外亮開，最後落進明華那一點光 |
| `film/edl.py`、`sub_lib.py`、`footage_build.py`、`interp.py`、`footage.py` | 第三、四幕：剪接表、反算燒入字幕、慢動作補幀、統一調色 |
| `film/act5.py` | 第五幕：舞台光圈變星環、月亮變圓、校徽、地平線亮起來 |
| `film/text.html`、`text.cjs`、`textpos.py` | 全片的字（無頭 Chromium 逐格算成透明底 PNG） |
| `audio/foley.py`、`mix_final.py` | 跟著畫面格數合成的音效；和配樂相加、量響度 |
| `film/render.py`、`assemble.py`、`sheet.py`、`qa.py` | 每 40 格一個片段（改哪裡只重算那幾段）；最後合成四個交付檔、封面與總表、成片檢查 |

光都在線性空間相加，最後才壓成螢幕亮度；移動有 180 度快門的動態模糊；夜空加一點顆粒與抖色，壓縮後不會有色帶。

### 清掉燒入字幕（`sub_lib.py`、`footage_build.py`）

兩支原片都有燒入字幕。第一版避開字幕只用上半截，直式要放大；這一版把字幕清掉，直式可以用完整的 4K 直幅。

- 明華那支：把同一句字幕出現期間的很多格疊起來，留下來的就是乾淨字形；柔陰影和淡入淡出的半透明字用「圖層怎麼疊上去就怎麼除回來」反算，只有完全蓋住的筆畫交給 LaMa 補。
  亮度與顏色要分開算（影片壓縮時顏色的解析度低，白字旁邊的顏色會被沖淡），不然手臂上會留一塊一塊的灰印。
- **兩句字幕交叉溶接的那幾格清不乾淨**（兩句疊在一起、半透明，每次溶接的曲線還不一樣）。不要硬清：直式的入點避開那幾格（`edl.py` 的 `tv`）；第一鏡〈抱住老師〉躲不掉，改成腰部以上的近景，框整個放在字幕上緣以上。
- 每一句字幕的陰影濃淡不太一樣，逐句看過調的（`edl.py` 的 `shade`）：反算過頭會在皮膚和白衣服上留亮斑，不夠會留灰印。
- 補好的筆畫用光流搬到鄰近的格子，手腳揮太快跟不上的那幾格會自己偵測、單獨重補。
- 投籃那一鏡橫式的框會往上帶到右上角的校徽：用校徽的精確輪廓當遮罩補掉。
- 畢業典禮那支沒有陰影，直接補。
- 全部在本機跑，孩子的畫面沒有傳到任何外部服務。

## 重算

需要：Python 3.13（torch、onnxruntime、opencv、scipy、soundfile、pyloudnorm、mido）、ffmpeg、fluidsynth、Playwright 的 Chromium。
素材放在 `output/anniversary-film/`：`src/minghua.mp4`、`src/graduation.mp4`（園方雲端的兩支 4K 直式原片）、`rife/RIFEv4.26_0921/flownet.pkl`、`lama/lama_fp32.onnx`、`samples/`（Salamander 鋼琴取樣）、`osm/`（`scripts/osm-fetch.sh`）、`v2/fonts/`（LINE Seed TW 四個字重＋官網的兩個品牌字子集）。

```bash
cd design/anniversary-film-20261222/film
python3 city_build.py && python3 sub_lib.py && python3 textpos.py
python3 ../../anniversary-film-20261110/scripts/build_crest_layers.py
python3 footage_build.py h && python3 footage_build.py v      # 可以同時開兩三個（一鏡一個鎖）；4K 影格一個行程約 3 GB 記憶體
python3 fix_first.py                                              # 投籃那一鏡（橫式）最前面兩格
python3 render.py h 0 4320 4 && python3 render.py v 0 4320 4
node text.cjs h ../../../output/anniversary-film/v2/text-h 0 4320
node text.cjs v ../../../output/anniversary-film/v2/text-v 0 4320
cd ../../anniversary-film-20261110/music && python3 render.py && python3 mix.py
cd ../../anniversary-film-20261222/audio && python3 foley.py h && python3 foley.py v && python3 mix_final.py
cd ../film && python3 assemble.py h && python3 assemble.py v
python3 sheet.py                                                  # 封面與總表
python3 qa.py ../../../output/anniversary-film/final-v2/*.mp4      # 格數、響度、黑格、跳動、閃爍
```

單看一格：`python3 act12.py h /tmp/x 420 1030`、`python3 city_act.py v /tmp/x 1500`、`python3 footage.py h /tmp/x 2240`、`python3 act5.py v /tmp/x 3850`。
