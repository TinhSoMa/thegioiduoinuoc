# DualCombine / Hợp Nhất — logic runtime 1.4.6.26

## Cập nhật 2026-12-21: chế độ đơn đích (target order)

- Nguồn canonical hiện tại: `reverse/1.2.4/qol/qol_dualcombine.js`, 50.055 bytes,
  SHA256 `3EFF70AC3EEB45F73260874151593A81B20677EDEBCAE8AC3E1B25B5EDF92D60`;
  `node --check` pass; đã deploy và relaunch kiểm tra trên LDPlayer.
- Hành vi:
  - Chọn đơn bằng tap trực tiếp thẻ đơn official (`DualCombineTopItem`), session-only,
    không lưu config; tap lại khi AUTO đang tắt để bỏ chọn.
  - Badge `QOL_DC_TARGET_BADGE` và nhãn menu `· ĐƠN #id`/`· XONG #id`.
  - Bật `AUTO GHÉP` sẽ khóa `activeTarget`; `scopeOrdersForTarget` chỉ giữ đơn đích
    trong `model.orders`. Tap đơn khác khi đang bật bị bỏ qua
    (`target change ignored (auto on)`).
  - Submit đơn đích thành công dừng ngay `auto off (TARGET_DONE)` và ghi `doneOrderId`;
    đơn đích biến mất/hết hạn trước submit dừng `auto off (TARGET_GONE)`, không fallback
    sang đơn khác. `NO_STAMINA` hoặc tắt tay giữ lại `selectedTarget`.
  - Không thay đổi tốc độ ghép/sản xuất: `TICK_MS=100`, `MERGE_GAP_MS=0`,
    `PRODUCE_MIN_GAP_MS=100`, `PRODUCE_RESPONSE_GAP_MS=0`, `PRODUCE_CD_MARGIN_MS=50`;
    không sửa `findMerge`/`findProducer`/`doMerge`/`doProduce`.
- Kỹ thuật UI: patch `DualCombineTopItem` sau 20 s; tìm top item đệ quy trong
  `view._lst_top` (`collectTopListNodes`, depth 8) vì node là FairyGUI `GComponent`
  không có `cc.UITransform` dùng được; badge tạo bằng `controller.engine`; touch threshold
  24 px; bỏ qua `_btn_finish`/`_btn_reward` và chest.
- Test: `test_dualcombine_target_v1.js` 65/65 pass; `test_dualcombine_multilevel_v1.js`
  49/49 pass.
- Live 2026-12-21: chọn thẻ `#1309`, badge active, menu hiển thị
  `AUTO GHÉP: TẮT · ĐƠN #1309`; người dùng đã tự test và xác nhận chọn đơn + hoàn thành
  đơn đích thành công. Lần auto thử trên LDPlayer của QoL gặp `ResendFailed` /
  `ProtoClient stopped` (rớt kết nối server, không phải lỗi logic target).
- Deploy/backup: canonical 50.055 bytes hash `3EFF70AC...` đã khôi phục trên device
  (owner `10088:10088`, mode `600`, SELinux `app_data_file:s0:c88,c256,c512,c768`);
  relaunch log `[QOL-DC] installed`, `target selection patch ready`,
  `official auto gate unlocked`, login success; mọi AUTO tắt.
  Backup trước task `/sdcard/Download/qol_dualcombine_before_target_20261221.js`;
  backup final `/sdcard/Download/qol_dualcombine_target_final_20261221.js`.

## Cập nhật 2026-12-19: multi-level graph + official auto gate

- Nguồn canonical tại thời điểm 2026-12-19: `reverse/1.2.4/qol/qol_dualcombine.js`, 37,168 bytes,
  SHA256 `D33240AA38151D8AB8E739F95D4245647EA4E5925C9A2F1763D15C394F7DFC06`;
  `node --check` pass; đã deploy lại bản sạch lên thiết bị sau live test.
