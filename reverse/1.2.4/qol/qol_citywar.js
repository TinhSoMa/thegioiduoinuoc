System.register([], function (_export, _context) {
  "use strict";

  var TICK_MS = 1000;
  var SEND_COOLDOWN_MS = 1500;
  var RESPONSE_COOLDOWN_MS = 1200;
  var ERROR_COOLDOWN_MS = 3000;
  var PENDING_MS = 6000;
  var API_RETRY_MS = 15000;
  var REPAIR_CONFIG_KEY = 'QOL_CITYWAR_REPAIR_V1';
  var REPAIR_CONFIG_VERSION = 6;
  var SPEED_RUBY_MAX = 5;
  var SPEED_RUBY_DEFAULT = 3;
  var SPEED_RUBY_GAP_MS = 1000;
  var SPEED_RUBY_RETRY_MS = 3000;
  var SPEED_RUBY_MAX_ATTEMPTS = 3;
  var SPEED_END_WAIT_MS = 3000;
  var SPEED_MOVE_GRACE_MS = 12000;
  var REPAIR_RUBY_POLL_MS = 400;
  var REPAIR_RUBY_WAIT_MS = 5000;
  var DEFAULT_SHIP_IDS = ['1远征船', '2远征船', '3远征船'];
  var CITY_STATE_BATTLING = 2;
  var OBJECTIVE_ATTACK = 'attack';
  var OBJECTIVE_DEFENSE = 'defense';
  var CONFIG_PAGE_SIZE = 3;
  var SHIP_PAGE_SIZE = 3;
  var API_URLS = [
    'chunks:///_virtual/WarUtil.ts',
    'chunks:///_virtual/BSEntry.ts',
    'chunks:///_virtual/WorldManager.ts',
    'chunks:///_virtual/NetworkManager.ts',
    'chunks:///_virtual/ProtocolCodec.js',
    'chunks:///_virtual/proto-bundle.js',
    'chunks:///_virtual/AllItemsModel.ts',
    'chunks:///_virtual/GameConstants.ts'
  ];

  var apiPromise = null;
  var apiRetryAt = 0;

  function uiWidth(app) {
    return app && typeof app.getUiWidth === 'function' ? app.getUiWidth() : 660;
  }

  function uiHeight(app) {
    return app && typeof app.getUiHeight === 'function' ? app.getUiHeight() : 1160;
  }

  function log(msg) {
    console.log('[QOL-CW] ' + msg);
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

  function listOf(value) {
    if (!value) return [];
    if (Array.isArray(value)) return value.slice();
    if (typeof value.values === 'function') {
      var out = [];
      var it = value.values();
      var step = it.next();
      while (!step.done) {
        if (step.value) out.push(step.value);
        step = it.next();
      }
      return out;
    }
    if (typeof value === 'object') {
      var result = [];
      for (var key in value) {
        if (Object.prototype.hasOwnProperty.call(value, key) && value[key]) result.push(value[key]);
      }
      return result;
    }
    return [];
  }

  function loadApi() {
    if (apiPromise) return apiPromise;
    apiPromise = Promise.resolve().then(function () {
      return Promise.all(API_URLS.map(function (url) {
        return System.import(url);
      }));
    }).then(function (mods) {
      var api = {
        warUtil: mods[0] && mods[0].WarUtil,
        bs: mods[1] && mods[1].BSEntry,
        worldManager: mods[2] && mods[2].WorldManager,
        network: mods[3] && mods[3].NetworkManager,
        newMsg: mods[4] && mods[4].newMsg,
        protocol: mods[5] && mods[5].protocol,
        items: mods[6] && mods[6].WellKnownItems,
        constants: mods[7] && mods[7].GameConstants
      };
      if (!api.warUtil || !api.bs || !api.worldManager || !api.network || !api.newMsg || !api.protocol || !api.items || !api.constants) {
        throw new Error('missing city-war modules');
      }
      return api;
    }).catch(function (e) {
      apiPromise = null;
      apiRetryAt = Date.now() + API_RETRY_MS;
      throw e;
    });
    return apiPromise;
  }

  function collectDeclaredTargets(worldModelMgr, myGuildIdx) {
    var declarations = safe(function () {
      return worldModelMgr.myDeclareArr() || [];
    }, []);
    var out = [];
    var seen = Object.create(null);
    for (var i = 0; i < declarations.length; i++) {
      var declaration = declarations[i];
      if (!declaration) continue;
      if (num(declaration.attackGuildIdx, -1) !== myGuildIdx) continue;
      var cityId = num(declaration.cityId, 0);
      if (cityId <= 0 || seen[cityId]) continue;
      var city = safe(function () {
        return worldModelMgr.getCityModel(cityId);
      }, null);
      if (!city) continue;
      if (safe(function () {
        return city.isMyForce();
      }, false)) continue;
      seen[cityId] = true;
      out.push(city);
    }
    out.sort(function (a, b) {
      var aBattle = num(a.state, 0) === CITY_STATE_BATTLING ? 0 : 1;
      var bBattle = num(b.state, 0) === CITY_STATE_BATTLING ? 0 : 1;
      if (aBattle !== bBattle) return aBattle - bBattle;
      var aAtk = num(a.priorityAtkFleetNum, 0) + num(a.attackFleetNum, 0);
      var bAtk = num(b.priorityAtkFleetNum, 0) + num(b.attackFleetNum, 0);
      if (aAtk !== bAtk) return aAtk - bAtk;
      var aDef = num(a.priorityDefFleetNum, 0) + num(a.defenceFleetNum, 0);
      var bDef = num(b.priorityDefFleetNum, 0) + num(b.defenceFleetNum, 0);
      if (aDef !== bDef) return aDef - bDef;
      return num(a.cityId, 0) - num(b.cityId, 0);
    });
    return out;
  }

  function collectDefenseTargets(worldModelMgr, myGuildIdx) {
    var declarations = safe(function () {
      return worldModelMgr.myDeclareArr() || [];
    }, []);
    var out = [];
    var seen = Object.create(null);
    for (var i = 0; i < declarations.length; i++) {
      var declaration = declarations[i];
      if (!declaration) continue;
      if (num(declaration.defenceGuildIdx, 0) !== myGuildIdx) continue;
      if (num(declaration.attackGuildIdx, 0) === myGuildIdx) continue;
      var cityId = num(declaration.cityId, 0);
      if (cityId <= 0 || seen[cityId]) continue;
      var city = safe(function () {
        return worldModelMgr.getCityModel(cityId);
      }, null);
      if (!city) continue;
      if (num(city.guildIdx, 0) !== myGuildIdx) continue;
      seen[cityId] = true;
      out.push(city);
    }
    var ownCities = collectOwnCities(worldModelMgr, myGuildIdx);
    for (var j = 0; j < ownCities.length; j++) {
      var own = ownCities[j];
      var ownId = num(own.cityId, 0);
      if (ownId <= 0 || seen[ownId]) continue;
      if (num(own.state, 0) !== CITY_STATE_BATTLING) continue;
      seen[ownId] = true;
      out.push(own);
    }
    out.sort(function (a, b) {
      var aBattle = num(a.state, 0) === CITY_STATE_BATTLING ? 0 : 1;
      var bBattle = num(b.state, 0) === CITY_STATE_BATTLING ? 0 : 1;
      if (aBattle !== bBattle) return aBattle - bBattle;
      var aAtk = num(a.priorityAtkFleetNum, 0) + num(a.attackFleetNum, 0);
      var bAtk = num(b.priorityAtkFleetNum, 0) + num(b.attackFleetNum, 0);
      if (aAtk !== bAtk) return bAtk - aAtk;
      var aDef = num(a.priorityDefFleetNum, 0) + num(a.defenceFleetNum, 0);
      var bDef = num(b.priorityDefFleetNum, 0) + num(b.defenceFleetNum, 0);
      if (aDef !== bDef) return aDef - bDef;
      return num(a.cityId, 0) - num(b.cityId, 0);
    });
    return out;
  }

  function collectOwnCities(worldModelMgr, myGuildIdx) {
    var cities = safe(function () {
      return listOf(worldModelMgr.myCityModels());
    }, []);
    var out = [];
    for (var i = 0; i < cities.length; i++) {
      var city = cities[i];
      if (!city) continue;
      if (num(city.guildIdx, 0) !== myGuildIdx) continue;
      if (num(city.cityId, 0) <= 0) continue;
      out.push(city);
    }
    out.sort(function (a, b) {
      return num(a.cityId, 0) - num(b.cityId, 0);
    });
    return out;
  }

  function findCity(cities, cityId) {
    var id = num(cityId, 0);
    if (id <= 0) return null;
    for (var i = 0; i < cities.length; i++) {
      if (num(cities[i].cityId, 0) === id) return cities[i];
    }
    return null;
  }

  function collectEligibleFleets(worldModelMgr, warModel, fleetStates, targetCityId, pending, now, includeTarget) {
    var states = Array.isArray(fleetStates) ? fleetStates : [fleetStates];
    var troops = safe(function () {
      return listOf(worldModelMgr.getOwnAllTroop());
    }, []);
    var out = [];
    for (var i = 0; i < troops.length; i++) {
      var troop = troops[i];
      if (!troop) continue;
      if (num(troop.treasureLootUid, 0) > 0) continue;
      if (!includeTarget && num(troop.cityId, 0) === targetCityId) continue;
      var buildingId = troop.buildingId ? String(troop.buildingId) : '';
      if (!buildingId) continue;
      if (pending && pending[buildingId] && pending[buildingId] > now) continue;
      if (safe(function () {
        return worldModelMgr.isChipMine(troop.getCurGridIdx());
      }, false)) continue;
      var fleet = safe(function () {
        return warModel.myFleetMap.get(buildingId);
      }, null);
      if (!fleet) continue;
      var fleetState = num(fleet.state, NaN);
      if (!isFinite(fleetState)) fleetState = num(troop.state, NaN);
      if (!isFinite(fleetState)) fleetState = num(troop.troopState, -1);
      if (states.indexOf(fleetState) < 0) continue;
      var durability = num(fleet.durability, 0);
      var maxDura = num(fleet.maxDura, 0);
      var broken = durability <= 0;
      var needsRepair = maxDura > 0 && durability < maxDura;
      out.push({
        troop: troop,
        fleet: fleet,
        buildingId: buildingId,
        durability: durability,
        maxDura: maxDura,
        needsRepair: needsRepair,
        broken: broken
      });
    }
    out.sort(function (a, b) {
      var aIndex = num(a.troop.index, 0);
      var bIndex = num(b.troop.index, 0);
      if (aIndex !== bIndex) return aIndex - bIndex;
      return a.buildingId.localeCompare(b.buildingId);
    });
    return out;
  }

  function collectIdleFleets(worldModelMgr, warModel, fleetState, targetCityId, pending, now) {
    return collectEligibleFleets(worldModelMgr, warModel, [fleetState], targetCityId, pending, now, false)
      .filter(function (item) {
        return !item.broken;
      })
      .map(function (item) {
        return item.troop;
      });
  }

  function fleetStatesFor(api) {
    var states = api.protocol && api.protocol.FleetState || {};
    var idle = num(states.IDLE, 1);
    var queuing = num(states.QUEUING, 8);
    if (queuing === idle) return [idle];
    return [idle, queuing];
  }

  function rubyNum(api) {
    var resource = safe(function () {
      return api.protocol && api.protocol.Resource;
    }, null);
    var rubyId = resource ? num(resource.RUBY, 4) : 4;
    return num(safe(function () {
      return api.bs.model.allResources.getResourceNum(rubyId);
    }, NaN), NaN);
  }

  function warParam(api, name, fallback) {
    return num(safe(function () {
      return api.warUtil.paramValue(name);
    }, fallback), fallback);
  }

  function serverNow(api) {
    var value = safe(function () {
      return api.bs.timer.getServerTime();
    }, NaN);
    return isFinite(value) ? value : Date.now() / 1000;
  }

  function formatDuration(seconds) {
    var total = Math.max(0, Math.floor(num(seconds, 0)));
    var minutes = Math.floor(total / 60);
    var remain = total % 60;
    return minutes + ':' + (remain < 10 ? '0' : '') + remain;
  }

  function shipIndex(buildingId) {
    var match = String(buildingId || '').match(/^(\d+)/);
    return match ? num(match[1], 99) : 99;
  }

  function shipLabel(buildingId) {
    var index = shipIndex(buildingId);
    return index < 99 ? 'TÀU ' + index : String(buildingId || '');
  }

  function normalizeFlag(value) {
    if (value === false || value === 0 || value === 'false' || value === '0') return false;
    return true;
  }

  function normalizeRepairEntry(entry) {
    return {
      repair: normalizeFlag(entry && entry.repair),
      repairRuby: entry && entry.repairRuby === true,
      speedRuby: normalizeFlag(entry && entry.speedRuby)
    };
  }

  function powerText(value) {
    var power = num(value, NaN);
    if (!isFinite(power) || power < 0) return '?';
    if (power >= 10000000) return String(Math.round(power / 1000000)) + 'M';
    if (power >= 1000000) return String(Math.round(power / 100000) / 10) + 'M';
    if (power >= 10000) return String(Math.round(power / 1000)) + 'K';
    if (power >= 1000) return String(Math.round(power / 100) / 10) + 'K';
    return String(Math.round(power));
  }

  function fleetPower(fleet) {
    return num(fleet && fleet.power, NaN);
  }

  function normalizeSpeedTimes(value) {
    var times = value === null || value === undefined || value === '' ? NaN : Math.round(num(value, NaN));
    if (!isFinite(times)) times = SPEED_RUBY_DEFAULT;
    if (times < 1) times = 1;
    if (times > SPEED_RUBY_MAX) times = SPEED_RUBY_MAX;
    return times;
  }

  function normalizeRepairConfig(raw) {
    var out = {
      version: REPAIR_CONFIG_VERSION,
      speedTimes: normalizeSpeedTimes(raw && raw.speedTimes),
      ships: Object.create(null)
    };
    var ships = raw && raw.ships;
    if (ships && typeof ships === 'object') {
      for (var id in ships) {
        if (!Object.prototype.hasOwnProperty.call(ships, id)) continue;
        out.ships[id] = normalizeRepairEntry(ships[id]);
      }
    }
    return out;
  }

  function calculateCost(warUtil, worldMap, cityId) {
    var homeCityId = safe(function () {
      return warUtil.bornCityId();
    }, 0);
    if (!homeCityId || !worldMap || typeof worldMap.calCityDistance !== 'function') return null;
    var distance = safe(function () {
      return num(worldMap.calCityDistance(homeCityId, cityId), 0);
    }, 0);
    if (distance <= 0) return null;
    var unit = safe(function () {
      return num(warUtil.getAttackCityPetrolCostUnit(distance), 0);
    }, 0);
    if (unit <= 0) return null;
    var perFleet = Math.ceil(unit * distance);
    if (!isFinite(perFleet) || perFleet <= 0) return null;
    return {
      distance: distance,
      unit: unit,
      perFleet: perFleet
    };
  }

  function affordableFleetCount(petrol, perFleet) {
    if (!isFinite(petrol) || petrol <= 0) return 0;
    if (!isFinite(perFleet) || perFleet <= 0) return 0;
    return Math.max(0, Math.floor(petrol / perFleet));
  }

  function clearNode(node) {
    if (!node || !node.isValid) return;
    for (var i = node.children.length - 1; i >= 0; i--) {
      var child = node.children[i];
      child.removeFromParent();
      child.destroy();
    }
  }

  function shortName(value, max) {
    var text = value ? String(value) : '';
    if (text.length <= max) return text;
    return text.slice(0, Math.max(1, max - 1)) + '…';
  }

  function CityWarController(app, engine) {
    this.app = app;
    this.engine = engine;
    this.api = null;
    this.enabled = false;
    this.loadingApi = false;
    this.busyUntil = 0;
    this.pending = Object.create(null);
    this.pauseReason = '';
    this.lastError = '';
    this.actionCount = 0;
    this.menuButton = null;
    this.timer = null;
    this.scheduledTick = null;
    this.objective = OBJECTIVE_ATTACK;
    this.attackCityId = 0;
    this.defenseCityId = 0;
    this.attackPinned = false;
    this.defensePinned = false;
    this.useSpeedRuby = false;
    this.speedPending = Object.create(null);
    this.repairRubyPending = Object.create(null);
    this.repairConfig = normalizeRepairConfig(null);
    this.repairConfigLoaded = false;
    this.repairingId = '';
    this.repairUntil = 0;
    this.configRoot = null;
    this.configTimer = null;
    this.configView = 'targets';
    this.defensePage = 0;
    this.shipPage = 0;
    this.selectedShipId = '';
    this.lastMenuLabel = '';
  }

  CityWarController.prototype.start = function () {
    if (this.timer) return;
    var self = this;
    this.timer = setInterval(function () {
      self.tick();
    }, TICK_MS);
    this.tick();
  };

  CityWarController.prototype.stop = function () {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.scheduledTick) {
      clearTimeout(this.scheduledTick);
      this.scheduledTick = null;
    }
    this.closeConfig();
  };

  CityWarController.prototype.prunePending = function (now) {
    for (var key in this.pending) {
      if (!Object.prototype.hasOwnProperty.call(this.pending, key)) continue;
      if (this.pending[key] <= now) delete this.pending[key];
    }
    if (this.repairUntil && this.repairUntil <= now) {
      this.repairingId = '';
      this.repairUntil = 0;
    }
  };

  CityWarController.prototype.setPauseReason = function (reason) {
    if (this.pauseReason === reason) return;
    this.pauseReason = reason;
    if (reason) log('pause ' + reason);
    else log('resume');
    this.refreshMenuButton();
  };

  CityWarController.prototype.disableAuto = function (reason) {
    this.enabled = false;
    this.pending = Object.create(null);
    this.speedPending = Object.create(null);
    this.repairingId = '';
    this.repairUntil = 0;
    this.busyUntil = 0;
    this.pauseReason = reason || '';
    this.lastError = '';
    this.lastMenuLabel = '';
    if (this.scheduledTick) {
      clearTimeout(this.scheduledTick);
      this.scheduledTick = null;
    }
    this.refreshMenuButton();
    this.refreshConfig();
    log('auto off' + (reason ? ' (' + reason + ')' : ''));
  };

  CityWarController.prototype.tick = function () {
    var app = this.app;
    if (!this.enabled || !app || app.appActive === false) return;
    var now = Date.now();
    this.prunePending(now);
    if (now < this.busyUntil || this.loadingApi || this.repairingId) return;
    if (apiRetryAt && now < apiRetryAt) return;
    this.loadingApi = true;
    var self = this;
    loadApi().then(function (api) {
      self.loadingApi = false;
      self.api = api;
      if (!self.enabled) return;
      if (Date.now() < self.busyUntil || self.repairingId) return;
      try {
        self.run(api, Date.now());
      } catch (e) {
        self.fail('run', e);
      }
    }).catch(function (e) {
      self.loadingApi = false;
      self.lastError = String(e);
      self.setPauseReason('API');
      log('api load error ' + e);
    });
  };

  CityWarController.prototype.refreshSelections = function (worldModelMgr, attackTargets, defenseTargets) {
    var assemblyCityId = num(safe(function () {
      return worldModelMgr.assembleCityId;
    }, 0), 0);
    var assemblyTarget = findCity(attackTargets, assemblyCityId);

    if (!this.attackPinned) {
      if (assemblyTarget) this.attackCityId = assemblyCityId;
      else if (!findCity(attackTargets, this.attackCityId)) this.attackCityId = 0;
    } else if (!findCity(attackTargets, this.attackCityId)) {
      this.attackCityId = assemblyTarget ? assemblyCityId : 0;
      this.attackPinned = false;
    }
    if (!this.attackPinned && !this.attackCityId && attackTargets.length > 0) {
      this.attackCityId = num(attackTargets[0].cityId, 0);
    }

    if (this.defenseCityId && !findCity(defenseTargets, this.defenseCityId)) {
      this.defenseCityId = 0;
      this.defensePinned = false;
    }
    if (!this.defensePinned && !this.defenseCityId && defenseTargets.length > 0) {
      this.defenseCityId = num(defenseTargets[0].cityId, 0);
    }

    if (this.objective === OBJECTIVE_ATTACK && !this.attackCityId && this.defenseCityId) {
      this.objective = OBJECTIVE_DEFENSE;
    }
    if (this.objective === OBJECTIVE_DEFENSE && !this.defenseCityId && this.attackCityId) {
      this.objective = OBJECTIVE_ATTACK;
    }
  };

  CityWarController.prototype.run = function (api, now) {
    if (!api.worldManager.inst || !api.worldManager.inst.worldModelMgr) {
      this.setPauseReason('API');
      log('api missing world manager');
      return;
    }
    var worldModelMgr = api.worldManager.inst.worldModelMgr;
    var myGuildIdx = num(safe(function () {
      return api.warUtil.myGuildIndex();
    }, 0), 0);
    if (!myGuildIdx) {
      this.setPauseReason('NO_GUILD');
      return;
    }
    var attackTargets = collectDeclaredTargets(worldModelMgr, myGuildIdx);
    var defenseTargets = collectDefenseTargets(worldModelMgr, myGuildIdx);
    this.refreshSelections(worldModelMgr, attackTargets, defenseTargets);

    var warModel = api.bs && api.bs.model && api.bs.model.war;
    if (!warModel || !warModel.myFleetMap || typeof warModel.myFleetMap.get !== 'function') {
      this.setPauseReason('API');
      log('api missing war model');
      return;
    }
    var allItems = api.bs && api.bs.model && api.bs.model.allItems;
    if (!allItems || typeof allItems.getItemNum !== 'function') {
      this.setPauseReason('API');
      log('api missing all items');
      return;
    }

    this.ensureRepairConfig(api);

    if (this.processSpeedActions(api, warModel, now)) return;
    if (this.processRepairRuby(api, warModel, now)) return;
    if (this.repairDamaged(api, worldModelMgr, warModel, now)) return;

    if (!attackTargets.length && !defenseTargets.length) {
      this.setPauseReason('NO_TARGET');
      return;
    }

    if (this.objective === OBJECTIVE_DEFENSE) {
      var defenseCity = findCity(defenseTargets, this.defenseCityId);
      if (!defenseCity) {
        this.setPauseReason('NO_DEFENSE_TARGET');
        return;
      }
      this.applyFleets(api, defenseCity, false, NaN, worldModelMgr, now);
      return;
    }

    if (this.objective !== OBJECTIVE_ATTACK) {
      this.setPauseReason('NO_OBJECTIVE');
      return;
    }

    if (!safe(function () {
      return worldModelMgr.isWarTime();
    }, false)) {
      this.setPauseReason('NOT_WAR');
      return;
    }
    if (safe(function () {
      return api.warUtil.isUniteWorldsForbidTime();
    }, false)) {
      this.setPauseReason('UNITE');
      return;
    }
    var target = findCity(attackTargets, this.attackCityId);
    if (!target) {
      this.setPauseReason('NO_DECLARED');
      return;
    }
    var worldMap = api.worldManager.inst.worldMap;
    if (!worldMap || typeof worldMap.calCityDistance !== 'function') {
      this.setPauseReason('API');
      log('api missing world map');
      return;
    }
    var petrol = num(safe(function () {
      return allItems.getItemNum(api.items.PETROL_ITEM_ID);
    }, NaN), NaN);
    if (!isFinite(petrol)) {
      this.setPauseReason('API');
      log('api missing petrol item ' + api.items.PETROL_ITEM_ID);
      return;
    }
    this.applyFleets(api, target, true, petrol, worldModelMgr, now);
  };

  CityWarController.prototype.repairDamaged = function (api, worldModelMgr, warModel, now) {
    var states = api.protocol && api.protocol.FleetState || {};
    var idleState = num(states.IDLE, 1);
    var candidates = collectEligibleFleets(worldModelMgr, warModel, [idleState], 0, this.pending, now, false);
    for (var i = 0; i < candidates.length; i++) {
      var candidate = candidates[i];
      if (!candidate.needsRepair) continue;
      if (!this.shipRepair(candidate.buildingId).repair) continue;
      if (num(candidate.fleet.state, idleState) !== idleState) continue;
      this.requestRepair(api, candidate, now);
      return true;
    }
    return false;
  };

  CityWarController.prototype.applyFleets = function (api, target, isAttack, petrol, worldModelMgr, now) {
    var targetCityId = num(target.cityId, 0);
    if (targetCityId <= 0) {
      this.setPauseReason('NO_OBJECTIVE');
      return;
    }
    var warModel = api.bs.model.war;
    var states = fleetStatesFor(api);
    var candidates = collectEligibleFleets(worldModelMgr, warModel, states, targetCityId, this.pending, now, true);
    var fleets = [];
    for (var i = 0; i < candidates.length; i++) {
      var candidate = candidates[i];
      if (candidate.broken) continue;
      if (num(candidate.troop.cityId, 0) === targetCityId) continue;
      fleets.push(candidate.troop);
    }
    if (!fleets.length) {
      this.setPauseReason('NO_FLEET');
      return;
    }
    var perFleet = 0;
    if (isAttack) {
      var cost = calculateCost(api.warUtil, api.worldManager.inst.worldMap, targetCityId);
      if (!cost) {
        this.setPauseReason('API');
        return;
      }
      var count = Math.min(fleets.length, affordableFleetCount(petrol, cost.perFleet));
      if (count <= 0) {
        this.disableAuto('NO_PETROL');
        return;
      }
      fleets = fleets.slice(0, count);
      perFleet = cost.perFleet;
    }
    this.send(api, targetCityId, fleets, perFleet, now, isAttack);
  };

  CityWarController.prototype.processSpeedActions = function (api, warModel, now) {
    if (!this.useSpeedRuby) return false;
    var fleetMap = warModel.myFleetMap;
    var states = api.protocol && api.protocol.FleetState || {};
    var movingState = num(states.MOVING, 2);
    var speedCost = warParam(api, '行军加速消耗', 0);
    var speedRuby = rubyNum(api);
    var maxTimes = normalizeSpeedTimes(this.repairConfig.speedTimes);
    var ids = Object.keys(this.speedPending).sort(function (a, b) {
      var diff = shipIndex(a) - shipIndex(b);
      return diff !== 0 ? diff : a.localeCompare(b);
    });
    for (var i = 0; i < ids.length; i++) {
      var id = ids[i];
      var record = this.speedPending[id];
      if (!record) continue;
      var movingFleet = fleetMap.get(id);
      if (!movingFleet) {
        delete this.speedPending[id];
        continue;
      }
      if (num(movingFleet.state, -1) !== movingState) {
        if (now - num(record.createdAt, now) > SPEED_MOVE_GRACE_MS) delete this.speedPending[id];
        continue;
      }
      if (record.nextAt && record.nextAt > now) continue;
      if (num(record.count, 0) >= maxTimes) {
        delete this.speedPending[id];
        log('speed ruby done ' + id + ' ' + maxTimes + '/' + maxTimes);
        continue;
      }
      if (!isFinite(speedRuby) || speedRuby < Math.max(0, speedCost)) {
        delete this.speedPending[id];
        log('speed ruby skip no ruby have=' + speedRuby + ' need=' + speedCost);
        continue;
      }
      var endTs = num(movingFleet.moveEndTs, 0);
      if (!(endTs > 0)) {
        delete this.speedPending[id];
        continue;
      }
      if (record.lastEndTs && endTs >= record.lastEndTs) {
        if (record.lastSentAt && now - record.lastSentAt > SPEED_END_WAIT_MS) {
          delete this.speedPending[id];
          log('speed ruby stop no decrease ' + id + ' endTs=' + endTs);
        } else {
          record.nextAt = now + SPEED_RUBY_GAP_MS;
        }
        continue;
      }
      if (num(record.attempts, 0) >= SPEED_RUBY_MAX_ATTEMPTS) {
        delete this.speedPending[id];
        log('speed ruby stop attempts ' + id);
        continue;
      }
      record.attempts = num(record.attempts, 0) + 1;
      record.lastSentAt = now;
      record.lastEndTs = endTs;
      record.nextAt = now + SPEED_RUBY_RETRY_MS;
      if (this.sendSpeedUpFleet(api, id, now, record, endTs, speedCost, maxTimes)) return true;
    }
    return false;
  };

  CityWarController.prototype.sendSpeedUpFleet = function (api, buildingId, now, record, endTs, cost, maxTimes) {
    var self = this;
    try {
      var msg = api.newMsg('SpeedUpFleetRequest', {
        buildingId: buildingId
      });
      this.busyUntil = now + SEND_COOLDOWN_MS;
      api.network.instance.sendMessage(msg, function () {
        self.actionCount++;
        self.busyUntil = Date.now() + RESPONSE_COOLDOWN_MS;
        self.lastError = '';
        record.count = num(record.count, 0) + 1;
        record.lastEndTs = endTs;
        record.attempts = 0;
        record.lastSentAt = Date.now();
        record.nextAt = Date.now() + SPEED_RUBY_GAP_MS;
        log('speed ruby fleet ' + buildingId + ' ' + record.count + '/' + maxTimes + ' cost=' + cost);
      });
      log('send speed ruby fleet ' + buildingId + ' ' + (num(record.count, 0) + 1) + '/' + maxTimes + ' cost=' + cost);
      return true;
    } catch (e) {
      this.busyUntil = now + ERROR_COOLDOWN_MS;
      this.lastError = String(e);
      if (num(record.attempts, 0) >= SPEED_RUBY_MAX_ATTEMPTS) {
        delete this.speedPending[buildingId];
        log('speed ruby stop send error ' + buildingId + ' ' + e);
      } else {
        record.nextAt = now + SPEED_RUBY_RETRY_MS;
        log('speed ruby error ' + e);
      }
      return false;
    }
  };

  CityWarController.prototype.manualRepair = function (buildingId) {
    var api = this.api;
    if (!api) {
      log('manual repair api missing');
      return;
    }
    var warModel = api.bs && api.bs.model && api.bs.model.war;
    var fleet = warModel && warModel.myFleetMap && warModel.myFleetMap.get ? warModel.myFleetMap.get(buildingId) : null;
    if (!fleet) {
      log('manual repair no fleet ' + buildingId);
      return;
    }
    var states = api.protocol && api.protocol.FleetState || {};
    var idleState = num(states.IDLE, 1);
    var repairingState = num(states.REPAIRING, 4);
    var state = num(fleet.state, idleState);
    if (state === repairingState) {
      log('manual repair already repairing ' + buildingId);
      return;
    }
    if (state !== idleState) {
      log('manual repair not idle ' + buildingId + ' state=' + state);
      return;
    }
    var maxDura = num(fleet.maxDura, 0);
    var durability = num(fleet.durability, 0);
    if (!(maxDura > 0 && durability < maxDura)) {
      log('manual repair not damaged ' + buildingId);
      return;
    }
    if (this.repairingId) return;
    var candidate = {
      buildingId: String(buildingId),
      fleet: fleet,
      troop: fleet,
      needsRepair: true,
      broken: false,
      power: num(fleet.power, 0)
    };
    this.requestRepair(api, candidate, Date.now(), true);
  };

  CityWarController.prototype.processRepairRuby = function (api, warModel, now) {
    var ids = Object.keys(this.repairRubyPending);
    for (var i = 0; i < ids.length; i++) {
      var id = ids[i];
      if (!this.repairRubyPending[id]) continue;
      if (this.tryRepairRuby(api, id, now)) return true;
    }
    return false;
  };

  CityWarController.prototype.queueRepairRuby = function (api, buildingId) {
    if (!api) return;
    var id = String(buildingId || '');
    if (!id) return;
    if (!this.shipRepair(id).repairRuby) return;
    if (this.repairRubyPending[id]) return;
    var self = this;
    this.repairRubyPending[id] = {
      nextAt: Date.now() + REPAIR_RUBY_POLL_MS,
      deadline: Date.now() + REPAIR_RUBY_WAIT_MS,
      attempts: 0
    };
    function poll() {
      if (!self.repairRubyPending[id]) return;
      self.tryRepairRuby(api, id, Date.now());
      if (self.repairRubyPending[id]) setTimeout(poll, REPAIR_RUBY_POLL_MS);
    }
    setTimeout(poll, REPAIR_RUBY_POLL_MS);
  };

  CityWarController.prototype.tryRepairRuby = function (api, buildingId, now) {
    var id = String(buildingId || '');
    var record = this.repairRubyPending[id];
    if (!record) return false;
    if (record.nextAt && record.nextAt > now) return false;
    if (!this.shipRepair(id).repairRuby) {
      delete this.repairRubyPending[id];
      return false;
    }
    var warModel = api && api.bs && api.bs.model && api.bs.model.war;
    var fleet = warModel && warModel.myFleetMap && warModel.myFleetMap.get ? warModel.myFleetMap.get(id) : null;
    if (!fleet) {
      delete this.repairRubyPending[id];
      return false;
    }
    var states = api.protocol && api.protocol.FleetState || {};
    var state = num(fleet.state, -1);
    if (state === num(states.IDLE, 1)) {
      delete this.repairRubyPending[id];
      return false;
    }
    if (state !== num(states.REPAIRING, 4)) {
      record.attempts = num(record.attempts, 0) + 1;
      if (now >= record.deadline || record.attempts > 10) {
        delete this.repairRubyPending[id];
        log('repair ruby wait timeout ' + id);
        return false;
      }
      record.nextAt = now + REPAIR_RUBY_POLL_MS;
      return false;
    }
    var endTs = num(fleet.repairing && fleet.repairing.endTs, 0);
    var remain = endTs - serverNow(api);
    if (!(remain > 0)) {
      delete this.repairRubyPending[id];
      return false;
    }
    if (now < this.busyUntil) {
      record.nextAt = now + REPAIR_RUBY_POLL_MS;
      return false;
    }
    var minutes = Math.max(1, Math.ceil(remain / 60));
    var speedType = num(safe(function () {
      return api.protocol.SpeedUpType.SPEED_FLEET;
    }, 4), 4);
    var cost = num(safe(function () {
      return api.warUtil.speedUpCostRuby(speedType, minutes);
    }, NaN), NaN);
    var ruby = rubyNum(api);
    if (!isFinite(cost) || !isFinite(ruby) || ruby < cost) {
      log('repair ruby skip ' + id + ' have=' + ruby + ' need=' + cost);
      delete this.repairRubyPending[id];
      return false;
    }
    var self = this;
    try {
      var speedCost = num(safe(function () {
        return api.protocol.SpeedUpCost.SPEED_UP_RUBY;
      }, 1), 1);
      var msg = api.newMsg('SpeedUpRepairRequest', {
        buildingId: id,
        speedUp: {
          type: speedCost,
          useNum: 0
        }
      });
      this.busyUntil = now + SEND_COOLDOWN_MS;
      api.network.instance.sendMessage(msg, function () {
        self.busyUntil = Date.now() + RESPONSE_COOLDOWN_MS;
        self.actionCount++;
        self.setPauseReason('');
        log('repair ruby fleet ' + id + ' cost=' + cost);
      });
      delete this.repairRubyPending[id];
      log('send repair ruby ' + id + ' cost=' + cost);
      return true;
    } catch (e) {
      delete this.repairRubyPending[id];
      this.busyUntil = now + ERROR_COOLDOWN_MS;
      this.lastError = String(e);
      log('repair ruby error ' + e);
      return false;
    }
  };

  CityWarController.prototype.requestRepair = function (api, candidate, now, manual) {
    if (this.repairingId) return;
    var buildingId = candidate.buildingId;
    var self = this;
    this.repairingId = buildingId;
    this.repairUntil = now + PENDING_MS;
    this.busyUntil = now + SEND_COOLDOWN_MS;
    this.setPauseReason('REPAIR');
    try {
      var msg = api.newMsg('FleetRepairParamRequest', {
        buildingId: buildingId
      });
      api.network.instance.sendMessage(msg, function (resp) {
        if (self.repairingId !== buildingId) return;
        self.repairingId = '';
        self.repairUntil = 0;
        self.busyUntil = Date.now() + RESPONSE_COOLDOWN_MS;
        var unitCost = num(resp && resp.unitRepairCost, 1);
        var missing = Math.max(1, num(candidate.fleet.maxDura, 0) - num(candidate.fleet.durability, 0));
        var fullCost = Math.max(1, Math.ceil(missing * unitCost));
        var minCost = Math.max(1, Math.ceil(unitCost));
        var itemId = api.constants && api.constants.DURABY_ITEM;
        var have = itemId ? num(api.bs.model.allItems.getItemNum(itemId), 0) : 0;
        if (!itemId || have < minCost) {
          log('repair no petrol ' + buildingId + ' need ' + fullCost + ' have ' + have);
          if (manual) self.setPauseReason('NO_PETROL');
          else self.disableAuto('NO_PETROL');
          return;
        }
        var repair = api.newMsg('RepairFleetRequest', {
          buildingId: buildingId
        });
        api.network.instance.sendMessage(repair, function () {
          self.busyUntil = Date.now() + RESPONSE_COOLDOWN_MS;
          self.actionCount++;
          self.setPauseReason('');
          log('repair fleet ' + buildingId + (manual ? ' manual' : ''));
          self.queueRepairRuby(api, buildingId);
        });
      });
      log('repair check ' + buildingId + (manual ? ' manual' : ''));
    } catch (e) {
      this.repairingId = '';
      this.repairUntil = 0;
      this.busyUntil = now + ERROR_COOLDOWN_MS;
      this.setPauseReason('ERROR');
      this.lastError = String(e);
      log('repair error ' + e);
    }
  };

  CityWarController.prototype.send = function (api, targetCityId, fleets, perFleet, now, isAttack) {
    var ids = [];
    for (var i = 0; i < fleets.length; i++) {
      var buildingId = fleets[i].buildingId ? String(fleets[i].buildingId) : '';
      if (!buildingId) continue;
      ids.push(buildingId);
      this.pending[buildingId] = now + PENDING_MS;
    }
    if (!ids.length) return;
    this.busyUntil = now + SEND_COOLDOWN_MS;
    var self = this;
    if (this.useSpeedRuby) {
      for (var k = 0; k < ids.length; k++) {
        if (!this.shipRepair(ids[k]).speedRuby) continue;
        this.speedPending[ids[k]] = {
          createdAt: now,
          count: 0,
          lastEndTs: 0,
          lastSentAt: 0,
          nextAt: 0,
          attempts: 0
        };
      }
    }
    var verb = isAttack ? 'attack' : 'defense';
    try {
      var msg = api.newMsg('MoveFleetsToCityRequest', {
        buildingId: ids,
        cityId: targetCityId
      });
      api.network.instance.sendMessage(msg, function () {
        self.actionCount++;
        self.busyUntil = Date.now() + RESPONSE_COOLDOWN_MS;
        self.lastError = '';
        log(verb + ' city ' + targetCityId + ' fleets ' + ids.length);
      });
      this.setPauseReason('');
      log('send ' + verb + ' city ' + targetCityId + ' fleets ' + ids.length + ' per ' + perFleet);
    } catch (e) {
      for (var j = 0; j < ids.length; j++) {
        delete this.pending[ids[j]];
        delete this.speedPending[ids[j]];
      }
      this.busyUntil = now + ERROR_COOLDOWN_MS;
      this.setPauseReason('ERROR');
      this.lastError = String(e);
      log(verb + ' error ' + e);
    }
  };

  CityWarController.prototype.fail = function (phase, error) {
    this.lastError = String(error);
    this.busyUntil = Date.now() + ERROR_COOLDOWN_MS;
    this.setPauseReason('ERROR');
    log(phase + ' error ' + error);
  };

  CityWarController.prototype.toggle = function () {
    this.enabled = !this.enabled;
    this.pending = Object.create(null);
    this.speedPending = Object.create(null);
    this.repairingId = '';
    this.repairUntil = 0;
    this.busyUntil = 0;
    this.pauseReason = '';
    this.lastError = '';
    this.lastMenuLabel = '';
    this.refreshMenuButton();
    this.refreshConfig();
    log('auto ' + (this.enabled ? 'on' : 'off'));
    if (this.enabled) {
      var self = this;
      if (this.scheduledTick) clearTimeout(this.scheduledTick);
      this.scheduledTick = setTimeout(function () {
        self.scheduledTick = null;
        self.tick();
      }, 150);
    }
  };

  CityWarController.prototype.cityName = function (cityId) {
    var id = num(cityId, 0);
    if (!id) return '';
    if (this.api && this.api.worldManager && this.api.worldManager.inst && this.api.worldManager.inst.worldModelMgr) {
      var city = safe(function () {
        return this.api.worldManager.inst.worldModelMgr.getCityModel(id);
      }.bind(this), null);
      if (city && city.cityName) return String(city.cityName);
    }
    return '#' + id;
  };

  CityWarController.prototype.ensureRepairConfig = function (api) {
    if (this.repairConfigLoaded) return true;
    api = api || this.api;
    var storage = api && api.bs && api.bs.storage;
    if (!storage || !storage._id) return false;
    var raw = null;
    try {
      raw = storage.getPrivateJsonCookie ? storage.getPrivateJsonCookie(REPAIR_CONFIG_KEY, null) : null;
    } catch (e) {
    }
    if (raw == null) {
      try {
        var text = storage.getPrivateCookie ? storage.getPrivateCookie(REPAIR_CONFIG_KEY) : null;
        if (text) raw = JSON.parse(text);
      } catch (e) {
      }
    }
    var loaded = normalizeRepairConfig(raw);
    for (var id in this.repairConfig.ships) {
      if (!Object.prototype.hasOwnProperty.call(this.repairConfig.ships, id)) continue;
      if (!loaded.ships[id]) loaded.ships[id] = this.repairConfig.ships[id];
    }
    this.repairConfig = loaded;
    this.repairConfigLoaded = true;
    log('repair config loaded ships=' + Object.keys(this.repairConfig.ships).length);
    return true;
  };

  CityWarController.prototype.saveRepairConfig = function () {
    var storage = this.api && this.api.bs && this.api.bs.storage;
    if (!storage || typeof storage.setPrivateCookie !== 'function') return;
    try {
      storage.setPrivateCookie(REPAIR_CONFIG_KEY, this.repairConfig);
    } catch (e) {
      log('repair config save error ' + e);
    }
  };

  CityWarController.prototype.shipRepair = function (buildingId) {
    var id = buildingId ? String(buildingId) : '';
    if (!id) return normalizeRepairEntry(null);
    var entry = this.repairConfig.ships[id];
    if (!entry) {
      entry = normalizeRepairEntry(null);
      this.repairConfig.ships[id] = entry;
    }
    return entry;
  };

  CityWarController.prototype.repairShips = function (api) {
    var out = [];
    var seen = Object.create(null);
    var worldModelMgr = api && api.worldManager && api.worldManager.inst && api.worldManager.inst.worldModelMgr;
    var warModel = api && api.bs && api.bs.model && api.bs.model.war;
    if (worldModelMgr && warModel && warModel.myFleetMap) {
      var troops = safe(function () {
        return listOf(worldModelMgr.getOwnAllTroop());
      }, []);
      for (var i = 0; i < troops.length; i++) {
        var troop = troops[i];
        if (!troop || !troop.buildingId) continue;
        var troopId = String(troop.buildingId);
        if (seen[troopId]) continue;
        seen[troopId] = true;
        var fleet = safe(function () {
          return warModel.myFleetMap.get(troopId);
        }, null);
        out.push({
          buildingId: troopId,
          index: num(troop.index, shipIndex(troopId)),
          troop: troop,
          fleet: fleet,
          power: fleetPower(fleet)
        });
      }
    }
    if (warModel && warModel.myFleetMap && typeof warModel.myFleetMap.forEach === 'function') {
      warModel.myFleetMap.forEach(function (fleet, id) {
        var fleetId = id ? String(id) : '';
        if (!fleetId || seen[fleetId]) return;
        seen[fleetId] = true;
        out.push({
          buildingId: fleetId,
          index: shipIndex(fleetId),
          troop: null,
          fleet: fleet,
          power: fleetPower(fleet)
        });
      });
    }
    if (!out.length) {
      for (var j = 0; j < DEFAULT_SHIP_IDS.length; j++) {
        out.push({
          buildingId: DEFAULT_SHIP_IDS[j],
          index: j + 1,
          troop: null,
          fleet: null,
          power: NaN
        });
      }
    }
    out.sort(function (a, b) {
      if (a.index !== b.index) return a.index - b.index;
      return a.buildingId.localeCompare(b.buildingId);
    });
    return out;
  };

  CityWarController.prototype.cycleShipRepair = function (buildingId) {
    var id = buildingId ? String(buildingId) : '';
    if (!id) return;
    var entry = this.shipRepair(id);
    entry.repair = !entry.repair;
    this.saveRepairConfig();
    this.busyUntil = 0;
    this.setPauseReason('');
    this.lastMenuLabel = '';
    this.refreshMenuButton();
    this.refreshConfig();
    log('ship repair ' + id + ' ' + (entry.repair ? 'on' : 'off'));
  };

  CityWarController.prototype.cycleShipRepairRuby = function (buildingId) {
    var id = buildingId ? String(buildingId) : '';
    if (!id) return;
    var entry = this.shipRepair(id);
    entry.repairRuby = !entry.repairRuby;
    if (!entry.repairRuby) delete this.repairRubyPending[id];
    this.saveRepairConfig();
    this.busyUntil = 0;
    this.setPauseReason('');
    this.lastMenuLabel = '';
    this.refreshMenuButton();
    this.refreshConfig();
    log('ship repair ruby ' + id + ' ' + (entry.repairRuby ? 'on' : 'off'));
  };

  CityWarController.prototype.cycleShipSpeed = function (buildingId) {
    var id = buildingId ? String(buildingId) : '';
    if (!id) return;
    var entry = this.shipRepair(id);
    entry.speedRuby = !entry.speedRuby;
    if (!entry.speedRuby) delete this.speedPending[id];
    this.saveRepairConfig();
    this.lastMenuLabel = '';
    this.refreshMenuButton();
    this.refreshConfig();
    log('ship speed ' + id + ' ' + (entry.speedRuby ? 'on' : 'off'));
  };

  CityWarController.prototype.changeSpeedTimes = function (delta) {
    this.repairConfig.speedTimes = normalizeSpeedTimes(num(this.repairConfig.speedTimes, SPEED_RUBY_DEFAULT) + num(delta, 0));
    this.saveRepairConfig();
    this.lastMenuLabel = '';
    this.refreshMenuButton();
    this.refreshConfig();
    log('speed times ' + this.repairConfig.speedTimes);
  };

  CityWarController.prototype.menuLabel = function () {
    var state = this.enabled ? 'BẬT' : 'TẮT';
    if (this.enabled) {
      var isDefense = this.objective === OBJECTIVE_DEFENSE;
      var cityId = isDefense ? this.defenseCityId : this.attackCityId;
      var name = shortName(this.cityName(cityId), 13);
      state += ' · ' + (isDefense ? 'THỦ ' : 'ĐÁNH ') + (name || '?');
      if (this.useSpeedRuby) state += ' · TỐC x' + normalizeSpeedTimes(this.repairConfig.speedTimes);
    }
    if (this.pauseReason) state += ' (' + this.pauseReason + ')';
    return 'AUTO THÀNH TRÌ: ' + state;
  };

  CityWarController.prototype.refreshMenuButton = function () {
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

  CityWarController.prototype.attachMenuButton = function () {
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
    var y = app && typeof app.getMenuButtonY === 'function' ? app.getMenuButtonY('citywar') : -18;
    var w = app && typeof app.getUiWidth === 'function' ? app.getUiWidth() - 40 : 620;
    var btn = app.makeButton(panel, this.menuLabel(), 0, y, w, 88, function () {
      self.openConfig();
    }, { fontSize: 24, lineHeight: 29, radius: 18, wrap: true, variant: this.enabled ? 'on' : 'default' });
    this.menuButton = btn;
    this.lastMenuLabel = '';
    this.refreshMenuButton();
  };

  CityWarController.prototype.openConfig = function () {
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
    this.configView = 'targets';
    this.defensePage = 0;
    this.refreshConfig();
    if (this.configTimer) clearInterval(this.configTimer);
    this.configTimer = setInterval(function () {
      if (app && app.pointerDown) return;
      if (self.configRoot && self.configRoot.node && self.configRoot.node.isValid) self.refreshConfig();
    }, 1500);
    loadApi().then(function (api) {
      self.api = api;
      self.ensureRepairConfig(api);
      if (self.configRoot && self.configRoot.node && self.configRoot.node.isValid) self.refreshConfig();
    }).catch(function (e) {
      log('config api error ' + e);
    });
  };

  CityWarController.prototype.closeConfig = function () {
    if (this.configTimer) {
      clearInterval(this.configTimer);
      this.configTimer = null;
    }
    if (this.configRoot && this.configRoot.node && this.configRoot.node.isValid) {
      this.configRoot.node.destroy();
    }
    this.configRoot = null;
  };

  CityWarController.prototype.selectAttackCity = function (cityId) {
    var id = num(cityId, 0);
    if (id <= 0) return;
    this.attackCityId = id;
    this.attackPinned = true;
    this.objective = OBJECTIVE_ATTACK;
    this.busyUntil = 0;
    this.setPauseReason('');
    this.lastMenuLabel = '';
    this.refreshMenuButton();
    this.refreshConfig();
    log('select attack ' + id);
  };

  CityWarController.prototype.selectDefenseCity = function (cityId) {
    var id = num(cityId, 0);
    if (id <= 0) return;
    this.defenseCityId = id;
    this.defensePinned = true;
    this.objective = OBJECTIVE_DEFENSE;
    this.busyUntil = 0;
    this.setPauseReason('');
    this.lastMenuLabel = '';
    this.refreshMenuButton();
    this.refreshConfig();
    log('select defense ' + id);
  };

  CityWarController.prototype.setObjective = function (objective) {
    if (objective !== OBJECTIVE_ATTACK && objective !== OBJECTIVE_DEFENSE) return;
    this.objective = objective;
    this.busyUntil = 0;
    this.setPauseReason('');
    this.lastMenuLabel = '';
    this.refreshMenuButton();
    this.refreshConfig();
    log('objective ' + objective);
  };

  CityWarController.prototype.toggleSpeedRuby = function () {
    this.useSpeedRuby = !this.useSpeedRuby;
    if (!this.useSpeedRuby) this.speedPending = Object.create(null);
    this.lastMenuLabel = '';
    this.refreshMenuButton();
    this.refreshConfig();
    log('ruby speed ' + (this.useSpeedRuby ? 'on' : 'off'));
  };

  CityWarController.prototype.rowLabel = function (city, selected, withCounts) {
    var name = shortName(city.cityName || ('#' + num(city.cityId, 0)), 26);
    var label = (selected ? '✓ ' : '○ ') + name + ' L' + num(city.level, 0);
    if (withCounts) {
      var atk = num(city.priorityAtkFleetNum, 0) + num(city.attackFleetNum, 0);
      var def = num(city.priorityDefFleetNum, 0) + num(city.defenceFleetNum, 0);
      label += ' ' + atk + '/' + def;
    }
    return label;
  };

  CityWarController.prototype.addRow = function (root, text, y, onClick) {
    var app = this.app;
    var pw = uiWidth(app);
    var selected = String(text).charAt(0) === '✓';
    return app.makeButton(root, text, 0, y, pw - 40, 64, onClick, {
      fontSize: 21, lineHeight: 25, radius: 14, wrap: true, variant: selected ? 'on' : 'default'
    });
  };

  CityWarController.prototype.refreshConfig = function () {
    var app = this.app;
    var root = this.configRoot;
    if (!app || !root || !root.node || !root.node.isValid) return;
    clearNode(root.node);

    var api = this.api;
    if (api) this.ensureRepairConfig(api);
    if (this.configView === 'shipList') {
      this.refreshShipList(root, api);
      return;
    }
    if (this.configView === 'ship') {
      this.refreshShipConfig(root, api);
      return;
    }

    var attackTargets = [];
    var defenseTargets = [];
    if (api && api.worldManager && api.worldManager.inst && api.worldManager.inst.worldModelMgr) {
      var worldModelMgr = api.worldManager.inst.worldModelMgr;
      var myGuildIdx = num(safe(function () {
        return api.warUtil.myGuildIndex();
      }, 0), 0);
      if (myGuildIdx) {
        attackTargets = collectDeclaredTargets(worldModelMgr, myGuildIdx);
        defenseTargets = collectDefenseTargets(worldModelMgr, myGuildIdx);
        this.refreshSelections(worldModelMgr, attackTargets, defenseTargets);
      }
    }

    var self = this;
    var Color = this.engine.Color;
    var pw = uiWidth(app);
    var ph = uiHeight(app);
    var innerW = pw - 40;
    var halfW = Math.floor((innerW - 16) / 2);
    var halfX = Math.floor(halfW / 2) + 8;
    var soft = new Color(175, 200, 232, 255);
    var cyan = new Color(120, 225, 255, 255);

    app.makeLabel(root.node, 'CHỌN MỤC TIÊU', 32, cyan, -20, ph / 2 - 64, pw - 180, 52, { lineHeight: 38 });
    app.makeButton(root.node, 'X', pw / 2 - 48, ph / 2 - 48, 64, 64, function () {
      self.closeConfig();
    }, { variant: 'close', fontSize: 30, radius: 18 });

    app.makeButton(root.node, 'AUTO: ' + (this.enabled ? 'BẬT' : 'TẮT'), 0, ph / 2 - 144, innerW, 68, function () {
      self.toggle();
    }, { fontSize: 28, lineHeight: 34, radius: 18, variant: this.enabled ? 'on' : 'default' });

    app.makeButton(root.node, (this.objective === OBJECTIVE_ATTACK ? '✓ ' : '') + 'TẤN CÔNG', -halfX, ph / 2 - 224, halfW, 62, function () {
      self.setObjective(OBJECTIVE_ATTACK);
    }, { fontSize: 23, radius: 16, variant: this.objective === OBJECTIVE_ATTACK ? 'tabOn' : 'secondary' });
    app.makeButton(root.node, (this.objective === OBJECTIVE_DEFENSE ? '✓ ' : '') + 'PHÒNG THỦ', halfX, ph / 2 - 224, halfW, 62, function () {
      self.setObjective(OBJECTIVE_DEFENSE);
    }, { fontSize: 23, radius: 16, variant: this.objective === OBJECTIVE_DEFENSE ? 'tabOn' : 'secondary' });

    app.makeButton(root.node, 'CẤU HÌNH TÀU · TĂNG TỐC x' + normalizeSpeedTimes(this.repairConfig.speedTimes), 0, ph / 2 - 300, innerW, 64, function () {
      self.shipPage = 0;
      self.configView = 'shipList';
      self.refreshConfig();
    }, { fontSize: 23, radius: 16, variant: 'secondary' });

    app.makeLabel(root.node, 'Cấu hình tàu: sửa thường bằng xăng, tùy chọn Ruby rút ngắn, mỗi tàu riêng.', 18, soft, 0, ph / 2 - 368, innerW, 48, {
      wrap: true, lineHeight: 23
    });

    app.makeLabel(root.node, 'DANH SÁCH TẤN CÔNG', 20, cyan, 0, ph / 2 - 418, innerW, 36, { lineHeight: 26 });
    if (!attackTargets.length) {
      app.makeLabel(root.node, api ? 'Chưa có đảo đã tuyên chiến' : 'Đang tải...', 20, soft, 0, ph / 2 - 482, innerW, 44, {
        lineHeight: 26
      });
    } else {
      for (var i = 0; i < attackTargets.length && i < 3; i++) {
        (function (city) {
          var cityId = num(city.cityId, 0);
          self.addRow(root.node, self.rowLabel(city, self.attackCityId === cityId, true), ph / 2 - 482 - i * 76, function () {
            self.selectAttackCity(cityId);
          });
        })(attackTargets[i]);
      }
    }

    app.makeLabel(root.node, 'DANH SÁCH PHÒNG THỦ', 20, cyan, 0, ph / 2 - 701, innerW, 36, { lineHeight: 26 });
    if (!defenseTargets.length) {
      app.makeLabel(root.node, api ? 'Chưa có đảo bị clan khác tấn công' : 'Đang tải...', 20, soft, 0, ph / 2 - 763, innerW, 44, {
        lineHeight: 26
      });
    } else {
      var pages = Math.max(1, Math.ceil(defenseTargets.length / CONFIG_PAGE_SIZE));
      if (this.defensePage >= pages) this.defensePage = pages - 1;
      if (this.defensePage < 0) this.defensePage = 0;
      var start = this.defensePage * CONFIG_PAGE_SIZE;
      var visible = defenseTargets.slice(start, start + CONFIG_PAGE_SIZE);
      for (var j = 0; j < visible.length; j++) {
        (function (city) {
          var cityId = num(city.cityId, 0);
          self.addRow(root.node, self.rowLabel(city, self.defenseCityId === cityId, false), ph / 2 - 763 - j * 76, function () {
            self.selectDefenseCity(cityId);
          });
        })(visible[j]);
      }
      if (pages > 1) {
        app.makeButton(root.node, '‹', -130, -ph / 2 + 170, 64, 56, function () {
          self.defensePage = Math.max(0, self.defensePage - 1);
          self.refreshConfig();
        }, { fontSize: 32, radius: 16, variant: 'secondary' });
        app.makeButton(root.node, '›', 130, -ph / 2 + 170, 64, 56, function () {
          self.defensePage = Math.min(pages - 1, self.defensePage + 1);
          self.refreshConfig();
        }, { fontSize: 32, radius: 16, variant: 'secondary' });
        app.makeLabel(root.node, (this.defensePage + 1) + '/' + pages, 22, soft, 0, -ph / 2 + 170, 160, 40, { lineHeight: 28 });
      }
    }

    app.makeLabel(root.node, 'Chỉ hiện đảo đã tuyên chiến/đang bị tấn công. Mọi tàu đủ điều kiện đi theo mục tiêu chung.', 18, soft, 0, -ph / 2 + 102, innerW, 50, {
      wrap: true, lineHeight: 23
    });
    if (this.pauseReason) {
      app.makeLabel(root.node, 'Trạng thái: ' + this.pauseReason, 19, soft, 0, -ph / 2 + 44, innerW, 46, {
        wrap: true, lineHeight: 24
      });
    }
  };

  CityWarController.prototype.shipDuraText = function (ship) {
    var fleet = ship && ship.fleet;
    if (!fleet) return 'DUR ?/?';
    return 'DUR ' + num(fleet.durability, 0) + '/' + num(fleet.maxDura, 0);
  };

  CityWarController.prototype.shipStateText = function (fleet, api) {
    if (!fleet) return '?';
    var states = api && api.protocol && api.protocol.FleetState || {};
    var state = num(fleet.state, -1);
    if (state === num(states.IDLE, 1)) return 'RẢNH';
    if (state === num(states.MOVING, 2)) return 'DI CHUYỂN';
    if (state === num(states.REPAIRING, 4)) return 'ĐANG SỬA';
    if (state === num(states.QUEUING, 5)) return 'XẾP HÀNG';
    return '?';
  };

  CityWarController.prototype.repairRemainText = function (api, fleet) {
    if (!fleet || !fleet.repairing) return '';
    var remain = num(fleet.repairing.endTs, 0) - serverNow(api);
    if (!(remain > 0)) return '';
    return formatDuration(remain);
  };

  CityWarController.prototype.shipSummaryText = function (ship) {
    var entry = this.shipRepair(ship.buildingId);
    return this.shipDuraText(ship) + ' · SỬA THƯỜNG ' + (entry.repair ? 'BẬT' : 'TẮT') + ' · TỐC ' + (entry.speedRuby ? 'BẬT' : 'TẮT');
  };

  CityWarController.prototype.refreshShipList = function (root, api) {
    var app = this.app;
    if (!app || !root) return;
    var self = this;
    var Color = this.engine.Color;
    var cyan = new Color(120, 225, 255, 255);
    var soft = new Color(175, 200, 232, 255);
    var pw = uiWidth(app);
    var ph = uiHeight(app);
    var innerW = pw - 40;
    app.makeLabel(root.node, 'CẤU HÌNH TÀU', 32, cyan, -20, ph / 2 - 64, pw - 180, 52, { lineHeight: 38 });
    app.makeButton(root.node, 'X', pw / 2 - 48, ph / 2 - 48, 64, 64, function () {
      self.closeConfig();
    }, { variant: 'close', fontSize: 30, radius: 18 });
    app.makeButton(root.node, '‹ QUAY LẠI', -205, ph / 2 - 134, 210, 56, function () {
      self.configView = 'targets';
      self.refreshConfig();
    }, { fontSize: 20, radius: 16, variant: 'secondary' });

    var ships = this.repairShips(api);
    var pages = Math.max(1, Math.ceil(ships.length / SHIP_PAGE_SIZE));
    if (this.shipPage >= pages) this.shipPage = pages - 1;
    if (this.shipPage < 0) this.shipPage = 0;
    var start = this.shipPage * SHIP_PAGE_SIZE;
    var visible = ships.slice(start, start + SHIP_PAGE_SIZE);
    for (var i = 0; i < visible.length; i++) {
      (function (ship, row) {
        var y = ph / 2 - 212 - row * 125;
        app.makeButton(root.node, shipLabel(ship.buildingId) + ' · LỰC CHIẾN ' + powerText(ship.power), 0, y, innerW, 72, function () {
          self.selectedShipId = ship.buildingId;
          self.configView = 'ship';
          self.refreshConfig();
        }, { fontSize: 24, lineHeight: 29, radius: 16, wrap: true, variant: 'secondary' });
        app.makeLabel(root.node, self.shipSummaryText(ship), 18, soft, 0, y - 57, innerW - 20, 32, {
          wrap: true, lineHeight: 22
        });
      })(visible[i], i);
    }
    if (pages > 1) {
      app.makeButton(root.node, '‹', -130, -30, 64, 58, function () {
        self.shipPage = Math.max(0, self.shipPage - 1);
        self.refreshConfig();
      }, { fontSize: 32, radius: 16, variant: 'secondary' });
      app.makeButton(root.node, '›', 130, -30, 64, 58, function () {
        self.shipPage = Math.min(pages - 1, self.shipPage + 1);
        self.refreshConfig();
      }, { fontSize: 32, radius: 16, variant: 'secondary' });
      app.makeLabel(root.node, 'Trang ' + (this.shipPage + 1) + '/' + pages, 22, soft, 0, -30, 180, 40, { lineHeight: 28 });
    }

    var speedW = innerW - 128 - 24;
    var sideX = speedW / 2 + 12 + 32;
    var speedY = -ph / 2 + 460;
    app.makeButton(root.node, 'TĂNG TỐC DI CHUYỂN: ' + (this.useSpeedRuby ? 'BẬT' : 'TẮT') + ' · x' + normalizeSpeedTimes(this.repairConfig.speedTimes), 0, speedY, speedW, 64, function () {
      self.toggleSpeedRuby();
    }, { fontSize: 21, lineHeight: 25, radius: 16, variant: this.useSpeedRuby ? 'on' : 'default' });
    app.makeButton(root.node, '-', -sideX, speedY, 64, 64, function () {
      self.changeSpeedTimes(-1);
    }, { fontSize: 32, radius: 16, variant: 'secondary' });
    app.makeButton(root.node, '+', sideX, speedY, 64, 64, function () {
      self.changeSpeedTimes(1);
    }, { fontSize: 32, radius: 16, variant: 'secondary' });

    var ruby = rubyNum(api);
    var dura = NaN;
    if (api && api.constants && api.constants.DURABY_ITEM) {
      dura = num(safe(function () {
        return api.bs.model.allItems.getItemNum(api.constants.DURABY_ITEM);
      }, NaN), NaN);
    }
    app.makeLabel(root.node, 'Ruby: ' + (isFinite(ruby) ? ruby : '?') + ' · Xăng sửa: ' + (isFinite(dura) ? dura : '?'), 20, soft, 0, -ph / 2 + 382, innerW, 36, {
      lineHeight: 26
    });
    app.makeLabel(root.node, 'Chọn tàu để cấu hình sửa thường và tăng tốc riêng. Sửa thường chỉ dùng xăng; tăng tốc di chuyển dùng Ruby.', 18, soft, 0, -ph / 2 + 320, innerW, 52, {
      wrap: true, lineHeight: 23
    });
    app.makeLabel(root.node, 'Quyền tăng tốc lưu theo tài khoản; công tắc tăng tốc tổng chỉ có hiệu lực trong phiên.', 18, soft, 0, -ph / 2 + 256, innerW, 52, {
      wrap: true, lineHeight: 23
    });
    if (this.pauseReason) {
      app.makeLabel(root.node, 'Trạng thái: ' + this.pauseReason, 19, soft, 0, -ph / 2 + 204, innerW, 46, {
        wrap: true, lineHeight: 24
      });
    }
  };

  CityWarController.prototype.refreshShipConfig = function (root, api) {
    var app = this.app;
    if (!app || !root) return;
    var self = this;
    var Color = this.engine.Color;
    var cyan = new Color(120, 225, 255, 255);
    var soft = new Color(175, 200, 232, 255);
    var pw = uiWidth(app);
    var ph = uiHeight(app);
    var innerW = pw - 40;
    var ships = this.repairShips(api);
    var ship = null;
    for (var i = 0; i < ships.length; i++) {
      if (ships[i].buildingId === this.selectedShipId) {
        ship = ships[i];
        break;
      }
    }
    if (!ship) {
      this.configView = 'shipList';
      this.refreshShipList(root, api);
      return;
    }
    var entry = this.shipRepair(ship.buildingId);
    app.makeLabel(root.node, shipLabel(ship.buildingId), 32, cyan, -20, ph / 2 - 64, pw - 180, 52, { lineHeight: 38 });
    app.makeButton(root.node, 'X', pw / 2 - 48, ph / 2 - 48, 64, 64, function () {
      self.closeConfig();
    }, { variant: 'close', fontSize: 30, radius: 18 });
    app.makeButton(root.node, '‹ DANH SÁCH', -205, ph / 2 - 134, 210, 56, function () {
      self.configView = 'shipList';
      self.refreshConfig();
    }, { fontSize: 20, radius: 16, variant: 'secondary' });
    app.makeLabel(root.node, 'LỰC CHIẾN ' + powerText(ship.power), 22, cyan, 0, ph / 2 - 198, innerW, 36, {
      lineHeight: 28
    });

    var repairRemain = this.repairRemainText(api, ship.fleet);
    var maxDura = num(ship.fleet && ship.fleet.maxDura, 0);
    var durability = num(ship.fleet && ship.fleet.durability, 0);
    var damaged = maxDura > 0 && durability < maxDura;
    var stateText = repairRemain ? 'ĐANG SỬA THƯỜNG ' + repairRemain : this.shipStateText(ship.fleet, api);
    app.makeLabel(root.node, this.shipDuraText(ship) + ' · TRẠNG THÁI: ' + stateText, 20, soft, 0, ph / 2 - 256, innerW, 58, {
      wrap: true, lineHeight: 25
    });

    var actionY = ph / 2 - 338;
    var manualLabel = repairRemain ? 'ĐANG SỬA THƯỜNG ' + repairRemain : (damaged ? 'SỬA THƯỜNG NGAY (XĂNG)' : 'SỬA THƯỜNG (XĂNG): TÀU ĐẦY');
    app.makeButton(root.node, manualLabel, 0, actionY, innerW, 66, function () {
      self.manualRepair(ship.buildingId);
    }, { fontSize: 22, lineHeight: 26, radius: 16, wrap: true, variant: 'secondary' });
    app.makeButton(root.node, 'TỰ ĐỘNG SỬA (XĂNG): ' + (entry.repair ? 'BẬT' : 'TẮT'), 0, actionY - 78, innerW, 66, function () {
      self.cycleShipRepair(ship.buildingId);
    }, { fontSize: 22, lineHeight: 26, radius: 16, variant: entry.repair ? 'on' : 'default' });
    app.makeButton(root.node, 'TĂNG TỐC SỬA (RUBY): ' + (entry.repairRuby ? 'BẬT' : 'TẮT'), 0, actionY - 156, innerW, 66, function () {
      self.cycleShipRepairRuby(ship.buildingId);
    }, { fontSize: 22, lineHeight: 26, radius: 16, variant: entry.repairRuby ? 'on' : 'default' });
    app.makeButton(root.node, 'TĂNG TỐC DI CHUYỂN (RUBY): ' + (entry.speedRuby ? 'BẬT' : 'TẮT'), 0, actionY - 234, innerW, 66, function () {
      self.cycleShipSpeed(ship.buildingId);
    }, { fontSize: 22, lineHeight: 26, radius: 16, variant: entry.speedRuby ? 'on' : 'default' });

    app.makeLabel(root.node, 'SỬA THƯỜNG tự chạy theo thời gian, chỉ dùng xăng. TỰ ĐỘNG SỬA tự bấm sửa thường khi tàu hỏng.', 18, soft, 0, -ph / 2 + 512, innerW, 54, {
      wrap: true, lineHeight: 24
    });
    app.makeLabel(root.node, 'TĂNG TỐC SỬA: sửa thường xong mới dùng Ruby rút ngắn. TĂNG TỐC DI CHUYỂN: dùng Ruby khi tàu đang đi.', 18, soft, 0, -ph / 2 + 446, innerW, 54, {
      wrap: true, lineHeight: 24
    });
    app.makeLabel(root.node, 'Tắt các mục không loại tàu khỏi mục tiêu đánh/thủ.', 18, soft, 0, -ph / 2 + 390, innerW, 36, {
      lineHeight: 24
    });

    var ruby = rubyNum(api);
    var dura = NaN;
    if (api && api.constants && api.constants.DURABY_ITEM) {
      dura = num(safe(function () {
        return api.bs.model.allItems.getItemNum(api.constants.DURABY_ITEM);
      }, NaN), NaN);
    }
    app.makeLabel(root.node, 'Ruby: ' + (isFinite(ruby) ? ruby : '?') + ' · Xăng sửa: ' + (isFinite(dura) ? dura : '?'), 20, soft, 0, -ph / 2 + 332, innerW, 36, {
      lineHeight: 26
    });
    app.makeLabel(root.node, 'Cấu hình được lưu theo tài khoản.', 18, soft, 0, -ph / 2 + 290, innerW, 30, {
      lineHeight: 24
    });
    if (this.pauseReason) {
      app.makeLabel(root.node, 'Trạng thái: ' + this.pauseReason, 19, soft, 0, -ph / 2 + 240, innerW, 46, {
        wrap: true, lineHeight: 24
      });
    }
  };

  function hookMenu(app, controller) {
    if (!app) return;
    if (!app.__qolCityWarMenuHooked) {
      app.__qolCityWarMenuHooked = true;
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
      if (typeof originalVisible === 'function' && !app.__qolCityWarVisibleHooked) {
        app.__qolCityWarVisibleHooked = true;
        app.setMenuVisible = function (visible) {
          if (!visible) controller.closeConfig();
          return originalVisible.call(this, visible);
        };
      }
    }
    controller.attachMenuButton();
  }

  function install(app, engine) {
    try {
      if (!app || app.__qolCityWarInstalled) return app && app.__qolCityWar;
      app.__qolCityWarInstalled = true;
      var controller = new CityWarController(app, engine);
      app.__qolCityWar = controller;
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
    CITY_STATE_BATTLING: CITY_STATE_BATTLING,
    OBJECTIVE_ATTACK: OBJECTIVE_ATTACK,
    OBJECTIVE_DEFENSE: OBJECTIVE_DEFENSE,
    normalizeRepairEntry: normalizeRepairEntry,
    normalizeRepairConfig: normalizeRepairConfig,
    powerText: powerText,
    collectDeclaredTargets: collectDeclaredTargets,
    collectDefenseTargets: collectDefenseTargets,
    collectOwnCities: collectOwnCities,
    collectEligibleFleets: collectEligibleFleets,
    collectIdleFleets: collectIdleFleets,
    calculateCost: calculateCost,
    affordableFleetCount: affordableFleetCount,
    findCity: findCity
  });

  return {
    setters: [],
    execute: function () {
    }
  };
});
