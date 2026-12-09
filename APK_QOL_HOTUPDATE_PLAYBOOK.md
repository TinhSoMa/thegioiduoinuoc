# Playbook: QoL APK + hot-update + login

Tài liệu này ghi lại quy trình đã dùng để làm bản QoL dài hạn cho **Thế giới nước sinh tồn 1.2.4**, và cách áp dụng lại cho session khác hoặc game khác.

## 0. Kết quả đã xác nhận

- Game: `com.thegioinuoc.vn`, versionName `1.2.4`, versionCode `14`.
- APK dài hạn: `apk/TheGioiNuocSinhTon_1.2.4_QOL_universal_longterm.apk`.
- Kích thước: `929,830,061 B`.
- SHA256: `85DE5A195088C8D4A6C7022F968A98D6D68FF185ACEDF4A0F9FEC884F1426897`.
- Cert: `CN=QOLTEST`, SHA256 `469C8D2A0601905C2624F5081E5A40F0AF8D72F21A69063DE7AF9C788D2FF9EA`.
- Đã test trên LDPlayer `x86_64`: game tự tải hot-update lên `1.4.7`, vào game, menu `Q` hoạt động, restart vẫn còn QoL.
- Đã cài trên A53 ARM64 không root: vào game được, QoL hoạt động, **user xác nhận đăng nhập Google thành công**.
- Điểm mấu chốt: APK **không chặn hot-update**; QoL nằm trong `assets/application.js`, mà hot-update hiện tại **không quản lý file này**.

## 1. Nguyên tắc cốt lõi

1. **Không chặn hot-update** nếu muốn dùng lâu dài. Chặn update chỉ đúng khi đã đóng gói sẵn toàn bộ asset hiện tại, và sẽ phải build lại mỗi lần game update.
2. **Đặt QoL vào file mà hot-update không ghi đè.** Phải kiểm tra `project.manifest` trước khi kết luận.
3. **Không đổi chữ ký nếu cần Google/Facebook login.** Re-sign đổi SHA-1; login có thể fail. Nếu đổi, coi login là best-effort.
4. **Test đúng ABI.** LDPlayer là `x86_64`; A53 là `arm64-v8a`. APK chỉ có ARM64 có thể đen màn hình trên LDPlayer do Houdini, không có nghĩa là hỏng trên điện thoại.
5. **Một thay đổi mỗi lần.** Backup app data nếu có root; nếu không root, nhớ rằng uninstall sẽ xoá guest.

## 2. Recon ban đầu

### 2.1. Xác định package, version, ABI, cert

```powershell
adb shell dumpsys package com.thegioinuoc.vn | Select-String "versionName|versionCode|primaryCpuAbi"
adb shell getprop ro.product.cpu.abilist
apksigner verify --print-certs "path\to\app.apk"
```

Cần biết:

- Package name.
- `versionCode` / `versionName`.
- ABI có trong APK: `arm64-v8a`, `x86_64`, v.v.
- Chữ ký hiện tại.
- Có PairIP hoặc license check không.

### 2.2. Tìm hệ hot-update

Tìm trong JS bundle các chuỗi:

- `version.manifest`
- `project.manifest`
- `packageUrl`
- `searchPaths`
- `gx_game_hotupdate`
- `AssetsManager`
- `HotUpdateRes`

Ví dụ:

```powershell
Select-String -Path "assets\assets\main\index.js" -Pattern "version.manifest|project.manifest|HotUpdateRes|gx_game_hotupdate"
```

Trong game này:

- Manifest gốc: `https://dhyaoj-asia-cdn.flotsheltergame.com/HotUpdateRes/vi_gf/android/version.manifest`
- `packageUrl`: `.../android/1.4.7.27`
- Hot-update giải nén vào `/data/data/com.thegioinuoc.vn/files/gx_game_hotupdate/`.

### 2.3. So sánh bản trong APK và bản server