- Graph đa cấp:
  - Node là piece id; cạnh `nextId` cho piece thường; producer (`cfg.type === '生产器'` hoặc có output thật)
    có cạnh tới từng output `piece` lấy từ `produceLibEntries(id)`, kèm `weight`.
  - `塑料4` không phải producer (orphan output không có `ProduceCfg`); chỉ `塑料5/6` trở lên mới có output.
  - `buildGraph` bỏ cạnh merge có source là producer, nên không bao giờ ghép hai producer;
    `玻璃4 → 玻璃5` vẫn hợp lệ vì `玻璃4` là piece thường.
  - Route chuẩn: `塑料* → 玻璃1/2 → 玻璃2..5 → 玻璃5 (Máy Lọc Nước Biển) → 水1..4 (Nước Soda)`.
  - `findMerge(cells, orders, getPiece, nowSec, producible)` dùng `buildNeed` + `findRouteFrom`
    để ưu tiên cặp ghép gần demand hơn (`nextId` depth), xét cả demand đa cấp; vẫn giữ cleanup và
    tương thích signature 4 tham số. Route của mỗi `nextId` được cache trong một lần gọi `findMerge`.
  - `findProducer` dùng route từ output tới demand; score = `prob × 2^-routeDepth × shortage × priority`,
    nên chọn `玻璃5` thay vì `塑料6` khi demand là `水4`. `shouldStopForNoStamina` dùng cùng graph.
- Official auto gate:
  - Gate là client-side: `_refreshSettingPanel` chọn index 0 khi có `MONTH_CARD_NORMAL`, index 1 khi không;
    `_loadAutoSetting` kiểm tra cả thẻ tháng và `finishOrderCount >= 20`.
  - Sau 20 s kể từ install, QoL patch `DualCombineView._refreshSettingPanel` để luôn chọn index 0,
    và thay `DualCombineModel._loadAutoSetting/_saveAutoSetting` bằng cookie `QOL_DC_OFFICIAL_AUTO_V1`,
    vẫn giữ gate tiến trình `finishOrderCount >= 20`; log `official auto gate unlocked`.
  - Live-verified: gear chính thức `(55,1635)` mở panel có 2 switch auto dù tài khoản không có thẻ tháng.
  - Chưa chạy thực tế một request auto chính thức để xác nhận server chấp nhận; `_autoCombineTick`
    chính thức chỉ ghép mảnh giống nhau và submit đơn đã đủ, không sản xuất đa cấp.
- Test và live runtime:
  - `C:\Users\congt\AppData\Local\Temp\opencode\test_dualcombine_multilevel_v1.js`: 49/49 pass,
    gồm route `玻璃1→水4` depth 8, `水1→水4` depth 3, producer filtering (kể cả orphan `塑料4`),
    multi-level merge/producer selection, stop check và official cookie/progression patch.
  - Live LDPlayer: `[QOL-DC] installed` + `official auto gate unlocked`; QoL auto bật trong scene
    sinh `鱼皮5` và merge liên tục, không crash, dừng sạch bằng `auto off (NO_STAMINA)`.
  - Live test không chạm route `水4` vì các đơn cá cũ tiêu hết 16 stamina trước; nhánh sâu `玻璃→水`
    mới được mock-test. Bản test tạm `/sdcard/Download/qol_dualcombine_live_test.js` đã được thay
    bằng canonical sạch; backup trước thay đổi
    `/sdcard/Download/qol_dualcombine_before_multilevel_20261219.js`.
  - Tutorial lần đầu mở DualCombine có `_isGuiding=true`, `_guideStep={"type":3,"talkIdList":[24801]}`;
    QoL canonical chủ động pause `GUIDE`, build test chỉ bỏ qua trong bộ nhớ.

## Trạng thái tài liệu (lịch sử 2026-12-08)

- Ngày kiểm tra: 2026-12-08.
- Nguồn thực tế: app official `kangame` + hot-update `1.4.6.26` trên LDPlayer `emulator-5554`.
- **DualCombine không có trong bundle 1.2.4 đã extract** (`reverse/1.2.4/extracted/.../main/index.js`).
  Module và config của tính năng này chỉ có trong runtime hot-update. Vì vậy tài liệu này
  được lập từ source module đọc tại runtime, không phải từ bản extract 1.2.4.
- Cách lấy dữ liệu: deploy tạm một bản QoL diagnostic để hook `System.register`,
  `DualCombineUtil.info` và `ConfigManager`; sau đó đã gỡ diagnostic và khôi phục QoL canonical.
