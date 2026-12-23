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

- `application.js`: `47663CC741128F7F8B88BE9361457A7311E0AE7430403C38F46E6FD614479719`
- `qol_dualcombine.js`: `59E8967F066DDEFC9ECF1DA105F518F0D1442F06D376D4C084FE586DC916FE1F`
- `qol_citywar.js`: `742A79ED3ABCF7A875243A532E017DA448724CA57336B0871B598BDDB53BC820`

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

## 12. Đóng gói APK QoL hiện tại trên Windows

### 12.1. Cách đóng gói

Script đóng gói nằm tại `reverse/tools/build_qol_apk.ps1`. Script dùng APK update-enabled đã có làm đầu vào, tạo một bản sao tạm, thay các entry sau bằng nguồn QoL hiện tại, rồi căn chỉnh và ký:

- `assets/application.js` ← `reverse/1.2.4/qol/qol_application.js`
- `assets/qol_production.js` ← `reverse/1.2.4/qol/qol_production.js`
- `assets/qol_dualcombine.js` ← `reverse/1.2.4/qol/qol_dualcombine.js`
- `assets/qol_citywar.js` ← `reverse/1.2.4/qol/qol_citywar.js`
- `assets/qol_pirate.js` ← `reverse/1.2.4/qol/qol_pirate.js`
- `assets/qol_radar.js` ← `reverse/1.2.4/qol/qol_radar.js`

Script kiểm tra `assets/assets/main/index.js` trong APK đầu vào trùng với bản stock ở `reverse/1.2.4/extracted/`; đồng thời xác nhận `project.manifest` và `version.manifest` không quản lý `application.js`. Script giữ nguyên stock bundle và manifest update. Sau khi ký, nó xác minh chữ ký, zip alignment và hash của từng entry QoL. Nó không sửa `.apks` gốc hay APK đầu vào.

### 12.2. Cài công cụ

- Cần Windows PowerShell 7, Java `keytool`, và Android SDK Build Tools có `zipalign.exe` cùng `apksigner.bat`.
- Build Tools `37.0.0` đã được tải từ kho Android chính thức và đặt cục bộ tại `apk/.local-build-tools/android-37.0/` trong workspace dùng để tạo bản bên dưới.
- Nếu thư mục công cụ không có trên máy khác, cài Android SDK Build-Tools bằng Android Studio SDK Manager, rồi truyền thư mục chứa `zipalign.exe`/`apksigner.bat` qua `-ToolsDir`.
- Không đưa `apk/.local-build-tools/` vào Git. `.gitignore` có thể được thay đổi trong workspace; trước khi `git add`, kiểm tra `git status` và chỉ thêm đúng file nguồn/tài liệu cần thiết.

### 12.3. Tạo keystore riêng (nếu chưa có)

Không dùng mật khẩu trực tiếp trong câu lệnh. `keytool` sẽ hỏi mật khẩu trong terminal:

```powershell
& "D:\Program Files\Java\jdk-21.0.7\bin\keytool.exe" -genkeypair `
  -alias qol `
  -keyalg RSA -keysize 2048 -validity 10000 `
  -dname "CN=QOL, OU=Local, O=QoL, C=VN" `
  -storetype PKCS12 `
  -keystore "D:\keys\qol-local-signing.p12"
```

Giữ keystore an toàn ngoài Git và sao lưu riêng. Mất keystore đồng nghĩa không thể ký bản cập nhật bằng cùng certificate. Thay certificate sẽ khiến Android không cài đè APK mới lên APK ký bằng certificate cũ; chữ ký mới cũng có thể làm Google/Facebook/EWan login thất bại.

### 12.4. Chạy build thủ công

Mở PowerShell 7 tại thư mục repo. Với keystore do bạn quản lý, script sẽ hỏi mật khẩu keystore và private key. Nếu hai mật khẩu khác nhau, script hỏi riêng từng mật khẩu:

```powershell
pwsh -NoProfile -File ".\reverse\tools\build_qol_apk.ps1" `
  -BaseApk "C:\Users\congt\AppData\Local\Temp\opencode\tgdn_longterm\TheGioiNuocSinhTon_1.2.4_QOL_universal_longterm.apk" `
  -OutputApk "apk\TheGioiNuocSinhTon_1.2.4_QOL_universal_manual.apk" `
  -ToolsDir "apk\.local-build-tools\android-37.0" `
  -KeyStorePath "D:\keys\qol-local-signing.p12" `
  -KeyAlias "qol"
```

