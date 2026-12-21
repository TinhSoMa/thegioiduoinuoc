# Báo cáo tiến độ QoL Auto Production

Cập nhật: 2026-12-19
Trạng thái: đã code, đã deploy hot-update; đã xác minh live factory, farm harvest, equip make/collect, equip fast pick + make lại ngay, sequential one-at-a-time; UI/UX mới và loại `Xưởng Sự Kiện` đã xác minh live. **Pet chưa có công trình; farm plant chưa quan sát; role chính chưa retest.**

## 1.3. UI/UX overhaul + loại Xưởng Sự Kiện 2026-12-19

- Source `qol_production.js`: **70,185 bytes**, SHA256 `09BA1B33258F622BD78D7313F9090BAF5037F7BDAF8CDF8952A65EDB2E90AC12`; `node --check` passes; device hash matches canonical.
- Root modal `660x1160`; `PAGE_SIZE=3` thẻ 2 hàng/trang (`BẬT/TẮT · tên xưởng`, dưới là sản phẩm + `Kho: ...`), pager `64x64`; picker `5` món/trang, hàng `92px` 2 dòng, pager lớn; tabs/`CK`/`KIỂU`/`BẬT HẾT`/`TẮT HẾT`/`ĐÓNG` cao `60–68px`.
- Đã bỏ `buildingBtn.node.setName(...)` vì Cocos runtime báo `is not a function`; đã sửa label tên xưởng trong picker lên `y=456` để không bị hàng đầu che; row đầu `362` (không filter) / `320` (có filter).
- `Xưởng Sự Kiện` bị loại khỏi tab `XƯỞNG` và auto/collect: `isEventFactory` nhận `WellKnownBuilding.BUILDING_FESTIVAL` / `buildType === '活动工厂'` hoặc `buildCfg.name === 'Xưởng Sự Kiện'`; `buildingKind` trả `null`. Config cũ của xưởng sự kiện được bỏ qua, không đổi schema.
- Test sau thay đổi: `test_production_v1.js` **48/48** (thêm 4 test xưởng sự kiện), `test_production_equip_v2.js` **29/29**, `test_production_allmode.js` **5/5**; `test_citywar_v9.js` **201/201**, DualCombine multilevel **49/49**, Ải/Pirate/Radar đều pass.
- Live LDPlayer `emulator-5554` (guest level 22): config mở `entries=19`, pager `1/5`, picker `1/2`; không còn `TypeError`/`button error`; swipe trên nút menu không mở config, tap kế tiếp mở bình thường. Tất cả AUTO để OFF.
- Live lọc xưởng sự kiện 2026-12-19 sau khi world load ổn định: cả 5 trang chỉ còn 13 xưởng thường, không còn `Xưởng Sự Kiện` (trước lọc nó nằm trang 1); lần mở đầu thấy `Không có công trình` do đang reconnect (`ResendFailed: seqNo=343`), không phải lỗi lọc. Sau kiểm tra: menu đóng, icon Q hiện, tất cả AUTO OFF; game đang ở popup mất kết nối máy chủ.
- Backup file thiết bị trước deploy UI: `/sdcard/Download/tgdn_before_ui_20261219_application.js`, `..._qol_production.js`, `..._qol_citywar.js`, `..._qol_dualcombine.js`; backup trước khi lọc xưởng sự kiện: `/sdcard/Download/qol_production_before_event_filter_20261219.js`.

## 1.2. Equip fast pick/make fix (2026-12-16)

- File `qol_production.js`: **58,440 bytes**, SHA256 `771C8CDA048B4F2CF6527434B3C2C0E5E8DC993C804D2811E61BB0F9EEAFDC5D`.
- Thay đổi:
  - `send(..., done)` nhận callback response; `collectReadyEquip` truyền callback để đọc `resp.equipId`.
  - Khi `PickMadeEquipRequest` thành công (`equipId`): xóa `equipPending`, xóa `equipStartAt`, set `b.equipMaking = null`, log `equip picked <id> equipId=<id>`, rồi tick nhanh để make món kế tiếp.
  - `MakeEquipRequest` response xóa pending của công trình ngay, tránh chờ `PENDING_MS = 10s`.
  - Thêm guard `equipStartAt` 5s cho tới khi model/server xác nhận; `startReadyEquip` chỉ start khi thực sự không còn `equipMaking`.