- QoL canonical đã khôi phục và xác minh:
  - `reverse/1.2.4/qol/qol_application.js`
  - 44.645 bytes, SHA256 `437702C0AF847819AE0EDC4F79E09DBE38BE2142A3639D974A5E4D3D2D5A6BC4`
  - Feature DualCombine: `reverse/1.2.4/qol/qol_dualcombine.js`
  - 27.833 bytes, SHA256 `BA7AC9926BA3A18C62907C007AF9669A0941BDCC43FB657777CBC0E800A359B4`
  - AUTO GHÉP fallback: ghép cặp trùng khi không có đơn hoặc bàn gần đầy (`emptyCount <= 2`); phá demand chỉ khi bàn đầy (`emptyCount === 0`); ưu tiên `safeHalf > safeNormal > cleanNormal > breakHalf > breakNormal`.
  - Tick 100 ms; merge gap 0 ms và tick kế tiếp được hẹn ngay sau phản hồi; merge thực tế ~136-306 ms gồm RTT server; sản xuất tối thiểu 100 ms cộng 50 ms margin CD server, không chờ sau phản hồi thành công; sản xuất liên tiếp thực tế ~165-200 ms, dài hơn khi xen merge/submit; submit chờ 800 ms rồi 500 ms sau phản hồi.
  - Producer selection: chỉ target demand còn thiếu; score = `weight × 2^-chain-depth` (weight từ `produceLibEntries`) × shortage/order priority.
  - Device: `/data/data/com.thegioinuoc.vn/files/gx_game_hotupdate/`
  - Owner `u0_a83:u0_a83`, mode `600`, SELinux `u:object_r:app_data_file:s0:c83,c256,c512,c768`; thiếu category khiến module không load.
  - Log khởi động lại xác nhận `[QOL] application.js loaded (canonical)` và `[QOL-DC] installed`.
  - Backup trước thay đổi production pacing: `/sdcard/Download/qol_dualcombine_before_produce100_20261209.js` (27.436 bytes).
- Config snapshot đã lưu tại `notes/data/dual-combine/`.
- Runtime snapshot bên dưới là của tài khoản `BéNgọc` (level 21, `mainlineStage=174`),
  chỉ dùng để đối chiếu shape dữ liệu; không phải dữ liệu cố định của game.

## Tóm tắt nhanh

- Bàn 9 hàng × 7 cột = 63 ô; `cellId = hàng * 100 + cột`.
- Ô có 3 trạng thái: `LOCKED=0`, `HALF_LOCKED=1`, `UNLOCKED=2`.
- Chỉ ô `UNLOCKED` mới kéo/ghép/bán/lấy kho được; `HALF_LOCKED` chỉ hiện mảnh.
- Ghép 2 mảnh cùng `pieceId`; mảnh đích phải có `nextId`.
- Sản xuất tốn stamina (mặc định 1/lần), cần ô trống `UNLOCKED`; tỉ lệ đầu ra lấy từ
  `DualCombineProduceLibCfg`.
- Đơn hàng thưởng `家园币` theo tổng `price` của mảnh yêu cầu; đơn limited ×1,5.
- Bán mảnh yêu cầu `isSold="是"`, ô `UNLOCKED`, ví `家园币 ≥ 200`.
- Kho ban đầu 5 ô; mở rộng bằng RUBY theo `DualCombineBagCfg`.
- Thể lực: 100 miễn phí/ngày; mua thêm 3 mốc 100/200/300 RUBY, mỗi mốc +100.
- Shop làm mới 200 RUBY, tối đa 5 lần/ngày; hàng thật do server trả về.

## 1. Enum (lấy từ export `protocol` tại runtime)

```text
DualCombineCellState
  DCS_LOCKED      = 0
  DCS_HALF_LOCKED = 1
  DCS_UNLOCKED    = 2

DualCombineOrderKind
  DCOK_FIXED   = 0
  DCOK_TRIGGER = 1
  DCOK_RANDOM  = 2

DualCombineOrderType
  DCOT_NORMAL  = 0
  DCOT_LIMITED = 1
```

Lưu ý: `DualCombineBoardItem.refreshItem()` gán trực tiếp
`this._ctl_state.selectedIndex = this._cell.state`, nên thứ tự page của controller `c1`
chính là 0/1/2 tương ứng `LOCKED/HALF_LOCKED/UNLOCKED`.

## 2. Bàn chơi và trạng thái ô

- Param: `棋盘行数 = 7`, `棋盘列数 = 9`; hiểu theo code là **9 hàng × 7 cột**.
- `DualCombineUtil.BOARD_COL = 7`, `DualCombineUtil.BOARD_ROW = 9`.
  `_bindBoardItems()` lặp `t` từ 0..62, đặt `col = t % 7 + 1`, `row = floor(t / 7) + 1`;
  mỗi hàng có 7 ô, tổng 9 hàng.
