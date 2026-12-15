System.register([], function (_export, _context) {
  "use strict";

  var TICK_MS = 1000;
  var SEQ_TICK_MS = 200;
  var COLLECT_MS = 8000;
  var CONFIG_REFRESH_MS = 2000;
  var API_RETRY_MS = 5000;
  var PENDING_MS = 10000;
  var CONFIG_KEY = 'QOL_AUTO_PRODUCTION_V2';
  var CONFIG_VERSION = 2;
  var PAGE_SIZE = 6;
  var PICKER_PAGE_SIZE = 8;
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

  function qualityLabel(value) {
    var text = value ? String(value).toUpperCase() : '';
    if (text === 'BLUE' || text === '蓝') return 'Xanh';
    if (text === 'PURPLE' || text === '紫') return 'Tím';
    if (text === 'ORANGE' || text === '橙') return 'Cam';
    if (text === 'RED' || text === '红') return 'Đỏ';
    return '';
  }

  function qualityFromCost(costItem) {
    var first = costItem && costItem[0] && costItem[0][0];
    if (!first) return '';
    var text = String(first);
    if (text.indexOf('蓝') === 0) return 'Xanh';
    if (text.indexOf('紫') === 0) return 'Tím';
    if (text.indexOf('橙') === 0) return 'Cam';
    if (text.indexOf('红') === 0) return 'Đỏ';
    return '';
  }

  function equipTypeLabel(value) {
    if (value === '武器') return 'Vũ khí';
    if (value === '防具') return 'Giáp';
    if (value === '饰品') return 'Trang sức';
    return value ? String(value) : '';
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
      out.entries[String(id)] = {
        kind: e.kind,
        buildType: e.buildType == null ? '' : String(e.buildType),
        enabled: !!e.enabled,
        productId: e.productId == null ? '' : String(e.productId)
      };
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
    this.configTimer = null;
    this.menuButton = null;
    this.lastMenuLabel = '';
    this.configRoot = null;
    this.tab = KIND_FACTORY;
    this.page = 0;
    this.picker = null;
    this.status = 'Sẵn sàng';
    this.lastStatus = '';
    this.startCooldown = {};
    this.pendingByBuilding = new Map();
    this.productCache = {};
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
    var btn = app.makeButton(panel, this.menuLabel(), 0, 160, 330, 54, function () {
      self.openConfig();
    });
    if (btn && btn.label) {
      btn.label.fontSize = 22;
      btn.label.lineHeight = 26;
    }
    this.menuButton = btn;
    this.lastMenuLabel = '';
    this.refreshMenuButton();
  };

  ProductionController.prototype.refreshMenuButton = function () {
    var btn = this.menuButton;
    if (!btn || !btn.node || !btn.node.isValid || !btn.label) return;
    var label = this.menuLabel();
    if (label === this.lastMenuLabel) return;
    this.lastMenuLabel = label;
    btn.label.string = label;
  };

  ProductionController.prototype.openConfig = function () {
    var app = this.app;
    if (!app || !app.makeButton || !app.menuRoot || !app.menuRoot.isValid) return;
    if (this.configRoot && this.configRoot.node && this.configRoot.node.isValid) {
      this.refreshConfig();
      return;
    }
    var self = this;
    var root = app.makeButton(app.menuRoot, ' ', 0, 0, 360, 620, function () {});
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
    app.makeLabel(root, title, 22, new Color(120, 220, 255, 255), 0, 286, 280, 34);
    var close = app.makeButton(root, 'X', 160, 286, 40, 40, function () {
      self.closeConfig();
    });
    if (close && close.label) close.label.fontSize = 18;
  };

  ProductionController.prototype.drawLoading = function () {
    var root = this.configRoot;
    if (!root || !root.node || !root.node.isValid) return;
    clearNode(root.node);
    this.drawHeader(root.node, 'SẢN XUẤT TỰ ĐỘNG');
    this.app.makeLabel(root.node, shortName(this.status, 48), 14, new this.engine.Color(190, 210, 235, 255), 0, -20, 330, 28);
  };

  ProductionController.prototype.buildingKind = function (b, api) {
    if (!b) return null;
    var w = api.wellKnownBuilding;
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
      this.config.entries[id] = e;
    }
    if (e) {
      e.kind = kind;
      e.buildType = b.buildType ? String(b.buildType) : '';
    }
    return e || null;
  };

  ProductionController.prototype.productCacheKey = function (kind, b) {
    if (kind === KIND_FACTORY) return kind + ':' + (b.buildType || '');
    return kind;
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
      var makes = safe(function () { return api.configManager.instance.get('BuildingEquipMakeCfg', '*'); }, []) || [];
      for (var k = 0; k < makes.length; k++) {
        var m = makes[k];
        if (!m || m.makeId == null) continue;
        var q = qualityFromCost(m.costItem);
        var type = equipTypeLabel(m.type);
        list.push({
          id: String(m.makeId),
          name: (type || String(m.type || 'Trang bị')) + (q ? ' · ' + q : ''),
          seconds: num(m.seconds, 0),
          unlockLevel: 0,
          season: num(m.season, 1),
          cost: m.costItem || [],
          quality: q
        });
      }
      list.sort(function (a, c) {
        var t = String(a.name).localeCompare(String(c.name));
        if (t) return t;
        return a.seconds - c.seconds;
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
    else name += ' L' + num(b.level, 0);
    return shortName(name, 18);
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
    this.drawHeader(root.node, 'SẢN XUẤT TỰ ĐỘNG');

    var autoBtn = app.makeButton(root.node, 'AUTO: ' + (this.enabled ? 'BẬT' : 'TẮT'), 0, 244, 300, 40, function () {
      self.toggleAuto();
    });
    if (autoBtn && autoBtn.label) autoBtn.label.fontSize = 20;

    var intervalBtn = app.makeButton(root.node, 'CK: ' + this.config.intervalSec + 's', -78, 206, 150, 34, function () {
      self.cycleInterval();
    });
    if (intervalBtn && intervalBtn.label) intervalBtn.label.fontSize = 15;

    var styleBtn = app.makeButton(root.node, 'KIỂU: ' + (this.config.sequential ? 'LẦN LƯỢT' : 'TẤT CẢ'), 78, 206, 150, 34, function () {
      self.toggleSequential();
    });
    if (styleBtn && styleBtn.label) styleBtn.label.fontSize = 14;

    var onAll = app.makeButton(root.node, 'BẬT HẾT', -78, 170, 150, 32, function () {
      self.toggleTab(true);
    });
    if (onAll && onAll.label) onAll.label.fontSize = 14;

    var offAll = app.makeButton(root.node, 'TẮT HẾT', 78, 170, 150, 32, function () {
      self.toggleTab(false);
    });
    if (offAll && offAll.label) offAll.label.fontSize = 14;

    for (var t = 0; t < KINDS.length; t++) {
      (function (kind, idx) {
        var label = (self.tab === kind ? '• ' : '') + KIND_LABEL[kind];
        var tb = app.makeButton(root.node, label, -123 + idx * 82, 132, 78, 30, function () {
          self.tab = kind;
          self.page = 0;
          self.picker = null;
          self.refreshConfig();
        });
        if (tb && tb.label) tb.label.fontSize = 11;
      })(KINDS[t], t);
    }

    var buildings = this.getBuildings(this.tab, this.api);
    var pages = Math.max(1, Math.ceil(buildings.length / PAGE_SIZE));
    if (this.page >= pages) this.page = pages - 1;
    if (this.page < 0) this.page = 0;
    var start = this.page * PAGE_SIZE;
    var visible = buildings.slice(start, start + PAGE_SIZE);
    if (!visible.length) {
      app.makeLabel(root.node, 'Không có công trình', 14, new Color(180, 200, 230, 255), 0, 40, 330, 28);
    }
    for (var i = 0; i < visible.length; i++) {
      (function (b, index) {
        var e = self.getEntry(b, self.tab, true);
        var product = self.getProduct(self.tab, b, e ? e.productId : '', self.api);
        var y = 92 - index * 38;
        var check = app.makeButton(root.node, (e && e.enabled ? '✓ ' : '☐ ') + self.buildingLabel(b, self.tab, start + index), -66, y, 200, 32, function () {
          self.toggleEntry(b, self.tab);
        });
        if (check && check.label) check.label.fontSize = 13;
        var item = app.makeButton(root.node, product ? shortName(self.productLabel(self.tab, product), 18) : 'CHỌN MÓN', 92, y, 120, 32, function () {
          self.openPicker(b, self.tab);
        });
        if (item && item.label) item.label.fontSize = 11;
      })(visible[i], i);
    }

    if (pages > 1) {
      var prev = app.makeButton(root.node, '‹', -100, -134, 50, 28, function () {
        self.page = Math.max(0, self.page - 1);
        self.refreshConfig();
      });
      var next = app.makeButton(root.node, '›', 100, -134, 50, 28, function () {
        self.page = Math.min(pages - 1, self.page + 1);
        self.refreshConfig();
      });
      if (prev && prev.label) prev.label.fontSize = 18;
      if (next && next.label) next.label.fontSize = 18;
      app.makeLabel(root.node, (this.page + 1) + '/' + pages, 12, new Color(150, 185, 225, 255), 0, -134, 120, 24);
    }

    app.makeLabel(root.node, shortName(this.status, 52), 12, new Color(190, 210, 235, 255), 0, -174, 330, 26);

    var close = app.makeButton(root.node, 'ĐÓNG', 0, -274, 300, 46, function () {
      self.closeConfig();
    });
    if (close && close.label) close.label.fontSize = 20;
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
    this.drawHeader(root.node, 'CHỌN MÓN');
    app.makeLabel(root.node, shortName(this.buildingLabel(b, picker.kind, 0), 30), 14, new Color(170, 205, 240, 255), 0, 254, 320, 26);
    var products = this.getProducts(picker.kind, b, this.api);
    var pages = Math.max(1, Math.ceil(products.length / PICKER_PAGE_SIZE));
    if (picker.page >= pages) picker.page = pages - 1;
    if (picker.page < 0) picker.page = 0;
    var start = picker.page * PICKER_PAGE_SIZE;
    var visible = products.slice(start, start + PICKER_PAGE_SIZE);
    var entry = this.getEntry(b, picker.kind, true);
    for (var i = 0; i < visible.length; i++) {
      (function (product, index) {
        var usable = self.canUseProduct(self.api, b, picker.kind, product);
        var selected = entry && String(entry.productId) === String(product.id);
        var text = (selected ? '✓ ' : '') + self.productLabel(picker.kind, product);
        if (!usable) text += ' [khóa]';
        var btn = app.makeButton(root.node, text, 0, 224 - index * 42, 330, 34, function () {
          if (!usable) {
            self.setStatus('Chưa mở khóa món này');
            self.refreshPicker();
            return;
          }
          entry.productId = String(product.id);
          entry.enabled = true;
          self.saveConfig();
          self.picker = null;
          self.setStatus('Đã chọn ' + product.name);
          self.refreshConfig();
        });
        if (btn && btn.label) btn.label.fontSize = 12;
      })(visible[i], i);
    }
    if (!visible.length) {
      app.makeLabel(root.node, 'Không có món', 14, new Color(180, 200, 230, 255), 0, 60, 320, 28);
    }
    if (pages > 1) {
      var prev = app.makeButton(root.node, '‹', -100, -150, 50, 28, function () {
        picker.page = Math.max(0, picker.page - 1);
        self.refreshPicker();
      });
      var next = app.makeButton(root.node, '›', 100, -150, 50, 28, function () {
        picker.page = Math.min(pages - 1, picker.page + 1);
        self.refreshPicker();
      });
      if (prev && prev.label) prev.label.fontSize = 18;
      if (next && next.label) next.label.fontSize = 18;
      app.makeLabel(root.node, (picker.page + 1) + '/' + pages, 12, new Color(150, 185, 225, 255), 0, -150, 120, 24);
    }
    app.makeLabel(root.node, shortName(this.status, 52), 12, new Color(190, 210, 235, 255), 0, -190, 330, 26);
    var back = app.makeButton(root.node, 'QUAY LẠI', 0, -274, 300, 46, function () {
      self.picker = null;
      self.refreshConfig();
    });
    if (back && back.label) back.label.fontSize = 20;
  };

  ProductionController.prototype.openPicker = function (b, kind) {
    this.picker = { buildingId: String(b.id), kind: kind, page: 0 };
    this.status = 'Chọn món';
    this.refreshPicker();
  };

  ProductionController.prototype.toggleEntry = function (b, kind) {
    var e = this.getEntry(b, kind, true);
    if (!e) return;
    if (!e.enabled && !e.productId) {
      var p = this.firstUsableProduct(this.api, b, kind);
      if (!p) {
        this.setStatus('Không có món khả dụng');
        this.refreshConfig();
        return;
      }
      e.productId = String(p.id);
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
        var p = this.getProduct(this.tab, b, e.productId, this.api);
        if (!p || !this.canUseProduct(this.api, b, this.tab, p)) p = this.firstUsableProduct(this.api, b, this.tab);
        if (!p) continue;
        e.productId = String(p.id);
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
      if (!e || !e.enabled || !e.productId) return;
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
      if (this.config.sequential) this.startSeqLoop();
      this.setStatus('AUTO BẬT (' + ready + ')');
      this.tick();
    } else {
      this.enabled = false;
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

  ProductionController.prototype.send = function (api, msg, label) {
    try {
      api.network.instance.sendMessage(msg, function () {
        log('response ' + label);
      });
      return true;
    } catch (e) {
      log('send error ' + label + ': ' + e);
      return false;
    }
  };

  ProductionController.prototype.startOne = function (api, b, entry, now, factoryBuildings) {
    if (!b || !entry || !entry.enabled) return false;
    var kind = entry.kind;
    if (!this.matchesKind(b, kind, api)) return false;
    if (this.officialActive(api, b, kind)) return false;
    var product = this.getProduct(kind, b, entry.productId, api);
    if (!product || !this.canUseProduct(api, b, kind, product)) return false;
    var last = num(this.startCooldown[String(b.id)], 0);
    if (now - last < this.intervalMs()) return false;

    if (kind === KIND_FACTORY) {
      if (!b.factory) return false;
      var queueMax = num(safe(function () { return api.factoryUtil.param('制造位上限'); }, 6), 6) || 6;
      var qLen = b.factory.factoryQ ? b.factory.factoryQ.length : 0;
      if (qLen + this.pendingQueueCount(b.id) >= queueMax) return false;
      var maxStock = this.maxProductStock(api);
      var stock = num(api.gameUtils.getAssetNum(product.id), 0) + this.countFinishedProduct(factoryBuildings, product.id);
      if (stock + this.countQueuedProduct(factoryBuildings, product.id) >= maxStock) return false;
      if (!this.isAssetsEnoughWithPending(api, product.cost)) return false;
      var factoryMsg = api.newMsg('StartFactoryProduceRequest', {
        buildingId: b.id,
        productId: product.id
      });
      this.addPending(b.id, product.id, product.cost, qLen, now);
      if (!this.send(api, factoryMsg, 'factory ' + b.id)) {
        this.removeLastPending(b.id);
        return false;
      }
      this.startCooldown[String(b.id)] = now;
      log('start factory ' + b.id + ' -> ' + product.id);
      return true;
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
      if (this.pendingQueueCount(b.id) > 0) return false;
      if (!this.isAssetsEnoughWithPending(api, product.cost)) return false;
      var equipMsg = api.newMsg('MakeEquipRequest', {
        buildingId: b.id,
        makeId: num(product.id, 0),
        universal: false
      });
      this.addPending(b.id, product.id, product.cost, 0, now);
      if (!this.send(api, equipMsg, 'equip ' + b.id)) {
        this.removeLastPending(b.id);
        return false;
      }
      this.startCooldown[String(b.id)] = now;
      log('make equip ' + b.id + ' -> ' + product.id);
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
      } else if (kind === KIND_EQUIP) {
        if (b.equipMaking && serverNow >= num(b.equipMaking.finishTime, 0)) {
          var pick = api.newMsg('PickMadeEquipRequest', { buildingId: b.id });
          self.send(api, pick, 'collect equip ' + b.id);
        }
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
      self.collectSelected(api, now);
      if (self.config.sequential) return;
      var list = self.getBuildings(KIND_FACTORY, api);
      var entries = [];
      self.eachActive(api, function (kind, b, e) {
        entries.push({ b: b, e: e });
      });
      var started = 0;
      for (var i = 0; i < entries.length; i++) {
        if (self.startOne(api, entries[i].b, entries[i].e, now, list)) started++;
      }
      if (started > 0) {
        self.setStatus('Đã gửi ' + started + ' sản xuất');
      } else {
        self.setStatus('Chờ tài nguyên/kho');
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
      for (var k = 0; k < active.length; k++) {
        var idx = (start + k) % active.length;
        if (self.startOne(api, active[idx].b, active[idx].e, now, factoryList)) {
          self.seqIndex = (idx + 1) % active.length;
          self.setStatus('Lần lượt: ' + self.displayBuildingName(active[idx].b));
          return;
        }
      }
      self.setStatus('Lần lượt: chờ tài nguyên/kho');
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