- Test:
  - `C:\Users\congt\AppData\Local\Temp\opencode\test_production_equip_v2.js`: **29/29 pass** (thêm case pick success clears making/pending, make sau pick, guard).
  - `test_production_v1.js`: **44/44**; `test_production_allmode.js`: **5/5**; `node --check` pass.
- Live test trên LDPlayer (role chính level 38):
  - Log `equip ready pick 1装备厂 finish=...` → `response collect equip` → `equip picked 1装备厂 equipId=蓝武器1` → `make equip 1装备厂 -> 1001 gap=253ms` (sau đó 166–249ms).
  - Không còn make kế tiếp trễ 7–8s; không có `auto error`/`start send error`/tick error. Pick trùng chỉ xảy ra khi response đầu chưa có `equipId` (retry 2s), không lặp sau khi pick thành công.
- Backup bản trước fix: `/sdcard/Download/qol_production_before_pickfix_20261216.js`; bản push: `/sdcard/Download/qol_production_equip_fast_20261216.js` (bản trước đó).
- Sau test: đã tắt `AUTO SẢN XUẤT`, trả lựa chọn equip về `Giáp · Xanh`; `AUTO TÌNH BÁO`/`AUTO GHÉP` bị bật nhầm khi thao tác toạ độ menu rồi đã tắt; tất cả AUTO OFF, menu đóng. Lưu ý radar auto đã gửi vài event trong lúc bật nhầm.

## 1. Đã làm xong

- Tạo module mới `reverse/1.2.4/qol/qol_production.js`.
  - 4 adapter: `factory`, `equip` (trang bị), `farm` (nông trại), `pet` (thú cưng).
  - Config v2 lưu theo tài khoản qua `BSEntry.storage`; key `QOL_AUTO_PRODUCTION_V2`.
  - UI 4 tab, 6 dòng/trang, picker 8 món/trang, món khóa có nhãn `[khóa]`.
  - `BẬT HẾT` chọn món đầu tiên dùng được; `TẮT HẾT` tắt cả tab.
  - `AUTO`, `CK` (chu kỳ), `KIỂU` (`TẤT CẢ` / `LẦN LƯỢT`) đều đã có.
  - Không mua bán, không speed-up, không tự chọn món, không auto-feed.
- Dọn `qol_application.js`: xóa code auto factory cũ, thêm loader `qol_production.js`, thêm nút menu `AUTO SẢN XUẤT` không đè các nút khác.
- Sửa các lỗi trong quá trình làm:
  - `TẤT CẢ` trước đây chỉ start factory; đã sửa để start cả 4 loại.
  - `ensureConfig` không đọc sớm khi `storage._id` chưa có; tránh load `entries=0` sai.
  - Gate official auto của factory đổi từ “có quyền auto là bỏ qua” sang “chỉ bỏ qua khi chính công trình có `factory.autoProductId`”.
- Test:
  - `C:\Users\congt\AppData\Local\Temp\opencode\test_production_v1.js`: **44/44 pass**.
  - `C:\Users\congt\AppData\Local\Temp\opencode\test_production_allmode.js`: **5/5 pass**.
  - `node --check` pass cho cả `qol_production.js` và `qol_application.js`.
- Deploy hot-update lên LDPlayer:
  - `/data/data/com.thegioinuoc.vn/files/gx_game_hotupdate/qol_production.js`
  - owner `10088:10088`, mode `600`, SELinux `u:object_r:app_data_file:s0:c88,c256,c512,c768`.
  - Hash trên thiết bị khớp local: `5AD604D05CEA3618F3BD9793D90C4DFC72B5C662DFD731F12DFE788E50E077C7`.
- Xác minh runtime một phần trên role guest level 21:
  - Chọn `NHÀ BẾP`/`食品厂B` món `Rượu` (酒精).
  - Log: `start factory 1食品厂B -> 酒精` → `response factory 1食品厂B`; lặp lại theo tick.
  - Queue lên `5/6`; khi hết `小麦` thì auto ngừng gửi, hiện `Chờ tài nguyên/kho`, không crash.
   - Đã xác minh live collect factory: log `response collect factory 1食品厂B`.
   - Đã tắt `AUTO SẢN XUẤT` và đóng menu; hiện auto OFF, không còn gửi request.

## 1.1. Live test 2026-12-15 (guest level 21)

- Bật `AUTO SẢN XUẤT` với 3 mục: `Nhà Bếp Nông Sản`/`Rượu`, `Nông Trại 1`/`Ngô`, `Xưởng Chế Tạo Trang Bị`/`Giáp Xanh`.
- Log chính:
  - `AUTO BẬT (3)`
  - `make equip 1装备厂 -> 2001` → `response equip 1装备厂`
  - `response collect farm 1`
  - `start factory 1食品厂B -> 酒精` → `response factory 1食品厂B`