- Công thức: `cellId = row * 100 + col` (`GRID_WIDTH = 100`).
  - `101` = hàng 1, cột 1.
  - `907` = hàng 9, cột 7.
- Tổng số ô: 63.
- Ý nghĩa trạng thái:
  - `LOCKED`: mảnh bị ẩn (`_icon.visible = false`), không thao tác.
  - `HALF_LOCKED`: mảnh đã hiện, có animation khi vừa mở khoá, nhưng không kéo/ghép/bán.
  - `UNLOCKED`: mảnh hiện đầy đủ, được kéo/ghép/bán/lấy từ kho.
- Không thấy logic client quyết định mở ô; `state` do server trả về.
- Khi mở khoá, `DualCombineBoardItem` chạy animation `ani_broken` nếu state đổi
  `LOCKED -> HALF_LOCKED`.

## 3. Ghép mảnh

- Nguồn kéo: chỉ ô `UNLOCKED` (`_onBoardTouchBegin` kiểm tra `state === DCS_UNLOCKED`).
- Đích hợp lệ (`_canMoveTo`):
  - `LOCKED` → không.
  - Ô trống → phải `UNLOCKED`.
  - Ô có mảnh → phải cùng `pieceCfgId` và mảnh hiện tại có `nextId`.
- `_isMergeable()` yêu cầu cùng `pieceId` và `pieceCfg(nextId)` tồn tại.
- Khi ghép, client gửi `DualCombineMoveRequest { fromCellId, toCellId }`;
  server trả về `cells` mới. Nếu không phải merge, đó là di chuyển mảnh.
- Mảnh cuối chuỗi (`nextId` rỗng) không ghép được; UI hiện `icon_max`.
- Chỉ số lượng mảnh `UNLOCKED` được dùng để kiểm tra đơn hàng và hiển thị.

## 4. Sản xuất

- Mảnh `type = 生产器` mới sản xuất được.
- Config:
  - `DualCombineProduceCfg`: `produceid`, `group`, `libId`, `cost`, `count`, `cd`.
  - `DualCombineProduceLibCfg`: `libId`, `pieceId`, `weight`.
- Điều kiện client (`_onClickBoardItem`):
  - Ô đang chọn là `UNLOCKED`.
  - Không trong `produceCdTs`.
  - `stamina >= cost`.
  - `hasEmptyCell()` phải true.
- Request: `DualCombineProduceRequest { cellId }`.
- Response: `produceCell` (ô producer được cập nhật) + `newPiece` (mảnh mới, kèm `cellId`).
- `cd = 0` cho toàn bộ 41 config hiện tại.
- `cost`: 38 mục cost 1; 3 mục cost 0 (体力箱1, 存钱罐1, 宝箱1).
- `count` hiện chỉ được dùng để hiển thị trong `DualCombineCunqianguaniPop`;
  các giá trị đặc biệt: 5 (体力箱1, 存钱罐1, 宝箱1), 10 (钩9), 12 (玻璃5).
- Tỉ lệ đầu ra đầy đủ:

