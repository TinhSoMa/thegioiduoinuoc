# AGENTS.md

## What this is
- Artifact/workspace directory: not a git repo; no source manifest or build/test/lint tooling.
- Primary artifact: `apk/Thế giới nước sinh tồn_1.2.4.apks` (~552 MiB), a `.apks` Android split-APK bundle (ZIP) for app version 1.2.4.
- Derived QoL releases: `apk/qol_mod_1.2.4_v3/` and `apk/TheGioiNuocSinhTon_1.2.4_QOL_x86_64_v3.zip`.
- Derived reverse-engineering workspace: `reverse/` (see below).
- `apk/.thumbnails/` is file-manager metadata; ignore it.

## Rules for agents
- Do not invent or run build/test commands; none exist here.
- Quote paths in shell commands: directory/file names contain spaces and Vietnamese diacritics.
- Do not modify, re-zip, rename, or delete the original `.apks` unless explicitly asked.
- Use the prepared `reverse/` workspace for game-logic reading. Do not reopen/extract the APK for routine reads.
- Do not create additional extracted copies of the APK in the repo.
- Do not extract the full ~849 MB asset pack unless explicitly asked; run the selected extractor instead.
- Treat `reverse/1.2.4/extracted/`, `pretty/`, and `normalized/` as generated files. Do not hand-edit them; update `notes/` or `qol/` instead.

## Reverse workspace
- Root: `reverse/`
- Versioned data: `reverse/1.2.4/`
- Source verification: `reverse/1.2.4/source.json` (source/split SHA256, 805-file manifest).
- Selected extraction: `805/805` files, `0` missing/extra/hash mismatch, ~30.3 MB.
- Full `split_IT` asset pack is **not** extracted: 11,090 files / ~849 MB. Images/audio/prefabs are omitted by design.

Read these first:
- `reverse/1.2.4/pretty/index.pretty.js` — formatted game bundle (`assets/main/index.js`).
- `reverse/1.2.4/pretty/bundle.pretty.js` — formatted support bundle/ProtocolCodec.
- `reverse/1.2.4/normalized/BuildingProduceCfg.json` — factory recipes.
- `reverse/1.2.4/normalized/BuildingProduceParamCfg.json` — queue/auto params.
- `reverse/1.2.4/normalized/config_index.json` — config asset name to source mapping.
- `reverse/1.2.4/notes/factory-logic.md` — factory/production logic, flow, risks, test notes.
- `reverse/1.2.4/qol/qol_application_v3.js` — current QoL source (v2 kept alongside).

Commands:
- Re-extract same version: `python reverse\tools\extract_selected.py --version 1.2.4`
- Extract a new version: `python reverse\tools\extract_selected.py --version 1.2.5`
- The extractor reads `split_IT.apk` directly from the `.apks`, uses a temporary split, and deletes it.
- `ripgrep` is not currently in PATH; use `Select-String` or the Grep tool. `js-beautify` was used via `npx`, not installed globally.

## Bundle contents (verified)
- `base.apk`, `split_config.vi.apk`, `split_config.xhdpi.apk`, `split_config.x86_64.apk`, `split_IT.apk`.
- Only `x86_64` native ABI is present; physical ARM devices are unsupported.
- Install with `bundletool install-apks --apks="<path>"`, or unzip and `adb install-multiple` all splits.

## QoL v3 state
- Final package: `apk/qol_mod_1.2.4_v3/` and `apk/TheGioiNuocSinhTon_1.2.4_QOL_x86_64_v3.zip`.
- ZIP SHA256: `4CFE6714FB030A4BF329125B732AAF804442FAC7D140D07F4C049E4BEC5AE353`.
- 5 APKs re-signed with `CN=QOL`; install requires `-i com.android.vending`.
- Features: `COLLECT ALL`; continuous `AUTO COOK` for `食品厂` / `食品厂B` only; no paid auto bypass; auto is client-side and OFF by default.
- Auto respects level, queue cap 6, stock cap, and current resources; it never calls `buyProducts`.
- Test caveat: current test account has no food factory. Auto start/queue was verified with `切鱼厂`; direct food-factory path is still unverified.
- Do not overwrite v1/v2 packages.