- Equip collect/pick: lúc `12:45:56` có `response collect equip 1装备厂`, ngay sau đó QoL make lại `2001`; xác nhận `PickMadeEquipRequest` chạy khi món hoàn tất.
- Farm plant: chọn `Lúa Mì`, rồi `Ngô`; sau đó thử Farm2/Farm3 với `Cà Rốt`. Không có log `plant farm`; chỉ có thêm `response collect farm 1` và status chung `Chờ tài nguyên/kho`. Cần làm rõ lý do (mục 7) trước khi coi farm plant là đã xác minh.
- Pet: tab `THÚ CƯNG` hiển thị `Không có công trình`; role guest chưa có công trình thú cưng.
- Sequential:
  - Đổi `KIỂU: LẦN LƯỢT`, chọn thêm `Nhà Máy Đồ Chơi`/`Chai Trôi Dạt`.
  - Log lặp: `start factory 1玩具厂 -> 漂流瓶` → `Lần lượt: Nhà Máy Đồ Chơi` → `response factory 1玩具厂`, khoảng `1,2 s`/lần.
  - Mỗi lần chỉ một request; không thấy gửi đồng thời.
- Dọn trạng thái: `AUTO TẮT`; chỉ còn `Nhà Bếp Nông Sản` enabled; Farm1, equip, metal, toy đã tắt; `KIỂU` trả về `TẤT CẢ`; menu đóng.

## 2. Chưa làm / cần làm tiếp

### Ưu tiên cao
1. ~~Xóa log debug tạm `skip diag ...` trong `qol_production.js`~~ — đã xóa ngày 2026-12-14; test vẫn 44/44 và 5/5.
2. ~~Xác minh live collect cho factory~~ — đã xác minh ngày 2026-12-14: `response collect factory 1食品厂B`, không nhận món ngoài lựa chọn.
3. **Xác minh live 3 hệ còn lại** — một phần ngày 2026-12-15:
   - ~~Nông trại harvest~~: đã thấy `response collect farm 1` (một farm). **Plant chưa quan sát**: sau harvest, chọn `Lúa Mì`/`Ngô`, rồi thử thêm Farm2/Farm3 với `Cà Rốt`, nhưng không có `plant farm`; trạng thái chỉ ghi `Chờ tài nguyên/kho`. Có thể farm đang được trồng sẵn hoặc bị official auto/stock chặn; cần làm rõ lý do.
   - ~~Trang bị~~: đã thấy `make equip 1装备厂 -> 2001`, `response equip 1装备厂`, và `response collect equip 1装备厂`; sau collect tự make lại.
   - **Thú cưng**: tab `THÚ CƯNG` báo `Không có công trình` trên guest level 21; không thể live-test.
   - Chỉ các mục được chọn mới chạy; Farm2/3/4, metal, toy, equip đã tắt lại sau test.
4. ~~**Xác minh `LẦN LƯỢT` live**~~ — đã xác minh ngày 2026-12-15: mỗi tick chỉ một công trình, log `Lần lượt: Nhà Máy Đồ Chơi` rồi `start factory 1玩具厂 -> 漂流瓶`, lặp ~1,2 s/lần. Chưa quan sát xoay vòng nhiều công trình vì chỉ một mục còn đủ điều kiện.
5. **Retest role chính level 38** sau khi đổi gate official auto:
   - Role `27594745329044` có `autoProduceForever=true`.
   - Cần xác nhận QoL vẫn start được công trình không có `autoProductId`, và bỏ qua công trình có auto product thật.
6. **Cập nhật `AGENTS.md`** với hash/trạng thái production — đã cập nhật ngày 2026-12-15.

### Ưu tiên trung bình
7. Làm rõ status: `Chờ tài nguyên/kho` hiện gộp nhiều lý do (hết cost, đầy kho, đầy queue, official auto, pending). Nên log/status lý do cụ thể khi cần.
8. ~~Quyết định có loại `Xưởng Sự Kiện` (event factory) khỏi tab `XƯỞNG` không~~ — đã loại ngày 2026-12-19 và xác minh live cả 5 trang; `补给厂`/`芯片厂` đã bị loại trước đó.
9. Kiểm tra lại logic đếm stock/queue toàn cục: hiện đang cộng tất cả factory cùng loại, không chỉ công trình được chọn. Đúng thiết kế tạm thời nhưng cần xác nhận với UI.