```text
钩4   cost1  count0   → 鱼1 100
钩5   cost1  count0   → 鱼1 88, 鱼2 2, 鱼皮1 10
钩6   cost1  count0   → 鱼1 86, 鱼2 4, 鱼皮1 10
钩7   cost1  count0   → 鱼1 86, 鱼2 4, 鱼皮1 10
钩8   cost1  count0   → 鱼1 86, 鱼2 4, 鱼皮1 10
钩9   cost1  count10  → 鱼1 86, 鱼2 4, 鱼皮1 10
钩10  cost1  count0   → 鱼1 86, 鱼2 4, 鱼皮1 10
钩11  cost1  count0   → 鱼1 86, 鱼2 4, 鱼皮1 10
针4   cost1  count0   → 布1 100
针5   cost1  count0   → 布1 88, 布2 2, 纸1 10
针6   cost1  count0   → 布1 86, 布2 4, 纸1 10
针7   cost1  count0   → 布1 86, 布2 4, 纸1 10
针8   cost1  count0   → 布1 86, 布2 4, 纸1 10
针9   cost1  count0   → 布1 86, 布2 4, 纸1 10
针10  cost1  count0   → 布1 86, 布2 4, 纸1 10
针11  cost1  count0   → 布1 86, 布2 4, 纸1 10
金属5 cost1  count0   → 家具1 100
金属6 cost1  count0   → 家具1 90, 玩具1 10
金属7 cost1  count0   → 家具1 88, 家具2 2, 玩具1 10
金属8 cost1  count0   → 家具1 88, 家具2 2, 玩具1 10
金属9 cost1  count0   → 家具1 88, 家具2 2, 玩具1 10
金属10 cost1 count0   → 家具1 88, 家具2 2, 玩具1 10
金属11 cost1 count0   → 家具1 88, 家具2 2, 玩具1 10
玻璃5 cost1  count12  → 水1 100
塑料5 cost1  count0   → 玻璃1 98, 玻璃2 2
塑料6 cost1  count0   → 玻璃1 98, 玻璃2 2
塑料7 cost1  count0   → 玻璃1 98, 玻璃2 2
塑料8 cost1  count0   → 玻璃1 98, 玻璃2 2
塑料9 cost1  count0   → 玻璃1 98, 玻璃2 2
塑料10 cost1 count0   → 玻璃1 98, 玻璃2 2
塑料11 cost1 count0   → 玻璃1 98, 玻璃2 2
石头5 cost1  count0   → 珍珠1 100
石头6 cost1  count0   → 珍珠1 98, 珍珠2 2
石头7 cost1  count0   → 珍珠1 96, 珍珠2 4
石头8 cost1  count0   → 珍珠1 96, 珍珠2 4
石头9 cost1  count0   → 珍珠1 96, 珍珠2 4
石头10 cost1 count0   → 珍珠1 96, 珍珠2 4
石头11 cost1 count0   → 珍珠1 96, 珍珠2 4
体力箱1 cost0 count5  → 体力瓶1 40, 体力瓶2 30, 体力瓶3 20, 体力瓶4 10
存钱罐1 cost0 count5  → 金币1 40, 金币2 30, 金币3 20, 金币4 10
宝箱1 cost0  count5   → 体力瓶1 20, 体力瓶2 20, 金币1 20, 金币2 20
```

- `CunqianguaniPop` chuẩn hoá % theo tổng weight. Với 宝箱1 tổng weight = 80,
  UI vẫn hiển thị mỗi mục 25% (20/80), không phải 20%.
- Bảng trên đã được đối chiếu tự động với 41 dòng `DualCombineProduceCfg` và
  122 dòng `DualCombineProduceLibCfg`: khớp 41/41, không lệch cost/count/weight.

## 5. Mảnh: type và group

- Tổng: 156 mảnh.
- Theo `type`:
  - `产品`: 68
  - `生产器`: 41
  - `普通`: 37
  - `可使用`: 10
- Theo `pieceGroup`:
  - 鱼 15, 布 14, 珍珠 12
  - 家具 11, 钩 11, 针 11, 金属 11, 塑料 11, 石头 11
  - 水 10
  - 鱼皮 7, 纸 7, 玩具 7
  - 玻璃 5, 体力 5, 金币 5
  - 体力箱 1, 存钱罐 1, 宝箱 1
- Producer bắt đầu từ level 4/5 tuỳ group:
  - 钩4–钩11, 针4–针11
  - 金属5–金属11, 塑料5–塑料11, 石头5–石头11
  - 玻璃5 (dừng ở 5), 体力箱1, 存钱罐1, 宝箱1.
- Các mảnh `产品` level cao có `product` để bán; reward là `家园币`.
  Bảng dưới là **số lượng `家园币` trong `product`** (dùng khi bán), không phải
  `price` (dùng để tính thưởng đơn hàng):

```text
鱼6-鱼15:     1,1,1,2,2,3,4,5,6,7
鱼皮4-鱼皮7:  1,1,1,2
布6-布14:     1,1,1,2,2,3,4,5,7
纸4-纸7:      1,1,2,2
家具4-家具11: 1,1,1,2,2,3,4,5
玩具3-玩具7:  1,1,1,2,2
水4-水10:     1,1,1,2,3,3,4
珍珠4-珍珠12: 1,1,1,2,2,3,4,5,6
```

- Mảnh không có `product` không hiện reward bán; UI chuyển sang nút xoá.

## 6. Đơn hàng

- Request/response: `DualCombineInfoRequest/Response`, `DualCombineSubmitOrderRequest`,
  `SCDualCombineUpdateOrders`, `SCDualCombineRemoveOrder`.
