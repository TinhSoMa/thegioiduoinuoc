# Thế Giới Nước Sinh Tồn — QoL & Reverse Workspace

Local workspace for reverse-engineering and QoL work on **Thế giới nước sinh tồn 1.2.4** (`x86_64`).

Game binaries and built APK/ZIP packages are **not tracked in Git**. The `apk/` directory is local-only.

Current runtime path: **official `kangame`-signed APK plus root hot-update QoL**. Do not install `CN=QOL` APKs over the official app; that breaks Google/Facebook/EWan login and account linking.

Remote: `https://github.com/TinhSoMa/thegioiduoinuoc.git`

## Layout

- `AGENTS.md` — workspace rules, verified facts, and current QoL state.
- `APK_QOL_HOTUPDATE_PLAYBOOK.md` — reusable QoL APK + hot-update + signing + Google login playbook.
- `reverse/README.md` — reverse-engineering workspace usage.
- `reverse/tools/extract_selected.py` — selected-file extractor for the `.apks` bundle.
- `reverse/1.2.4/notes/factory-logic.md` — factory/production logic notes.
- `reverse/1.2.4/notes/dual-combine-logic.md` — DualCombine / Hợp Nhất logic, enums, config and runtime snapshot.
- `reverse/1.2.4/notes/data/dual-combine/` — exact config tables for DualCombine.
- `reverse/1.2.4/qol/qol_application.js` — canonical QoL implementation source; Git history replaces per-feature version files.
- `reverse/1.2.4/qol/qol_dualcombine.js` — `AUTO GHÉP` DualCombine feature loaded by `qol_application.js`.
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

- `AUTO CHẾ ĐỘ` menu; `AUTO` manufacturing for all factory types; `AUTO ẢI` for mainline stages; `AUTO GHÉP` for DualCombine; `AUTO THÀNH TRÌ` for World City War.
- Manufacturing respects level, queue cap 6, stock cap, resources, and pending reservations; default `LOW>HIGH`; auto-collect every 8 s.
- `AUTO ẢI` immediately skips the win-popup countdown and requests the next stage; works from stage/battle/win/fail popup, and does not claim pirate rewards or switch scenes by itself.
- `AUTO GHÉP` merges pieces, submits completed orders, and produces missing demanded pieces; limited orders first, `HALF_LOCKED` targets preferred; cleanup-merges unrelated duplicates when there are no orders or the board is near-full (`emptyCount <= 2`); breaks demand only when full; 100 ms tick with 0 ms merge gap and immediate next tick after response; production minimum gap 100 ms plus 50 ms server-CD margin, no post-success response delay; runtime produce ~165-200 ms and merges 136-306 ms; weighted producer selection; never buys, sells, or takes chest.
- During battle, auto presses the game's skip button as soon as it becomes visible; it respects the normal 10 s MainLine wait and does not use the button when hidden (for example, ải 5).
- Stops on defeat, level gate, leaving stage context, missing config, or manual popup-off.
- Mobile-only, no keyboard shortcuts; client-side and OFF by default.
- Deployed via root hot-update over the official app's `1.4.6.26` hot-update at `/data/data/com.thegioinuoc.vn/files/gx_game_hotupdate/`, with `application.js`, `qol_dualcombine.js`, and `qol_citywar.js`, preserving app data. No APK package needed.
- Rollback: delete `application.js`, `qol_dualcombine.js`, and `qol_citywar.js`, force-stop the app, and reopen. Official hot-update files are not overwritten.

Verified on the official app / LDPlayer `emulator-5554`: QoL loads and builds its menu; login succeeds with the same guest role/openId after account linking; auto production worked across `食品厂`, `切鱼厂`, `海水厂`, `材料厂`, `服装厂`; auto turned OFF cleanly. Auto-stage was previously verified (stages 19-32, immediate next-stage). `AUTO GHÉP` produced, merged (including `HALF_LOCKED` targets), cleanup-merged unrelated duplicates, and submitted DualCombine orders for slots 1 and 2; after the 100 ms production update, consecutive produce was ~165-200 ms, merges were 136-306 ms, longer gaps only appeared when merges/submits interleaved, and `auto off` stopped actions with no API/tick errors. Guide mode intentionally pauses auto and the menu shows `(GUIDE/WAIT/TOUCH)`.

Migration/login backup and full VM rollback: `C:\Users\congt\AppData\Local\Temp\opencode\tgdn_loginfix_backup_20261208_081247\`. See `AGENTS.md` for cert fingerprints, guest IDs, and current install state.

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