### Không làm (theo yêu cầu mới)
10. **Không build APK Android**. Chỉ dùng hot-update.
    - Có file trung gian cũ `apk/.local-build-tools/qol-current-aligned.apk` chứa hash production cũ `3AD3AF...`; không dùng, không cài.
    - Không đụng `.apks` gốc.

## 3. Trạng thái môi trường hiện tại

- Thiết bị: LDPlayer `emulator-5554`, package `com.thegioinuoc.vn`.
- Role đang mở: guest level 22 (sau deploy UI/UX ngày 2026-12-19); lần kiểm tra cuối đang ở popup mất kết nối máy chủ (`ResendFailed: seqNo=343`).
- Auto production: **OFF**; menu Q đã đóng, icon Q hiện; `CK: 1s`, `KIỂU: TẤT CẢ`; nhiều xưởng thường vẫn enabled theo config cũ nhưng AUTO tắt nên không gửi request.
- `AUTO TÌNH BÁO`, `AUTO GHÉP`, `AUTO ẢI`, `AUTO THÀNH TRÌ` đều OFF.
- `adb` cần chạy `adb root` trước khi push/chown file hot-update; nếu không sẽ `Permission denied`.
- File hot-update hiện tại:
  - `application.js`: 42,283 bytes, SHA256 `9618B4E24AB25508EF88CC800D6D2ADF14CAD02D77D3B2B4A036CD2276A997BE`.
  - `qol_production.js`: 70,185 bytes, SHA256 `09BA1B33258F622BD78D7313F9090BAF5037F7BDAF8CDF8952A65EDB2E90AC12`.
  - `qol_dualcombine.js`: 37,521 bytes, SHA256 `C1CCFDCE00201F162BFA090E10F7ED80CBE5D08281AA0AB9DDC927AD0DD931FB`.
  - `qol_citywar.js`: 67,917 bytes, SHA256 `4D35A91D1D5A84E85DA208054DB98E33F3A77E72B9D35D5F4CB41FE02D0F9FB0`.
  - `qol_pirate.js` `F83EAD...`, `qol_radar.js` `0CD58E...` không đổi.
- Backup liên quan: `/sdcard/Download/tgdn_before_ui_20261219_*`; `/sdcard/Download/qol_production_before_event_filter_20261219.js`; `/sdcard/Download/qol_application_before_production_20261212.js`; `/sdcard/Download/qol_production_before_diag_cleanup_20261214.js`.
- City-war vẫn chờ cửa sổ chiến mới để test live; không liên quan production.

## 4. Cách chạy lại nhanh

```powershell
node --check "reverse\1.2.4\qol\qol_production.js"
node "C:\Users\congt\AppData\Local\Temp\opencode\test_production_v1.js"
node "C:\Users\congt\AppData\Local\Temp\opencode\test_production_allmode.js"

adb root
adb push "reverse\1.2.4\qol\qol_production.js" /data/local/tmp/qol_production.js
adb shell "cp /data/local/tmp/qol_production.js /data/data/com.thegioinuoc.vn/files/gx_game_hotupdate/qol_production.js"
adb shell "chown 10088:10088 /data/data/com.thegioinuoc.vn/files/gx_game_hotupdate/qol_production.js"
adb shell "chmod 600 /data/data/com.thegioinuoc.vn/files/gx_game_hotupdate/qol_production.js"
adb shell "restorecon /data/data/com.thegioinuoc.vn/files/gx_game_hotupdate/qol_production.js"
```

## 5. Ghi chú để không quên

- UI tọa độ canvas 720x1280, thiết bị 1080x1920 (scale 1.5).
- Nút menu `AUTO SẢN XUẤT` mở config; muốn tắt auto phải mở config rồi bấm `AUTO: BẬT`.
- Config production lưu theo role; đổi role sẽ thấy config khác.
- Nếu mở config quá sớm sau login và thấy `entries=0`, đợi refresh 2 giây hoặc đóng/mở lại; `ensureConfig` sẽ load khi `storage._id` đã có.
- Test suite nằm ở temp, không nằm trong repo.



[x] Inspect current QoL factory code, menu helpers, and module patterns
[x] Create qol_production.js with config, UI, and 4 adapters
[x] Remove old factory auto code from qol_application.js and add loader
[x] Build and run mock tests plus node --check
[x] Deploy to LDPlayer and verify selected-only behavior
[x] Update AGENTS.md with implementation state