`-OutputApk` phải là tên file chưa tồn tại; chọn tên mới cho mỗi lần build. Có thể bỏ `-OutputApk` để script tự tạo tên có timestamp.

`apk/TheGioiNuocSinhTon_1.2.4_QOL_universal_longterm.apk` không còn ở thư mục `apk/` trong workspace hiện tại. Bản nền update-enabled còn lại được tìm thấy trong thư mục tạm ở đường dẫn trên. Nếu đường dẫn này không còn tồn tại ở session/máy khác, truyền `-BaseApk` trỏ tới một bản nền update-enabled tương đương; không dùng trực tiếp `.apks` split bundle làm đầu vào script.

Bản được tạo trong workspace ngày 2026-12-12 dùng keystore cá nhân tại `D:\tmp\tgdn_qol_signing_20261212\qol-local-signing.p12`. Mật khẩu ngẫu nhiên của keystore được bảo vệ bằng Windows DPAPI tại `D:\tmp\tgdn_qol_signing_20261212\qol-signing-pass.dpapi`. Để build lại bằng đúng certificate trên cùng tài khoản Windows, chạy:

```powershell
pwsh -NoProfile -File ".\reverse\tools\build_qol_apk.ps1" `
  -BaseApk "C:\Users\congt\AppData\Local\Temp\opencode\tgdn_longterm\TheGioiNuocSinhTon_1.2.4_QOL_universal_longterm.apk" `
  -OutputApk "apk\TheGioiNuocSinhTon_1.2.4_QOL_universal_rebuild.apk" `
  -ToolsDir "apk\.local-build-tools\android-37.0" `
  -KeyStorePath "D:\tmp\tgdn_qol_signing_20261212\qol-local-signing.p12" `
  -KeyAlias "qol" `
  -PasswordFile "D:\tmp\tgdn_qol_signing_20261212\qol-signing-pass.dpapi"
```

DPAPI file chỉ giải mã được bằng cùng tài khoản Windows trên máy này. Để chuyển build sang máy khác, tạo keystore mới hoặc chuyển keystore và mật khẩu qua phương thức bảo mật do người dùng quản lý; không commit keystore hay file DPAPI.

### 12.5. Bản build ngày 2026-12-16

- APK: `apk/TheGioiNuocSinhTon_1.2.4_QOL_universal_20261216.apk`
- APK nền: `C:\Users\congt\AppData\Local\Temp\opencode\tgdn_longterm\TheGioiNuocSinhTon_1.2.4_QOL_universal_longterm.apk` (`929,830,061 B`).
- Kích thước đầu ra: `929,928,566 B`.
- SHA256 APK: `C1FD61053C67B2D4B868B53D66C5C6203DF349E510DD9A1FEE8984FD9A47E0E7`.
- Certificate DN: `CN=QOL, OU=Local, O=QoL, C=VN`.
- Certificate SHA256: `702F74B582824AFE5CB1911670E0D0F600B0565A5302E0D7D170738ED8965522`.
- `assets/assets/main/index.js` stock SHA256: `093DCA8FDAFA604BD146CEB4E68D61549E986285FFFB5FC1692768E68365FC8E`.
- `application.js` nguồn SHA256: `8CFD099DE9C81A696497A73F3C291D363BF8C8A477281087873E4E8BF1DDEABA`.
- `qol_production.js` nguồn SHA256: `19D3322EE96CB0DE885FF17E9FBA4CC9A5CEFEB25835140F83B1615DFCE41B6F`.
- Đã chạy `reverse/tools/build_qol_apk.ps1`; script xác minh chữ ký v2/v3, zip alignment và hash của sáu entry QoL. Stock `index.js` cùng hai manifest được giữ nguyên. Bản này chưa được cài hoặc runtime-test.
- Đây là APK ký bằng certificate mới. Không cài đè lên app official hoặc bản QoL ký bằng certificate khác; giữ cách dùng app official + root hot-update nếu cần bảo toàn đăng nhập.
- APK nằm dưới `apk/`; quy tắc ignore của Git có thể đã bị thay đổi. Không `git add apk/` toàn bộ vì thư mục có thể chứa APK lớn, công cụ build, keystore tạm và tệp nhạy cảm.

