# Thế Giới Nước Sinh Tồn — QoL & Reverse Workspace

Local workspace for reverse-engineering and QoL work on **Thế giới nước sinh tồn 1.2.4** (`x86_64`).

Game binaries and built APK/ZIP packages are **not tracked in Git**. The `apk/` directory is local-only.

Remote: `https://github.com/TinhSoMa/thegioiduoinuoc.git`

## Layout

- `AGENTS.md` — workspace rules, verified facts, and current QoL state.
- `reverse/README.md` — reverse-engineering workspace usage.
- `reverse/tools/extract_selected.py` — selected-file extractor for the `.apks` bundle.
- `reverse/1.2.4/notes/factory-logic.md` — factory/production logic notes.
- `reverse/1.2.4/qol/qol_application.js` — canonical QoL implementation source; Git history replaces per-feature version files.
- `reverse/1.2.4/source.json` — extraction manifest and hashes.

Generated extraction output is ignored by Git:

- `reverse/1.2.4/extracted/`
- `reverse/1.2.4/pretty/`
- `reverse/1.2.4/normalized/`

## Recreate the selected extraction

Place the original bundle at `apk/Thế giới nước sinh tồn_1.2.4.apks`, then run:

```powershell
python reverse\tools\extract_selected.py --version 1.2.4
```

The extractor reads `split_IT.apk` directly from the `.apks` bundle and does not extract the full asset pack.

## QoL current (canonical)

Source: `reverse/1.2.4/qol/qol_application.js`

- `AUTO CHẾ ĐỘ` menu; `AUTO` manufacturing for all factory types; `AUTO ẢI` for mainline stages.
- Manufacturing respects level, queue cap 6, stock cap, resources, and pending reservations; default `LOW>HIGH`; auto-collect every 8 s.
- `AUTO ẢI` immediately skips the win-popup countdown and requests the next stage; works from stage/battle/win/fail popup, and does not claim pirate rewards or switch scenes by itself.
- During battle, auto presses the game's skip button as soon as it becomes visible; it respects the normal 10 s MainLine wait and does not use the button when hidden (for example, ải 5).
- Stops on defeat, level gate, leaving stage context, missing config, or manual popup-off.
- Mobile-only, no keyboard shortcuts; client-side and OFF by default.
- Deployed via root hot-update to `/data/data/com.thegioinuoc.vn/files/gx_game_hotupdate/application.js`, preserving app data. No APK package yet.

Verified on LDPlayer `emulator-5554`: canonical source loads; pirate-progress StageView enable; auto-skipped stages 19-32 as soon as the skip button appeared; immediate next-stage worked; manual off mid-battle at ải 32. Mock tests cover battle skip, win-popup timing, and fallback paths.

## QoL v4 (previous)

Source: `reverse/1.2.4/qol/qol_application_v4.js`

- `COLLECT ALL` and `AUTO PRODUCE` for all regular factory types.
- Default recipe order `LOW>HIGH`; `ORDER` toggles `HIGH>LOW`.
- Auto-collect every 8 s; auto pauses while the app is hidden.
- Client-side, OFF by default; never buys, speeds up, cancels, or uses paid auto.

## QoL v3 (previous)

Final package files are kept locally under `apk/` only:

- `apk/qol_mod_1.2.4_v3/`
- `apk/TheGioiNuocSinhTon_1.2.4_QOL_x86_64_v3.zip`

APKs are `x86_64` only, signed as `CN=QOL`, and require installation with `-i com.android.vending`.