Lấy `version.manifest` của server, rồi tải `project.manifest` tương ứng:

```powershell
$ver = Invoke-RestMethod "https://.../android/version.manifest"
$ver.version
$ver.packageUrl
Invoke-WebRequest "$($ver.packageUrl)/project.manifest" -OutFile "project.remote.manifest"
```

Kiểm tra file QoL có bị hot-update quản lý không:

```powershell
$j = Get-Content "project.remote.manifest" -Raw | ConvertFrom-Json
$names = $j.assets.PSObject.Properties.Name
$names -contains "application.js"
$names -contains "assets/main/index.js"
```

Trong game này:

- `application.js` = **False** ở cả manifest APK và manifest server.
- `assets/main/index.js` = **True**, tức hot-update có cập nhật game bundle.
- Vì vậy QoL đặt ở `assets/application.js` trong APK sẽ sống qua update.

## 3. Chọn điểm inject QoL

### 3.1. Cocos Creator

- File entry thường là `assets/application.js`.
- Bản stock rất nhỏ, chỉ là bootstrap gọi `cc.game.init(...)`.
- QoL bản đầy đủ thay thế file này bằng một `Application` class lớn hơn, thêm menu và auto.
- Nếu `application.js` không nằm trong `project.manifest`, đây là điểm inject lâu dài tốt nhất.

### 3.2. Nếu `application.js` có trong manifest

Hot-update sẽ ghi đè QoL. Khi đó:

- Chọn file không có trong manifest và patch một loader ổn định, hoặc
- Đóng gói lại QoL sau mỗi lần update, hoặc
- Dùng root/VM để deploy QoL vào hot-update sau khi game update.

### 3.3. Game engine khác

- Unity Addressables: tìm catalog/remote catalog; QoL thường phải qua mod native/IL2CPP, không chỉ JS.
- Unreal: pak/asset update; khó inject client-side hơn.
- React Native/WebView: tìm bundle JS và cơ chế update; nguyên tắc "file không bị update ghi đè" vẫn áp dụng.
- Native Android: tìm DEX/native hook; re-sign thường phá login.

## 4. Build APK update-enabled

Mục tiêu: giữ QoL, nhưng để `main/index.js` stock để game tự tải bản mới.

### 4.1. Chuẩn bị

- APK gốc đã có QoL nhúng sẵn, hoặc tự thêm QoL.
- File `main/index.js` stock lấy từ APK/split gốc.
- PairIP đã patch nếu game dùng PairIP.
- Keystore dùng để ký; không ghi mật khẩu vào file.

### 4.2. Lấy `main/index.js` stock

Ví dụ lấy từ `split_IT.apk`:

```powershell
Add-Type -AssemblyName System.IO.Compression.FileSystem
$z = [System.IO.Compression.ZipFile]::OpenRead("split_IT.apk")
$e = $z.GetEntry("assets/assets/main/index.js")
$s = $e.Open()
$fs = [System.IO.File]::Create("stock_index.js")
$s.CopyTo($fs)
$fs.Close(); $s.Close(); $z.Dispose()
```

### 4.3. Thay entry trong APK

```powershell
Add-Type -AssemblyName System.IO.Compression.FileSystem
$z = [System.IO.Compression.ZipFile]::Open("app_unsigned.apk", "Update")
$old = $z.GetEntry("assets/assets/main/index.js")
$old.Delete()
$new = $z.CreateEntry("assets/assets/main/index.js", "Optimal")
$os = $new.Open()
$fs = [System.IO.File]::OpenRead("stock_index.js")
$fs.CopyTo($os)
$fs.Close(); $os.Close(); $z.Dispose()
```

Không cần thay `assets/application.js` nếu đã là QoL.

### 4.4. Zipalign và ký