### 12.6. Bản build ngày 2026-12-19

- APK: `apk/TheGioiNuocSinhTon_1.2.4_QOL_universal_20261219.apk`
- APK nền: `C:\Users\congt\AppData\Local\Temp\opencode\tgdn_longterm\TheGioiNuocSinhTon_1.2.4_QOL_universal_longterm.apk`.
- Kích thước đầu ra: `929,932,662 B`.
- SHA256 APK: `EF0ABE3D23F463B71D57473B2FB66820E1CE06023987ED0D0735774FA4710558`.
- Certificate SHA256: `702F74B582824AFE5CB1911670E0D0F600B0565A5302E0D7D170738ED8965522` (cùng khóa `CN=QOL` đã ghi ở mục 12.5).
- Nguồn mới đóng gói gồm `application.js` `9618B4E24AB25508EF88CC800D6D2ADF14CAD02D77F3D2B4A036CD2276A997BE`, `qol_citywar.js` `4D35A91D1D5A84E85DA208054DB98E33F3A77E72B9D35D5F4CB41FE02D0F9FB0`, `qol_dualcombine.js` `C1CCFDCE00201F162BFA090E10F7ED80CBE5D08281AA0AB9DDC927AD0DD931FB`, `qol_production.js` `09BA1B33258F622BD78D7313F9090BAF5037F7BDAF8CDF8952A65EDB2E90AC12`, `qol_pirate.js` `F83EAD1E31DF049943324E4D89A3AE9422793485A5057CD3D00B1B6395E5094D`, `qol_radar.js` `0CD58E3C2E7F8565341B53A02F098A984232257C4B84A40F58DB39715C81C789`.
- Chạy bằng `reverse/tools/build_qol_apk.ps1`; script xác minh chữ ký v2/v3, zip alignment, hash sáu entry QoL, stock `index.js` và manifest. Chưa cài hoặc runtime-test APK này.

### 12.7. Bản build ngày 2026-12-21 (mới nhất)

- APK: `apk/TheGioiNuocSinhTon_1.2.4_QOL_universal_20261221.apk`
- Kích thước: `929,936,758 B`.
- SHA256 APK: `BFCD74967821EA714AC3C1D3C0313C57B70FE68FA447960BD694916F6FE4C8E2`.
- Certificate SHA256: `702F74B582824AFE5CB1911670E0D0F600B0565A5302E0D7D170738ED8965522`.
- Nguồn đã đóng gói: `application.js` `9618B4E24AB25508EF88CC800D6D2ADF14CAD02D77F3D2B4A036CD2276A997BE`; `qol_production.js` `09BA1B33258F622BD78D7313F9090BAF5037F7BDAF8CDF8952A65EDB2E90AC12`; `qol_dualcombine.js` `3EFF70AC3EEB45F73260874151593A81B20677EDEBCAE8AC3E1B25B5EDF92D60`; `qol_citywar.js` `A8482A20A599C1D1C5EA8FB71B06E39E4D1D281C11FE0D406A37B6FF00818E80`; `qol_pirate.js` `F83EAD1E31DF049943324E4D89A3AE9422793485A5057CD3D00B1B6395E5094D`; `qol_radar.js` `0CD58E3C2E7F8565341B53A02F098A984232257C4B84A40F58DB39715C81C789`.
- Được tạo bằng `reverse/tools/build_qol_apk.ps1`. Script xác minh chữ ký v2/v3, zip alignment, hash các entry QoL, stock `index.js` và manifest. Chưa cài hoặc runtime-test APK này.
