System.register([], function (_export, _context) {
  "use strict";

  var TICK_MS = 1000;
  var API_RETRY_MS = 5000;
  var START_DELAY_MS = 20000;
  var GETALL_TIMEOUT_MS = 8000;
  var FALLBACK_GAP_MS = 300;
  var SEND_TIMEOUT_MS = 8000;
  var CLAIM_TIMEOUT_MS = 8000;
  var SEND_COOLDOWN_MS = 1500;
  var REJECT_COOLDOWN_MS = 12000;
  var MAX_REJECTS = 3;
  var UID_DEFER_MS = 300000;
  var BOSS_DEFER_MS = 300000;
  var REFUGEE_DEFER_MS = 30000;
  var PETROL_FALLBACK = 500;
  var FLEET_RESERVE_MS = 15000;
  var API_URLS = [
    'chunks:///_virtual/BSEntry.ts',
    'chunks:///_virtual/RadarView.ts',
    'chunks:///_virtual/RadarUtil.ts',
    'chunks:///_virtual/NetworkManager.ts',
    'chunks:///_virtual/ProtocolCodec.js',
    'chunks:///_virtual/GameUtils.ts',
    'chunks:///_virtual/WarUtil.ts',
    'chunks:///_virtual/AllItemsModel.ts'
  ];

  var apiPromise = null;
  var apiRetryAt = 0;

  function log(msg) {
    console.log('[QOL-RADAR] ' + msg);
  }

  function safe(fn, fallback) {
    try {
      return fn();
    } catch (e) {
      return fallback;
    }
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
        radarView: mods[1] && mods[1].RadarView,
        radarUtil: mods[2] && mods[2].RadarUtil,
        network: mods[3] && mods[3].NetworkManager,
        newMsg: mods[4] && mods[4].newMsg,
        gameUtils: mods[5] && mods[5].GameUtils,
        warUtil: mods[6] && mods[6].WarUtil,
        wellKnownItems: mods[7] && mods[7].WellKnownItems
      };
      if (!api.bs || !api.radarView || !api.radarUtil || !api.network || !api.newMsg || !api.gameUtils || !api.warUtil || !api.wellKnownItems) {
        throw new Error('missing radar modules');
      }
      return api;
    }).catch(function (e) {
      apiPromise = null;
      apiRetryAt = Date.now() + API_RETRY_MS;
      throw e;
    });
    return apiPromise;
  }

  function errText(err) {
    if (!err) return 'unknown';
    try {
      if (err.prompt) {
        return 'prompt=' + err.prompt.prompt + (err.prompt.args != null ? ' args=' + err.prompt.args : '');
      }
      if (err.message) return err.message;
    } catch (e) {}
    return String(err);
  }

  function describeEvents(api) {
    var radar = api.bs && api.bs.model && api.bs.model.warRadar;
    var out = [];
    if (!radar || !radar.modelMap || typeof radar.modelMap.forEach !== 'function') return '';
    radar.modelMap.forEach(function (model) {
      var data = model && model.eventData;
      var cfg = safe(function () {
        return model.isFixed() ? api.radarUtil.fixedCfg(model.eventId) : api.radarUtil.randCfg(model.eventId);
      }, null);
      out.push(safe(function () { return model.uid; }, '?') +
        ':st=' + safe(function () { return data.state; }, '?') +
        ':type=' + safe(function () { return model.eventType; }, '?') +
        ':start=' + safe(function () { return data.startTime; }, '?') +
        ':hang=' + (cfg ? safe(function () { return cfg.hangSeconds; }, '?') : '?') +
        ':fixed=' + safe(function () { return model.isFixed() ? 1 : 0; }, '?'));
    });
    return out.join(' ');
  }

  function finishedEvents(api) {
    var radar = api.bs && api.bs.model && api.bs.model.warRadar;
    var list = [];
    if (!radar || !radar.modelMap || typeof radar.modelMap.forEach !== 'function') return list;
    radar.modelMap.forEach(function (model) {
      if (model && typeof model.isFinished === 'function' && model.isFinished()) list.push(model);
    });
    list.sort(function (a, b) {
      var af = safe(function () { return a.isFixed() ? 1 : 0; }, 0);
      var bf = safe(function () { return b.isFixed() ? 1 : 0; }, 0);
      return af - bf;
    });
    return list;
  }

  function refreshView(view) {
    try {
      if (!view || view.isDisposed) return;
      if (typeof view._refreshUI === 'function') view._refreshUI();
    } catch (e) {
      log('refresh error ' + e);
    }
  }

  function getClient(api) {
    return safe(function () {
      return api.network.instance && api.network.instance.client;
    }, null);
  }

  function setViewBusy(view, value) {
    if (view) view.__qolRadarBusy = value;
  }

  function finishView(view, done) {
    setViewBusy(view, false);
    if (typeof done === 'function') done();
  }

  function claimOneSilent(api, model, done) {
    var client = getClient(api);
    var uid = safe(function () { return model.uid; }, '?');
    if (!client || typeof client.ask !== 'function') {
      log('silent claim no client uid=' + uid);
      done(false);
      return;
    }
    var payload = safe(function () {
      return model.isFixed() ? {} : { uid: model.uid };
    }, null);
    var msg;
    try {
      msg = api.newMsg('RadarGetRewardRequest', payload);
    } catch (e) {
      log('silent claim msg error uid=' + uid + ' ' + e);
      done(false);
      return;
    }
    Promise.resolve(client.ask(msg, CLAIM_TIMEOUT_MS)).then(function () {
      log('silent claim ok uid=' + uid);
      done(true);
    }).catch(function (err) {
      log('silent claim rejected uid=' + uid + ' ' + errText(err));
      done(false);
    });
  }

  function fallbackClaim(api, view, silent, done) {
    var list = finishedEvents(api);
    if (list.length === 0) {
      log('fallback nothing');
      finishView(view, done);
      return;
    }
    log('fallback claim count=' + list.length + (silent ? ' silent' : ''));
    var index = 0;
    function next() {
      if (index >= list.length) {
        log('fallback done');
        refreshView(view);
        finishView(view, done);
        return;
      }
      var model = list[index++];
      var uid = safe(function () { return model.uid; }, '?');
      if (silent) {
        claimOneSilent(api, model, function () {
          setTimeout(next, FALLBACK_GAP_MS);
        });
        return;
      }
      try {
        api.radarUtil.gotEventReward(model);
        log('fallback claim uid=' + uid);
      } catch (e) {
        log('fallback error uid=' + uid + ' ' + e);
      }
      setTimeout(next, FALLBACK_GAP_MS);
    }
    next();
  }

  function doGetAll(api, view, silent, done) {
    var client = getClient(api);
    if (!client || typeof client.ask !== 'function') {
      log('no network client');
      finishView(view, done);
      return;
    }
    var msg;
    try {
      msg = api.newMsg('RadarGetAllRewardsRequest');
    } catch (e) {
      log('new msg error ' + e);
      finishView(view, done);
      return;
    }
    var settled = false;
    function finish() {
      settled = true;
    }
    Promise.resolve(client.ask(msg, GETALL_TIMEOUT_MS)).then(function (resp) {
      if (settled) return;
      finish();
      log('receive all ok' + (silent ? ' silent' : ''));
      if (!silent) {
        try {
          api.gameUtils.showPopRewardByResp(resp);
        } catch (e) {
          log('reward pop error ' + e);
        }
      }
      refreshView(view);
      finishView(view, done);
    }).catch(function (err) {
      if (settled) return;
      finish();
      log('get all rejected ' + errText(err));
      fallbackClaim(api, view, silent, done);
    });
  }

  function normalizeIds(list) {
    var out = [];
    for (var i = 0; i < (list || []).length; i++) out.push(String(list[i]));
    return out;
  }

  function idleIds(api) {
    return normalizeIds(safe(function () {
      return api.warUtil.idleTroopIds() || [];
    }, []));
  }

  function availableIdleIds(api, ctrl) {
    var now = Date.now();
    return idleIds(api).filter(function (id) {
      return !ctrl || now >= (ctrl.fleetReservedUntil[id] || 0);
    });
  }

  function fleetPowerMap(api) {
    var out = {};
    var fleets = safe(function () {
      return api.bs.model.war.myFleetMap;
    }, null);
    if (!fleets || typeof fleets.forEach !== 'function') return out;
    fleets.forEach(function (fleet, key) {
      if (!fleet) return;
      var id = fleet.buildingId != null ? String(fleet.buildingId) : String(key);
      out[id] = Number(fleet.power) || 0;
    });
    return out;
  }

  function strongestFleet(api) {
    var best = null;
    var fleets = safe(function () {
      return api.bs.model.war.myFleetMap;
    }, null);
    if (!fleets || typeof fleets.forEach !== 'function') return best;
    fleets.forEach(function (fleet, key) {
      if (!fleet || fleet.treasureLootUid) return;
      var power = Number(fleet.power) || 0;
      if (!best || power > best.power) {
        best = {
          id: fleet.buildingId != null ? String(fleet.buildingId) : String(key),
          power: power
        };
      }
    });
    return best;
  }

  function petrolUnit(api) {
    var value = Number(safe(function () {
      return api.warUtil.paramValue('情报事件消耗汽油');
    }, PETROL_FALLBACK));
    return isFinite(value) && value > 0 ? value : PETROL_FALLBACK;
  }

  function petrolHave(api) {
    var itemId = safe(function () {
      return api.wellKnownItems.PETROL_ITEM_ID;
    }, null);
    if (itemId == null) return 0;
    return Number(safe(function () {
      return api.bs.model.allItems.getItemNum(itemId);
    }, 0)) || 0;
  }

  function eventLabel(api, model) {
    if (safe(function () { return model.isFixed(); }, false)) {
      return 'BOSS ' + safe(function () { return model.eventId; }, '?');
    }
    return safe(function () {
      return model.eventType || ('event ' + model.eventId);
    }, 'event');
  }

  function eventKey(model) {
    return (safe(function () { return model.isFixed(); }, false) ? 'fixed:' : 'uid:') + String(safe(function () { return model.uid; }, ''));
  }

  function pickAutoEvent(api, ctrl) {
    var now = Date.now();
    var radar = safe(function () {
      return api.bs.model.warRadar;
    }, null);
    if (!radar || !radar.modelMap || typeof radar.modelMap.forEach !== 'function') return null;
    var fixed = null;
    var normal = [];
    radar.modelMap.forEach(function (model) {
      if (!model || typeof model.isInit !== 'function' || !model.isInit()) return;
      if (typeof model.isFixed === 'function' && model.isFixed()) fixed = model;
      else normal.push(model);
    });
    if (fixed && now >= (ctrl.bossDeferUntil || 0)) {
      var fkey = eventKey(fixed);
      if (now >= (ctrl.uidCooldown[fkey] || 0) &&
          now >= (ctrl.uidDefer[fkey] || 0) &&
          !(ctrl.pendingUid === fkey && now < (ctrl.pendingUntil || 0))) {
        var cfg = safe(function () {
          return api.radarUtil.fixedCfg(fixed.eventId);
        }, null);
        var strongest = strongestFleet(api);
        var idle = availableIdleIds(api, ctrl);
        var needPower = cfg ? Number(cfg.power) || 0 : 0;
        if (!cfg) {
          ctrl.bossDeferUntil = now + BOSS_DEFER_MS;
          ctrl.bossReason = 'boss thiếu cấu hình';
        } else if (!strongest || idle.indexOf(strongest.id) < 0) {
          ctrl.bossReason = 'boss chờ fleet mạnh nhất';
        } else if (needPower > 0 && strongest.power < needPower) {
          ctrl.bossDeferUntil = now + BOSS_DEFER_MS;
          ctrl.bossReason = 'boss cần ' + needPower + ' > fleet ' + strongest.power;
        } else {
          return {
            model: fixed,
            fixed: true,
            ids: [strongest.id],
            power: strongest.power,
            needPower: needPower
          };
        }
      }
    }
    normal.sort(function (a, b) {
      return (Number(a.uid) || 0) - (Number(b.uid) || 0);
    });
    for (var i = 0; i < normal.length; i++) {
      var model = normal[i];
      var key = eventKey(model);
      if (now < (ctrl.uidCooldown[key] || 0)) continue;
      if (now < (ctrl.uidDefer[key] || 0)) continue;
      if (ctrl.pendingUid === key && now < (ctrl.pendingUntil || 0)) continue;
      return { model: model, fixed: false, ids: null };
    }
    return null;
  }

  function chooseForcedPlan(api, ids) {
    var unit = petrolUnit(api);
    var have = petrolHave(api);
    var need = unit * ids.length;
    if (need > have) {
      return { ids: [], need: need, have: have, unit: unit, partial: false, reason: 'petrol' };
    }
    return { ids: ids.slice(), need: need, have: have, unit: unit, partial: false };
  }

  function choosePlan(api, ctrl) {
    var all = availableIdleIds(api, ctrl);
    var unit = petrolUnit(api);
    var have = petrolHave(api);
    if (all.length === 0) {
      return { ids: [], need: unit, have: have, unit: unit, partial: false, reason: 'nofleet' };
    }
    if (have < unit) {
      return { ids: [], need: unit, have: have, unit: unit, partial: false, reason: 'petrol' };
    }
    var powers = fleetPowerMap(api);
    var best = all.slice().sort(function (a, b) {
      return (powers[b] || 0) - (powers[a] || 0);
    })[0];
    return { ids: [best], need: unit, have: have, unit: unit, partial: false };
  }

  function buildRadarSendRequest(api, model, ids) {
    var payload = model.isFixed() ? {
      fleetBuildingIds: ids
    } : {
      uid: model.uid,
      fleetBuildingIds: ids
    };
    return api.newMsg('RadarSendFleetsRequest', payload);
  }

  function sendPlan(api, ctrl, pick, plan) {
    var client = getClient(api);
    if (!client || typeof client.ask !== 'function') {
      ctrl.setStatus('BẬT | không có network client');
      return;
    }
    var msg;
    try {
      msg = buildRadarSendRequest(api, pick.model, plan.ids);
    } catch (e) {
      ctrl.setStatus('BẬT | tạo request lỗi: ' + e);
      log('send msg error ' + e);
      return;
    }
    var key = eventKey(pick.model);
    var label = eventLabel(api, pick.model);
    var reserveUntil = Date.now() + FLEET_RESERVE_MS;
    for (var i = 0; i < plan.ids.length; i++) {
      ctrl.fleetReservedUntil[String(plan.ids[i])] = reserveUntil;
    }
    ctrl.sendBusy = true;
    ctrl.pendingUid = key;
    ctrl.pendingUntil = Date.now() + 15000;
    ctrl.setStatus('BẬT | gửi ' + label + ' fleet=' + plan.ids.length + ' petrol=' + plan.need + (plan.partial ? ' (có ' + plan.have + ')' : ''));
    log('send ' + label + ' uid=' + key + ' fleet=' + plan.ids.length + ' petrol=' + plan.need + ' ids=' + plan.ids.join(','));
    Promise.resolve(client.ask(msg, SEND_TIMEOUT_MS)).then(function () {
      ctrl.sendBusy = false;
      ctrl.pendingUntil = Date.now() + 15000;
      ctrl.uidCooldown[key] = Date.now() + SEND_COOLDOWN_MS;
      ctrl.uidReject[key] = 0;
      log('send ok ' + label + ' uid=' + key);
    }).catch(function (err) {
      ctrl.sendBusy = false;
      ctrl.pendingUntil = Date.now() + 15000;
      var count = (ctrl.uidReject[key] || 0) + 1;
      ctrl.uidReject[key] = count;
      if (count >= MAX_REJECTS) {
        ctrl.uidDefer[key] = Date.now() + UID_DEFER_MS;
        ctrl.uidReject[key] = 0;
        log('send defer ' + label + ' uid=' + key + ' after ' + count);
      } else {
        ctrl.uidCooldown[key] = Date.now() + REJECT_COOLDOWN_MS;
      }
      ctrl.setStatus('BẬT | gửi lỗi ' + label + ': ' + errText(err));
      log('send rejected ' + label + ' uid=' + key + ' ' + errText(err));
    });
  }

  function patchRadarView(api) {
    var proto = api.radarView && api.radarView.prototype;
    if (!proto || typeof proto._onBtnAuto !== 'function' || typeof proto._refreshAuto !== 'function') return false;
    if (proto.__qolRadarPatched) return true;

    var originalRefreshAuto = proto._refreshAuto;
    proto._refreshAuto = function () {
      originalRefreshAuto.call(this);
      try {
        var radar = api.bs && api.bs.model && api.bs.model.warRadar;
        if (!radar || !radar.modelMap || radar.modelMap.size === 0) return;
        var wasGrayed = this._btn_auto ? this._btn_auto.grayed : null;
        if (this._ctl_auto) this._ctl_auto.selectedIndex = 1;
        if (this._btn_auto) this._btn_auto.grayed = false;
        if (this._g_active_card) this._g_active_card.visible = false;
        if (!this.__qolRadarGrayLogged) {
          this.__qolRadarGrayLogged = true;
          log('refresh size=' + radar.modelMap.size + ' grayed=' + wasGrayed + ' -> false events=' + describeEvents(api));
        }
      } catch (e) {
        log('refresh auto error ' + e);
      }
    };

    proto._onBtnAuto = function () {
      var view = this;
      try {
        var radar = api.bs && api.bs.model && api.bs.model.warRadar;
        if (!radar || !radar.modelMap || radar.modelMap.size === 0) return;
        if (view.__qolRadarBusy) return;
        var finishedCount = finishedEvents(api).length;
        log('tap auto size=' + radar.modelMap.size + ' finished=' + finishedCount);
        if (finishedCount === 0) {
          safe(function () {
            api.gameUtils.showFormatNotice('Chưa có sự kiện Tình Báo nào hoàn thành');
          }, null);
        }
        view.__qolRadarBusy = true;
        doGetAll(api, view);
      } catch (e) {
        view.__qolRadarBusy = false;
        log('auto btn error ' + e);
      }
    };

    proto.__qolRadarPatched = true;
    return true;
  }

  function RadarController(app, engine) {
    this.app = app;
    this.engine = engine;
    this.api = null;
    this.patched = false;
    this.loading = false;
    this.retryAt = 0;
    this.startedAt = Date.now();
    this.timer = null;
    this.autoOn = false;
    this.autoStatus = 'TÌNH BÁO: TẮT';
    this.autoTimer = null;
    this.autoTicking = false;
    this.claimBusy = false;
    this.claimCooldownUntil = 0;
    this.sendBusy = false;
    this.pendingUid = '';
    this.pendingUntil = 0;
    this.uidCooldown = {};
    this.uidDefer = {};
    this.uidReject = {};
    this.fleetReservedUntil = {};
    this.bossDeferUntil = 0;
    this.bossReason = '';
  }

  RadarController.prototype.start = function () {
    if (this.timer) return;
    var self = this;
    this.timer = setInterval(function () {
      self.tick();
    }, TICK_MS);
    this.tick();
  };

  RadarController.prototype.stopOfficialAuto = function () {
    var api = this.api;
    if (!api) return;
    safe(function () {
      var auto = api.bs.model.fleetAuto && api.bs.model.fleetAuto.radar;
      if (auto && typeof auto.stop === 'function') auto.stop();
    }, null);
  };

  RadarController.prototype.setStatus = function (text) {
    var status = 'TÌNH BÁO: ' + text;
    if (this.autoStatus === status) return;
    this.autoStatus = status;
    log('auto status ' + text);
    if (this.app && typeof this.app.setRadarStatus === 'function') {
      this.app.setRadarStatus(status);
    }
  };

  RadarController.prototype.startAutoTimer = function () {
    if (this.autoTimer) return;
    var self = this;
    this.autoTimer = setInterval(function () {
      self.autoTick();
    }, TICK_MS);
  };

  RadarController.prototype.enableAuto = function () {
    if (this.autoOn) return true;
    this.autoOn = true;
    this.stopOfficialAuto();
    this.setStatus(this.api ? 'BẬT | chờ event' : 'BẬT | chờ API');
    log('auto on');
    this.startAutoTimer();
    return true;
  };

  RadarController.prototype.disableAuto = function () {
    if (!this.autoOn) {
      this.setStatus('TẮT');
      return false;
    }
    this.autoOn = false;
    if (this.autoTimer) {
      clearInterval(this.autoTimer);
      this.autoTimer = null;
    }
    this.setStatus('TẮT');
    log('auto off');
    return false;
  };

  RadarController.prototype.toggleAuto = function () {
    return this.autoOn ? this.disableAuto() : this.enableAuto();
  };

  RadarController.prototype.getStatus = function () {
    return this.autoStatus;
  };

  RadarController.prototype.autoTick = function () {
    if (!this.autoOn || !this.api || this.autoTicking) return;
    if (this.app && this.app.appActive === false) {
      this.setStatus('BẬT | app ẩn');
      return;
    }
    this.autoTicking = true;
    this.bossReason = '';
    try {
      var api = this.api;
      var radar = safe(function () {
        return api.bs.model.warRadar;
      }, null);
      if (!radar || !radar.modelMap) {
        this.setStatus('BẬT | chưa có dữ liệu radar');
        return;
      }
      if (this.claimBusy || this.sendBusy) return;
      if (Date.now() < this.claimCooldownUntil) return;
      var finished = finishedEvents(api);
      if (finished.length > 0) {
        this.claimBusy = true;
        this.setStatus('BẬT | claim ' + finished.length + ' event');
        var self = this;
        doGetAll(api, null, true, function () {
          self.claimBusy = false;
          self.claimCooldownUntil = Date.now() + 3000;
        });
        return;
      }
      var pick = pickAutoEvent(api, this);
      if (!pick) {
        this.setStatus(this.bossReason || 'BẬT | chờ event/fleet');
        return;
      }
      var plan = pick.fixed ? chooseForcedPlan(api, pick.ids) : choosePlan(api, this);
      if (plan.ids.length === 0) {
        if (plan.reason === 'petrol') {
          this.setStatus('BẬT | hết petrol ' + plan.have + '/' + plan.need);
        } else {
          this.setStatus('BẬT | không có fleet rảnh');
        }
        return;
      }
      sendPlan(api, this, pick, plan);
    } catch (e) {
      this.sendBusy = false;
      log('auto tick error ' + e);
    } finally {
      this.autoTicking = false;
    }
  };

  RadarController.prototype.tick = function () {
    if (this.patched || this.loading) return;
    if (Date.now() - this.startedAt < START_DELAY_MS) return;
    if (Date.now() < this.retryAt) return;
    this.loading = true;
    var self = this;
    loadApi().then(function (api) {
      self.loading = false;
      self.api = api;
      var ok = patchRadarView(api);
      self.patched = ok;
      if (ok) {
        log('installed');
        if (self.timer) {
          clearInterval(self.timer);
          self.timer = null;
        }
        if (self.autoOn) {
          self.stopOfficialAuto();
          self.startAutoTimer();
        }
      } else {
        self.retryAt = Date.now() + API_RETRY_MS;
        log('partial install');
      }
    }).catch(function (e) {
      self.loading = false;
      self.retryAt = Date.now() + API_RETRY_MS;
      log('api load error ' + e);
    });
  };

  function install(app, engine) {
    try {
      if (!app || app.__qolRadarInstalled) return app && app.__qolRadar;
      app.__qolRadarInstalled = true;
      var controller = new RadarController(app, engine);
      app.__qolRadar = controller;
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
    TICK_MS: TICK_MS,
    API_RETRY_MS: API_RETRY_MS,
    GETALL_TIMEOUT_MS: GETALL_TIMEOUT_MS,
    FALLBACK_GAP_MS: FALLBACK_GAP_MS,
    SEND_TIMEOUT_MS: SEND_TIMEOUT_MS,
    CLAIM_TIMEOUT_MS: CLAIM_TIMEOUT_MS,
    SEND_COOLDOWN_MS: SEND_COOLDOWN_MS,
    REJECT_COOLDOWN_MS: REJECT_COOLDOWN_MS,
    UID_DEFER_MS: UID_DEFER_MS,
    BOSS_DEFER_MS: BOSS_DEFER_MS,
    REFUGEE_DEFER_MS: REFUGEE_DEFER_MS,
    PETROL_FALLBACK: PETROL_FALLBACK,
    FLEET_RESERVE_MS: FLEET_RESERVE_MS,
    RadarController: RadarController,
    patchRadarView: patchRadarView,
    fallbackClaim: fallbackClaim,
    finishedEvents: finishedEvents,
    doGetAll: doGetAll,
    claimOneSilent: claimOneSilent,
    pickAutoEvent: pickAutoEvent,
    choosePlan: choosePlan,
    chooseForcedPlan: chooseForcedPlan,
    strongestFleet: strongestFleet,
    idleIds: idleIds,
    availableIdleIds: availableIdleIds,
    petrolUnit: petrolUnit,
    petrolHave: petrolHave,
    eventLabel: eventLabel,
    buildRadarSendRequest: buildRadarSendRequest,
    sendPlan: sendPlan,
    errText: errText
  });

  return {
    setters: [],
    execute: function () {
    }
  };
});
