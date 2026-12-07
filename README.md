# Thế Giới Nước Sinh Tồn — QoL & Reverse Workspace

Local workspace for reverse-engineering and QoL work on **Thế giới nước sinh tồn 1.2.4** (`x86_64`).

Game binaries and built APK/ZIP packages are **not tracked in Git**. The `apk/` directory is local-only.

Remote: `https://github.com/TinhSoMa/thegioiduoinuoc.git`

## Layout

- `AGENTS.md` — workspace rules, verified facts, and current QoL state.
- `reverse/README.md` — reverse-engineering workspace usage.
- `reverse/tools/extract_selected.py` — selected-file extractor for the `.apks` bundle.
- `reverse/1.2.4/notes/factory-logic.md` — factory/production logic notes.
- `reverse/1.2.4/qol/qol_application_v4.js` — current QoL implementation source (v3 kept as fallback).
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

## QoL v4 (current)

Source: `reverse/1.2.4/qol/qol_application_v4.js`

- `COLLECT ALL` and `AUTO PRODUCE` for all regular factory types.
- Default recipe order `LOW>HIGH`; `ORDER` toggles `HIGH>LOW`.
- Auto-collect every 8 s; auto pauses while the app is hidden.
- Client-side, OFF by default; never buys, speeds up, cancels, or uses paid auto.
- Deployed via root hot-update to `/data/data/com.thegioinuoc.vn/files/gx_game_hotupdate/application.js`, preserving app data. No v4 APK package yet.

Verified on LDPlayer `emulator-5554`: `食品厂 -> 烤鱼`, `切鱼厂 -> 生鱼片`, `海水厂 -> 淡水`; queue cap respected; auto-collect/restart; background pause; LOW/HIGH order unit test.

## QoL v3 (previous)

Final package files are kept locally under `apk/` only:

- `apk/qol_mod_1.2.4_v3/`
- `apk/TheGioiNuocSinhTon_1.2.4_QOL_x86_64_v3.zip`

APKs are `x86_64` only, signed as `CN=QOL`, and require installation with `-i com.android.vending`.
