System.register([], function (_export, _context) {
  "use strict";

  var TICK_MS = 1000;
  var SEND_COOLDOWN_MS = 1500;
  var RESPONSE_COOLDOWN_MS = 1200;
  var ERROR_COOLDOWN_MS = 3000;
  var PENDING_MS = 6000;
  var API_RETRY_MS = 15000;
  var REPAIR_BLOCK_MS = 30000;
  var CITY_STATE_BATTLING = 2;
  var OBJECTIVE_ATTACK = 'attack';
  var OBJECTIVE_DEFENSE = 'defense';
  var CONFIG_PAGE_SIZE = 4;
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

  function collectEligibleFleets(worldModelMgr, warModel, fleetStates, targetCityId, pending, now, includeTarget, repairBlocked) {
    var states = Array.isArray(fleetStates) ? fleetStates : [fleetStates];
    var troops = safe(function () {
      return listOf(worldModelMgr.getOwnAllTroop());
    }, []);
    var out = [];
    for (var i = 0; i < troops.length; i++) {
      var troop = troops[i];
      if (!troop) continue;
      if (num(troop.treasureLootUid, 0) > 0) continue;
      if (states.indexOf(num(troop.troopState, -1)) < 0) continue;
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
      var durability = num(fleet.durability, 0);
      var maxDura = num(fleet.maxDura, 0);
      var broken = durability <= 0;
      var needsRepair = broken && maxDura > 0;
      if (needsRepair && repairBlocked && repairBlocked[buildingId] && repairBlocked[buildingId] > now) needsRepair = false;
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
    return collectEligibleFleets(worldModelMgr, warModel, [fleetState], targetCityId, pending, now, false, null)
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
    this.repairingId = '';
    this.repairUntil = 0;
    this.repairBlocked = Object.create(null);
    this.noDuraUntil = 0;
    this.configRoot = null;
    this.configTimer = null;
    this.defensePage = 0;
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
    for (var id in this.repairBlocked) {
      if (!Object.prototype.hasOwnProperty.call(this.repairBlocked, id)) continue;
      if (this.repairBlocked[id] <= now) delete this.repairBlocked[id];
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

  CityWarController.prototype.refreshSelections = function (worldModelMgr, attackTargets, ownCities) {
    var assemblyCityId = num(safe(function () {
      return worldModelMgr.assembleCityId;
    }, 0), 0);
    var assemblyTarget = findCity(attackTargets, assemblyCityId);

    if (!this.attackPinned) this.attackCityId = assemblyTarget ? assemblyCityId : 0;
    if (this.attackCityId && !findCity(attackTargets, this.attackCityId)) {
      this.attackCityId = assemblyTarget ? assemblyCityId : 0;
      this.attackPinned = false;
    }
    if (!this.attackPinned && !this.attackCityId && attackTargets.length > 0) {
      this.attackCityId = num(attackTargets[0].cityId, 0);
    }

    if (this.defenseCityId && !findCity(ownCities, this.defenseCityId)) {
      this.defenseCityId = 0;
      this.defensePinned = false;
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
    var ownCities = collectOwnCities(worldModelMgr, myGuildIdx);
    this.refreshSelections(worldModelMgr, attackTargets, ownCities);

    var warModel = api.bs && api.bs.model && api.bs.model.war;
    if (!warModel || !warModel.myFleetMap || typeof warModel.myFleetMap.get !== 'function') {
      this.setPauseReason('API');
      return;
    }
    var allItems = api.bs && api.bs.model && api.bs.model.allItems;
    if (!allItems || typeof allItems.getItemNum !== 'function') {
      this.setPauseReason('API');
      return;
    }

    if (this.objective === OBJECTIVE_DEFENSE) {
      var defenseCity = findCity(ownCities, this.defenseCityId);
      if (!defenseCity) {
        this.setPauseReason('NO_DEFENSE_CITY');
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
      return;
    }
    var petrol = num(safe(function () {
      return allItems.getItemNum(api.items.PETROL_ITEM_ID);
    }, NaN), NaN);
    if (!isFinite(petrol)) {
      this.setPauseReason('API');
      return;
    }
    this.applyFleets(api, target, true, petrol, worldModelMgr, now);
  };

  CityWarController.prototype.applyFleets = function (api, target, isAttack, petrol, worldModelMgr, now) {
    var targetCityId = num(target.cityId, 0);
    if (targetCityId <= 0) {
      this.setPauseReason('NO_OBJECTIVE');
      return;
    }
    var warModel = api.bs.model.war;
    var states = fleetStatesFor(api);
    var candidates = collectEligibleFleets(worldModelMgr, warModel, states, targetCityId, this.pending, now, false, this.repairBlocked);
    var idleState = states.length ? states[0] : 1;
    var i;
    for (i = 0; i < candidates.length; i++) {
      if (candidates[i].needsRepair && num(candidates[i].fleet.state, idleState) === idleState) {
        this.requestRepair(api, candidates[i], now);
        return;
      }
    }
    var fleets = [];
    for (i = 0; i < candidates.length; i++) {
      var candidate = candidates[i];
      if (candidate.broken) continue;
      if (num(candidate.troop.cityId, 0) === targetCityId) continue;
      fleets.push(candidate.troop);
    }
    if (!fleets.length) {
      this.setPauseReason(now < this.noDuraUntil ? 'NO_DURA' : 'NO_FLEET');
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
        this.setPauseReason('NO_PETROL');
        return;
      }
      fleets = fleets.slice(0, count);
      perFleet = cost.perFleet;
    }
    this.send(api, targetCityId, fleets, perFleet, now, isAttack);
  };

  CityWarController.prototype.requestRepair = function (api, candidate, now) {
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
          self.repairBlocked[buildingId] = Date.now() + REPAIR_BLOCK_MS;
          self.noDuraUntil = Date.now() + REPAIR_BLOCK_MS;
          self.setPauseReason('NO_DURA');
          log('repair no dura ' + buildingId + ' need ' + fullCost + ' have ' + have);
          return;
        }
        var repair = api.newMsg('RepairFleetRequest', {
          buildingId: buildingId
        });
        api.network.instance.sendMessage(repair, function () {
          self.busyUntil = Date.now() + RESPONSE_COOLDOWN_MS;
          self.actionCount++;
          self.setPauseReason('');
          log('repair fleet ' + buildingId);
        });
      });
      log('repair check ' + buildingId);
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
      for (var j = 0; j < ids.length; j++) delete this.pending[ids[j]];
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

  CityWarController.prototype.menuLabel = function () {
    var state = this.enabled ? 'BẬT' : 'TẮT';
    if (this.enabled) {
      var isDefense = this.objective === OBJECTIVE_DEFENSE;
      var cityId = isDefense ? this.defenseCityId : this.attackCityId;
      var name = shortName(this.cityName(cityId), 13);
      state += ' · ' + (isDefense ? 'THỦ ' : 'ĐÁNH ') + (name || '?');
      if (this.pauseReason) state += ' (' + this.pauseReason + ')';
    }
    return 'AUTO THÀNH TRÌ: ' + state;
  };

  CityWarController.prototype.refreshMenuButton = function () {
    var btn = this.menuButton;
    if (!btn || !btn.node || !btn.node.isValid || !btn.label) return;
    var label = this.menuLabel();
    if (label === this.lastMenuLabel) return;
    this.lastMenuLabel = label;
    btn.label.string = label;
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
    var btn = app.makeButton(panel, this.menuLabel(), 0, -286, 330, 56, function () {
      self.openConfig();
    });
    if (btn && btn.label) {
      btn.label.fontSize = 18;
      btn.label.lineHeight = 22;
    }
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
    var root = app.makeButton(app.menuRoot, ' ', 0, 0, 360, 600, function () {});
    if (!root || !root.node) return;
    root.node.setSiblingIndex(app.menuRoot.children.length - 1);
    this.configRoot = root;
    this.defensePage = 0;
    this.refreshConfig();
    if (this.configTimer) clearInterval(this.configTimer);
    this.configTimer = setInterval(function () {
      if (self.configRoot && self.configRoot.node && self.configRoot.node.isValid) self.refreshConfig();
    }, 1500);
    loadApi().then(function (api) {
      self.api = api;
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

  CityWarController.prototype.rowLabel = function (city, selected, withCounts) {
    var name = shortName(city.cityName || ('#' + num(city.cityId, 0)), 12);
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
    var btn = app.makeButton(root, text, 0, y, 320, 30, onClick);
    if (btn && btn.label) {
      btn.label.fontSize = 16;
      btn.label.lineHeight = 18;
    }
    return btn;
  };

  CityWarController.prototype.refreshConfig = function () {
    var app = this.app;
    var root = this.configRoot;
    if (!app || !root || !root.node || !root.node.isValid) return;
    clearNode(root.node);

    var api = this.api;
    var attackTargets = [];
    var ownCities = [];
    if (api && api.worldManager && api.worldManager.inst && api.worldManager.inst.worldModelMgr) {
      var worldModelMgr = api.worldManager.inst.worldModelMgr;
      var myGuildIdx = num(safe(function () {
        return api.warUtil.myGuildIndex();
      }, 0), 0);
      if (myGuildIdx) {
        attackTargets = collectDeclaredTargets(worldModelMgr, myGuildIdx);
        ownCities = collectOwnCities(worldModelMgr, myGuildIdx);
        this.refreshSelections(worldModelMgr, attackTargets, ownCities);
      }
    }

    var self = this;
    app.makeLabel(root.node, 'CHỌN MỤC TIÊU', 24, new this.engine.Color(120, 220, 255, 255), 0, 270, 280, 36);
    var close = app.makeButton(root.node, 'X', 150, 270, 44, 44, function () {
      self.closeConfig();
    });
    if (close && close.label) close.label.fontSize = 20;

    var autoBtn = app.makeButton(root.node, 'AUTO: ' + (this.enabled ? 'BẬT' : 'TẮT'), 0, 228, 300, 46, function () {
      self.toggle();
    });
    if (autoBtn && autoBtn.label) {
      autoBtn.label.fontSize = 20;
      autoBtn.label.lineHeight = 24;
    }

    var attackMode = app.makeButton(root.node, (this.objective === OBJECTIVE_ATTACK ? '✓ ' : '') + 'TẤN CÔNG', -80, 184, 150, 40, function () {
      self.setObjective(OBJECTIVE_ATTACK);
    });
    if (attackMode && attackMode.label) attackMode.label.fontSize = 16;
    var defenseMode = app.makeButton(root.node, (this.objective === OBJECTIVE_DEFENSE ? '✓ ' : '') + 'PHÒNG THỦ', 80, 184, 150, 40, function () {
      self.setObjective(OBJECTIVE_DEFENSE);
    });
    if (defenseMode && defenseMode.label) defenseMode.label.fontSize = 16;

    app.makeLabel(root.node, 'DANH SÁCH TẤN CÔNG', 16, new this.engine.Color(150, 185, 225, 255), 0, 144, 320, 24);
    if (!attackTargets.length) {
      app.makeLabel(root.node, api ? 'Chưa có thành đã tuyên chiến' : 'Đang tải...', 15, new this.engine.Color(150, 185, 225, 255), 0, 100, 320, 24);
    } else {
      for (var i = 0; i < attackTargets.length && i < 3; i++) {
        (function (city) {
          var cityId = num(city.cityId, 0);
          self.addRow(root.node, self.rowLabel(city, self.attackCityId === cityId, true), 108 - i * 34, function () {
            self.selectAttackCity(cityId);
          });
        })(attackTargets[i]);
      }
    }

    app.makeLabel(root.node, 'DANH SÁCH PHÒNG THỦ', 16, new this.engine.Color(150, 185, 225, 255), 0, 2, 320, 24);
    if (!ownCities.length) {
      app.makeLabel(root.node, api ? 'Chưa có thành của guild' : 'Đang tải...', 15, new this.engine.Color(150, 185, 225, 255), 0, -40, 320, 24);
    } else {
      var pages = Math.max(1, Math.ceil(ownCities.length / CONFIG_PAGE_SIZE));
      if (this.defensePage >= pages) this.defensePage = pages - 1;
      if (this.defensePage < 0) this.defensePage = 0;
      var start = this.defensePage * CONFIG_PAGE_SIZE;
      var visible = ownCities.slice(start, start + CONFIG_PAGE_SIZE);
      for (var j = 0; j < visible.length; j++) {
        (function (city) {
          var cityId = num(city.cityId, 0);
          self.addRow(root.node, self.rowLabel(city, self.defenseCityId === cityId, false), -34 - j * 34, function () {
            self.selectDefenseCity(cityId);
          });
        })(visible[j]);
      }
      if (pages > 1) {
        var prev = app.makeButton(root.node, '‹', -110, -172, 56, 30, function () {
          self.defensePage = Math.max(0, self.defensePage - 1);
          self.refreshConfig();
        });
        var next = app.makeButton(root.node, '›', 110, -172, 56, 30, function () {
          self.defensePage = Math.min(pages - 1, self.defensePage + 1);
          self.refreshConfig();
        });
        if (prev && prev.label) prev.label.fontSize = 20;
        if (next && next.label) next.label.fontSize = 20;
        app.makeLabel(root.node, (this.defensePage + 1) + '/' + pages, 14, new this.engine.Color(150, 185, 225, 255), 0, -172, 120, 24);
      }
    }

    app.makeLabel(root.node, 'Chọn 1 thành mỗi danh sách. Mục tiêu đang bật nhận tàu rảnh.', 12, new this.engine.Color(150, 185, 225, 255), 0, -218, 330, 34);
    if (this.pauseReason) {
      app.makeLabel(root.node, 'Trạng thái: ' + this.pauseReason, 13, new this.engine.Color(150, 185, 225, 255), 0, -252, 330, 24);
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
    collectDeclaredTargets: collectDeclaredTargets,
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