- `DualCombineOrderKind`: `FIXED`, `TRIGGER`, `RANDOM`.
- `DualCombineOrderType`: `NORMAL`, `LIMITED`.
- Thưởng hiển thị (`DualCombineTopItem`):
  - `sum = Σ pieceCfg(req.pieceCfgId).price`
  - Nếu limited: `reward = ceil(sum * (1 + param("限时订单额外金币")))`
  - Param hiện tại: `限时订单额外金币 = 0.5`, tức ×1,5.
- Lưu ý: công thức cộng `price` một lần cho mỗi `req`, **không nhân theo `req.count`**
  trong code hiện tại.
- Param:
  - `二合常规订单刷新间隔 = 2` (client không ghi rõ đơn vị).
  - `二合常规订单存储上限 = 6`.
  - `限时订单存在时间 = 3600` giây.
  - `限时订单数量上限 = 1`.
- `slotCount` do server trả về; `orders[].slot` dùng để nộp.
- Nộp đơn chỉ gửi `{ slot }`; server kiểm tra/trừ mảnh và trả thưởng.
- Client coi đơn hoàn thành khi `getUnlockedPieceCount(pieceCfgId) >= req.count`.
- `SCDualCombineUpdateOrders` cập nhật/thêm đơn; `SCDualCombineRemoveOrder` xoá theo `slots`.

## 7. Bán mảnh

- `DualCombineUtil.isSellable(cell, pieceCfg)`:
  1. `pieceCfg.isSold === "是"`.
  2. `cell.state === DCS_UNLOCKED`.
  3. `counterNum(HOMELAND_COIN) >= param("售卖棋子消耗金币要求")` (200).
  4. Nếu chain **không có** producer → cho phép bán.
  5. Nếu chain **có** producer:
     - `maxOwnedLevel` = level cao nhất trong chain đang sở hữu (>0).
     - Nếu `maxOwnedLevel < 5` → không bán.
     - Nếu `maxOwnedLevel >= 5`:
       - mảnh level < `maxOwnedLevel` → bán được.
       - mảnh level >= `maxOwnedLevel` → chỉ bán khi sở hữu >= 2 mảnh cùng loại.
- Đây là quy tắc chống mất mảnh cao cấp; mốc `PRODUCER_SELL_REACH_LEVEL = 5`.
- Request: `DualCombineSellRequest { cellId }`; response trả `cell` + `reward`.
- Có `DualCombineUndoSellRequest {}` để hoàn tác lần bán gần nhất.
- Client chỉ kiểm tra số dư `家园币`; việc trừ/không trừ 200 do server quyết định.
  Không nên khẳng định 200 là phí bán nếu chưa kiểm tra server.
- Reward lấy từ `pieceCfg.product`, ví dụ `["家园币", 3]`.

## 8. Kho / túi

- `warehouse`: `{ pieces: [], warehouseCap, buyTimes }`.
- `DualCombineBagCfg`: 32 mục, `id 1..32`, `price = ["RUBY", 500 + 250*(id-1)]`.
  - id1 = 500, id2 = 750, id3 = 1000, ...
- Ban đầu `warehouseCap = param("二合仓库初始容量") = 5`.
- Cất mảnh: kéo mảnh vào nút túi (`_putToWarehouse`), cần `pieces.length < warehouseCap`.
  Request: `DualCombinePutToWarehouseRequest { cellId }`.
- Lấy mảnh: `DualCombineTakeFromWarehouseRequest { pieceUid }`; cần có ô trống `UNLOCKED`
  (`hasEmptyCell()`), nếu không báo đầy bàn.
- Mở rộng: `DualCombineExpandWarehouseRequest {}`, dùng `expandBagCfg(buyTimes)` để lấy
  giá của cấp kế tiếp; response trả `warehouseCap` và `buyTimes` mới.
- UI: `DualCombineBagPop`, `DualCombineBagItem`.

## 9. Thể lực

- Resource: `DUAL_COMBINE_STAMINA`.
- Param: `二合体力单次购买量 = 100`.
- Miễn phí:
  - 1 lần/ngày; điều kiện `lastFreeStaminaTime` khác ngày hiện tại.
  - Request `DualCombineBuyStaminaRequest { isDailyFree: true }`.
  - Nhận 100 stamina; server trả `buyStaminaTimes`, `lastFreeStaminaTime`.
