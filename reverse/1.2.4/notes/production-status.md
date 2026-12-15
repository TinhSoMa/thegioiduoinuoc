# Báo cáo tiến độ QoL Auto Production

Cập nhật: 2026-12-13 (giờ thiết bị ~18:07)
Trạng thái: đã code, đã deploy hot-update, đã xác minh start factory; **chưa xác minh live đủ 4 hệ và chưa collect live**.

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

## 2. Chưa làm / cần làm tiếp

### Ưu tiên cao
1. ~~Xóa log debug tạm `skip diag ...` trong `qol_production.js`~~ — đã xóa ngày 2026-12-14; test vẫn 44/44 và 5/5.
2. ~~Xác minh live collect cho factory~~ — đã xác minh ngày 2026-12-14: `response collect factory 1食品厂B`, không nhận món ngoài lựa chọn.
3. **Xác minh live 3 hệ còn lại**:
   - Nông trại: `FarmPlantRequest` + `FarmHarvestRequest`.
   - Trang bị: `MakeEquipRequest` + `PickMadeEquipRequest`.
   - Thú cưng: `PetBreedRequest` + `GetMaturePetRequest`.
   - Mỗi hệ chỉ cần 1 món/công trình được chọn; xác nhận không đụng công trình không chọn.
4. **Xác minh `LẦN LƯỢT` live**:
   - Bật `KIỂU: LẦN LƯỢT`, xác nhận mỗi ~200 ms gửi 1 công trình, xoay vòng, không gửi trùng.
5. **Retest role chính level 38** sau khi đổi gate official auto:
   - Role `27594745329044` có `autoProduceForever=true`.
   - Cần xác nhận QoL vẫn start được công trình không có `autoProductId`, và bỏ qua công trình có auto product thật.
6. **Cập nhật `AGENTS.md`** với hash/trạng thái production (đang được cập nhật cùng báo cáo này; nếu chưa thấy thì bổ sung).

### Ưu tiên trung bình
7. Làm rõ status: `Chờ tài nguyên/kho` hiện gộp nhiều lý do (hết cost, đầy kho, đầy queue, official auto, pending). Nên log/status lý do cụ thể khi cần.
8. Quyết định có loại `Xưởng Sự Kiện` (event factory) khỏi tab `XƯỞNG` không; hiện vẫn hiện vì `isFactory()` true. `补给厂`/`芯片厂` đã bị loại.
9. Kiểm tra lại logic đếm stock/queue toàn cục: hiện đang cộng tất cả factory cùng loại, không chỉ công trình được chọn. Đúng thiết kế tạm thời nhưng cần xác nhận với UI.

### Không làm (theo yêu cầu mới)
10. **Không build APK Android**. Chỉ dùng hot-update.
    - Có file trung gian cũ `apk/.local-build-tools/qol-current-aligned.apk` chứa hash production cũ `3AD3AF...`; không dùng, không cài.
    - Không đụng `.apks` gốc.

## 3. Trạng thái môi trường hiện tại

- Thiết bị: LDPlayer `emulator-5554`, package `com.thegioinuoc.vn`.
- Role đang mở: guest level 21 (không phải role chính level 38).
- Auto production: **OFF**; menu Q đã đóng.
- Config production của role guest đã lưu mục `食品厂B` / `酒精` (enabled).
- Role chính `27594745329044` có config production riêng; chưa retest sau thay đổi gate.
- `adb` cần chạy `adb root` trước khi push/chown file hot-update; nếu không sẽ `Permission denied`.
- File hot-update hiện tại:
  - `application.js`: 34,898 bytes, SHA256 `8CFD099DE9C81A696497A73F3C291D363BF8C8A477281087873E4E8BF1DDEABA`.
  - `qol_production.js`: 48,303 bytes, SHA256 `5AD604D05CEA3618F3BD9793D90C4DFC72B5C662DFD731F12DFE788E50E077C7`.
- Backup liên quan: `/sdcard/Download/qol_application_before_production_20261212.js`; `/sdcard/Download/qol_production_before_diag_cleanup_20261214.js`.
- Module khác không đổi: `qol_dualcombine.js` `59E896...`, `qol_citywar.js` `51DE1F...`, `qol_pirate.js` `F83EAD...`, `qol_radar.js` `0CD58E...`.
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



 Inspect current QoL factory code, menu helpers, and module patterns
[ ] Create qol_production.js with config, UI, and 4 adapters
[ ] Remove old factory auto code from qol_application.js and add loader
[ ] Build and run mock tests plus node --check
[ ] Deploy to LDPlayer and verify selected-only behavior
[ ] Update AGENTS.md with implementation state