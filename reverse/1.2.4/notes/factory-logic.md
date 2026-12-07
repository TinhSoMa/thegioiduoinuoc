# Factory / production logic - 1.2.4

## Nguồn

- Game logic:
  `..\extracted\assets\assets\main\index.js`
- Bản dễ đọc:
  `..\pretty\index.pretty.js`
- Hỗ trợ/protocol:
  `..\extracted\assets\src\chunks\bundle.js`
- Config gốc:
  `..\extracted\assets\assets\config_vi\import\`
- Config đã bóc wrapper:
  `..\normalized\`

Hash và danh sách file: `..\source.json`.

Đã kiểm tra lại ngày 2026-12-07: 805/805 file được chọn, không thiếu,
không thừa, không sai kích thước/hash. Chưa extract toàn bộ asset pack
(11.090 file / ~849 MB); phần ảnh/âm thanh/prefab không cần cho logic.

## Module chính

Trong `pretty\index.pretty.js`:

- `FactoryPop.ts`: khoảng dòng 57.289
  - UI xưởng, chọn recipe, kiểm tra điều kiện, gửi start.
  - `_onBtnOk()` khoảng dòng 57.470
  - `_refreshChooseItem()` khoảng dòng 57.439
  - `_refreshUI()` / `_refreshAutoBtn()` khoảng dòng 57.394
  - `_onBtnAuto()` khoảng dòng 57.495
  - `_toAutoProduce()` khoảng dòng 57.501
- `FactoryUtil.ts`: khoảng dòng 57.831
  - `gotFactoryProduce()` khoảng dòng 57.970
  - `batchGotFactoryProduce()` khoảng dòng 57.985
  - `param()`, `produceCfgs()`, `produceFinalTime()`
- `BuildingModel.ts`: khoảng dòng 23.785
  - `isFactory()`, `isWorking()`, `isBuilding()`
- `AutoProducePop.ts`: khoảng dòng 11.232
  - Auto chính thức: free trial / thuê bằng ruby / mua vĩnh viễn.

## Luồng sản xuất gốc

Game không sản xuất ở client. Server giữ:

- `building.factory.factoryQ`: hàng đợi sản xuất
- `building.factory.finishedProducts`: thành phẩm chờ thu hoạch
- `factoryQ[i].finishTime`: thời điểm xong
- `factoryQ[i].idx`: index dùng để speed-up/cancel
- `factoryQ[i].productId`: item đang sản xuất
- `factory.autoProductId`: recipe auto chính thức của xưởng

Luồng bấm sản xuất trong `FactoryPop._onBtnOk()`:

1. Nếu `factoryQ.length >= FactoryUtil.param('制造位上限')` → báo đầy.
2. Nếu `building.level < recipe.unlockLevel` → báo khóa.
3. `queued = số item cùng productId trong factoryQ`.
4. Nếu `stock + queued >= maxStock` → báo đầy kho.
5. Nếu `GameUtils.isAssetsEnough(recipe.costItem)`:
   - gửi `StartFactoryProduceRequest { buildingId, productId }`
   - nếu thiếu nguyên liệu: gọi `buyProducts(...)` rồi mới start.

Công thức:

```text
stock = GameUtils.getAssetNum(itemId)
      + finishedProducts.find(id == itemId).num

maxStock = PlayerUtil.paramOf('产品存量初始上限')
         + VipUtil.effect('加工品存量上限')

queueMax = FactoryUtil.param('制造位上限')

