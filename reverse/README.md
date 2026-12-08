# Reverse workspace - Thế giới nước sinh tồn

Workspace này để đọc lại logic game mà không phải mở APK mỗi lần.
File gốc trong `..\apk\` chỉ được đọc, không sửa.

## Cấu trúc

```text
reverse\
  tools\
    extract_selected.py
  1.2.4\
    source.json
    extracted\
      assets\assets\main\index.js
      assets\assets\config_vi\...
      assets\assets\building\...
      assets\src\chunks\bundle.js
      assets\application.js
    pretty\
      index.pretty.js
      bundle.pretty.js
    normalized\
      BuildingProduceCfg.json
      BuildingProduceParamCfg.json
      config_index.json
      ...các config khác...
    notes\
      factory-logic.md
      dual-combine-logic.md
      data\dual-combine\
    qol\
      qol_application.js
      qol_application_v2.js
      qol_application_v3.js
      qol_application_v4.js
```

## Dữ liệu đã extract

- APK gốc: `..\apk\Thế giới nước sinh tồn_1.2.4.apks`
- Split dùng để đọc: `split_IT.apk`
- 805 file, khoảng 30.3 MB
- 647 config đã chuẩn hóa
- `config_vi\cc.config.json` là metadata package Cocos, không phải config data
- Hash và danh sách file: `1.2.4\source.json`
- Đã kiểm tra: 805/805 file được chọn, 0 thiếu, 0 thừa, 0 sai hash.
- Chưa extract toàn bộ asset pack: `split_IT` có 11.090 file / ~849 MB.
  Phần ảnh, âm thanh, prefab... không cần cho việc đọc logic.

## Cách đọc nhanh

- Logic game chính:
  `1.2.4\extracted\assets\assets\main\index.js`
- Bản dễ đọc hơn:
  `1.2.4\pretty\index.pretty.js`
- Module phụ/ProtocolCodec:
  `1.2.4\extracted\assets\src\chunks\bundle.js`
- Config đã bóc wrapper Cocos:
  `1.2.4\normalized\`
- Tra cứu tên config theo UUID:
  `1.2.4\normalized\config_index.json`
- Ghi chú logic xưởng:
  `1.2.4\notes\factory-logic.md`
- Ghi chú logic DualCombine / Hợp Nhất (runtime 1.4.6.26):
  `1.2.4\notes\dual-combine-logic.md`
- Config snapshot DualCombine:
  `1.2.4\notes\data\dual-combine\`
- Source QoL hiện tại (canonical):
  `1.2.4\qol\qol_application.js`
- Feature `AUTO GHÉP` DualCombine:
  `1.2.4\qol\qol_dualcombine.js`
- Lịch sử QoL:
  Git history (v2-v4 giữ làm mốc cũ)
- Fallback đã ký:
  `1.2.4\qol\qol_application_v3.js`

Nên tìm trong `pretty\index.pretty.js` hoặc `extracted\assets\assets\main\index.js`
theo tên module/class/request, không cần đọc toàn bộ.

## Extract lại / cập nhật version

Từ thư mục `reverse`:

```powershell
python .\tools\extract_selected.py
```

Mặc định script:

- tìm file `.apks` trong `..\apk\`
- đọc `split_IT.apk` trực tiếp từ trong `.apks`
- ghi vào `1.2.4\`
- extract các phần:
  - `assets/assets/main/`
  - `assets/assets/config_vi/`
  - `assets/assets/building/`
  - `assets/src/chunks/`
  - `assets/application.js`
  - `assets/src/import-map.json`
  - `assets/src/settings.json`
  - `assets/src/system.bundle.js`

Khi có version mới:

```powershell
python .\tools\extract_selected.py --version 1.2.5
```

Script không copy APK; chỉ extract phần cần đọc. `source.json` lưu hash
APK gốc và `split_IT.apk` để kiểm tra đúng version.

## Format JS

```powershell
npx --yes js-beautify -f .\1.2.4\extracted\assets\assets\main\index.js -o .\1.2.4\pretty\index.pretty.js
npx --yes js-beautify -f .\1.2.4\extracted\assets\src\chunks\bundle.js -o .\1.2.4\pretty\bundle.pretty.js
```

## Ghi chú

- Đây không phải giải mã: APK/APKS là ZIP, JS và config là text/JSON thường.
- Không sửa file trong `extracted\`; nếu cần thay đổi, sửa bản copy hoặc ghi chú.
- `source.json` là nguồn xác minh: hash, kích thước, danh sách file.
- `normalized\` bóc wrapper Cocos dạng:
  `json[5][0][2]["data"]`.
- `config_index.json` ánh xạ tên config -> file nguồn -> file đã chuẩn hóa.
- `notes/data/dual-combine/` là snapshot config runtime đã chọn lọc, không do extractor tạo và không phải bản extract đầy đủ của APK.
- Runtime hiện tại là official APK `kangame` + root hot-update `1.4.6.26`, QoL đặt tại `/data/data/com.thegioinuoc.vn/files/gx_game_hotupdate/application.js`. Không cài APK `CN=QOL` lên app official; xem `AGENTS.md` để biết hash, backup và rollback.