- Mua bằng RUBY (`DualCombineStaminaBuyCfg`):
  - `buyCount 1` → 100 RUBY
  - `buyCount 2` → 200 RUBY
  - `buyCount 3` → 300 RUBY
  - Mỗi lần +100 stamina; `buyStaminaTimes` tăng; hết 3 mốc thì chờ reset ngày.
- Gift pack (`DualCombineStaminaGiftCfg`):
  - Bản VN (`isGlobal = "否"`): id 1000/1001/1002, giá 3/6/8, chargeId
    `dual_combinePack_1000/1001/1002`.
  - Bản global (`isGlobal = "是"`): id 2000/2001/2002, giá 6/12/18.
  - Mua tuần tự theo `staminaGiftPaidId`; mỗi gói có `rewards` riêng.
  - Đây là mua bằng tiền thật qua `chargeId`, không phải RUBY.

## 10. Shop

- Shop dùng shop type chung `DUAL_COMBINE_SHOP`:
  - `ShopInfoRequest { type }`
  - `RefreshShopRequest { type }`
  - `BuyShopProductRequest { type, id, num }`
- `DualCombineShopPop`:
  - `二合商店刷新价格 = 200` RUBY.
  - `二合商店刷新次数 = 5` lần/ngày.
  - Sản phẩm `id >= 1 && id <= 3` là daily; còn lại là shop thường.
  - Countdown làm mới lúc 00:00 (`getTomorrowLeftSeconds`).
- `DualCombineShopItemCfg` (9 shelf):

```text
shelfId  shopId  isRefresh  count
1        1001    否         1
2        1002    否         1
3        1003    否         1
4        1004    是         5
5        1004    是         5
6        1004    是         5
7        1005    是         3
8        1005    是         3
9        1006    是         1
```

- Giá và tồn kho thực tế do server trả trong `product` (`asset`, `price`, `buyTimes`,
  `limitBuyTimes`); config trên chỉ mô tả shelf/refresh.
- Mua xong tăng `buyTimes`; hết `limitBuyTimes` thì nút chuyển trạng thái đã mua.

## 11. UI / popup / guide

- `DualCombineView`: màn chính; board, top list, resource, các nút.
- `DualCombineBoardItem`: render ô, icon, hiệu ứng merge, countdown.
- `DualCombineTopItem`: chest + order; nhận chest hoặc nộp đơn.
- `DualCombineInfoPanel`: thông tin mảnh đang chọn; nút bán/xoá/hoàn tác.
- `DualCombineBagPop` / `DualCombineBagItem`: kho.
- `DualCombineShopPop` / `DualCombineShopItem`: shop.
- `DualCombineBuyEnergyPop`: thể lực.
- `DualCombineShengchengqiPop`: thông tin producer và đầu ra.
- `DualCombineChanpingleiPop`: thông tin chain/nguyên liệu.
- `DualCombineXiaohaoPop`: thông tin mảnh `可使用`.
- `DualCombineCunqianguaniPop`: tỉ lệ đầu ra của “túi/báu vật”.
- `DualCombineLeixingPanel`: danh sách mảnh theo loại/chain.
- Guide steps:
  - `DUAL_COMBINE_GUIDE`: dialogue → kéo 钩2 → dialogue → kéo 钩3 → kéo 钩4 →
    dialogue → click 钩4 ×2 → kéo 鱼2 → kéo 鱼3 → dialogue → nộp đơn.
  - Hook guide khi có 钩4 `HALF_LOCKED`: dialogue → kéo 钩5 → dialogue.
  - Full-board guide: dialogue → kéo mảnh vào túi.
  - Order-close guide khi đơn yêu cầu 布4: dialogue → đóng.
- Trạng thái đã xem guide lưu bằng private cookie
  (`DUAL_COMBINE_GUIDE`, `DUAL_COMBINE_HOOK_GUIDE`, ...).

## 12. Runtime snapshot (2026-12-08)

Chỉ để đối chiếu shape; không phải dữ liệu cố định.

- `cells`: 63.
- `state`: `UNLOCKED` 5, `HALF_LOCKED` 7, `LOCKED` 51.
- `orders`: 1 đơn normal, slot 1, `orderId 72`, yêu cầu `鱼8 ×1`, thưởng 32 `家园币`.
- `warehouse`: `pieces: []`, `warehouseCap: 5`, `buyTimes: 0`.
- `chestCount`: 0.
- `buyStaminaTimes`: 0.
- `slotCount`: 1.
- `staminaGiftPaidId`: 0.
- `lastFreeStaminaTime`: 0.
- Không có key `stamina` trong info response; stamina nằm ở `allResources`.