```powershell
zipalign.exe -p -f 4 app_unsigned.apk app_aligned.apk
apksigner.bat sign `
  --ks "test-qol.jks" `
  --ks-key-alias qol `
  --ks-pass env:QOL_KS_PASS `
  --key-pass env:QOL_KEY_PASS `
  --out app_signed.apk app_aligned.apk
```

Kiểm tra:

```powershell
apksigner.bat verify --verbose --print-certs app_signed.apk
```

### 4.5. Kiểm tra QoL còn nguyên

Các file cần có trong APK:

- `assets/application.js`
- `assets/qol_dualcombine.js`
- `assets/qol_citywar.js`

Hash canonical của game này:

- `application.js`: `437702C0AF847819AE0EDC4F79E09DBE38BE2142A3639D974A5E4D3D2D5A6BC4`
- `qol_dualcombine.js`: `59E8967F066DDEFC9ECF1DA105F518F0D1442F06D376D4C084FE586DC916FE1F`
- `qol_citywar.js`: `DE3A3CE0C43B4073FBBBD10F10B97FCFABFC6355A5CF3D844D22545646B70247`

## 5. Cài và test

### 5.1. Cài đè giữ data

Nếu APK cũ và mới **cùng cert**, cài đè:

```powershell
adb install -r app_signed.apk
```

Cài đè giữ `/data/data/<package>/`, nên giữ guest và setting.

Nếu khác cert, Android sẽ báo `INSTALL_FAILED_UPDATE_INCOMPATIBLE`; phải uninstall, mất data.

### 5.2. Lần đầu mở

- Game sẽ tự tải hot-update.
- Không thoát giữa chừng.
- Với game này, lần đầu tải khoảng 1.563 asset lên `1.4.7`.

Theo dõi:

```powershell
adb logcat -c
adb logcat -v time | Select-String "热更新|Cocos|QOL|version|Exception|FATAL"
```

Log thành công của game này:

```text
JS: [QOL] application.js loaded (canonical)
JS: [QOL-DC] installed
JS: [QOL-CW] installed
JS: [QOL] menu installed
JS: 游戏当前版本号：1.4.7
```

### 5.3. Kiểm tra hot-update không có `application.js`

```powershell
adb shell ls -l /data/data/com.thegioinuoc.vn/files/gx_game_hotupdate/application.js
adb shell ls -l /data/data/com.thegioinuoc.vn/files/gx_game_hotupdate/assets/main/index.js
```

Kỳ vọng:

- `application.js`: `No such file or directory`.
- `assets/main/index.js`: có, dung lượng mới hơn.

Như vậy QoL trong APK vẫn là bản đang chạy.

## 6. Google login

### 6.1. Vì sao dễ fail

Re-sign đổi chữ ký APK. Google/Credential Manager có thể kiểm tra package + SHA-1, nên APK mod dù cùng package vẫn có thể không lấy được tài khoản.

### 6.2. Kết quả game này

- Cài bản `universal_longterm` lên A53 (cùng package, cùng cert QOLTEST, cài đè bản mod cũ).
- User xác nhận **Google login thành công**.
- Đây là kết quả quan sát; không nên coi là bảo đảm cho mọi máy/game.

Các yếu tố có thể ảnh hưởng:

- Cài đè giữ data, không uninstall.
- Tài khoản Google đã có trên máy.
- Play Services/Credential Manager còn cache.
- Cùng package và cùng cert với bản mod trước đó.

### 6.3. Cache trick

Nếu login fail:

1. Cài bản official từ Play.
2. Đăng nhập Google.
3. Giữ app ở nền, không xoá data.
4. Gỡ official.
5. Cài APK mod nhanh.
6. Mở game, thử login Google.

Lưu ý:

- Không phải game nào cũng được.
- Có thể hỏng sau reboot hoặc cache refresh.
- Không đảm bảo lâu dài.

### 6.4. Phương án chắc chắn hơn

- Giữ chữ ký official và deploy QoL qua root hot-update.
- Hoặc dùng VMOS/VM có root: cài official, login, deploy QoL trong VM.
- Hoặc chấp nhận guest và không xoá data.

## 7. Bảo trì dài hạn

Mỗi khi game update:

1. Lấy `version.manifest` mới.
2. Kiểm tra `application.js` còn vắng mặt trong `project.manifest` không.
3. Nếu vắng mặt: không cần build lại, chỉ mở game cho tự update.
4. Nếu xuất hiện: QoL có thể bị ghi đè; phải đổi điểm inject hoặc build lại.
5. Nếu QoL lỗi do API game đổi: cập nhật `qol_application.js`, build lại APK.
6. Không xoá data app nếu đang dùng guest.

## 8. Case study: Thế giới nước sinh tồn 1.2.4

### 8.1. Dữ kiện

- APK gốc đóng gói asset `1.2.4.14`.
- Server hiện tại `1.4.7.27`.
- APK cũ có patch `DLDataCenter.startDeal` chặn update.
- Vì vậy game dừng ở “đang tải” dù server vẫn sống.

### 8.2. Cách sửa

- Giữ `assets/application.js` QoL.
- Giữ `qol_dualcombine.js`, `qol_citywar.js`.
- Thay `assets/assets/main/index.js` bằng bản stock từ `split_IT.apk`.
- Giữ `assets/project.manifest` / `version.manifest` bản 1.2.4.14 để game phát hiện update.
- Ký QOLTEST, cài đè.

### 8.3. Kết quả

- Hot-update tải `assets/main/index.js` mới.
- Không tạo `gx_game_hotupdate/application.js`.
- QoL vẫn load.
- Restart vẫn còn QoL.
- A53 ARM64: game chạy, QoL chạy, Google login thành công.

## 9. Checklist áp dụng cho game khác

- [ ] Xác định package, version, ABI, cert.
- [ ] Tìm hot-update manifest và URL.
- [ ] Kiểm tra file QoL có nằm trong manifest không.
- [ ] Chọn file inject không bị update ghi đè.
- [ ] Giữ bản update-enabled, không chặn update.
- [ ] Patch PairIP/license nếu có, nhưng không nhầm với login.
- [ ] Ký và cài đè nếu cùng cert.
- [ ] Test trên đúng ABI; dùng universal APK khi test trên LDPlayer.
- [ ] Kiểm tra log QoL và version sau update.
- [ ] Restart, kiểm tra QoL còn.
- [ ] Ghi lại hash APK, cert, version server.

## 10. Lỗi thường gặp

### Đen màn hình trên LDPlayer

- APK chỉ có ARM64, LDPlayer chạy Houdini.
- Dùng bản universal có `x86_64` để test.
- Không kết luận APK hỏng trên điện thoại ARM64 từ lỗi này.

### Kẹt “đang tải”

- APK đóng gói asset cũ hơn server.
- Patch chặn update.
- Hot-update tải dở.
- Kiểm tra `version.manifest` server và manifest trong APK.

### Cài đè báo signature mismatch

- APK cũ khác cert.
- Phải uninstall, mất data.
- Hoặc build bằng đúng keystore cũ.

### Google login fail

- Re-sign đổi SHA-1.
- Thử cache trick.
- Hoặc dùng official + root hot-update/VM.
- Không đảm bảo sửa được bằng patch client.

### QoL biến mất sau update

- Hot-update bắt đầu quản lý `application.js`.
- Kiểm tra manifest.
- Chuyển QoL sang file khác hoặc build lại.

## 11. Quy tắc an toàn

- Không sửa, nén lại, đổi tên hoặc xoá `.apks` gốc nếu không được yêu cầu.
- Không commit APK/ZIP lớn hoặc keystore/mật khẩu vào Git.
- Không ghi mật khẩu keystore vào tài liệu; dùng biến môi trường.
- Không cài APK `CN=QOL` đè lên app official nếu cần login.
- Giữ backup app data/hot-update trước khi test thay đổi lớn.
