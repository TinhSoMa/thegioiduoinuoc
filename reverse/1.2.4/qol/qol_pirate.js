System.register([], function (_export, _context) {
  "use strict";

  var TICK_MS = 1000;
  var API_RETRY_MS = 5000;
  var START_DELAY_MS = 20000;
  var AUTO_PIRATE_KEY = 'AUTO_PIRATE';
  var API_URLS = [
    'chunks:///_virtual/BSEntry.ts',
    'chunks:///_virtual/PirateAuto.ts',
    'chunks:///_virtual/SearchPop.ts',
    'chunks:///_virtual/PiratePop.ts',
    'chunks:///_virtual/PopManager.ts'
  ];

  var apiPromise = null;
  var apiRetryAt = 0;

  function log(msg) {
    console.log('[QOL-PIRATE] ' + msg);
  }

  function ts(key, fallback) {
    try {
      if (typeof transTS === 'function') {
        var value = transTS(key);
        if (value && value !== key) return value;
      }
    } catch (e) {}
    return fallback;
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
        PirateAuto: mods[1] && mods[1].PirateAuto,
        SearchPop: mods[2] && mods[2].SearchPop,
        PiratePop: mods[3] && mods[3].PiratePop,
        PopManager: mods[4] && mods[4].PopManager
      };
      if (!api.bs || !api.PirateAuto || !api.SearchPop || !api.PiratePop || !api.PopManager) {
        throw new Error('missing pirate modules');
      }
      return api;
    }).catch(function (e) {
      apiPromise = null;
      apiRetryAt = Date.now() + API_RETRY_MS;
      throw e;
    });
    return apiPromise;
  }

  function patchPirateAuto(api) {
    var proto = api.PirateAuto && api.PirateAuto.prototype;
    if (!proto || typeof proto.refreshOpen !== 'function') return false;
    if (proto.__qolPirateOpenPatched) return true;
    proto.refreshOpen = function () {
      var on = false;
      try {
        on = 1 === api.bs.storage.getPrivateNumber(AUTO_PIRATE_KEY);
      } catch (e) {
        on = false;
      }
      this.pirateOpen = !!on;
    };
    proto.__qolPirateOpenPatched = true;
    return true;
  }

  function strongestFleetId(api) {
    try {
      var model = api.bs && api.bs.model;
      var war = model && model.war;
      var map = war && war.myFleetMap;
      if (!map || typeof map.forEach !== 'function') return 0;
      var best = 0;
      var bestPower = -Infinity;
      map.forEach(function (fleet, id) {
        if (!fleet) return;
        var power = Number(fleet.power);
        if (!isFinite(power)) power = 0;
        if (power > bestPower) {
          bestPower = power;
          best = id;
        }
      });
      return best;
    } catch (e) {
      return 0;
    }
  }

  function patchStrongestFleet(api) {
    var proto = api.PirateAuto && api.PirateAuto.prototype;
    if (!proto || typeof proto._getIdleTroops !== 'function') return false;
    if (proto.__qolPirateStrongestPatched) return true;
    var originalGetIdleTroops = proto._getIdleTroops;
    proto._getIdleTroops = function () {
      var idle = originalGetIdleTroops.call(this);
      if (!idle || 0 === idle.length) return [];
      var best = strongestFleetId(api);
      if (!best) return [];
      for (var i = 0; i < idle.length; i++) {
        if (String(idle[i]) === String(best)) return [idle[i]];
      }
      return [];
    };
    proto.__qolPirateStrongestPatched = true;
    return true;
  }

  function patchSearchPop(api) {
    var proto = api.SearchPop && api.SearchPop.prototype;
    if (!proto || typeof proto._refreshPirate !== 'function' || typeof proto._onBtnAuto !== 'function') return false;
    if (proto.__qolPirateUiPatched) return true;

    var originalRefreshPirate = proto._refreshPirate;
    proto._refreshPirate = function () {
      originalRefreshPirate.call(this);
      try {
        if (this._ctl_auto) this._ctl_auto.selectedIndex = 1;
        if (typeof this._refreshAuto === 'function') this._refreshAuto();
        if (typeof this._refreshAutoTips === 'function') this._refreshAutoTips();
      } catch (e) {
        log('refresh pirate error ' + e);
      }
    };

    proto._onBtnAuto = function () {
      try {
        var model = api.bs && api.bs.model;
        var fleetAuto = model && model.fleetAuto;
        var pirate = fleetAuto && fleetAuto.pirateAuto;
        if (!pirate) {
          log('no pirate auto model');
          return;
        }
        if (pirate.pirateOpen) {
          pirate.stop();
          if (typeof this._refreshAuto === 'function') this._refreshAuto();
          log('auto off');
          return;
        }
        var desc = ts('game_ui_world_pop_SearchPop_auto_10', 'Tự động đánh cướp biển bằng các đội đang rảnh, tốn xăng. Tiếp tục?');
        var title = ts('BSMain_auto_1', 'AUTO CƯỚP BIỂN');
        var okLabel = ts('game_ui_world_radar_RadarView_auto_6', 'Đồng ý');
        var cancelLabel = ts('framework_update_UpdateUI_auto_5', 'Hủy');
        try {
          api.PopManager.confirmMultiLine(desc, title, okLabel, cancelLabel, function (confirmed) {
            if (!confirmed) return;
            pirate.start();
            fleetAuto.run();
            log('auto on');
          });
        } catch (e) {
          pirate.start();
          fleetAuto.run();
          log('auto on (no confirm)');
        }
        if (typeof this._refreshAuto === 'function') this._refreshAuto();
      } catch (e) {
        log('auto btn error ' + e);
      }
    };

    if (typeof proto._onEventSeasonCardUpdate === 'function') {
      var originalSeasonCardUpdate = proto._onEventSeasonCardUpdate;
      proto._onEventSeasonCardUpdate = function () {
        try {
          if (this._g_active_card) this._g_active_card.visible = false;
          if (typeof this._refreshAuto === 'function') this._refreshAuto();
          if (typeof this._refreshAutoTips === 'function') this._refreshAutoTips();
        } catch (e) {
          originalSeasonCardUpdate.call(this);
        }
      };
    }

    proto.__qolPirateUiPatched = true;
    return true;
  }

  function patchPiratePop(api) {
    var proto = api.PiratePop && api.PiratePop.prototype;
    if (!proto || typeof proto._refreshUI !== 'function' || typeof proto._onBtnGo !== 'function') return false;
    if (proto.__qolPirateSweepPatched) return true;

    var originalRefreshUI = proto._refreshUI;
    proto._refreshUI = function () {
      originalRefreshUI.call(this);
      try {
        if (this._ctl_state && this._ctl_state.selectedIndex === 3) {
          this._ctl_state.selectedIndex = 2;
          if (this._lbl_desc) this._lbl_desc.text = ts('game_ui_world_pop_PiratePop_auto_7', 'Quét tức thì (đã mở khóa)');
        }
      } catch (e) {
        log('pirate pop refresh error ' + e);
      }
    };

    var originalBtnGo = proto._onBtnGo;
    proto._onBtnGo = function () {
      try {
        var state = this._ctl_state && this._ctl_state.selectedIndex;
        if (state === 3) {
          this._ctl_state.selectedIndex = 2;
          state = 2;
        }
        if (state === 2) {
          var warPirate = api.bs && api.bs.model && api.bs.model.warPirate;
          if (warPirate) {
            var max = Number(this._maxSweepTimes) || 0;
            var used = Number(warPirate.pirateSweepTimes) || 0;
            if (max - used <= 0) {
              var saved = warPirate.pirateSweepTimes;
              warPirate.pirateSweepTimes = -1;
              try {
                return originalBtnGo.call(this);
              } finally {
                warPirate.pirateSweepTimes = saved;
              }
            }
          }
        }
      } catch (e) {
        log('sweep bypass error ' + e);
      }
      return originalBtnGo.call(this);
    };

    proto.__qolPirateSweepPatched = true;
    return true;
  }

  function applyPatches(api) {
    var auto = patchPirateAuto(api);
    var strongest = patchStrongestFleet(api);
    var ui = patchSearchPop(api);
    var sweep = patchPiratePop(api);
    return {
      auto: auto,
      strongest: strongest,
      ui: ui,
      sweep: sweep,
      ok: auto && ui
    };
  }

  function PirateController(app, engine) {
    this.app = app;
    this.engine = engine;
    this.api = null;
    this.loading = false;
    this.installed = false;
    this.failed = false;
    this.retryAt = 0;
    this.startedAt = Date.now();
    this.timer = null;
    this.lastState = null;
  }

  PirateController.prototype.start = function () {
    this.startTick();
  };

  PirateController.prototype.load = function () {
    var self = this;
    if (self.installed || self.loading) return;
    if (Date.now() < self.retryAt) return;
    self.loading = true;
    loadApi().then(function (api) {
      self.api = api;
      var result = applyPatches(api);
      self.loading = false;
      if (result.ok) {
        self.installed = true;
        self.failed = false;
        log('installed auto=' + result.auto + ' strongest=' + result.strongest + ' ui=' + result.ui + ' sweep=' + result.sweep);
      } else {
        self.failed = true;
        self.retryAt = Date.now() + API_RETRY_MS;
        log('partial install auto=' + result.auto + ' strongest=' + result.strongest + ' ui=' + result.ui + ' sweep=' + result.sweep);
      }
    }).catch(function (e) {
      self.loading = false;
      self.failed = true;
      self.retryAt = Date.now() + API_RETRY_MS;
      log('api load error ' + e);
    });
  };

  PirateController.prototype.startTick = function () {
    if (this.timer) return;
    var self = this;
    this.timer = setInterval(function () {
      try {
        if (!self.installed && !self.loading && Date.now() - self.startedAt >= START_DELAY_MS) self.load();
        var model = self.api && self.api.bs && self.api.bs.model;
        var fleetAuto = model && model.fleetAuto;
        var pirate = fleetAuto && fleetAuto.pirateAuto;
        if (!pirate || !pirate.pirateOpen) return;
        if (pirate.pirateAutoState !== self.lastState) {
          self.lastState = pirate.pirateAutoState;
          log('state ' + self.lastState);
        }
        fleetAuto.run();
      } catch (e) {
        log('tick error ' + e);
      }
    }, TICK_MS);
  };

  function install(app, engine) {
    try {
      if (!app || app.__qolPirateInstalled) return app && app.__qolPirate;
      app.__qolPirateInstalled = true;
      var controller = new PirateController(app, engine);
      app.__qolPirate = controller;
      controller.start();
      log('installed loader');
      return controller;
    } catch (e) {
      log('install error ' + e);
      return null;
    }
  }

  _export('install', install);
  _export('__test', {
    AUTO_PIRATE_KEY: AUTO_PIRATE_KEY,
    applyPatches: applyPatches,
    patchPirateAuto: patchPirateAuto,
    patchStrongestFleet: patchStrongestFleet,
    patchSearchPop: patchSearchPop,
    patchPiratePop: patchPiratePop,
    strongestFleetId: strongestFleetId
  });

  return {
    setters: [],
    execute: function () {
    }
  };
});