Shape một cell:

```json
{
  "cellId": 403,
  "state": 2,
  "piece": {
    "pieceCfgId": "鱼1",
    "uid": 73,
    "produceLeft": 0,
    "produceCdTs": 0
  }
}
```

- `produceLeft`/`produceCdTs` là dữ liệu server; `produceCdTs` là mốc thời gian hết cooldown.
- `newestPieceCfgId` là mảnh đại diện cho chest; response mẫu không có key này.

## 13. Config chưa có / giới hạn hiểu biết

- `DualCombineOrderCfg`, `DualCombineTaskCfg`, `DualCombineShopCfg`:
  `ConfigManager.get()` trả lỗi `Cannot read properties of null (reading 'data')`
  trong runtime hiện tại. Nội dung đơn/nhiệm vụ/shop do server điều khiển.
- Chưa xác định đơn vị của `二合常规订单刷新间隔 = 2`.
- `count` trong `DualCombineProduceCfg` chỉ thấy dùng để hiển thị; chưa rõ nghĩa
  nghiệp vụ đầy đủ (có thể là số lượng vật phẩm trong pack).
- `售卖棋子消耗金币要求 = 200` mới thấy ở điều kiện client; chưa xác minh server
  có trừ 200 hay không.
- Logic mở ô (`LOCKED -> HALF_LOCKED -> UNLOCKED`) do server quyết định; client chỉ render.
- `DualCombineInfoResponse` mẫu không có `stamina`, `newestPieceCfgId`.

## 14. Cách xác minh lại

- Config đã lưu: `notes/data/dual-combine/`.
  - `DualCombinePieceCfg.json` (156)
  - `DualCombineProduceCfg.json` (41)
  - `DualCombineProduceLibCfg.json` (122)
  - `DualCombineParamCfg.json` (12)
  - `DualCombineBagCfg.json` (32)
  - `DualCombineStaminaBuyCfg.json` (3)
  - `DualCombineStaminaGiftCfg.json` (6)
  - `DualCombineShopItemCfg.json` (9)
- Module runtime đã đọc:
  - `chunks:///_virtual/DualCombineView.ts`
  - `chunks:///_virtual/DualCombineModel.ts`
  - `chunks:///_virtual/DualCombineUtil.ts`
  - `chunks:///_virtual/DualCombineBoardItem.ts`
  - `chunks:///_virtual/DualCombineTopItem.ts`
  - `chunks:///_virtual/DualCombineInfoPanel.ts`
  - `chunks:///_virtual/DualCombineBagPop.ts` / `...BagItem.ts`
  - `chunks:///_virtual/DualCombineShopPop.ts` / `...ShopItem.ts`
  - `chunks:///_virtual/DualCombineBuyEnergyPop.ts`
  - `chunks:///_virtual/DualCombineShengchengqiPop.ts`
  - `chunks:///_virtual/DualCombineChanpingleiPop.ts`
  - `chunks:///_virtual/DualCombineXiaohaoPop.ts`
  - `chunks:///_virtual/DualCombineCunqianguaniPop.ts`
  - `chunks:///_virtual/DualCombineLeixingPanel.ts`
  - `chunks:///_virtual/DualCombineScene.ts`
- Enum `DualCombineCellState`, `DualCombineOrderKind`, `DualCombineOrderType`
  nằm trong export của module `protocol` (proto-bundle).
- Nếu cần dump lại: chỉ làm trên bản backup, không sửa QoL canonical; hook
  `System.register`, `DualCombineUtil.info`, `ConfigManager.get`, sau đó khôi phục
  `application.js` canonical và xoá log trên device.
- Kiểm tra QoL canonical sau khi xong:
  `sha256sum /data/data/com.thegioinuoc.vn/files/gx_game_hotupdate/application.js`
  phải trả `9618b4e24ab25508ef88cc800d6d2adf14cad02d77d3b2b4a036cd2276a997be`;
  `qol_dualcombine.js` phải trả `3eff70ac3eeb45f73260874151593a81b20677edebcae8ac3e1b25b5edf92d60`.

## 15. Nguồn tham chiếu

- QoL canonical: `../qol/qol_application.js`.
- Config runtime snapshot: `data/dual-combine/`.
- Workspace reverse: `../../README.md`.
- Trạng thái cài đặt/hot-update/QoL: `../../../AGENTS.md`.
