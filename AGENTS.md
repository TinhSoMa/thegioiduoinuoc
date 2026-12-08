# AGENTS.md

## What this is
- Git repo initialized; tracked files are docs, QoL sources, extractor, and extraction manifest. Game binaries stay local.
- Primary artifact: `apk/Thế giới nước sinh tồn_1.2.4.apks` (~552 MiB), a `.apks` Android split-APK bundle (ZIP) for app version 1.2.4.
- Derived QoL releases: `apk/qol_mod_1.2.4_v3/` and `apk/TheGioiNuocSinhTon_1.2.4_QOL_x86_64_v3.zip`; v4 is source-only hot-update so far.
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
- `reverse/1.2.4/qol/qol_application.js` — canonical QoL source; edit this file, use Git for history (v2-v4 kept as history).

Commands:
- Re-extract same version: `python reverse\tools\extract_selected.py --version 1.2.4`
- Extract a new version: `python reverse\tools\extract_selected.py --version 1.2.5`
- The extractor reads `split_IT.apk` directly from the `.apks`, uses a temporary split, and deletes it.
- `ripgrep` is not currently in PATH; use `Select-String` or the Grep tool. `js-beautify` was used via `npx`, not installed globally.

## Bundle contents (verified)
- `base.apk`, `split_config.vi.apk`, `split_config.xhdpi.apk`, `split_config.x86_64.apk`, `split_IT.apk`.
- Only `x86_64` native ABI is present; physical ARM devices are unsupported.
- Install with `bundletool install-apks --apks="<path>"`, or unzip and `adb install-multiple` all splits.

## QoL current state (canonical)
- Source: `reverse/1.2.4/qol/qol_application.js`; 44,361 bytes; SHA256 `54D3A5C1268D2CEFB4A2BC28072A1F14827496FE9F22F333954E8C2D3DEC9497`; `node --check` passes. v5/v6 files were folded into this canonical file.
- Features: `AUTO CHẾ ĐỘ` menu; `AUTO` manufacturing for all factory types; `AUTO ẢI` for mainline stages; mobile-only, no keyboard shortcuts.
- Manufacturing respects building level, queue cap 6, stock cap, resources, and pending reservations; default `LOW>HIGH`; never calls `buyProducts`; auto-collect every 8 s.
- `AUTO ẢI`: client-side, OFF by default, session-only marker `QOL_STAGE_AUTO`; enables in stage scene, battle scene, win popup, or fail popup; tick every 1 s.
- Auto does not wait for the official 5 s countdown. On win popup it immediately calls the popup's `_onBtnNextLevel()` (stop timer + `_exitPop(true)`) and guards against duplicate requests for 10 s.
- Auto skips the battle as soon as `PvEBattleView._btn_skip.visible` becomes true, via `_onBtnSkip()` (which calls `battle.skipBattle()`); 2 s throttle; it does not bypass the game's 10 s MainLine skip wait. Ải 5 has no skip button.
- Never claims pirate rewards or auto-switches scenes; stops on defeat, level gate, leaving stage context, missing config, or manual popup-off.
- Stage context check includes `SceneType.Stage`, `STAGE_BATTLE_WIN_POP`, `BATTLE_FAILED_POP`, and `SceneType.Battle` with a MainLine battle. Early game uses the pirate-progress StageView; `gotPirateEvent=false` is normal and must not block auto.
- QoL marks `stagePending` during the popup and allows an 8 s scene-transition grace, so it does not clear `AUTO_STATE_BATTLE` while loading. If the next request stalls, QoL starts the next fight after 15 s.
- Deployed by root hot-update, not re-signed APK: `/data/data/com.thegioinuoc.vn/files/gx_game_hotupdate/application.js`, owner `10082:10082`, mode `600`. v3 remains embedded as fallback.
- Pre-v6 app-data backup: `/sdcard/Download/tgdn_before_v6_20261208_000845.tar.gz` (~99 MB). Pre-v4 backup kept.
- Verified on LDPlayer `emulator-5554`: canonical source loads; Q menu at design top-right (tap ~`984,300` physical); enable from pirate-progress StageView; auto-skipped stages 19-32 as soon as the skip button appeared; immediate next-stage worked; turned auto off mid-battle at ải 32 (`stage auto off`). Earlier stage-8 run stopped with `thua ải 8`.
- Mock test: `C:\Users\congt\AppData\Local\Temp\opencode\tgdn_124\test_stage_v6.js`; passes gate, pirate-panel allow, leave-stage stop, level gate, failure stop, win-popup immediate next/off, start fight, battle wait, battle skip, enable-at-win-popup, next-stage fallback, battle-context wait.
- APK packaging deferred; keystore password unknown.

## QoL v4 state
- Source: `reverse/1.2.4/qol/qol_application_v4.js`; 28,683 bytes; SHA256 `fa66d065224cd8b430dd980a05d7d91c444d0ab948b079d2358df3e856d5ee3c`; `node --check` passes.
- Features: `COLLECT ALL`; `AUTO PRODUCE` for all regular factory types via `isFactory()`; default `LOW>HIGH`; `ORDER` toggles `HIGH>LOW`; auto-collect every 8 s; client-side and OFF by default.
- Auto respects building level, queue cap 6, stock cap, current resources, and in-flight pending reservations; it never calls `buyProducts`.
- Auto pauses while the app is hidden and skips starts while official `autoProduceForever` / `autoProduceEndTime` is active.
- Deployed by root hot-update, not re-signed APK: `/data/data/com.thegioinuoc.vn/files/gx_game_hotupdate/application.js`, owner `10082:10082`, mode `600`. v3 remains embedded as fallback.
- Pre-v4 app-data backup: `/sdcard/Download/tgdn_before_v4_20261207_223640.tar.gz` (~95 MB).
- Verified on LDPlayer `emulator-5554`: v4 loads; UI/menu; `食品厂 -> 烤鱼`; `切鱼厂 -> 生鱼片`; `海水厂 -> 淡水`; 6 starts per factory; auto-collect/restart; app-hidden pause (device 22:45:03-22:46:43, no starts).
- `pickRecipe` order verified with a Node mock: LOW picks L1, HIGH picks L5. On-device higher-level recipe selection was not observed because tested factories only exposed L1.
- Official auto-active skip is implemented but not device-tested. v4 APK packaging is deferred; keystore password is unknown.

## QoL v3 state
- Final package: `apk/qol_mod_1.2.4_v3/` and `apk/TheGioiNuocSinhTon_1.2.4_QOL_x86_64_v3.zip`.
- ZIP SHA256: `4CFE6714FB030A4BF329125B732AAF804442FAC7D140D07F4C049E4BEC5AE353`.
- 5 APKs re-signed with `CN=QOL`; install requires `-i com.android.vending`.
- Features: `COLLECT ALL`; continuous `AUTO COOK` for `食品厂` / `食品厂B` only; no paid auto bypass; auto is client-side and OFF by default.
- Auto respects level, queue cap 6, stock cap, and current resources; it never calls `buyProducts`.
- V3-era test caveat: food factory was absent then; v4 later verified the `食品厂` path. Kept as historical v3 state.
- Do not overwrite v1/v2/v3 packages.