produceFinalTime = ceil(
  max(0, produceTime - PRODUCE_TIME_REDUCTION)
  / (1 + PRODUCE_SPEED_UP)
)
```

`FactoryPop` hiển thị `produceOrigTime`, tức `produceTime` gốc.

## Thu hoạch

- Một xưởng:
  - `GainFactoryProduceRequest { buildingId }`
  - response `products`
  - `flySingleReward(...)`; xoá HUD.
- Tất cả xưởng:
  - `FactoryUtil.batchGotFactoryProduce()`
  - gom mọi xưởng có `finishedProducts.length > 0`
  - gửi nhiều `GainFactoryProduceRequest` qua `sendMessageList`
  - response trả theo cặp `[request, response]`, dùng `response.products`.

## Request liên quan

- `StartFactoryProduceRequest { buildingId, productId }`
- `GainFactoryProduceRequest { buildingId }`
- `SpeedUpFactoryProduceRequest { buildingId, index, speedUp }`
- `CancelFactoryProduceRequest { buildingId, index }`
- `SetFactoryAutoProduceRequest { buildingId, productId }`
- `CancelFactoryAutoProduceRequest { buildingId }`
- `BuyFactoryAutoProduceRequest`

## Auto chính thức

- Toàn cục:
  - `water.autoProduceEndTime` (free trial / thuê 8h)
  - `water.autoProduceForever` (mua vĩnh viễn)
- Từng xưởng:
  - `factory.autoProductId`
  - set bằng `SetFactoryAutoProduceRequest`
- `AutoProducePop`:
  - free trial khi `autoProduceEndTime == 0`
  - thuê bằng `自动生产钻石消耗 = 500`
  - thời hạn `自动生产时间 = 28800` giây = 8 giờ
  - mua vĩnh viễn qua welfare.

Auto chính thức là server-side. Client chỉ set recipe/active và hiển thị.

## Config hiện tại

`BuildingProduceParamCfg`:

```json
[
  {"paramName": "制造位上限", "paramValue": 6},
  {"paramName": "自动生产时间", "paramValue": 28800},
  {"paramName": "自动生产钻石消耗", "paramValue": 500}
]
```

`BuildingProduceCfg` có 159 recipe. Các xưởng:

- `食品厂`: 12 recipe, level 1-12
- `食品厂B`: 12 recipe, level 1-12
- `切鱼厂`: 11 recipe, level 1-11

Tất cả recipe thường có `limitType = ""`.

### 食品厂

- L1 烤鱼 - 300s - 鱼×1, 木材×5
- L2 海藻汁 - 1200s - 海藻×20, 玻璃×10
- L3 刺身拼盘 - 2100s - 生鱼片×6, 玻璃×20
- L4 海藻酒 - 3600s - 海藻×6, 酒精×1
- L5 香煎鱼排 - 7200s - 生鱼片×5, 食盐×1, 鱼油×1
- L6 海鲜披萨 - 14400s - 小麦×6, 番茄×6, 生鱼片×6
- L7 鱼子酱 - 18000s - 鱼籽×1, 食盐×1
- L8 鱼饼汉堡 - 18000s - 生鱼片×10, 面包×2, 卷心菜×4
- L9 薯条 - 18000s - 土豆×4, 番茄×4, 食盐×2
- L10 南瓜派 - 18000s - 南瓜×4, 小麦×4, 鱼油×5
- L11 关东煮 - 18000s - 鱼丸×1, 鱼胶×4, 淡水×10
- L12 海鲜豆腐煲 - 18000s - 鱼丸×2, 大豆×5, 淡水×10

### 食品厂B

- L1 酒精 - 3600s - 小麦×3, 玻璃×20, 木材×20
- L2 面包 - 5400s - 小麦×5
- L3 爆米花 - 9000s - 玉米×3, 粗纸×2
- L4 仰望星空 - 10800s - 土豆×5, 烤鱼×10, 鱼油×1
- L5 鱼胶汤 - 14400s - 番茄×2, 鱼胶×1, 淡水×2
- L6 蔬菜鸡尾酒 - 16200s - 番茄×3, 胡萝卜×3, 酒精×3
- L7 什锦菜 - 18000s - 胡萝卜×5, 玉米×5, 卷心菜×3
- L8 豆浆 - 18000s - 大豆×4, 淡水×5, 日用品×10
- L9 火鸡面 - 18000s - 小麦×5, 辣椒×3, 鱼露×1
- L10 鱼香茄子煲 - 18000s - 茄子×4, 花菜×4, 鱼露×2
- L11 能量棒 - 18000s - 可可豆×8, 大豆×8, 小麦×8
- L12 罗宋汤 - 18000s - 胡萝卜×10, 花菜×10, 番茄×10

Nhiều recipe cấp cao cần item đã chế biến từ xưởng khác:
`生鱼片`, `鱼油`, `鱼胶`, `鱼籽`, `鱼露`, `鱼丸`, `烤鱼`, `酒精`, `面包`...

## QoL v4 hiện tại

Nguồn: `..\qol\qol_application_v4.js` (28.683 bytes, SHA256
`fa66d065224cd8b430dd980a05d7d91c444d0ab948b079d2358df3e856d5ee3c`).

- Dùng `isFactory()` + `building.factory.factoryQ` để lấy mọi xưởng thường;
  bỏ qua xưởng đang xây.
- `orderMode` mặc định `low` (LOW>HIGH); nút `ORDER` đổi sang `high`
  (HIGH>LOW).
- `pickRecipe()` lọc theo `building.level`, sort theo `unlockLevel` rồi
  `produceTime`, bỏ qua stock cap và nguyên liệu thiếu; trừ phần `pending`
  của các start đang chờ.
- `autoTick()` mỗi 1 giây; auto-collect mỗi 8 giây; start tối đa 1 xưởng mỗi
  1,2 giây; cooldown 2,5 giây/xưởng.
- Tôn trọng queue cap 6, stock cap, level và tài nguyên hiện tại; không gọi
  `buyProducts`.
- Không start khi app đang ẩn; không start khi official auto đang bật
  (`autoProduceForever` hoặc `autoProduceEndTime > serverTime`).
- Deploy hot-update:
  `/data/data/com.thegioinuoc.vn/files/gx_game_hotupdate/application.js`
  owner `10082:10082`, mode `600`; v3 vẫn embedded làm fallback.
- Backup trước v4:
  `/sdcard/Download/tgdn_before_v4_20261207_223640.tar.gz`.

Đã test:

- Load v4, UI/menu; `食品厂 -> 烤鱼`, `切鱼厂 -> 生鱼片`,
  `海水厂 -> 淡水`; `切鱼厂`/`海水厂` 6 start mỗi xưởng; auto-collect/restart.
- `pickRecipe` unit test: LOW chọn L1, HIGH chọn L5.
- Background: app ẩn 22:45:03, hiện lại 22:46:43; không có start trong khoảng
  ẩn; resume start lại.
- Chưa test official auto active; chưa thấy recipe > L1 trên device vì xưởng
  test chỉ mở L1. V4 APK packaging chưa làm.

## QoL v3 (trước)

Nguồn: `..\qol\qol_application_v3.js` (bản làm việc trước).

- `foodTypes = ['食品厂', '食品厂B']`
- `onCollectAll()` gọi `batchGotFactoryProduce()`
- `autoTick()` mỗi 1 giây
- Collect tự động mỗi 8 giây
- `pickFoodRecipe()`:
  - lọc recipe theo level
  - sort giảm dần `unlockLevel`
  - bỏ qua nếu `stock + queued >= maxStock`
  - bỏ qua nếu thiếu nguyên liệu
  - chọn recipe cao nhất còn khả thi
- Start:
  - `queue >= 6` → bỏ qua
  - cooldown 2,5 giây/xưởng
  - gửi `StartFactoryProduceRequest`
  - mỗi 1,2 giây start tối đa 1 xưởng
- Bỏ qua start nếu:
  - `water.autoProduceForever`
  - hoặc `water.autoProduceEndTime > serverTime`

Khớp game gốc:

- queue cap
- level unlock
- stock cap
- stock + queue cùng product
- collect bằng API batch chính thức

Khác game gốc:

- Game gốc người chơi chọn recipe; QoL chọn recipe cao nhất.
- Game gốc có mua nguyên liệu khi thiếu; QoL chỉ chờ.
- Game gốc có `factory.autoProductId` từng xưởng; QoL không kiểm tra.
- QoL là client-side; đóng app là dừng.
- QoL không speed-up/cancel.

## Đánh giá / rủi ro

- V4 mặc định `LOW>HIGH`; chế độ `HIGH>LOW` có thể đốt nguyên liệu quý.
- Nếu auto chính thức đang bật, QoL bỏ qua toàn bộ, kể cả xưởng chưa set
  `autoProductId`.
- Nếu auto chính thức hết hạn nhưng `autoProductId` còn, QoL có thể start món
  khác.
- V4 có `pending` reservation nhưng không phải queue local đầy đủ; server chậm
  vẫn có thể gây start trùng.
- Status `waiting resources` gộp chung queue đầy / kho đầy / thiếu nguyên liệu.
- Auto chỉ chạy khi app mở; v4 pause khi app ẩn, không auto nền/offline.
- V4 official-auto skip chưa test trên device; chưa thấy recipe > L1 vì xưởng
  test chỉ mở L1.

## Test đã ghi nhận

- V4 load từ hot-update; UI/menu hiển thị; `食品厂 -> 烤鱼`,
  `切鱼厂 -> 生鱼片`, `海水厂 -> 淡水` đều start.
- `切鱼厂`/`海水厂`: 6 start mỗi xưởng; sau đó `all queues full`; auto-collect
  và restart sau chu kỳ.
- V4 background: ẩn app 22:45:03, hiện lại 22:46:43; không có auto start khi
  ẩn; start lại ngay sau khi hiện.
- V4 `pickRecipe` unit test: LOW -> L1, HIGH -> L5.
- Shadow test và embedded test đều load QoL.
- 6 lần start `切鱼厂`; cá giảm 102 → 66, đúng 6 cá/lần.
- Sau 6 lần, dừng ở `waiting resources`; phù hợp queue cap 6.
- Embedded v3 báo `Auto: ON | no food factory` trên tài khoản không có xưởng food
  (trước khi v4 test).

## Tra cứu nhanh

```powershell
Select-String -Path .\1.2.4\pretty\index.pretty.js -Pattern 'FactoryPop|FactoryUtil|StartFactoryProduce|batchGotFactoryProduce'
```

Nếu có `ripgrep`:

```powershell
rg -n 'FactoryPop|FactoryUtil|StartFactoryProduce|batchGotFactoryProduce' .\1.2.4\pretty
```

Tra config:

```powershell
Get-Content .\1.2.4\normalized\BuildingProduceCfg.json
Get-Content .\1.2.4\normalized\BuildingProduceParamCfg.json
```

Tra ánh xạ config:

```powershell
Select-String -Path .\1.2.4\normalized\config_index.json -Pattern 'BuildingProduce'
```
