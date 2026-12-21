System.register([], function (_export, _context) {
  "use strict";

  var TICK_MS = 1000;
  var SEQ_TICK_MS = 200;
  var COLLECT_MS = 8000;
  var CONFIG_REFRESH_MS = 2000;
  var API_RETRY_MS = 5000;
  var PENDING_MS = 10000;
  var CONFIG_KEY = 'QOL_AUTO_PRODUCTION_V2';
  var CONFIG_VERSION = 3;
  var PAGE_SIZE = 3;
  var PICKER_PAGE_SIZE = 5;
  var PICKER_EQUIP_PAGE_SIZE = 5;
  var EQUIP_TICK_MS = 250;
  var EQUIP_PICK_MARGIN_SEC = 0.2;
  var EQUIP_PICK_RETRY_MS = 2000;
  var EQUIP_START_GUARD_MS = 5000;
  var EQUIP_TYPE_ORDER = { '武器': 0, '防具': 1, '饰品': 2 };
  var KIND_FACTORY = 'factory';
  var KIND_EQUIP = 'equip';
  var KIND_FARM = 'farm';
  var KIND_PET = 'pet';
  var KINDS = [KIND_FACTORY, KIND_EQUIP, KIND_FARM, KIND_PET];
  var KIND_LABEL = {
    factory: 'XƯỞNG',
    equip: 'TRANG BỊ',
    farm: 'NÔNG TRẠI',
    pet: 'THÚ CƯNG'
  };
  var API_URLS = [
    'chunks:///_virtual/BSEntry.ts',
    'chunks:///_virtual/FactoryUtil.ts',
    'chunks:///_virtual/FarmUtil.ts',
    'chunks:///_virtual/PetUtil.ts',
    'chunks:///_virtual/BuildUtil.ts',
    'chunks:///_virtual/WorldIdRule.ts',
    'chunks:///_virtual/GameUtils.ts',
    'chunks:///_virtual/PlayerUtil.ts',
    'chunks:///_virtual/VipUtil.ts',
    'chunks:///_virtual/NetworkManager.ts',
    'chunks:///_virtual/ProtocolCodec.js',
    'chunks:///_virtual/ConfigManager.ts',
    'chunks:///_virtual/WellKnownBuilding.ts'
  ];

  var apiPromise = null;
  var apiRetryAt = 0;

  function log(msg) {
    console.log('[QOL-PROD] ' + msg);
  }

  function safe(fn, fallback) {
    try {
      return fn();
    } catch (e) {
      return fallback;
    }
  }

  function num(value, fallback) {
    var n = Number(value);
    return isFinite(n) ? n : fallback;
  }

  function bool(value) {
    return !!value;
  }

  function clamp(value, min, max) {
    var n = num(value, min);
    if (n < min) n = min;
    if (n > max) n = max;
    return n;
  }

  function shortName(value, max) {
    var text = value ? String(value) : '';
    if (text.length <= max) return text;
    return text.slice(0, Math.max(1, max - 1)) + '…';
  }

  function uiWidth(app) {
    return app && typeof app.getUiWidth === 'function' ? app.getUiWidth() : 660;
  }

  function uiHeight(app) {
    return app && typeof app.getUiHeight === 'function' ? app.getUiHeight() : 1160;
  }

  function formatDuration(seconds) {
    var sec = Math.max(0, Math.round(num(seconds, 0)));
    if (!sec) return '0s';
    if (sec >= 3600) {
      var h = Math.floor(sec / 3600);
      var m = Math.floor((sec % 3600) / 60);
      return h + 'h' + (m ? m + 'm' : '');
    }
    if (sec >= 60) {
      var min = Math.floor(sec / 60);
      var rest = sec % 60;
      return min + 'm' + (rest ? rest + 's' : '');
    }
    return sec + 's';
  }

  function qualityIndexFromValue(value) {
    var text = value ? String(value).toUpperCase() : '';
    if (text === 'GREEN' || text === '绿' || text === 'LỤC') return 1;
    if (text === 'BLUE' || text === '蓝' || text === 'XANH') return 2;
    if (text === 'PURPLE' || text === '紫' || text === 'TÍM') return 3;
    if (text === 'ORANGE' || text === '橙' || text === 'CAM') return 4;
    if (text === 'RED' || text === '红' || text === 'ĐỎ') return 5;
    if (text === 'THÁNH' || text === 'THANH' || text === 'HOLY' || text === 'SAINT' || text === '圣' || text === '聖') return 6;
    return 0;
  }

  function qualityLabel(value, index) {
    var rank = num(index, 0);
    if (rank > 5) return 'Thánh';
    var text = value ? String(value).toUpperCase() : '';
    if (text === 'GREEN' || text === '绿') return 'Lục';
    if (text === 'BLUE' || text === '蓝') return 'Xanh';
    if (text === 'PURPLE' || text === '紫') return 'Tím';
    if (text === 'ORANGE' || text === '橙') return 'Cam';
    if (text === 'RED' || text === '红') return 'Đỏ';
    if (text === 'THÁNH' || text === 'THANH' || text === 'HOLY' || text === 'SAINT' || text === '圣' || text === '聖') return 'Thánh';
    return '';
  }

  function qualityFromCost(costItem) {
    var first = costItem && costItem[0] && costItem[0][0];
    if (!first) return '';
    var text = String(first);
    if (text.indexOf('绿') === 0) return 'Lục';
    if (text.indexOf('蓝') === 0) return 'Xanh';
    if (text.indexOf('紫') === 0) return 'Tím';
    if (text.indexOf('橙') === 0) return 'Cam';
    if (text.indexOf('红') === 0) return 'Đỏ';
    if (text.indexOf('圣') === 0 || text.indexOf('聖') === 0) return 'Thánh';
    return '';
  }

  function equipTypeLabel(value) {
    if (value === '武器') return 'Vũ khí';
    if (value === '防具') return 'Giáp';
    if (value === '饰品') return 'Trang sức';
    return value ? String(value) : '';
  }

  function equipTypeRank(value) {
    var text = value ? String(value) : '';
    return Object.prototype.hasOwnProperty.call(EQUIP_TYPE_ORDER, text) ? EQUIP_TYPE_ORDER[text] : 9;
  }

  function normalizeConfig(raw) {
    var src = raw && typeof raw === 'object' ? raw : {};
    var out = {
      version: CONFIG_VERSION,
      intervalSec: Math.round(clamp(src.intervalSec, 1, 60)),
      sequential: !!src.sequential,
      entries: {}
    };
    var entries = src.entries && typeof src.entries === 'object' ? src.entries : {};
    for (var id in entries) {
      if (!Object.prototype.hasOwnProperty.call(entries, id)) continue;
      var e = entries[id];
      if (!e || typeof e !== 'object') continue;
      if (KINDS.indexOf(e.kind) < 0) continue;
      var productId = e.productId == null ? '' : String(e.productId);
      var productIds = [];
      var seen = {};
      var rawIds = Array.isArray(e.productIds) ? e.productIds : [];
      for (var pi = 0; pi < rawIds.length; pi++) {
        var pid = rawIds[pi] == null ? '' : String(rawIds[pi]);
        if (!pid || seen[pid]) continue;
        seen[pid] = true;
        productIds.push(pid);
      }
      if (!productIds.length && productId) productIds.push(productId);
      if (e.kind === KIND_FACTORY) {
        out.entries[String(id)] = {
          kind: e.kind,
          buildType: e.buildType == null ? '' : String(e.buildType),
          enabled: !!e.enabled,
          productIds: productIds,
          productId: productIds[0] || ''
        };
      } else {
        out.entries[String(id)] = {
          kind: e.kind,
          buildType: e.buildType == null ? '' : String(e.buildType),
          enabled: !!e.enabled,
          productId: productId || productIds[0] || ''
        };
      }
    }
    return out;
  }

  function loadApi() {
    if (apiPromise) return apiPromise;
    if (Date.now() < apiRetryAt) return Promise.reject(new Error('retry wait'));
    var failed = null;
    apiPromise = Promise.all(API_URLS.map(function (url) {
      try {
        return System.import(url).catch(function (e) {
          if (!failed) failed = { url: url, error: e };
          return null;
        });
      } catch (e) {
        if (!failed) failed = { url: url, error: e };
        return Promise.resolve(null);
      }
    })).then(function (mods) {
      if (failed) throw new Error('import ' + failed.url + ' (' + failed.error + ')');
      var api = {
        bs: mods[0] && mods[0].BSEntry,
        factoryUtil: mods[1] && mods[1].FactoryUtil,
        farmUtil: mods[2] && mods[2].FarmUtil,
        petUtil: mods[3] && mods[3].PetUtil,
        buildUtil: mods[4] && mods[4].BuildUtil,
        worldIdRule: mods[5] && mods[5].WorldIdRule,
        gameUtils: mods[6] && mods[6].GameUtils,
        playerUtil: mods[7] && mods[7].PlayerUtil,
        vipUtil: mods[8] && mods[8].VipUtil,
        network: mods[9] && mods[9].NetworkManager,
        newMsg: mods[10] && mods[10].newMsg,
        configManager: mods[11] && mods[11].ConfigManager,
        wellKnownBuilding: mods[12] && mods[12].WellKnownBuilding
      };
      if (!api.bs || !api.factoryUtil || !api.farmUtil || !api.petUtil || !api.buildUtil ||
        !api.worldIdRule || !api.gameUtils || !api.playerUtil || !api.vipUtil ||
        !api.network || !api.newMsg || !api.configManager || !api.wellKnownBuilding) {
        throw new Error('missing production modules');
      }
      return api;
    }).catch(function (e) {
      apiPromise = null;
      apiRetryAt = Date.now() + API_RETRY_MS;
      throw e;
    });
    return apiPromise;
  }

  function clearNode(node) {
    if (!node || !node.isValid) return;
    for (var i = node.children.length - 1; i >= 0; i--) {
      var child = node.children[i];
      child.removeFromParent();
      child.destroy();
    }
  }

  function ProductionController(app, engine) {
    this.app = app;
    this.engine = engine;
    this.api = null;
    this.config = normalizeConfig(null);
    this.configLoaded = false;
    this.enabled = false;
    this.ticking = false;
    this.seqBusy = false;
    this.seqIndex = 0;
    this.timer = null;
    this.seqTimer = null;
    this.equipTimer = null;
    this.equipBusy = false;
    this.configTimer = null;
    this.menuButton = null;
    this.lastMenuLabel = '';
    this.configRoot = null;
    this.tab = KIND_FACTORY;
    this.page = 0;
    this.picker = null;
    this.status = 'Sẵn sàng';
    this.lastStatus = '';
    this.lastFactoryReason = '';
    this.startCooldown = {};
    this.pendingByBuilding = new Map();
    this.equipPending = new Map();
    this.equipPickAt = {};
    this.equipStartAt = {};
    this.productCache = {};
    this.equipMetaCache = null;
    this.equipFilter = '';
    this.lastCollectAt = 0;
    this.petCollectAt = 0;
  }

  ProductionController.prototype.start = function () {
    if (this.timer) return;
    var self = this;
    this.timer = setInterval(function () {
      try {
        self.attachMenuButton();
        self.refreshMenuButton();
        self.tick();
      } catch (e) {
        log('tick error ' + e);
      }
    }, TICK_MS);
  };

  ProductionController.prototype.ensureApi = function () {
    if (this.api) return Promise.resolve(this.api);
    var self = this;
    return loadApi().then(function (api) {
      self.api = api;
      self.ensureConfig(api);
      return api;
    });
  };

  ProductionController.prototype.ensureConfig = function (api) {
    if (this.configLoaded) return true;
    var storage = api && api.bs && api.bs.storage;
    if (!storage) return false;
    if (!storage._id) return false;
    var raw = null;
    try {
      raw = storage.getPrivateJsonCookie ? storage.getPrivateJsonCookie(CONFIG_KEY, null) : null;
    } catch (e) {
    }
    if (raw == null) {
      try {
        var text = storage.getPrivateCookie ? storage.getPrivateCookie(CONFIG_KEY) : null;
        if (text) raw = JSON.parse(text);
      } catch (e) {
      }
    }
    this.config = normalizeConfig(raw);
    this.configLoaded = true;
    log('config loaded entries=' + Object.keys(this.config.entries).length);
    return true;
  };

  ProductionController.prototype.saveConfig = function () {
    if (!this.api || !this.api.bs || !this.api.bs.storage) return;
    try {
      this.api.bs.storage.setPrivateCookie(CONFIG_KEY, this.config);
    } catch (e) {
      log('save config error ' + e);
    }
  };

  ProductionController.prototype.intervalMs = function () {
    return Math.max(1, Math.round(num(this.config.intervalSec, 1))) * 1000;
  };

  ProductionController.prototype.setStatus = function (value) {
    var text = value ? String(value) : '';
    this.status = text;
    if (this.lastStatus === text) return;
    this.lastStatus = text;
    log(text);
  };

  ProductionController.prototype.waitStatus = function () {
    var reason = this.lastFactoryReason;
    if (reason === 'full') return 'Kho đầy';
    if (reason === 'queue') return 'Hàng đợi đầy';
    if (reason === 'cost') return 'Chờ nguyên liệu';
    if (reason === 'locked') return 'Món chưa mở khóa';
    if (reason === 'empty') return 'Chưa chọn món';
    if (reason === 'send') return 'Gửi sản xuất lỗi';
    return 'Chờ tài nguyên/kho';
  };

  ProductionController.prototype.menuLabel = function () {
    return 'AUTO SẢN XUẤT: ' + (this.enabled ? 'BẬT' : 'TẮT');
  };

  ProductionController.prototype.attachMenuButton = function () {
    var app = this.app;
    if (!app || !app.makeButton) return;
    var panel = app.menuRoot;
    if (!panel || !panel.isValid) return;
    if (this.configRoot && this.configRoot.node && !this.configRoot.node.isValid) this.configRoot = null;
    if (this.menuButton && this.menuButton.node && this.menuButton.node.isValid && this.menuButton.node.parent === panel) {
      this.refreshMenuButton();
      return;
    }
    var self = this;
    var y = app && typeof app.getMenuButtonY === 'function' ? app.getMenuButtonY('factory') : 390;
    var w = app && typeof app.getUiWidth === 'function' ? app.getUiWidth() - 40 : 620;
    var btn = app.makeButton(panel, this.menuLabel(), 0, y, w, 88, function () {
      self.openConfig();
    }, { fontSize: 26, lineHeight: 32, radius: 18, variant: this.enabled ? 'on' : 'default' });
    this.menuButton = btn;
    this.lastMenuLabel = '';
    this.refreshMenuButton();
  };

  ProductionController.prototype.refreshMenuButton = function () {
    var btn = this.menuButton;
    if (!btn || !btn.node || !btn.node.isValid || !btn.label) return;
    var label = this.menuLabel();
    if (label !== this.lastMenuLabel) {
      this.lastMenuLabel = label;
      btn.label.string = label;
    }
    if (this.app && typeof this.app.setButtonVariant === 'function') {
      this.app.setButtonVariant(btn, this.enabled ? 'on' : 'default');
    }
  };

  ProductionController.prototype.openConfig = function () {
    var app = this.app;
    if (!app || !app.makeButton || !app.menuRoot || !app.menuRoot.isValid) return;
    if (this.configRoot && this.configRoot.node && this.configRoot.node.isValid) {
      this.refreshConfig();
      return;
    }
    var self = this;
    var root = app.makeButton(app.menuRoot, ' ', 0, 0, uiWidth(app), uiHeight(app), function () {}, {
      variant: 'panel', press: false, radius: 24, hideLabel: true
    });
    if (!root || !root.node) return;
    root.node.setSiblingIndex(app.menuRoot.children.length - 1);
    this.configRoot = root;
    this.tab = KIND_FACTORY;
    this.page = 0;
    this.picker = null;
    this.status = 'Đang tải...';
    this.refreshConfig();
    if (this.configTimer) clearInterval(this.configTimer);
    this.configTimer = setInterval(function () {
      if (app && app.pointerDown) return;
      if (self.configRoot && self.configRoot.node && self.configRoot.node.isValid && !self.picker) {
        self.refreshConfig();
      }
    }, CONFIG_REFRESH_MS);
    this.ensureApi().then(function () {
      self.ensureConfig(self.api);
      self.status = 'Sẵn sàng';
      self.refreshConfig();
    }).catch(function (e) {
      self.status = 'Lỗi API: ' + e;
      self.refreshConfig();
      log('api error ' + e);
    });
  };

  ProductionController.prototype.closeConfig = function () {
    if (this.configTimer) {
      clearInterval(this.configTimer);
      this.configTimer = null;
    }
    if (this.configRoot && this.configRoot.node && this.configRoot.node.isValid) {
      this.configRoot.node.destroy();
    }
    this.configRoot = null;
    this.picker = null;
  };

  ProductionController.prototype.drawHeader = function (root, title) {
    var app = this.app;
    var Color = this.engine.Color;
    var self = this;
    var pw = uiWidth(app);
    var ph = uiHeight(app);
    app.makeLabel(root, title, 32, new Color(120, 225, 255, 255), -20, ph / 2 - 64, pw - 180, 52, {
      lineHeight: 38
    });
    var close = app.makeButton(root, 'X', pw / 2 - 48, ph / 2 - 48, 64, 64, function () {
      self.closeConfig();
    }, { variant: 'close', fontSize: 30, radius: 18 });
    if (close && close.label) close.label.fontSize = 30;
  };

  ProductionController.prototype.drawLoading = function () {
    var root = this.configRoot;
    if (!root || !root.node || !root.node.isValid) return;
    clearNode(root.node);
    var app = this.app;
    var pw = uiWidth(app);
    this.drawHeader(root.node, 'SẢN XUẤT TỰ ĐỘNG');
    app.makeLabel(root.node, this.status || 'Đang tải...', 24, new this.engine.Color(210, 225, 245, 255), 0, 120, pw - 80, 120, {
      wrap: true, lineHeight: 30
    });
  };

  ProductionController.prototype.isEventFactory = function (b, api) {
    if (!b) return false;
    var w = (api && api.wellKnownBuilding) || {};
    if (w.BUILDING_FESTIVAL && b.buildType === w.BUILDING_FESTIVAL) return true;
    if (b.buildType === '活动工厂') return true;
    var name = safe(function () { return b.buildCfg.name; }, '');
    return name === 'Xưởng Sự Kiện';
  };

  ProductionController.prototype.buildingKind = function (b, api) {
    if (!b) return null;
    var w = (api && api.wellKnownBuilding) || {};
    if (this.isEventFactory(b, api)) return null;
    if (b.isFactory && b.isFactory()) {
      if (b.buildType === w.BUILDING_SUPPLY_FACTORY || b.buildType === w.BUILDING_CHIP_FACTORY) return null;
      if (!b.factory) return null;
      return KIND_FACTORY;
    }
    if (b.buildType === w.BUILDING_EQUIP) return KIND_EQUIP;
    if (b.buildType === w.BUILDING_FARMLAND) return KIND_FARM;
    if (b.buildType === w.BUILDING_PET_BREED) return KIND_PET;
    return null;
  };

  ProductionController.prototype.matchesKind = function (b, kind, api) {
    return this.buildingKind(b, api) === kind && num(b.level, 0) > 0;
  };

  ProductionController.prototype.getAllBuildings = function (api) {
    var water = api && api.bs && api.bs.model && api.bs.model.water;
    if (!water) return [];
    var list = water.getAllBuilding ? water.getAllBuilding() : [];
    return Array.isArray(list) ? list : [];
  };

  ProductionController.prototype.getBuildings = function (kind, api) {
    var self = this;
    var out = this.getAllBuildings(api).filter(function (b) {
      return self.matchesKind(b, kind, api);
    });
    out.sort(function (a, b) {
      var la = a.level || 0;
      var lb = b.level || 0;
      if (la !== lb) return la - lb;
      var na = safe(function () { return a.buildCfg.name; }, '') || a.buildType || '';
      var nb = safe(function () { return b.buildCfg.name; }, '') || b.buildType || '';
      if (na !== nb) return String(na).localeCompare(String(nb));
      return String(a.id).localeCompare(String(b.id));
    });
    return out;
  };

  ProductionController.prototype.findBuilding = function (api, id) {
    var list = this.getAllBuildings(api);
    for (var i = 0; i < list.length; i++) {
      if (String(list[i].id) === String(id)) return list[i];
    }
    return null;
  };

  ProductionController.prototype.getEntry = function (b, kind, create) {
    var id = String(b.id);
    var e = this.config.entries[id];
    if (!e && create) {
      e = {
        kind: kind,
        buildType: b.buildType ? String(b.buildType) : '',
        enabled: false,
        productId: ''
      };
      if (kind === KIND_FACTORY) e.productIds = [];
      this.config.entries[id] = e;
    }
    if (e) {
      e.kind = kind;
      e.buildType = b.buildType ? String(b.buildType) : '';
      if (kind === KIND_FACTORY) {
        if (!Array.isArray(e.productIds)) {
          e.productIds = e.productId ? [String(e.productId)] : [];
        }
        e.productId = e.productIds.length ? String(e.productIds[0]) : '';
      }
    }
    return e || null;
  };

  ProductionController.prototype.entryProductIds = function (entry) {
    if (!entry) return [];
    var ids = [];
    var seen = {};
    var raw = entry.kind === KIND_FACTORY && Array.isArray(entry.productIds) ? entry.productIds : [];
    for (var i = 0; i < raw.length; i++) {
      var id = raw[i] == null ? '' : String(raw[i]);
      if (!id || seen[id]) continue;
      seen[id] = true;
      ids.push(id);
    }
    if (!ids.length && entry.productId) ids.push(String(entry.productId));
    return ids;
  };

  ProductionController.prototype.setEntryProductIds = function (entry, ids) {
    if (!entry) return [];
    var list = [];
    var seen = {};
    for (var i = 0; i < (ids || []).length; i++) {
      var id = ids[i] == null ? '' : String(ids[i]);
      if (!id || seen[id]) continue;
      seen[id] = true;
      list.push(id);
    }
    if (entry.kind === KIND_FACTORY) entry.productIds = list;
    entry.productId = list.length ? String(list[0]) : '';
    return list;
  };

  ProductionController.prototype.sortProductIds = function (kind, b, ids, api) {
    var list = this.getProducts(kind, b, api);
    var order = {};
    for (var i = 0; i < list.length; i++) order[String(list[i].id)] = i;
    var out = (ids || []).slice();
    out.sort(function (a, c) {
      var ia = Object.prototype.hasOwnProperty.call(order, String(a)) ? order[String(a)] : 9999;
      var ic = Object.prototype.hasOwnProperty.call(order, String(c)) ? order[String(c)] : 9999;
      return ia - ic;
    });
    return out;
  };

  ProductionController.prototype.orderedEntryProducts = function (kind, b, entry, api) {
    var ids = this.entryProductIds(entry);
    var list = this.getProducts(kind, b, api);
    var byId = {};
    var order = {};
    for (var i = 0; i < list.length; i++) {
      byId[String(list[i].id)] = list[i];
      order[String(list[i].id)] = i;
    }
    var out = [];
    for (var j = 0; j < ids.length; j++) {
      var product = byId[ids[j]];
      if (product) out.push(product);
    }
    out.sort(function (a, c) {
      var ia = Object.prototype.hasOwnProperty.call(order, String(a.id)) ? order[String(a.id)] : 9999;
      var ic = Object.prototype.hasOwnProperty.call(order, String(c.id)) ? order[String(c.id)] : 9999;
      return ia - ic;
    });
    return out;
  };

  ProductionController.prototype.productCacheKey = function (kind, b) {
    if (kind === KIND_FACTORY) return kind + ':' + (b.buildType || '');
    if (kind === KIND_EQUIP) {
      var types = this.equipAllowedTypes(b);
      return kind + ':' + (types ? types.slice().sort().join('|') : '*');
    }
    return kind;
  };

  ProductionController.prototype.equipAllowedTypes = function (b) {
    var raw = b && (b.equipType || (b.buildCfg && b.buildCfg.equipType));
    if (typeof raw === 'function') raw = safe(raw, null);
    if (Array.isArray(raw) && raw.length) return raw.map(function (v) { return String(v); });
    if (typeof raw === 'string' && raw) return [raw];
    return null;
  };

  ProductionController.prototype.equipMeta = function (api) {
    if (this.equipMetaCache) return this.equipMetaCache;
    var makes = safe(function () { return api.configManager.instance.get('BuildingEquipMakeCfg', '*'); }, []) || [];
    if (!makes.length) return null;
    var libs = safe(function () { return api.configManager.instance.get('EquipMakeLibCfg', '*'); }, []) || [];
    var equips = safe(function () { return api.configManager.instance.get('EquipCfg', '*'); }, []) || [];
    var equipById = {};
    var libById = {};
    for (var i = 0; i < equips.length; i++) {
      var e = equips[i];
      if (e && e.id != null) equipById[String(e.id)] = e;
    }
    for (var j = 0; j < libs.length; j++) {
      var l = libs[j];
      if (!l || l.libId == null || l.equipId == null) continue;
      var key = String(l.libId);
      if (!libById[key]) libById[key] = [];
      libById[key].push(l);
    }
    this.equipMetaCache = { makes: makes, equipById: equipById, libById: libById };
    return this.equipMetaCache;
  };

  ProductionController.prototype.equipQualityInfo = function (meta, make) {
    var best = null;
    var outputs = [];
    var libs = meta && make && meta.libById[String(make.libId)] ? meta.libById[String(make.libId)] : [];
    for (var i = 0; i < libs.length; i++) {
      var id = String(libs[i].equipId);
      var cfg = meta.equipById[id];
      if (!cfg) continue;
      outputs.push(id);
      var qi = num(cfg.qualityIndex, qualityIndexFromValue(cfg.quality));
      if (!best || qi > best.qualityIndex) {
        best = {
          quality: qualityLabel(cfg.quality, qi),
          qualityIndex: qi,
          qualityName: cfg.qualityName ? String(cfg.qualityName) : ''
        };
      }
    }
    if (!best || !best.qualityIndex) {
      var fallback = qualityFromCost(make && make.costItem);
      var fallbackIndex = qualityIndexFromValue(fallback);
      best = { quality: fallback, qualityIndex: fallbackIndex, qualityName: '' };
    }
    best.outputs = outputs;
    return best;
  };

  ProductionController.prototype.getEquipTypes = function (api) {
    var list = this.getProducts(KIND_EQUIP, null, api);
    var seen = {};
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var raw = list[i].category || '';
      if (!raw || seen[raw]) continue;
      seen[raw] = true;
      out.push({ value: raw, label: list[i].categoryLabel || equipTypeLabel(raw) || raw });
    }
    return out;
  };

  ProductionController.prototype.getProducts = function (kind, b, api) {
    var key = this.productCacheKey(kind, b);
    if (this.productCache[key]) return this.productCache[key];
    var list = [];
    var self = this;
    if (kind === KIND_FACTORY) {
      var recipes = safe(function () { return api.factoryUtil.produceCfgs(b.buildType); }, []) || [];
      for (var i = 0; i < recipes.length; i++) {
        var r = recipes[i];
        if (!r || !r.itemId) continue;
        var seconds = 0;
        try {
          seconds = api.factoryUtil.produceFinalTime(r);
        } catch (e) {
          seconds = num(r.produceTime, 0);
        }
        list.push({
          id: String(r.itemId),
          name: safe(function () { return api.gameUtils.getAssetShowName(r.itemId); }, String(r.itemId)) || String(r.itemId),
          seconds: seconds,
          unlockLevel: num(r.unlockLevel, 0),
          season: 0,
          cost: r.costItem || []
        });
      }
      list.sort(function (a, c) {
        if (a.unlockLevel !== c.unlockLevel) return a.unlockLevel - c.unlockLevel;
        if (a.seconds !== c.seconds) return a.seconds - c.seconds;
        return a.name.localeCompare(c.name);
      });
    } else if (kind === KIND_FARM) {
      var plants = safe(function () { return api.farmUtil.allPlantCfg(); }, []) || [];
      for (var j = 0; j < plants.length; j++) {
        var p = plants[j];
        if (!p || !p.id) continue;
        list.push({
          id: String(p.id),
          name: safe(function () { return api.gameUtils.getAssetShowName(p.id); }, String(p.id)) || String(p.id),
          seconds: num(p.time, 0),
          unlockLevel: 0,
          season: 0,
          cost: p.material ? [p.material] : []
        });
      }
      list.sort(function (a, c) { return a.seconds - c.seconds; });
    } else if (kind === KIND_EQUIP) {
      var meta = this.equipMeta(api);
      var makes = meta ? meta.makes : [];
      var allowed = this.equipAllowedTypes(b);
      for (var k = 0; k < makes.length; k++) {
        var m = makes[k];
        if (!m || m.makeId == null) continue;
        if (allowed && allowed.indexOf(String(m.type)) < 0) continue;
        var qInfo = this.equipQualityInfo(meta, m);
        var q = qInfo.quality;
        var type = equipTypeLabel(m.type);
        list.push({
          id: String(m.makeId),
          name: (type || String(m.type || 'Trang bị')) + (q ? ' · ' + q : ''),
          seconds: num(m.seconds, 0),
          unlockLevel: 0,
          season: num(m.season, 1),
          cost: m.costItem || [],
          quality: q,
          qualityIndex: qInfo.qualityIndex,
          category: m.type == null ? '' : String(m.type),
          categoryLabel: type || (m.type == null ? '' : String(m.type)),
          outputs: qInfo.outputs
        });
      }
      list.sort(function (a, c) {
        var ta = equipTypeRank(a.category);
        var tc = equipTypeRank(c.category);
        if (ta !== tc) return ta - tc;
        if (a.qualityIndex !== c.qualityIndex) return a.qualityIndex - c.qualityIndex;
        if (a.seconds !== c.seconds) return a.seconds - c.seconds;
        return num(a.id, 0) - num(c.id, 0);
      });
    } else if (kind === KIND_PET) {
      var pets = safe(function () { return api.configManager.instance.get('PetBreedCfg', '*'); }, []) || [];
      for (var n = 0; n < pets.length; n++) {
        var pet = pets[n];
        if (!pet || !pet.petId) continue;
        var species = safe(function () { return api.petUtil.speciesCfg(pet.spId); }, null);
        var petName = species && species.name ? species.name : String(pet.petId);
        var pq = qualityLabel(pet.quality);
        list.push({
          id: String(pet.petId),
          name: petName + (pq ? ' · ' + pq : ''),
          seconds: num(pet.breedTime, 0),
          unlockLevel: 0,
          season: num(pet.season, 1),
          cost: pet.cost || [],
          quality: pq,
          spId: pet.spId
        });
      }
      list.sort(function (a, c) {
        if (a.spId !== c.spId) return num(a.spId, 0) - num(c.spId, 0);
        return a.seconds - c.seconds;
      });
    }
    if (list.length) this.productCache[key] = list;
    return list;
  };

  ProductionController.prototype.getProduct = function (kind, b, productId, api) {
    if (productId == null || productId === '') return null;
    var list = this.getProducts(kind, b, api);
    var id = String(productId);
    for (var i = 0; i < list.length; i++) {
      if (String(list[i].id) === id) return list[i];
    }
    return null;
  };

  ProductionController.prototype.currentSeason = function (api) {
    var season = safe(function () { return api.worldIdRule.getSeason(); }, 1);
    return Math.max(1, num(season, 1));
  };

  ProductionController.prototype.canUseProduct = function (api, b, kind, product) {
    if (!product) return false;
    if (kind === KIND_FACTORY) return num(b.level, 0) >= num(product.unlockLevel, 0);
    if (kind === KIND_EQUIP || kind === KIND_PET) {
      return num(product.season, 1) <= this.currentSeason(api);
    }
    return true;
  };

  ProductionController.prototype.firstUsableProduct = function (api, b, kind) {
    var list = this.getProducts(kind, b, api);
    for (var i = 0; i < list.length; i++) {
      if (this.canUseProduct(api, b, kind, list[i])) return list[i];
    }
    return null;
  };

  ProductionController.prototype.productLabel = function (kind, product) {
    if (!product) return 'CHỌN MÓN';
    var label = product.name || product.id;
    var extra = [];
    if (kind === KIND_FACTORY && product.unlockLevel) extra.push('L' + product.unlockLevel);
    if ((kind === KIND_EQUIP || kind === KIND_PET) && product.season > 1) extra.push('M' + product.season);
    if (product.seconds != null) extra.push(formatDuration(product.seconds));
    return label + (extra.length ? ' · ' + extra.join(' · ') : '');
  };

  ProductionController.prototype.buildingLabel = function (b, kind, index) {
    var name = safe(function () { return b.buildCfg.name; }, '') || b.buildType || String(b.id);
    if (kind === KIND_FARM) name += ' ' + (index + 1);
    else if (kind !== KIND_FACTORY) name += ' L' + num(b.level, 0);
    return name;
  };

  ProductionController.prototype.entryDisplayLabel = function (b, kind, entry) {
    if (kind !== KIND_FACTORY) {
      var single = this.getProduct(kind, b, entry ? entry.productId : '', this.api);
      if (!single) return 'CHỌN MÓN';
      return this.productLabel(kind, single).replace(' · ', '\n');
    }
    var selected = this.orderedEntryProducts(kind, b, entry, this.api);
    if (!selected.length) return 'CHỌN MÓN';
    var info = this.productStockInfo(this.api, b, selected[0]);
    var tail = 'Kho: ' + this.stockText(info);
    if (selected.length > 1) tail += ' · +' + (selected.length - 1) + ' món';
    return selected[0].name + '\n' + tail;
  };

  ProductionController.prototype.refreshConfig = function () {
    var app = this.app;
    var root = this.configRoot;
    if (!app || !root || !root.node || !root.node.isValid) return;
    if (!this.api) {
      this.drawLoading();
      return;
    }
    this.ensureConfig(this.api);
    if (this.picker) {
      this.refreshPicker();
      return;
    }
    clearNode(root.node);
    var self = this;
    var Color = this.engine.Color;
    var pw = uiWidth(app);
    var ph = uiHeight(app);
    var innerW = pw - 40;
    this.drawHeader(root.node, 'SẢN XUẤT TỰ ĐỘNG');

    app.makeButton(root.node, 'AUTO: ' + (this.enabled ? 'BẬT' : 'TẮT'), 0, ph / 2 - 138, innerW, 70, function () {
      self.toggleAuto();
    }, { fontSize: 28, lineHeight: 34, radius: 18, variant: this.enabled ? 'on' : 'default' });

    var halfW = Math.floor((innerW - 16) / 2);
    var halfX = Math.floor(halfW / 2) + 8;
    app.makeButton(root.node, 'CK: ' + this.config.intervalSec + 's', -halfX, ph / 2 - 222, halfW, 62, function () {
      self.cycleInterval();
    }, { fontSize: 23, radius: 16, variant: 'secondary' });
    app.makeButton(root.node, 'KIỂU: ' + (this.config.sequential ? 'LẦN LƯỢT' : 'TẤT CẢ'), halfX, ph / 2 - 222, halfW, 62, function () {
      self.toggleSequential();
    }, { fontSize: 22, radius: 16, variant: 'secondary' });
    app.makeButton(root.node, 'BẬT HẾT', -halfX, ph / 2 - 300, halfW, 60, function () {
      self.toggleTab(true);
    }, { fontSize: 22, radius: 16, variant: 'on' });
    app.makeButton(root.node, 'TẮT HẾT', halfX, ph / 2 - 300, halfW, 60, function () {
      self.toggleTab(false);
    }, { fontSize: 22, radius: 16, variant: 'secondary' });

    var gap = 10;
    var tabW = Math.floor((innerW - gap * (KINDS.length - 1)) / KINDS.length);
    var tabsTotal = tabW * KINDS.length + gap * (KINDS.length - 1);
    var tabStart = -tabsTotal / 2 + tabW / 2;
    for (var t = 0; t < KINDS.length; t++) {
      (function (kind, idx) {
        var activeTab = self.tab === kind;
        var label = (activeTab ? '• ' : '') + KIND_LABEL[kind];
        app.makeButton(root.node, label, tabStart + idx * (tabW + gap), ph / 2 - 374, tabW, 60, function () {
          self.tab = kind;
          self.page = 0;
          self.picker = null;
          self.refreshConfig();
        }, { fontSize: 20, lineHeight: 24, radius: 16, variant: activeTab ? 'tabOn' : 'tab', wrap: true });
      })(KINDS[t], t);
    }

    var buildings = this.getBuildings(this.tab, this.api);
    var pages = Math.max(1, Math.ceil(buildings.length / PAGE_SIZE));
    if (this.page >= pages) this.page = pages - 1;
    if (this.page < 0) this.page = 0;
    var start = this.page * PAGE_SIZE;
    var visible = buildings.slice(start, start + PAGE_SIZE);
    var cardW = innerW;
    var cardH = 140;
    var innerCardW = cardW - 24;
    if (!visible.length) {
      app.makeLabel(root.node, 'Không có công trình', 24, new Color(190, 210, 235, 255), 0, 80, innerW - 40, 60, {
        lineHeight: 30
      });
    }
    for (var i = 0; i < visible.length; i++) {
      (function (b, index) {
        var e = self.getEntry(b, self.tab, true);
        var cardY = ph / 2 - 482 - index * (cardH + 14);
        var card = app.makeButton(root.node, '', 0, cardY, cardW, cardH, function () {}, {
          variant: 'status', press: false, radius: 20, hideLabel: true
        });
        var enabled = !!(e && e.enabled);
        var buildingBtn = app.makeButton(card.node, (enabled ? 'BẬT' : 'TẮT') + ' · ' + self.buildingLabel(b, self.tab, start + index), 0, 34, innerCardW, 62, function () {
          self.toggleEntry(b, self.tab);
        }, { fontSize: 22, lineHeight: 26, radius: 14, variant: enabled ? 'on' : 'default', wrap: true });
        app.makeButton(card.node, self.entryDisplayLabel(b, self.tab, e), 0, -34, innerCardW, 58, function () {
          self.openPicker(b, self.tab);
        }, { fontSize: 21, lineHeight: 23, radius: 14, variant: 'secondary', wrap: true });
      })(visible[i], i);
    }

    var pagerY = -346;
    if (pages > 1) {
      app.makeButton(root.node, '‹', -130, pagerY, 64, 64, function () {
        self.page = Math.max(0, self.page - 1);
        self.refreshConfig();
      }, { fontSize: 34, radius: 16, variant: 'secondary' });
      app.makeButton(root.node, '›', 130, pagerY, 64, 64, function () {
        self.page = Math.min(pages - 1, self.page + 1);
        self.refreshConfig();
      }, { fontSize: 34, radius: 16, variant: 'secondary' });
      app.makeLabel(root.node, (this.page + 1) + '/' + pages, 24, new Color(180, 205, 235, 255), 0, pagerY, 160, 40, {
        lineHeight: 30
      });
    }

    app.makeLabel(root.node, shortName(this.status, 90), 20, new Color(205, 220, 242, 255), 0, -424, pw - 70, 58, {
      wrap: true, lineHeight: 25
    });

    app.makeButton(root.node, 'ĐÓNG', 0, -524, innerW, 68, function () {
      self.closeConfig();
    }, { fontSize: 26, radius: 18, variant: 'secondary' });
  };

  ProductionController.prototype.displayBuildingName = function (b) {
    return safe(function () { return b.buildCfg.name; }, '') || b.buildType || String(b.id);
  };

  ProductionController.prototype.refreshPicker = function () {
    var app = this.app;
    var root = this.configRoot;
    if (!app || !root || !root.node || !root.node.isValid) return;
    var picker = this.picker;
    if (!picker) {
      this.refreshConfig();
      return;
    }
    var b = this.findBuilding(this.api, picker.buildingId);
    if (!b) {
      this.picker = null;
      this.refreshConfig();
      return;
    }
    clearNode(root.node);
    var self = this;
    var Color = this.engine.Color;
    var pw = uiWidth(app);
    var ph = uiHeight(app);
    var innerW = pw - 40;
    this.drawHeader(root.node, 'CHỌN MÓN');
    app.makeLabel(root.node, this.buildingLabel(b, picker.kind, 0), 21, new Color(180, 215, 250, 255), 0, 456, pw - 80, 50, {
      wrap: true, lineHeight: 24
    });
    var allProducts = this.getProducts(picker.kind, b, this.api);
    var products = allProducts;
    var pageSize = PICKER_PAGE_SIZE;
    var hasFilters = picker.kind === KIND_EQUIP;
    if (hasFilters) {
      var eqTypes = this.getEquipTypes(this.api);
      var filterValid = false;
      for (var ft = 0; ft < eqTypes.length; ft++) {
        if (eqTypes[ft].value === this.equipFilter) filterValid = true;
      }
      if (!filterValid) this.equipFilter = eqTypes[0] ? eqTypes[0].value : '';
      if (this.equipFilter) {
        products = allProducts.filter(function (p) { return p.category === self.equipFilter; });
      }
      pageSize = PICKER_EQUIP_PAGE_SIZE;
      for (var ti = 0; ti < eqTypes.length && ti < 3; ti++) {
        (function (type, index) {
          var active = type.value === self.equipFilter;
          app.makeButton(root.node, (active ? '• ' : '') + type.label, -210 + index * 210, 398, 200, 52, function () {
            self.equipFilter = type.value;
            picker.page = 0;
            self.refreshPicker();
          }, { fontSize: 19, lineHeight: 23, radius: 16, variant: active ? 'tabOn' : 'tab', wrap: true });
        })(eqTypes[ti], ti);
      }
    }
    var pages = Math.max(1, Math.ceil(products.length / pageSize));
    if (picker.page >= pages) picker.page = pages - 1;
    if (picker.page < 0) picker.page = 0;
    var start = picker.page * pageSize;
    var visible = products.slice(start, start + pageSize);
    var entry = this.getEntry(b, picker.kind, true);
    var priority = {};
    var factoryBuildings = picker.kind === KIND_FACTORY ? this.getBuildings(KIND_FACTORY, this.api) : null;
    if (picker.kind === KIND_FACTORY) {
      var ordered = this.orderedEntryProducts(picker.kind, b, entry, this.api);
      for (var oi = 0; oi < ordered.length; oi++) priority[String(ordered[oi].id)] = oi + 1;
    }
    var rowH = 92;
    var rowGap = 14;
    var rowTop = hasFilters ? 320 : 362;
    for (var i = 0; i < visible.length; i++) {
      (function (product, index) {
        var usable = self.canUseProduct(self.api, b, picker.kind, product);
        var selected = picker.kind === KIND_FACTORY ?
          !!priority[String(product.id)] :
          (entry && String(entry.productId) === String(product.id));
        var mark = selected ? '✓ ' : '☐ ';
        var text;
        if (picker.kind === KIND_FACTORY) {
          var stock = self.productStockInfo(self.api, b, product, factoryBuildings);
          var meta = 'Kho: ' + self.stockText(stock);
          if (!usable) meta += ' · KHÓA';
          text = mark + (priority[String(product.id)] ? '[' + priority[String(product.id)] + '] ' : '') +
            product.name + '\n' + meta;
        } else {
          var full = self.productLabel(picker.kind, product);
          var parts = full.split(' · ');
          var line1 = parts.shift();
          var meta2 = parts.join(' · ');
          if (!usable) meta2 = (meta2 ? meta2 + ' · ' : '') + 'KHÓA';
          text = mark + line1 + (meta2 ? '\n' + meta2 : '');
        }
        app.makeButton(root.node, text, 0, rowTop - index * (rowH + rowGap), innerW, rowH, function () {
          if (!usable) {
            self.setStatus('Chưa mở khóa món này');
            self.refreshPicker();
            return;
          }
          if (picker.kind === KIND_FACTORY) {
            var ids = self.entryProductIds(entry);
            var at = ids.indexOf(String(product.id));
            if (at >= 0) ids.splice(at, 1);
            else ids.push(String(product.id));
            ids = self.sortProductIds(picker.kind, b, ids, self.api);
            self.setEntryProductIds(entry, ids);
            entry.enabled = ids.length > 0;
            self.saveConfig();
            self.status = ids.length ? 'Đã chọn ' + ids.length + ' món' : 'Chưa chọn món';
            self.refreshPicker();
            return;
          }
          entry.productId = String(product.id);
          entry.enabled = true;
          self.saveConfig();
          self.picker = null;
          self.setStatus('Đã chọn ' + product.name);
          self.refreshConfig();
        }, { fontSize: 21, lineHeight: 24, radius: 16, variant: selected ? 'tabOn' : 'default', wrap: true });
      })(visible[i], i);
    }
    if (!visible.length) {
      app.makeLabel(root.node, 'Không có món', 24, new Color(190, 210, 235, 255), 0, 160, innerW - 40, 60, {
        lineHeight: 30
      });
    }
    var listBottom = rowTop - Math.max(1, visible.length) * (rowH + rowGap) + rowGap;
    var pagerY = listBottom - 48;
    if (pages > 1) {
      app.makeButton(root.node, '‹', -130, pagerY, 64, 64, function () {
        picker.page = Math.max(0, picker.page - 1);
        self.refreshPicker();
      }, { fontSize: 34, radius: 16, variant: 'secondary' });
      app.makeButton(root.node, '›', 130, pagerY, 64, 64, function () {
        picker.page = Math.min(pages - 1, picker.page + 1);
        self.refreshPicker();
      }, { fontSize: 34, radius: 16, variant: 'secondary' });
      app.makeLabel(root.node, (picker.page + 1) + '/' + pages, 24, new Color(180, 205, 235, 255), 0, pagerY, 160, 40, {
        lineHeight: 30
      });
    }
    app.makeLabel(root.node, shortName(this.status, 90), 20, new Color(205, 220, 242, 255), 0, -418, pw - 70, 58, {
      wrap: true, lineHeight: 25
    });
    app.makeButton(root.node, picker.kind === KIND_FACTORY ? 'XONG' : 'QUAY LẠI', 0, -494, innerW, 68, function () {
      self.picker = null;
      self.refreshConfig();
    }, { fontSize: 26, radius: 18, variant: 'secondary' });
  };

  ProductionController.prototype.openPicker = function (b, kind) {
    this.picker = { buildingId: String(b.id), kind: kind, page: 0 };
    if (kind === KIND_EQUIP) {
      var entry = this.getEntry(b, kind, false);
      var product = this.getProduct(kind, b, entry ? entry.productId : '', this.api);
      var types = this.getEquipTypes(this.api);
      this.equipFilter = product && product.category ? product.category : (types[0] ? types[0].value : '');
    }
    this.status = 'Chọn món';
    this.refreshPicker();
  };

  ProductionController.prototype.toggleEntry = function (b, kind) {
    var e = this.getEntry(b, kind, true);
    if (!e) return;
    if (!e.enabled) {
      if (kind === KIND_FACTORY) {
        if (!this.entryProductIds(e).length) {
          var fp = this.firstUsableProduct(this.api, b, kind);
          if (!fp) {
            this.setStatus('Không có món khả dụng');
            this.refreshConfig();
            return;
          }
          this.setEntryProductIds(e, [fp.id]);
        }
      } else if (!e.productId) {
        var p = this.firstUsableProduct(this.api, b, kind);
        if (!p) {
          this.setStatus('Không có món khả dụng');
          this.refreshConfig();
          return;
        }
        e.productId = String(p.id);
      }
    }
    e.enabled = !e.enabled;
    this.saveConfig();
    this.setStatus((e.enabled ? 'Bật ' : 'Tắt ') + this.displayBuildingName(b));
    this.refreshConfig();
  };

  ProductionController.prototype.toggleTab = function (enable) {
    var buildings = this.getBuildings(this.tab, this.api);
    var changed = 0;
    for (var i = 0; i < buildings.length; i++) {
      var b = buildings[i];
      var e = this.getEntry(b, this.tab, true);
      if (!e) continue;
      if (enable) {
        if (this.tab === KIND_FACTORY) {
          if (!this.entryProductIds(e).length) {
            var fp = this.firstUsableProduct(this.api, b, this.tab);
            if (!fp) continue;
            this.setEntryProductIds(e, [fp.id]);
          }
        } else {
          var p = this.getProduct(this.tab, b, e.productId, this.api);
          if (!p || !this.canUseProduct(this.api, b, this.tab, p)) p = this.firstUsableProduct(this.api, b, this.tab);
          if (!p) continue;
          e.productId = String(p.id);
        }
        e.enabled = true;
      } else {
        e.enabled = false;
      }
      changed++;
    }
    this.saveConfig();
    this.setStatus((enable ? 'Bật ' : 'Tắt ') + changed + ' ' + KIND_LABEL[this.tab].toLowerCase());
    this.refreshConfig();
  };

  ProductionController.prototype.cycleInterval = function () {
    var presets = [1, 2, 3, 5, 10];
    var idx = presets.indexOf(num(this.config.intervalSec, 1));
    if (idx < 0) idx = 0;
    this.config.intervalSec = presets[(idx + 1) % presets.length];
    this.saveConfig();
    this.setStatus('Chu kỳ ' + this.config.intervalSec + 's');
    this.refreshConfig();
  };

  ProductionController.prototype.toggleSequential = function () {
    this.config.sequential = !this.config.sequential;
    this.seqIndex = 0;
    this.saveConfig();
    if (this.enabled) {
      if (this.config.sequential) this.startSeqLoop();
      else this.stopSeqLoop();
    }
    this.setStatus('Kiểu ' + (this.config.sequential ? 'lần lượt' : 'tất cả'));
    this.refreshConfig();
  };

  ProductionController.prototype.countReadyEntries = function () {
    if (!this.api || !this.configLoaded) return 0;
    var self = this;
    var count = 0;
    this.getAllBuildings(this.api).forEach(function (b) {
      var kind = self.buildingKind(b, self.api);
      if (!kind) return;
      var e = self.getEntry(b, kind, false);
      if (!e || !e.enabled) return;
      if (kind === KIND_FACTORY) {
        var products = self.orderedEntryProducts(kind, b, e, self.api);
        for (var pi = 0; pi < products.length; pi++) {
          if (self.canUseProduct(self.api, b, kind, products[pi])) {
            count++;
            return;
          }
        }
        return;
      }
      if (!e.productId) return;
      var p = self.getProduct(kind, b, e.productId, self.api);
      if (p && self.canUseProduct(self.api, b, kind, p)) count++;
    });
    return count;
  };

  ProductionController.prototype.toggleAuto = function () {
    if (!this.enabled) {
      if (!this.api) {
        this.setStatus('Đang tải API...');
        this.refreshConfig();
        return;
      }
      this.ensureConfig(this.api);
      var ready = this.countReadyEntries();
      if (!ready) {
        this.setStatus('Chưa bật công trình/món nào');
        this.refreshConfig();
        return;
      }
      this.enabled = true;
      this.startEquipLoop();
      if (this.config.sequential) this.startSeqLoop();
      this.setStatus('AUTO BẬT (' + ready + ')');
      this.tick();
    } else {
      this.enabled = false;
      this.stopEquipLoop();
      this.stopSeqLoop();
      this.setStatus('AUTO TẮT');
    }
    this.refreshConfig();
    this.refreshMenuButton();
  };

  ProductionController.prototype.startSeqLoop = function () {
    if (this.seqTimer) return;
    var self = this;
    this.seqTimer = setInterval(function () {
      try {
        self.attachMenuButton();
        self.seqTick();
      } catch (e) {
        log('seq error ' + e);
      }
    }, SEQ_TICK_MS);
  };

  ProductionController.prototype.stopSeqLoop = function () {
    if (this.seqTimer) {
      clearInterval(this.seqTimer);
      this.seqTimer = null;
    }
  };

  ProductionController.prototype.startEquipLoop = function () {
    if (this.equipTimer) return;
    var self = this;
    this.equipTimer = setInterval(function () {
      try {
        self.fastEquipTick();
      } catch (e) {
        log('equip tick error ' + e);
      }
    }, EQUIP_TICK_MS);
  };

  ProductionController.prototype.stopEquipLoop = function () {
    if (this.equipTimer) {
      clearInterval(this.equipTimer);
      this.equipTimer = null;
    }
    this.equipBusy = false;
    this.equipPending.clear();
    this.equipPickAt = {};
    this.equipStartAt = {};
  };

  ProductionController.prototype.collectReadyEquip = function (api, now) {
    var self = this;
    var serverNow = safe(function () { return api.bs.timer.getServerTime(); }, 0);
    this.eachActive(api, function (kind, b, e) {
      if (kind !== KIND_EQUIP) return;
      if (self.officialActive(api, b, kind)) return;
      var id = String(b.id);
      if (!b.equipMaking) {
        self.equipPending.delete(id);
        return;
      }
      var finish = num(b.equipMaking.finishTime, 0);
      if (serverNow + EQUIP_PICK_MARGIN_SEC < finish) return;
      var pending = self.equipPending.get(id);
      if (pending && num(pending.finishTime, 0) === finish && now - num(pending.at, 0) < EQUIP_PICK_RETRY_MS) return;
      self.equipPending.set(id, { finishTime: finish, at: now });
      var pick = api.newMsg('PickMadeEquipRequest', { buildingId: b.id });
      self.equipPickAt[id] = now;
      if (!self.send(api, pick, 'collect equip ' + b.id, function (resp) {
        if (!resp || !resp.equipId) return;
        self.equipPending.delete(id);
        delete self.equipStartAt[id];
        b.equipMaking = null;
        log('equip picked ' + b.id + ' equipId=' + resp.equipId);
        if (self.enabled) {
          setTimeout(function () {
            try {
              self.fastEquipTick();
            } catch (e) {
              log('equip tick error: ' + e);
            }
          }, 0);
        }
      })) {
        self.equipPending.delete(id);
        return;
      }
      log('equip ready pick ' + b.id + ' finish=' + finish + ' server=' + serverNow);
    });
  };

  ProductionController.prototype.startReadyEquip = function (api, now) {
    var list = this.getBuildings(KIND_EQUIP, api);
    for (var i = 0; i < list.length; i++) {
      var b = list[i];
      if (b.equipMaking) continue;
      var e = this.getEntry(b, KIND_EQUIP, false);
      if (!e || !e.enabled) continue;
      if (this.startOne(api, b, e, now, [])) return true;
    }
    return false;
  };

  ProductionController.prototype.fastEquipTick = function () {
    if (!this.enabled || this.equipBusy || !this.api || !this.app || this.app.appActive === false) return;
    this.equipBusy = true;
    try {
      var now = Date.now();
      this.collectReadyEquip(this.api, now);
      if (!this.config.sequential) this.startReadyEquip(this.api, now);
    } finally {
      this.equipBusy = false;
    }
  };

  ProductionController.prototype.maxProductStock = function (api) {
    try {
      var v = (api.playerUtil.paramOf('产品存量初始上限') || 0) + (api.vipUtil.effect('加工品存量上限') || 0);
      return v > 0 ? v : 999999;
    } catch (e) {
      return 999999;
    }
  };

  ProductionController.prototype.maxFarmStock = function (api) {
    return 5 * this.maxProductStock(api);
  };

  ProductionController.prototype.officialActive = function (api, b, kind) {
    try {
      if (kind === KIND_FACTORY) {
        var water = api.bs.model.water;
        var now = api.bs.timer.getServerTime();
        var entitled = !!(water.autoProduceForever || (water.autoProduceEndTime || 0) > now);
        return !!(entitled && b.factory && b.factory.autoProductId);
      }
      if (kind === KIND_FARM) return !!api.bs.model.water.autoFarming;
      if (kind === KIND_EQUIP || kind === KIND_PET) return !!b.auto;
    } catch (e) {
    }
    return false;
  };

  ProductionController.prototype.pendingQueueCount = function (buildingId) {
    var arr = this.pendingByBuilding.get(String(buildingId));
    return arr ? arr.length : 0;
  };

  ProductionController.prototype.pendingProductCount = function (itemId) {
    var n = 0;
    this.pendingByBuilding.forEach(function (arr) {
      for (var i = 0; i < arr.length; i++) {
        if (String(arr[i].productId) === String(itemId)) n++;
      }
    });
    return n;
  };

  ProductionController.prototype.pendingCostReserved = function (itemId) {
    var n = 0;
    this.pendingByBuilding.forEach(function (arr) {
      for (var i = 0; i < arr.length; i++) {
        var cost = arr[i].cost || [];
        for (var j = 0; j < cost.length; j++) {
          if (String(cost[j][0]) === String(itemId)) n += num(cost[j][1], 0);
        }
      }
    });
    return n;
  };

  ProductionController.prototype.isAssetsEnoughWithPending = function (api, costItem) {
    if (!costItem || !costItem.length) return true;
    try {
      if (!api.gameUtils.isAssetsEnough(costItem)) return false;
    } catch (e) {
      return false;
    }
    for (var i = 0; i < costItem.length; i++) {
      var itemId = costItem[i][0];
      var need = num(costItem[i][1], 0);
      if (!need) continue;
      var have = num(api.gameUtils.getAssetNum(itemId), 0);
      if (have - this.pendingCostReserved(itemId) < need) return false;
    }
    return true;
  };

  ProductionController.prototype.addPending = function (buildingId, productId, cost, queueLenAtSend, now) {
    var id = String(buildingId);
    var arr = this.pendingByBuilding.get(id);
    if (!arr) {
      arr = [];
      this.pendingByBuilding.set(id, arr);
    }
    arr.push({
      productId: String(productId),
      queueLenAtSend: num(queueLenAtSend, 0),
      at: now,
      cost: cost || []
    });
  };

  ProductionController.prototype.removeLastPending = function (buildingId) {
    var id = String(buildingId);
    var arr = this.pendingByBuilding.get(id);
    if (!arr || !arr.length) return;
    arr.pop();
    if (!arr.length) this.pendingByBuilding.delete(id);
  };

  ProductionController.prototype.prunePending = function (api, now) {
    var self = this;
    this.pendingByBuilding.forEach(function (arr, id) {
      var b = self.findBuilding(api, id);
      var qLen = b && b.factory && b.factory.factoryQ ? b.factory.factoryQ.length : 0;
      while (arr.length && (now - arr[0].at > PENDING_MS || qLen > arr[0].queueLenAtSend)) {
        arr.shift();
      }
      if (!arr.length) self.pendingByBuilding.delete(id);
    });
  };

  ProductionController.prototype.countFinishedProduct = function (buildings, itemId) {
    var n = 0;
    for (var i = 0; i < buildings.length; i++) {
      var fp = buildings[i].factory && buildings[i].factory.finishedProducts ? buildings[i].factory.finishedProducts : [];
      for (var j = 0; j < fp.length; j++) {
        if (String(fp[j].id) === String(itemId)) n += num(fp[j].num, 0);
      }
    }
    return n;
  };

  ProductionController.prototype.countQueuedProduct = function (buildings, itemId) {
    var n = this.pendingProductCount(itemId);
    for (var i = 0; i < buildings.length; i++) {
      var q = buildings[i].factory && buildings[i].factory.factoryQ ? buildings[i].factory.factoryQ : [];
      for (var j = 0; j < q.length; j++) {
        if (String(q[j].productId) === String(itemId)) n++;
      }
    }
    return n;
  };

  ProductionController.prototype.productStockInfo = function (api, b, product, factoryBuildings) {
    var buildings = Array.isArray(factoryBuildings) ? factoryBuildings : this.getBuildings(KIND_FACTORY, api);
    var ready = product ? num(api.gameUtils.getAssetNum(product.id), 0) + this.countFinishedProduct(buildings, product.id) : 0;
    var queued = product ? this.countQueuedProduct(buildings, product.id) : 0;
    var max = this.maxProductStock(api);
    return {
      ready: ready,
      queued: queued,
      total: ready + queued,
      max: max,
      full: ready + queued >= max
    };
  };

  ProductionController.prototype.stockText = function (info) {
    if (!info) return '';
    var text = String(info.ready);
    if (info.max > 0 && info.max < 100000) text += '/' + info.max;
    if (info.queued > 0) text += ' (+' + info.queued + ')';
    return text;
  };

  ProductionController.prototype.send = function (api, msg, label, done) {
    try {
      api.network.instance.sendMessage(msg, function (resp) {
        log('response ' + label);
        if (!done) return;
        try {
          done(resp);
        } catch (e) {
          log('response error ' + label + ': ' + e);
        }
      });
      return true;
    } catch (e) {
      log('send error ' + label + ': ' + e);
      return false;
    }
  };

  ProductionController.prototype.startOne = function (api, b, entry, now, factoryBuildings) {
    var self = this;
    if (!b || !entry || !entry.enabled) return false;
    var kind = entry.kind;
    if (!this.matchesKind(b, kind, api)) return false;
    if (this.officialActive(api, b, kind)) return false;
    var product = null;
    if (kind !== KIND_FACTORY) {
      product = this.getProduct(kind, b, entry.productId, api);
      if (!product || !this.canUseProduct(api, b, kind, product)) return false;
    }
    var last = num(this.startCooldown[String(b.id)], 0);
    if (now - last < this.intervalMs()) return false;

    if (kind === KIND_FACTORY) {
      if (!b.factory) return false;
      var list = Array.isArray(factoryBuildings) ? factoryBuildings : this.getBuildings(KIND_FACTORY, api);
      var queueMax = num(safe(function () { return api.factoryUtil.param('制造位上限'); }, 6), 6) || 6;
      var qLen = b.factory.factoryQ ? b.factory.factoryQ.length : 0;
      if (qLen + this.pendingQueueCount(b.id) >= queueMax) {
        this.lastFactoryReason = 'queue';
        return false;
      }
      var candidates = this.orderedEntryProducts(kind, b, entry, api);
      if (!candidates.length) {
        this.lastFactoryReason = 'empty';
        return false;
      }
      var sawFull = false;
      var sawCost = false;
      var sawLocked = false;
      for (var ci = 0; ci < candidates.length; ci++) {
        var candidate = candidates[ci];
        if (!this.canUseProduct(api, b, kind, candidate)) {
          sawLocked = true;
          continue;
        }
        if (this.productStockInfo(api, b, candidate, list).full) {
          sawFull = true;
          continue;
        }
        if (!this.isAssetsEnoughWithPending(api, candidate.cost)) {
          sawCost = true;
          continue;
        }
        var factoryMsg = api.newMsg('StartFactoryProduceRequest', {
          buildingId: b.id,
          productId: candidate.id
        });
        this.addPending(b.id, candidate.id, candidate.cost, qLen, now);
        if (!this.send(api, factoryMsg, 'factory ' + b.id)) {
          this.removeLastPending(b.id);
          this.lastFactoryReason = 'send';
          return false;
        }
        this.startCooldown[String(b.id)] = now;
        this.lastFactoryReason = '';
        log('start factory ' + b.id + ' -> ' + candidate.id + ' [' + (ci + 1) + '/' + candidates.length + ']');
        return true;
      }
      this.lastFactoryReason = sawCost ? 'cost' : (sawFull ? 'full' : (sawLocked ? 'locked' : 'cost'));
      return false;
    }

    if (kind === KIND_FARM) {
      if (!b.farm) return false;
      if (this.pendingQueueCount(b.id) > 0) return false;
      var planted = b.isPlanted ? b.isPlanted() : !!b.farm.productId;
      if (planted) return false;
      var cropStock = num(api.gameUtils.getAssetNum(product.id), 0) + this.pendingProductCount(product.id);
      if (cropStock >= this.maxFarmStock(api)) return false;
      if (!this.isAssetsEnoughWithPending(api, product.cost)) return false;
      var farmMsg = api.newMsg('FarmPlantRequest', {
        args: [{ buildingId: b.id, productId: product.id }]
      });
      this.addPending(b.id, product.id, product.cost, 0, now);
      if (!this.send(api, farmMsg, 'farm ' + b.id)) {
        this.removeLastPending(b.id);
        return false;
      }
      this.startCooldown[String(b.id)] = now;
      log('plant farm ' + b.id + ' -> ' + product.id);
      return true;
    }

    if (kind === KIND_EQUIP) {
      if (b.equipMaking) return false;
      var equipId = String(b.id);
      var guardAt = num(this.equipStartAt[equipId], 0);
      if (guardAt > 0 && now - guardAt < EQUIP_START_GUARD_MS) return false;
      if (this.pendingQueueCount(b.id) > 0) return false;
      if (!this.isAssetsEnoughWithPending(api, product.cost)) return false;
      var equipMsg = api.newMsg('MakeEquipRequest', {
        buildingId: b.id,
        makeId: num(product.id, 0),
        universal: false
      });
      this.addPending(b.id, product.id, product.cost, 0, now);
      this.equipStartAt[equipId] = now;
      if (!this.send(api, equipMsg, 'equip ' + b.id, function () {
        self.removeLastPending(equipId);
      })) {
        this.removeLastPending(b.id);
        return false;
      }
      this.startCooldown[String(b.id)] = now;
      var gap = this.equipPickAt[String(b.id)] ? now - this.equipPickAt[String(b.id)] : null;
      delete this.equipPickAt[String(b.id)];
      log('make equip ' + b.id + ' -> ' + product.id + (gap == null ? '' : ' gap=' + gap + 'ms'));
      return true;
    }

    if (kind === KIND_PET) {
      if (!b.petBreed) return false;
      if (b.petBreed.maturePets && b.petBreed.maturePets.length) return false;
      var cap = this.petQueueCap(api, b);
      var breedQ = b.petBreed.breedQ || [];
      if (breedQ.length + this.pendingQueueCount(b.id) >= cap) return false;
      if (!this.isAssetsEnoughWithPending(api, product.cost)) return false;
      var petMsg = api.newMsg('PetBreedRequest', {
        petId: product.id,
        universal: false
      });
      this.addPending(b.id, product.id, product.cost, breedQ.length, now);
      if (!this.send(api, petMsg, 'pet ' + b.id)) {
        this.removeLastPending(b.id);
        return false;
      }
      this.startCooldown[String(b.id)] = now;
      log('breed pet ' + b.id + ' -> ' + product.id);
      return true;
    }

    return false;
  };

  ProductionController.prototype.petQueueCap = function (api, b) {
    var cap = 0;
    try {
      var cfg = api.buildUtil.buildUpgradeCfg(b.buildType, b.level);
      cap = num(api.buildUtil.buildEffect(cfg, '培育队列'), 0);
    } catch (e) {
      cap = 0;
    }
    if (cap > 0) return cap;
    var max = num(safe(function () { return api.buildUtil.maxBuildLevel(b.buildType); }, 0), 0);
    return Math.max(1, Math.min(num(b.level, 1) + 1, max || num(b.level, 1) + 1));
  };

  ProductionController.prototype.eachActive = function (api, fn) {
    var self = this;
    this.getAllBuildings(api).forEach(function (b) {
      var kind = self.buildingKind(b, self.api);
      if (!kind) return;
      var e = self.getEntry(b, kind, false);
      if (!e || !e.enabled) return;
      if (!self.matchesKind(b, kind, api)) return;
      fn.call(self, kind, b, e);
    });
  };

  ProductionController.prototype.collectSelected = function (api, now) {
    if (now - this.lastCollectAt < COLLECT_MS) return;
    this.lastCollectAt = now;
    var self = this;
    var water = api.bs.model.water;
    if (!water) return;
    var harvest = [];
    var petMature = false;
    var serverNow = safe(function () { return api.bs.timer.getServerTime(); }, 0);
    this.eachActive(api, function (kind, b, e) {
      if (self.officialActive(api, b, kind)) return;
      if (kind === KIND_FACTORY) {
        var fp = b.factory && b.factory.finishedProducts ? b.factory.finishedProducts : [];
        if (fp.length > 0) {
          var msg = api.newMsg('GainFactoryProduceRequest', { buildingId: b.id });
          self.send(api, msg, 'collect factory ' + b.id);
        }
      } else if (kind === KIND_FARM) {
        var ripe = b.isRiped ? b.isRiped() : !!(b.farm && b.farm.productId && b.farm.ripeTime < serverNow);
        if (ripe) harvest.push(b.id);
      } else if (kind === KIND_PET) {
        if (b.petBreed && b.petBreed.maturePets && b.petBreed.maturePets.length) petMature = true;
      }
    });
    if (harvest.length) {
      for (var i = 0; i < harvest.length; i += 20) {
        var part = harvest.slice(i, i + 20);
        var hMsg = api.newMsg('FarmHarvestRequest', { buildingId: part });
        this.send(api, hMsg, 'collect farm ' + part.length);
      }
    }
    if (petMature && now - this.petCollectAt >= 5000) {
      this.petCollectAt = now;
      var pMsg = api.newMsg('GetMaturePetRequest');
      this.send(api, pMsg, 'collect pet');
    }
  };

  ProductionController.prototype.tick = function () {
    if (this.ticking) return;
    if (!this.enabled || !this.app || this.app.appActive === false) {
      this.refreshMenuButton();
      return;
    }
    var self = this;
    this.ticking = true;
    this.ensureApi().then(function (api) {
      self.api = api;
      if (!self.enabled) return;
      if (!self.ensureConfig(api)) {
        self.setStatus('Chưa đọc được cấu hình');
        return;
      }
      var now = Date.now();
      self.prunePending(api, now);
      self.collectReadyEquip(api, now);
      self.collectSelected(api, now);
      if (self.config.sequential) return;
      var list = self.getBuildings(KIND_FACTORY, api);
      var entries = [];
      self.eachActive(api, function (kind, b, e) {
        entries.push({ b: b, e: e });
      });
      self.lastFactoryReason = '';
      var started = 0;
      for (var i = 0; i < entries.length; i++) {
        if (self.startOne(api, entries[i].b, entries[i].e, now, list)) started++;
      }
      if (started > 0) {
        self.setStatus('Đã gửi ' + started + ' sản xuất');
      } else {
        self.setStatus(self.waitStatus());
      }
    }).catch(function (e) {
      self.setStatus('Lỗi API: ' + e);
    }).then(function () {
      self.ticking = false;
    });
  };

  ProductionController.prototype.seqTick = function () {
    if (!this.enabled || !this.config.sequential || this.seqBusy || !this.app || this.app.appActive === false) return;
    var self = this;
    if (this.seqBusy) return;
    this.seqBusy = true;
    this.ensureApi().then(function (api) {
      self.api = api;
      if (!self.enabled || !self.config.sequential) return;
      if (!self.ensureConfig(api)) return;
      var now = Date.now();
      self.prunePending(api, now);
      var active = [];
      self.eachActive(api, function (kind, b, e) {
        active.push({ b: b, e: e });
      });
      if (!active.length) {
        self.setStatus('Chưa bật công trình nào');
        return;
      }
      var factoryList = self.getBuildings(KIND_FACTORY, api);
      var start = self.seqIndex % active.length;
      self.lastFactoryReason = '';
      for (var k = 0; k < active.length; k++) {
        var idx = (start + k) % active.length;
        if (self.startOne(api, active[idx].b, active[idx].e, now, factoryList)) {
          self.seqIndex = (idx + 1) % active.length;
          self.setStatus('Lần lượt: ' + self.displayBuildingName(active[idx].b));
          return;
        }
      }
      self.setStatus('Lần lượt: ' + self.waitStatus());
    }).catch(function (e) {
      self.setStatus('Lỗi API: ' + e);
    }).then(function () {
      self.seqBusy = false;
    });
  };

  function hookMenu(app, controller) {
    if (!app || app.__qolProductionMenuHooked) {
      controller.attachMenuButton();
      return;
    }
    app.__qolProductionMenuHooked = true;
    var original = app.buildUI;
    if (typeof original === 'function') {
      app.buildUI = function (node) {
        var result = original.call(this, node);
        try {
          controller.closeConfig();
          controller.attachMenuButton();
        } catch (e) {
          log('menu attach error ' + e);
        }
        return result;
      };
    }
    var originalVisible = app.setMenuVisible;
    if (typeof originalVisible === 'function' && !app.__qolProductionVisibleHooked) {
      app.__qolProductionVisibleHooked = true;
      app.setMenuVisible = function (visible) {
        if (!visible) controller.closeConfig();
        return originalVisible.call(this, visible);
      };
    }
    controller.attachMenuButton();
  }

  function install(app, engine) {
    try {
      if (!app || app.__qolProductionInstalled) return app && app.__qolProduction;
      app.__qolProductionInstalled = true;
      var controller = new ProductionController(app, engine);
      app.__qolProduction = controller;
      controller.start();
      hookMenu(app, controller);
      log('installed');
      return controller;
    } catch (e) {
      log('install error ' + e);
      return null;
    }
  }

  _export('install', install);
  _export('__test', {
    ProductionController: ProductionController,
    normalizeConfig: normalizeConfig,
    formatDuration: formatDuration,
    qualityLabel: qualityLabel,
    qualityFromCost: qualityFromCost,
    equipTypeLabel: equipTypeLabel,
    KIND_FACTORY: KIND_FACTORY,
    KIND_EQUIP: KIND_EQUIP,
    KIND_FARM: KIND_FARM,
    KIND_PET: KIND_PET,
    CONFIG_KEY: CONFIG_KEY
  });

  return {
    setters: [],
    execute: function () {
    }
  };
});
