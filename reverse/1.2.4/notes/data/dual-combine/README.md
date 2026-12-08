# DualCombine config snapshot

Nguồn: runtime app official `com.thegioinuoc.vn` + hot-update `1.4.6.26`,
ngày 2026-12-08.

Đây là snapshot config do client load tại runtime, lấy qua `ConfigManager.get(table, '*')`
trong một bản QoL diagnostic tạm. Không phải config extract từ bundle 1.2.4
(`reverse/1.2.4/extracted/`), vì bundle 1.2.4 không chứa DualCombine.

Các bảng:

| File | Số mục | Khóa chính | Ghi chú |
| --- | ---: | --- | --- |
| `DualCombinePieceCfg.json` | 156 | `pieceId` | Mảnh, chain, type, giá bán, `product` |
| `DualCombineProduceCfg.json` | 41 | `produceid` | Producer, `libId`, `cost`, `count`, `cd` |
| `DualCombineProduceLibCfg.json` | 122 | `libId` + `pieceId` | Trọng số đầu ra |
| `DualCombineParamCfg.json` | 12 | `paramName` | Tham số vận hành |
| `DualCombineBagCfg.json` | 32 | `id` | Giá mở rộng kho |
| `DualCombineStaminaBuyCfg.json` | 3 | `id` | Mốc mua stamina/ngày |
| `DualCombineStaminaGiftCfg.json` | 6 | `id` | Gift pack VN/global |
| `DualCombineShopItemCfg.json` | 9 | `shelfId` | Shelf/shopId/refresh/count |

SHA256 đầy đủ:

```text
5372443f541521504afa78ac36f7ce0473101c7da11d45e31190356f0139b3f5  DualCombineBagCfg.json
c917ee4d1e827b63145bbc3f0c0b8ed531dece6458d2084899fc7943ca4590c0  DualCombineParamCfg.json
b9295270543dad5a96661e19dbe4032beee389811e401328dc205b24f6fcd068  DualCombinePieceCfg.json
2d07725ba156e9782073a13c72802ec4caa51bcacb1eb4b084e4a37fbb18d334  DualCombineProduceCfg.json
148099a94ee62a2a33adca63db510f6c52f5c80c5f304b950922b4679d152b50  DualCombineProduceLibCfg.json
a58cf7112cbc563dd33bcbc3cc9c4f4d7b6c4029388155b207add1a2b6b21064  DualCombineShopItemCfg.json
90fb1785f3232a903f58f59516d07d1af626830be163c34dffe38666b4014b3e  DualCombineStaminaBuyCfg.json
c726a1c1aded70b6655d0bc61612844a928e85b54ca6377f8fe368f1727efa96  DualCombineStaminaGiftCfg.json
```

Thiếu trong snapshot (client trả null khi đọc):

- `DualCombineOrderCfg`
- `DualCombineTaskCfg`
- `DualCombineShopCfg`

Các bảng này do server điều khiển nội dung; xem `../../dual-combine-logic.md`.

Không sửa tay các file JSON này. Nếu runtime đổi version, dump lại và cập nhật
cùng ngày/version trong tài liệu chính.
