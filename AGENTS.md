# AGENTS.md

## What this is
- Git repo initialized; tracked files are docs, QoL sources, extractor, and extraction manifest. Game binaries stay local.
- Primary artifact: `apk/Thế giới nước sinh tồn_1.2.4.apks` (~552 MiB), a `.apks` Android split-APK bundle (ZIP) for app version 1.2.4.
- Current install strategy: original `kangame`-signed APK plus root hot-update QoL. `CN=QOL` APKs break Google/Facebook/EWan login and account linking, so do not install them over the official app.
- Long-term update-enabled QoL APK: `apk/TheGioiNuocSinhTon_1.2.4_QOL_universal_longterm.apk`; it keeps QoL in packaged `application.js` while allowing the official hot-update. Tested on LDPlayer to `1.4.7`; installed on A53 ARM64 with QoL, and user reports Google login success.
- Derived QoL releases: `apk/qol_mod_1.2.4_v3/` and `apk/TheGioiNuocSinhTon_1.2.4_QOL_x86_64_v3.zip`; v4 is source-only hot-update so far. These are historical.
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
- `APK_QOL_HOTUPDATE_PLAYBOOK.md` — reusable process for update-enabled QoL APKs, hot-update manifests, signing, install-over, and Google login.
- `reverse/1.2.4/pretty/index.pretty.js` — formatted game bundle (`assets/main/index.js`).
- `reverse/1.2.4/pretty/bundle.pretty.js` — formatted support bundle/ProtocolCodec.
- `reverse/1.2.4/normalized/BuildingProduceCfg.json` — factory recipes.
- `reverse/1.2.4/normalized/BuildingProduceParamCfg.json` — queue/auto params.
- `reverse/1.2.4/normalized/config_index.json` — config asset name to source mapping.
- `reverse/1.2.4/notes/factory-logic.md` — factory/production logic, flow, risks, test notes.
- `reverse/1.2.4/notes/dual-combine-logic.md` — DualCombine / Hợp Nhất logic, enums, config, runtime snapshot; config data in `notes/data/dual-combine/`.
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

## Install / login state (current)
- Installed app is the original `kangame`-signed bundle, not a QoL-signed APK. Package `com.thegioinuoc.vn`, `versionName=1.2.4`, `versionCode=14`.
- Official cert SHA256: `E1113BEC9C8C1D238157D865C296B5BE5DEAE46FD982A51CD8F62D464121741A`.
- Previous QoL cert (`F0:E3:94:BE...`) caused Google/Facebook/EWan login and account-linking failures; do not install `CN=QOL` APKs over the official app.
- Guest role survived reinstall/restore: nickname `Thiên Đài8839`, `playerId=24299738708839`, level 10, `mainlineStage=34`, `newRole=false`; openId `179663649509501192122565`.
- User confirmed account link completed; native logs show `BindActivity`/`UserCenterActivity` opening and returning to `AppActivity`, then successful login with the same role. `_SDK_onLoginSuccess.isAuth` remained `false`, so do not use that flag alone as link proof.
- Official hot-update downloaded to `/data/data/com.thegioinuoc.vn/files/gx_game_hotupdate/` is `1.4.6.26` (`assets/`, `project.manifest`, `src/settings.json`, `src/chunks/bundle.js`).
- Migration backup: `C:\Users\congt\AppData\Local\Temp\opencode\tgdn_loginfix_backup_20261208_081247\` (CE/DE/external app data, old QoL/hot-update, screenshots, full VM `LDPlayer_full_before_official.ldbk`).
- QoL rollback: delete `/data/data/com.thegioinuoc.vn/files/gx_game_hotupdate/application.js`, force-stop, then reopen. No official hot-update file is overwritten.

## QoL current state (canonical)
- Source: `reverse/1.2.4/qol/qol_application.js`; 44,645 bytes; SHA256 `437702C0AF847819AE0EDC4F79E09DBE38BE2142A3639D974A5E4D3D2D5A6BC4`; `node --check` passes. v5/v6 files were folded into this canonical file.
- DualCombine feature: `reverse/1.2.4/qol/qol_dualcombine.js`; 29,278 bytes; SHA256 `59E8967F066DDEFC9ECF1DA105F518F0D1442F06D376D4C084FE586DC916FE1F`; `node --check` passes. Producer selection is weighted from `produceLibEntries`.
- City-war feature: `reverse/1.2.4/qol/qol_citywar.js`; 32,966 bytes; SHA256 `DE3A3CE0C43B4073FBBBD10F10B97FCFABFC6355A5CF3D844D22545646B70247`; `node --check` passes.
- Loaders: two lines in `Application.init(engine)` after `cc = engine;`: `System.import('./qol_dualcombine.js').then(m => m.install(this, engine)).catch(e => console.log('[QOL] dualcombine load error: ' + e));` then `System.import('./qol_citywar.js').then(m => m.install(this, engine)).catch(e => console.log('[QOL] citywar load error: ' + e));`
- Features: `AUTO CHẾ ĐỘ` menu; `AUTO` manufacturing for all factory types; `AUTO ẢI` for mainline stages; `AUTO GHÉP` for DualCombine; `AUTO THÀNH TRÌ` for World City War; mobile-only, no keyboard shortcuts.
- `AUTO GHÉP`: client-side, OFF by default, session-only; merges pieces, submits completed orders, and produces missing demanded pieces. Limited orders first; `HALF_LOCKED` targets preferred; cleanup-merges unrelated duplicate pieces even when empty cells remain; breaks demand only when full (`emptyCount === 0`); tick 100 ms, merge gap 0 ms, next merge scheduled immediately after response; runtime merges ~136-306 ms including server RTT; production minimum gap 100 ms plus 50 ms server-CD margin, no post-success response delay; consecutive produce runtime ~165-200 ms, longer only when merges/submits interleave; stops auto with `auto off (NO_STAMINA)` when active orders still need pieces and no unlocked producer has enough stamina, after pending submits/cleanup merges; producer selection uses weighted output × `2^-chain-depth` and targets only missing demand; respects level/stock/stamina/empty-cell and pending requests; never buys, sells, or takes chest.
- `AUTO GHÉP` deployment: both `application.js` and `qol_dualcombine.js` in `/data/data/com.thegioinuoc.vn/files/gx_game_hotupdate/`, owner `10083:10083`, mode `600`, SELinux `u:object_r:app_data_file:s0:c83,c256,c512,c768`; missing categories prevented module load. Latest pre-update backup `/sdcard/Download/qol_dualcombine_before_stamina_stop_20261209.js`; earlier `/sdcard/Download/qol_dualcombine_before_produce100_20261209.js` and `/sdcard/Download/qol_dualcombine_before_20261208_mergefast.js`.
- `AUTO THÀNH TRÌ`: client-side, OFF by default, session-only; menu button opens `CHỌN MỤC TIÊU` config overlay with `TẤN CÔNG` and `PHÒNG THỦ` lists; one active objective at a time, one selected target per list; attack defaults to assembly city or first declared target, defense requires manual selection from guild-owned cities; never declares, assembles, claims, buys, sells, or switches scenes.
- `AUTO THÀNH TRÌ` attack sends all eligible fleets to the selected declared city, ongoing `CTS_BATTLING` cities first, then lower enemy atk/def counts; defense sends eligible fleets to the selected own city even outside war.
- `AUTO THÀNH TRÌ` eligibility: `MoveFleetsToCityRequest` direct send; movement includes `IDLE` and `QUEUING` city-model fleets; exclude treasure fleets, fleets already at target city, chip-mine grids, zero-durability fleets, and recently pending fleets; attack petrol uses `ceil(getAttackCityPetrolCostUnit(distance) * distance) * fleetCount` from guild home, defense uses no petrol; partial affordable attack fleets allowed.
- `AUTO THÀNH TRÌ` repair: only knocked-out (`durability <= 0`) `IDLE` fleets; `FleetRepairParamRequest` cost check then `RepairFleetRequest` using `GameConstants.DURABY_ITEM`; partial repair allowed when at least one unit cost is available; insufficient items cause `NO_DURA` and a 30 s block; repaired fleets are resent next tick. `QUEUING` fleets can move but are not repaired.
- `AUTO THÀNH TRÌ` cooldowns: tick 1 s, 1.5 s send cooldown, 1.2 s response cooldown, 3 s error backoff, 6 s pending marker, 30 s repair/no-dura block, 15 s API retry.
- `AUTO THÀNH TRÌ` deployment: `application.js` hash `437702...` and `qol_citywar.js` hash `DE3A3C...` in `/data/data/com.thegioinuoc.vn/files/gx_game_hotupdate/`, owner `10083:10083`, mode `600`, SELinux `u:object_r:app_data_file:s0:c83,c256,c512,c768`; pre-v2 backup `/sdcard/Download/qol_citywar_before_v2_20261209.js`; older pre-citywar backup `/sdcard/Download/tgdn_before_citywar_20261208_190907.tar.gz`.
- Manufacturing respects building level, queue cap 6, stock cap, resources, and pending reservations; default `LOW>HIGH`; never calls `buyProducts`; auto-collect every 8 s.
- `AUTO ẢI`: client-side, OFF by default, session-only marker `QOL_STAGE_AUTO`; enables in stage scene, battle scene, win popup, or fail popup; tick every 1 s.
- Auto does not wait for the official 5 s countdown. On win popup it immediately calls the popup's `_onBtnNextLevel()` (stop timer + `_exitPop(true)`) and guards against duplicate requests for 10 s.
- Auto skips the battle as soon as `PvEBattleView._btn_skip.visible` becomes true, via `_onBtnSkip()` (which calls `battle.skipBattle()`); 2 s throttle; it does not bypass the game's 10 s MainLine skip wait. Ải 5 has no skip button.
- Never claims pirate rewards or auto-switches scenes; stops on defeat, level gate, leaving stage context, missing config, or manual popup-off.
- Stage context check includes `SceneType.Stage`, `STAGE_BATTLE_WIN_POP`, `BATTLE_FAILED_POP`, and `SceneType.Battle` with a MainLine battle. Early game uses the pirate-progress StageView; `gotPirateEvent=false` is normal and must not block auto.
- QoL marks `stagePending` during the popup and allows an 8 s scene-transition grace, so it does not clear `AUTO_STATE_BATTLE` while loading. If the next request stalls, QoL starts the next fight after 15 s.
- Deployed by root hot-update over official `1.4.6.26`, not by re-signed APK: `/data/data/com.thegioinuoc.vn/files/gx_game_hotupdate/application.js`, owner `10083:10083`, mode `600`, SELinux `app_data_file`. File hash matches source; `application.js` was absent before deployment and no official file was overwritten.
- Pre-v6 app-data backup: `/sdcard/Download/tgdn_before_v6_20261208_000845.tar.gz` (~99 MB). Pre-v4 and login-fix backups kept.
- Verified on official app / LDPlayer `emulator-5554`: QoL loads and builds menu; Q icon at physical `~986,285`; menu opens/closes; auto produced across `食品厂`, `切鱼厂`, `海水厂`, `材料厂`, `服装厂`; auto turned OFF cleanly; login still succeeded with same guest role/openId.
- `AUTO GHÉP` runtime verified in DualCombine after 100 ms production update: logs show `auto on`, repeated produce/merge (including `HALF_LOCKED` targets), and submits for slots 1 and 2; consecutive produce ~165-200 ms and merges 136-306 ms, with longer gaps only when merges/submits interleave; no `api load error`, produce/merge error, or tick exceptions; `auto off` stopped actions. Earlier 0.1 s/weighted-producer verification covered cleanup progression and `submit request/order 267`. Guide mode (`_isGuiding`) intentionally skips auto; menu shows `AUTO GHÉP: BẬT (GUIDE/WAIT/TOUCH)` when paused.
- `AUTO THÀNH TRÌ` runtime verified on LDPlayer after v2 deploy: module loads (`[QOL-CW] installed`), menu button appears, config overlay `CHỌN MỤC TIÊU` opens/renders without color or runtime errors, shows TẤN CÔNG/PHÒNG THỦ lists, and no `api load error`, send error, or tick exception. Lists were empty in the tested state because there were no declarations and the current scene had no guild city models. Full attack/defense behavior is not yet runtime-tested because it needs an active declaration or a populated world-city state.
- City-war mock test v2: `C:\Users\congt\AppData\Local\Temp\opencode\test_citywar_v2.js`; 72/72 pass, including declared-target filtering, assembly/pinned selection, defense outside war, own-city pruning, target-city exclusion, `IDLE`+`QUEUING` movement, broken-fleet repair, partial repair, `QUEUING` no-repair, no-dura blocking, petrol rounding, payloads, pause/error gates, and config overlay construction.
- Older city-war mock test: `C:\Users\congt\AppData\Local\Temp\opencode\test_citywar_v1.js`; historical 41/41 pass for the prior attack-only behavior.
- Current LDPlayer state: Quê Hương/DualCombine board; `AUTO GHÉP` and `AUTO THÀNH TRÌ` left OFF after verification; production test consumed stamina to 0; city-war config overlay closed; tutorial is not blocking auto.
- Previous canonical test: auto-skipped stages 19-32 as soon as the skip button appeared; immediate next-stage worked; manual off mid-battle at ải 32 (`stage auto off`). Latest deploy only confirmed `stage api ready`, not a full auto-stage run.
- Mock test: `C:\Users\congt\AppData\Local\Temp\opencode\tgdn_124\test_stage_v6.js`; passes gate, pirate-panel allow, leave-stage stop, level gate, failure stop, win-popup immediate next/off, start fight, battle wait, battle skip, enable-at-win-popup, next-stage fallback, battle-context wait.
- DualCombine pacing mock test: `C:\Users\congt\AppData\Local\Temp\opencode\test_dualcombine_v2.js`; 18/18 pass, including the 100 ms minimum gap, cd margin, no post-success response delay, immediate reschedule, and error backoff.
- DualCombine helper regression test: `C:\Users\congt\AppData\Local\Temp\opencode\tgdn_124\test_dualcombine_v1.js`; 21/21 pass, including weighted producer/depth preference and missing-demand-only targeting.
- Do not package/install a `CN=QOL` APK; current supported path is official APK plus root hot-update. Keystore password remains unknown.

## QoL v4 state
- Source: `reverse/1.2.4/qol/qol_application_v4.js`; 28,683 bytes; SHA256 `fa66d065224cd8b430dd980a05d7d91c444d0ab948b079d2358df3e856d5ee3c`; `node --check` passes.
- Features: `COLLECT ALL`; `AUTO PRODUCE` for all regular factory types via `isFactory()`; default `LOW>HIGH`; `ORDER` toggles `HIGH>LOW`; auto-collect every 8 s; client-side and OFF by default.
- Auto respects building level, queue cap 6, stock cap, current resources, and in-flight pending reservations; it never calls `buyProducts`.
- Auto pauses while the app is hidden and skips starts while official `autoProduceForever` / `autoProduceEndTime` is active.
- Historical: deployed by root hot-update, not re-signed APK: `/data/data/com.thegioinuoc.vn/files/gx_game_hotupdate/application.js`, owner `10082:10082`, mode `600`; v3 was embedded as fallback at the time. Superseded by canonical.
- Pre-v4 app-data backup: `/sdcard/Download/tgdn_before_v4_20261207_223640.tar.gz` (~95 MB).
- Verified on LDPlayer `emulator-5554`: v4 loads; UI/menu; `食品厂 -> 烤鱼`; `切鱼厂 -> 生鱼片`; `海水厂 -> 淡水`; 6 starts per factory; auto-collect/restart; app-hidden pause (device 22:45:03-22:46:43, no starts).
- `pickRecipe` order verified with a Node mock: LOW picks L1, HIGH picks L5. On-device higher-level recipe selection was not observed because tested factories only exposed L1.
- Official auto-active skip is implemented but not device-tested. v4 APK packaging is deferred; keystore password is unknown.

## QoL v3 state
- Final package: `apk/qol_mod_1.2.4_v3/` and `apk/TheGioiNuocSinhTon_1.2.4_QOL_x86_64_v3.zip`.
- ZIP SHA256: `4CFE6714FB030A4BF329125B732AAF804442FAC7D140D07F4C049E4BEC5AE353`.
- 5 APKs re-signed with `CN=QOL`; historical only. Do not install over the official app: login/account linking breaks.
- Features: `COLLECT ALL`; continuous `AUTO COOK` for `食品厂` / `食品厂B` only; no paid auto bypass; auto is client-side and OFF by default.
- Auto respects level, queue cap 6, stock cap, and current resources; it never calls `buyProducts`.
- V3-era test caveat: food factory was absent then; v4 later verified the `食品厂` path. Kept as historical v3 state.
- Do not overwrite v1/v2/v3 packages.
