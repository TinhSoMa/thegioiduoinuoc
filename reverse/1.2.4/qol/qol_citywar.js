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
  var SPEED_MOVE_GRACE_MS = 30000;
  var REPAIR_RUBY_POLL_MS = 400;
  var REPAIR_RUBY_WAIT_MS = 5000;
  var OFFWORLD_SYNC_MS = 10000;
  var OFFWORLD_RETRY_MS = 15000;
  var OFFWORLD_ASK_TIMEOUT_MS = 8000;
  var OFFWORLD_MAP_RETRY_MS = 30000;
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
    'chunks:///_virtual/GameConstants.ts',
    'chunks:///_virtual/FactoryUtil.ts',
    'chunks:///_virtual/ScenarioUitls.ts'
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
        constants: mods[7] && mods[7].GameConstants,
        factoryUtil: mods[8] && mods[8].FactoryUtil,
        scenarioUtils: mods[9] && mods[9].ScenarioUtils
      };
      if (!api.warUtil || !api.bs || !api.worldManager || !api.network || !api.newMsg || !api.protocol || !api.items || !api.constants || !api.factoryUtil) {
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

  function hasOwn(obj, key) {
    return !!obj && Object.prototype.hasOwnProperty.call(obj, key);
  }

  function hasLiveWorld(inst) {
    if (!inst || !inst.worldModelMgr || !inst.worldMap) return false;
    if (typeof inst.worldMap.calCityDistance !== 'function') return false;
    if (hasOwn(inst.worldMap, '_cityId2GridIdx') && !inst.worldMap._cityId2GridIdx) return false;
    return true;
  }

  function createWorldCache() {
    return {
      cities: new Map(),
      declarations: [],
      assembleCityId: 0,
      warStartTime: 0,
      warEndTime: 0,
      chipGrids: Object.create(null),
      geometry: null,
      ready: false,
      infoLoaded: false,
      declLoaded: false,
      infoSyncedAt: 0,
      declSyncedAt: 0,
      infoRetryAt: 0,
      declRetryAt: 0,
      infoErrorAt: 0,
      declErrorAt: 0,
      infoLogged: false,
      declLogged: false,
      mapLoading: false,
      mapLoadingAt: 0,
      mapRetryAt: 0,
      mapErrorAt: 0
    };
  }

  function declarationSnapshot(raw) {
    return {
      attackGuildIdx: num(raw && raw.attackGuildIdx, 0),
      defenceGuildIdx: num(raw && raw.defenceGuildIdx, 0),
      cityId: num(raw && raw.cityId, 0)
    };
  }

  function mergeCitySnapshot(raw, previous, myGuildIdx) {
    if (!raw) return previous || null;
    var id = num(raw.cityId, 0);
    if (id <= 0) id = num(raw.id, 0);
    if (id <= 0) return previous || null;
    var city = previous ? {
      cityId: previous.cityId,
      id: previous.id,
      cityName: previous.cityName,
      level: previous.level,
      state: previous.state,
      guildIdx: previous.guildIdx,
      attackFleetNum: previous.attackFleetNum,
      defenceFleetNum: previous.defenceFleetNum,
      priorityAtkFleetNum: previous.priorityAtkFleetNum,
      priorityDefFleetNum: previous.priorityDefFleetNum,
      gridIdx: previous.gridIdx,
      battlePoints: previous.battlePoints
    } : {
      cityId: id,
      id: String(id),
      cityName: '',
      level: 0,
      state: 0,
      guildIdx: 0,
      attackFleetNum: 0,
      defenceFleetNum: 0,
      priorityAtkFleetNum: 0,
      priorityDefFleetNum: 0,
      gridIdx: 0,
      battlePoints: null
    };
    city.cityId = id;
    city.id = String(id);
    if (typeof raw.cityName === 'string') city.cityName = raw.cityName;
    if (hasOwn(raw, 'level')) city.level = num(raw.level, city.level);
    if (hasOwn(raw, 'state')) city.state = num(raw.state, city.state);
    if (hasOwn(raw, 'guildIdx')) city.guildIdx = num(raw.guildIdx, city.guildIdx);
    if (hasOwn(raw, 'attackFleetNum')) city.attackFleetNum = num(raw.attackFleetNum, city.attackFleetNum);
    if (hasOwn(raw, 'defenceFleetNum')) city.defenceFleetNum = num(raw.defenceFleetNum, city.defenceFleetNum);
    if (hasOwn(raw, 'priorityAtkFleetNum')) city.priorityAtkFleetNum = num(raw.priorityAtkFleetNum, city.priorityAtkFleetNum);
    if (hasOwn(raw, 'priorityDefFleetNum')) city.priorityDefFleetNum = num(raw.priorityDefFleetNum, city.priorityDefFleetNum);
    if (hasOwn(raw, 'gridIdx')) city.gridIdx = num(raw.gridIdx, city.gridIdx);
    if (hasOwn(raw, 'battlePoints')) city.battlePoints = raw.battlePoints;
    city.isMyForce = function () {
      return num(this.guildIdx, 0) === myGuildIdx;
    };
    return city;
  }

  function geometryFromWorldMap(worldMap) {
    if (!worldMap) return null;
    var width = num(worldMap._mapWidth, 0);
    var height = num(worldMap._mapHeight, 0);
    var tileWidth = num(worldMap._tileWidth, 0);
    var tileHeight = num(worldMap._tileHeight, 0);
    var sizeWidth = num(worldMap._mapSize && worldMap._mapSize.width, 0);
    var sizeHeight = num(worldMap._mapSize && worldMap._mapSize.height, 0);
    var offsetX = num(worldMap._mapOffset && worldMap._mapOffset.x, NaN);
    var offsetY = num(worldMap._mapOffset && worldMap._mapOffset.y, NaN);
    if (!(width > 0 && height > 0 && tileWidth > 0 && tileHeight > 0)) return null;
    if (!(sizeWidth > 0 && sizeHeight > 0) || !isFinite(offsetX) || !isFinite(offsetY)) return null;
    var cityGrid = Object.create(null);
    var source = worldMap._cityId2GridIdx;
    if (source && typeof source.forEach === 'function') {
      source.forEach(function (grid, id) {
        var cityId = num(id, 0);
        var gridIdx = num(grid, -1);
        if (cityId > 0 && gridIdx >= 0) cityGrid[cityId] = gridIdx;
      });
    }
    var chipGrids = [];
    var chipData = worldMap._chipMineData;
    if (Array.isArray(chipData)) {
      for (var i = 0; i < chipData.length; i++) {
        var chipGrid = num(chipData[i], -1);
        if (chipGrid >= 0) chipGrids.push(chipGrid);
      }
    }
    return {
      mapWidth: width,
      mapHeight: height,
      tileWidth: tileWidth,
      tileHeight: tileHeight,
      sizeWidth: sizeWidth,
      sizeHeight: sizeHeight,
      offsetX: offsetX,
      offsetY: offsetY,
      cityGrid: cityGrid,
      chipGrids: chipGrids
    };
  }

  function geometryFromMapAsset(asset) {
    var data = asset && asset.json ? asset.json : asset;
    var info = data && data.mapInfo;
    if (!info) return null;
    var width = num(info.width, 0);
    var height = num(info.height, 0);
    var tileWidth = num(info.tileWidth, 0);
    var tileHeight = num(info.tileHeight, 0);
    if (!(width > 0 && height > 0 && tileWidth > 0 && tileHeight > 0)) return null;
    var sizeWidth = width * tileWidth + tileWidth / 2;
    var sizeHeight = height * tileHeight / 2 + tileHeight / 2;
    var cityGrid = Object.create(null);
    var cityInfo = data.cityInfo;
    if (cityInfo) {
      for (var key in cityInfo) {
        if (!hasOwn(cityInfo, key)) continue;
        var entry = cityInfo[key];
        var cityId = num(key, 0);
        if (cityId <= 0 && entry) cityId = num(entry.id, 0);
        var gridIdx = num(entry && entry.gridIdx, -1);
        if (cityId > 0 && gridIdx >= 0) cityGrid[cityId] = gridIdx;
      }
    }
    var chipGrids = [];
    if (Array.isArray(data.chipData)) {
      for (var i = 0; i < data.chipData.length; i++) {
        var chipGrid = num(data.chipData[i], -1);
        if (chipGrid >= 0) chipGrids.push(chipGrid);
      }
    }
    return {
      mapWidth: width,
      mapHeight: height,
      tileWidth: tileWidth,
      tileHeight: tileHeight,
      sizeWidth: sizeWidth,
      sizeHeight: sizeHeight,
      offsetX: -sizeWidth / 2,
      offsetY: -sizeHeight / 2,
      cityGrid: cityGrid,
      chipGrids: chipGrids
    };
  }

  function gridPosition(geometry, gridIdx) {
    if (!geometry) return null;
    var width = num(geometry.mapWidth, 0);
    var idx = num(gridIdx, -1);
    if (!(width > 0) || idx < 0) return null;
    var col = idx % width;
    var row = Math.floor(idx / width);
    var even = row % 2 === 0;
    var x = (even ? col * geometry.tileWidth + geometry.tileWidth / 2 : (col + 1) * geometry.tileWidth) + geometry.offsetX;
    var y = geometry.sizeHeight - (row + 1) * geometry.tileHeight / 2 - geometry.tileHeight / 2 + geometry.offsetY;
    return { x: x, y: y };
  }

  function geometryDistance(geometry, fromCityId, toCityId) {
    if (!geometry || !geometry.cityGrid) return 0;
    var fromGrid = geometry.cityGrid[num(fromCityId, 0)];
    var toGrid = geometry.cityGrid[num(toCityId, 0)];
    if (fromGrid === undefined || toGrid === undefined) return 0;
    var a = gridPosition(geometry, fromGrid);
    var b = gridPosition(geometry, toGrid);
    if (!a || !b) return 0;
    var dx = a.x - b.x;
    var dy = a.y - b.y;
    return Math.sqrt(dx * dx + dy * dy);
  }

  function addChipGrids(target, grids) {
    if (!target || !grids) return;
    if (Array.isArray(grids)) {
      for (var i = 0; i < grids.length; i++) target[String(grids[i])] = true;
    } else if (typeof grids.forEach === 'function') {
      grids.forEach(function (grid, key) {
        var value = typeof grid === 'number' || typeof grid === 'string' ? grid : key;
        target[String(value)] = true;
      });
    }
  }

  function fleetCurrentGrid(fleet, cache) {
    if (!fleet) return 0;
    var grid = num(fleet.curGridIdx, -1);
    if (grid >= 0 && fleet.curGridIdx !== null && fleet.curGridIdx !== undefined && fleet.curGridIdx !== 0) return grid;
    var cityId = num(fleet.cityId, 0);
    if (cityId <= 0) return 0;
    if (cache && cache.geometry && cache.geometry.cityGrid) {
      var mapped = cache.geometry.cityGrid[cityId];
      if (mapped !== undefined) return num(mapped, 0);
    }
    var city = cache && cache.cities ? cache.cities.get(cityId) : null;
    return num(city && city.gridIdx, 0);
  }

  function offworldTroops(api, cache) {
    var warModel = api && api.bs && api.bs.model && api.bs.model.war;
    var fleetMap = warModel && warModel.myFleetMap;
    var out = [];
    if (!fleetMap || typeof fleetMap.forEach !== 'function') return out;
    fleetMap.forEach(function (fleet, key) {
      if (!fleet) return;
      var id = fleet.buildingId ? String(fleet.buildingId) : String(key || '');
      if (!id) return;
      var state = num(fleet.state, 1);
      out.push({
        buildingId: id,
        index: shipIndex(id),
        cityId: num(fleet.cityId, 0),
        state: state,
        troopState: state,
        treasureLootUid: num(fleet.treasureLootUid, 0),
        fleet: fleet,
        getCurGridIdx: function () {
          return fleetCurrentGrid(fleet, cache);
        }
      });
    });
    return out;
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
    this.speedPending = Object.create(null);
    this.speedDone = Object.create(null);
    this.speedState = Object.create(null);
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
    this.worldCache = createWorldCache();
    this.offworldMode = false;
    this.worldListenersBound = false;
    this.worldListeners = {};
    this.infoAskPending = false;
    this.declAskPending = false;
    this.nextInfoSyncAt = 0;
    this.nextDeclSyncAt = 0;
  }

  CityWarController.prototype.bindWorldListeners = function (api) {
    if (this.worldListenersBound) return;
    var net = api && api.network && api.network.instance;
    if (!net || typeof net.addEventListener !== 'function') return;
    this.worldListenersBound = true;
    var self = this;
    var names = ['SCity', 'SCWarDeclaration', 'SCRemoveDeclaration', 'SCCityWarTime', 'SCAssembleCity'];
    for (var i = 0; i < names.length; i++) {
      var name = names[i];
      (function (eventName) {
        var handler = function (msg) {
          try {
            self.onWorldEvent(eventName, msg);
          } catch (e) {
            log('world event error ' + eventName + ' ' + e);
          }
        };
        self.worldListeners[eventName] = handler;
        try {
          net.addEventListener(eventName, handler, self);
        } catch (e) {
          log('world listen error ' + eventName + ' ' + e);
        }
      })(name);
    }
  };

  CityWarController.prototype.syncCacheFromLive = function (api, worldModelMgr, worldMap, myGuildIdx) {
    var cache = this.worldCache;
    cache.ready = false;
    if (worldModelMgr) {
      try {
        var cityModels = worldModelMgr._cityModels;
        if (cityModels && typeof cityModels.forEach === 'function') {
          cityModels.forEach(function (raw, id) {
            var cityId = num(id, 0);
            if (cityId <= 0 && raw) cityId = num(raw.cityId, 0);
            if (cityId <= 0 && raw) cityId = num(raw.id, 0);
            if (cityId <= 0 || !raw) return;
            var previous = cache.cities.get(cityId);
            var merged = mergeCitySnapshot({
              cityId: cityId,
              cityName: raw.cityName,
              level: raw.level,
              state: raw.state,
              guildIdx: raw.guildIdx,
              attackFleetNum: raw.attackFleetNum,
              defenceFleetNum: raw.defenceFleetNum,
              priorityAtkFleetNum: raw.priorityAtkFleetNum,
              priorityDefFleetNum: raw.priorityDefFleetNum,
              gridIdx: raw.gridIdx,
              battlePoints: raw.battlePoints
            }, previous, myGuildIdx);
            if (merged) cache.cities.set(cityId, merged);
          });
        }
      } catch (e) {
        log('live city cache error ' + e);
      }
      try {
        if (Array.isArray(worldModelMgr._declareArray)) {
          var declarations = [];
          for (var i = 0; i < worldModelMgr._declareArray.length; i++) {
            declarations.push(declarationSnapshot(worldModelMgr._declareArray[i]));
          }
          cache.declarations = declarations;
        }
        if (worldModelMgr.assembleCityId !== undefined) cache.assembleCityId = num(worldModelMgr.assembleCityId, 0);
        if (worldModelMgr.warStartTime !== undefined) cache.warStartTime = num(worldModelMgr.warStartTime, 0);
        if (worldModelMgr.warEndTime !== undefined) cache.warEndTime = num(worldModelMgr.warEndTime, 0);
      } catch (e) {
        log('live declaration cache error ' + e);
      }
      try {
        var chipModelMap = worldModelMgr._chipMineMap;
        if (chipModelMap && typeof chipModelMap.forEach === 'function') {
          chipModelMap.forEach(function (value, key) {
            if (key !== undefined && key !== null) cache.chipGrids[String(key)] = true;
          });
        }
      } catch (e) {
        log('live chip cache error ' + e);
      }
      cache.infoLoaded = true;
      cache.declLoaded = true;
    }
    var geometry = geometryFromWorldMap(worldMap);
    if (geometry) {
      cache.geometry = geometry;
      addChipGrids(cache.chipGrids, geometry.chipGrids);
      cache.mapRetryAt = 0;
    }
    cache.ready = !!(cache.infoLoaded && cache.declLoaded);
  };

  CityWarController.prototype.applyCityList = function (list, myGuildIdx, api) {
    if (!Array.isArray(list)) return;
    var cache = this.worldCache;
    for (var i = 0; i < list.length; i++) {
      var raw = list[i];
      if (!raw) continue;
      var id = num(raw.id, num(raw.cityId, 0));
      if (id <= 0) continue;
      var merged = mergeCitySnapshot(raw, cache.cities.get(id), myGuildIdx);
      if (!merged) continue;
      if (!merged.cityName && api && api.warUtil && typeof api.warUtil.cityCfg === 'function') {
        var cfg = safe(function () {
          return api.warUtil.cityCfg(id);
        }, null);
        if (cfg) {
          if (cfg.name) merged.cityName = String(cfg.name);
          if (!(merged.level > 0)) merged.level = num(cfg.level, merged.level);
        }
      }
      cache.cities.set(id, merged);
    }
  };

  CityWarController.prototype.onWorldEvent = function (name, msg) {
    if (!msg) return;
    var cache = this.worldCache;
    var api = this.api;
    var myGuildIdx = num(safe(function () {
      return api.warUtil.myGuildIndex();
    }, 0), 0);
    if (name === 'SCity') {
      this.applyCityList(msg.cities, myGuildIdx, api);
      cache.infoSyncedAt = Date.now();
      return;
    }
    if (name === 'SCWarDeclaration') {
      if (Array.isArray(msg.declarations)) {
        for (var i = 0; i < msg.declarations.length; i++) {
          var declaration = declarationSnapshot(msg.declarations[i]);
          if (declaration.cityId > 0) cache.declarations.push(declaration);
        }
      }
      cache.declSyncedAt = Date.now();
      return;
    }
    if (name === 'SCRemoveDeclaration') {
      if (msg.all) {
        cache.declarations = [];
        cache.assembleCityId = 0;
      } else if (msg.declaration) {
        var target = declarationSnapshot(msg.declaration);
        if (target.cityId && !target.attackGuildIdx && !target.defenceGuildIdx) {
          for (var j = cache.declarations.length - 1; j >= 0; j--) {
            if (cache.declarations[j].cityId === target.cityId) cache.declarations.splice(j, 1);
          }
        } else {
          for (var k = 0; k < cache.declarations.length; k++) {
            var current = cache.declarations[k];
            if (current.cityId === target.cityId && current.attackGuildIdx === target.attackGuildIdx && current.defenceGuildIdx === target.defenceGuildIdx) {
              cache.declarations.splice(k, 1);
              break;
            }
          }
        }
      }
      return;
    }
    if (name === 'SCCityWarTime') {
      cache.warStartTime = num(msg.startTime, 0);
      cache.warEndTime = num(msg.endTime, 0);
      return;
    }
    if (name === 'SCAssembleCity') {
      cache.assembleCityId = num(msg.cityId, 0);
    }
  };

  CityWarController.prototype.applyWorldInfo = function (api, response, myGuildIdx) {
    var cache = this.worldCache;
    this.applyCityList(response && response.cities, myGuildIdx, api);
    cache.infoLoaded = true;
    cache.infoSyncedAt = Date.now();
    cache.infoRetryAt = 0;
    cache.infoErrorAt = 0;
    cache.ready = !!(cache.infoLoaded && cache.declLoaded);
    if (!cache.infoLogged) {
      cache.infoLogged = true;
      log('offworld info loaded cities=' + cache.cities.size);
    }
  };

  CityWarController.prototype.applyWarDeclaration = function (response) {
    var cache = this.worldCache;
    if (response && Array.isArray(response.declarations)) {
      var list = [];
      for (var i = 0; i < response.declarations.length; i++) {
        var declaration = declarationSnapshot(response.declarations[i]);
        if (declaration.cityId > 0) list.push(declaration);
      }
      cache.declarations = list;
    }
    if (response) {
      if (response.startTime !== undefined) cache.warStartTime = num(response.startTime, 0);
      if (response.endTime !== undefined) cache.warEndTime = num(response.endTime, 0);
      if (response.assembleCityId !== undefined) cache.assembleCityId = num(response.assembleCityId, 0);
    }
    cache.declLoaded = true;
    cache.declSyncedAt = Date.now();
    cache.declRetryAt = 0;
    cache.declErrorAt = 0;
    cache.ready = !!(cache.infoLoaded && cache.declLoaded);
    if (!cache.declLogged) {
      cache.declLogged = true;
      log('offworld declarations loaded count=' + cache.declarations.length);
    }
  };

  CityWarController.prototype.syncOffworld = function (api, now, myGuildIdx) {
    var cache = this.worldCache;
    var client = api && api.network && api.network.instance && api.network.instance.client;
    if (!client || typeof client.ask !== 'function' || typeof api.newMsg !== 'function') return;
    var self = this;
    if (!this.infoAskPending && now >= this.nextInfoSyncAt && now >= num(cache.infoRetryAt, 0)) {
      this.infoAskPending = true;
      this.nextInfoSyncAt = now + OFFWORLD_SYNC_MS;
      try {
        var infoMsg = api.newMsg('WorldInfoRequest', { screenCenter: { x: 0, y: 0 } });
        Promise.resolve(client.ask(infoMsg, OFFWORLD_ASK_TIMEOUT_MS)).then(function (response) {
          self.infoAskPending = false;
          self.applyWorldInfo(api, response, myGuildIdx);
        }).catch(function (e) {
          self.infoAskPending = false;
          cache.infoRetryAt = Date.now() + OFFWORLD_RETRY_MS;
          if (!cache.infoErrorAt) log('offworld info error ' + e);
          cache.infoErrorAt = Date.now();
        });
      } catch (e) {
        this.infoAskPending = false;
        cache.infoRetryAt = now + OFFWORLD_RETRY_MS;
        if (!cache.infoErrorAt) log('offworld info error ' + e);
        cache.infoErrorAt = now;
      }
    }
    if (!this.declAskPending && now >= this.nextDeclSyncAt && now >= num(cache.declRetryAt, 0)) {
      this.declAskPending = true;
      this.nextDeclSyncAt = now + OFFWORLD_SYNC_MS;
      try {
        var declMsg = api.newMsg('WarDeclarationRequest', {});
        Promise.resolve(client.ask(declMsg, OFFWORLD_ASK_TIMEOUT_MS)).then(function (response) {
          self.declAskPending = false;
          self.applyWarDeclaration(response);
        }).catch(function (e) {
          self.declAskPending = false;
          cache.declRetryAt = Date.now() + OFFWORLD_RETRY_MS;
          if (!cache.declErrorAt) log('offworld declaration error ' + e);
          cache.declErrorAt = Date.now();
        });
      } catch (e) {
        this.declAskPending = false;
        cache.declRetryAt = now + OFFWORLD_RETRY_MS;
        if (!cache.declErrorAt) log('offworld declaration error ' + e);
        cache.declErrorAt = now;
      }
    }
  };

  CityWarController.prototype.scenarioMapName = function (api) {
    var utils = api && api.scenarioUtils;
    if (utils && typeof utils.getMapName === 'function') {
      var name = safe(function () {
        return utils.getMapName();
      }, '');
      if (name) return String(name);
    }
    var inst = api && api.worldManager && api.worldManager.inst;
    var playerInfo = api && api.bs && api.bs.model && api.bs.model.playerInfo;
    var id = num(playerInfo && playerInfo.scenarioId, 0);
    if (id <= 0) id = num(inst && inst.scenarioId, 0);
    if (id <= 0 && utils && typeof utils.getScenarioId === 'function') {
      id = num(safe(function () {
        return utils.getScenarioId();
      }, 0), 0);
    }
    return id > 0 ? 'world_map/world_map' + id : '';
  };

  CityWarController.prototype.ensureOffworldMap = function (api, now) {
    var cache = this.worldCache;
    if (cache.geometry) return;
    if (cache.mapLoading) {
      if (!cache.mapLoadingAt || now - cache.mapLoadingAt < OFFWORLD_ASK_TIMEOUT_MS) return;
      cache.mapLoading = false;
      cache.mapLoadingAt = 0;
      cache.mapRetryAt = now + OFFWORLD_MAP_RETRY_MS;
      if (!cache.mapErrorAt) log('offworld map load timeout');
      cache.mapErrorAt = now;
      return;
    }
    if (now < num(cache.mapRetryAt, 0)) return;
    if (!cache.infoLoaded) return;
    var res = api && api.bs && api.bs.res;
    if (!res || typeof res.load !== 'function') {
      cache.mapRetryAt = now + OFFWORLD_MAP_RETRY_MS;
      if (!cache.mapErrorAt) log('offworld map missing resource manager');
      cache.mapErrorAt = now;
      return;
    }
    var path = this.scenarioMapName(api);
    if (!path) {
      cache.mapRetryAt = now + OFFWORLD_MAP_RETRY_MS;
      if (!cache.mapErrorAt) log('offworld map missing path');
      cache.mapErrorAt = now;
      return;
    }
    var self = this;
    cache.mapLoading = true;
    cache.mapLoadingAt = now;
    try {
      res.load(path, function (err, asset) {
        cache.mapLoading = false;
        cache.mapLoadingAt = 0;
        if (err) {
          cache.mapRetryAt = Date.now() + OFFWORLD_MAP_RETRY_MS;
          if (!cache.mapErrorAt) log('offworld map load error ' + (err.message || err));
          cache.mapErrorAt = Date.now();
          return;
        }
        var geometry = geometryFromMapAsset(asset);
        if (!geometry) {
          cache.mapRetryAt = Date.now() + OFFWORLD_MAP_RETRY_MS;
          if (!cache.mapErrorAt) log('offworld map load invalid ' + path);
          cache.mapErrorAt = Date.now();
          return;
        }
        cache.geometry = geometry;
        addChipGrids(cache.chipGrids, geometry.chipGrids);
        cache.mapRetryAt = 0;
        cache.mapErrorAt = 0;
        log('offworld map loaded ' + path + ' cities=' + Object.keys(geometry.cityGrid).length);
      });
    } catch (e) {
      cache.mapLoading = false;
      cache.mapLoadingAt = 0;
      cache.mapRetryAt = now + OFFWORLD_MAP_RETRY_MS;
      if (!cache.mapErrorAt) log('offworld map load error ' + e);
      cache.mapErrorAt = now;
    }
  };

  CityWarController.prototype.createOffworldWorldModelMgr = function (api) {
    var cache = this.worldCache;
    var myGuildIdx = num(safe(function () {
      return api.warUtil.myGuildIndex();
    }, 0), 0);
    return {
      assembleCityId: cache.assembleCityId,
      warStartTime: cache.warStartTime,
      warEndTime: cache.warEndTime,
      isWarTime: function () {
        var now = num(safe(function () {
          return api.bs.timer.getServerTime();
        }, Date.now() / 1000), Date.now() / 1000);
        return now >= cache.warStartTime && now <= cache.warEndTime;
      },
      myDeclareArr: function () {
        var out = [];
        for (var i = 0; i < cache.declarations.length; i++) {
          var item = cache.declarations[i];
          if (item.attackGuildIdx === myGuildIdx || item.defenceGuildIdx === myGuildIdx) out.push(item);
        }
        return out;
      },
      isCityDeclared: function (guildIdx, cityId) {
        for (var i = 0; i < cache.declarations.length; i++) {
          var item = cache.declarations[i];
          if (item.attackGuildIdx === num(guildIdx, 0) && item.cityId === num(cityId, 0)) return item;
        }
        return null;
      },
      getDeclaredGuildIdx: function (cityId) {
        for (var i = 0; i < cache.declarations.length; i++) {
          if (cache.declarations[i].cityId === num(cityId, 0)) return cache.declarations[i].attackGuildIdx;
        }
        return 0;
      },
      getAllDeclaredGuildInCity: function (cityId) {
        var out = [];
        for (var i = 0; i < cache.declarations.length; i++) {
          if (cache.declarations[i].cityId === num(cityId, 0)) out.push(cache.declarations[i]);
        }
        return out;
      },
      getCityModel: function (id) {
        return cache.cities.get(num(id, 0)) || null;
      },
      myCityModels: function () {
        var out = [];
        cache.cities.forEach(function (city) {
          if (city.guildIdx === myGuildIdx) out.push(city);
        });
        return out;
      },
      getOwnAllTroop: function () {
        return offworldTroops(api, cache);
      },
      isChipMine: function (gridIdx) {
        return !!cache.chipGrids[String(num(gridIdx, 0))];
      }
    };
  };

  CityWarController.prototype.createOffworldWorldMap = function (cache) {
    return {
      calCityDistance: function (fromCityId, toCityId) {
        return geometryDistance(cache.geometry, fromCityId, toCityId);
      }
    };
  };

  CityWarController.prototype.contextWorldModelMgr = function (api) {
    if (!api) return null;
    var inst = api.worldManager && api.worldManager.inst;
    if (!inst) return null;
    var now = Date.now();
    var myGuildIdx = num(safe(function () {
      return api.warUtil.myGuildIndex();
    }, 0), 0);
    var liveWorldModelMgr = inst.worldModelMgr;
    var liveWorldMap = inst.worldMap;
    var worldModelMgr;
    var worldMap;
    if (hasLiveWorld(inst)) {
      this.offworldMode = false;
      this.bindWorldListeners(api);
      this.syncCacheFromLive(api, liveWorldModelMgr, liveWorldMap, myGuildIdx);
      worldModelMgr = liveWorldModelMgr;
      worldMap = liveWorldMap;
    } else {
      this.offworldMode = true;
      this.bindWorldListeners(api);
      this.syncOffworld(api, now, myGuildIdx);
      this.ensureOffworldMap(api, now);
      worldModelMgr = this.createOffworldWorldModelMgr(api);
      worldMap = this.createOffworldWorldMap(this.worldCache);
    }
    this.activeWorldModelMgr = worldModelMgr;
    this.activeWorldMap = worldMap;
    return worldModelMgr;
  };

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
    this.speedDone = Object.create(null);
    this.speedState = Object.create(null);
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
      self.bindWorldListeners(api);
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
    var inst = api.worldManager && api.worldManager.inst;
    if (!inst) {
      this.setPauseReason('API');
      log('api missing world manager');
      return;
    }
    var myGuildIdx = num(safe(function () {
      return api.warUtil.myGuildIndex();
    }, 0), 0);
    if (!myGuildIdx) {
      this.setPauseReason('NO_GUILD');
      return;
    }
    var liveWorldModelMgr = inst.worldModelMgr;
    var liveWorldMap = inst.worldMap;
    var isLiveWorld = hasLiveWorld(inst);
    var worldModelMgr = null;
    var worldMap = null;
    if (isLiveWorld) {
      this.offworldMode = false;
      this.bindWorldListeners(api);
      this.syncCacheFromLive(api, liveWorldModelMgr, liveWorldMap, myGuildIdx);
      worldModelMgr = liveWorldModelMgr;
      worldMap = liveWorldMap;
    } else {
      this.offworldMode = true;
      this.bindWorldListeners(api);
      this.syncOffworld(api, now, myGuildIdx);
      worldModelMgr = this.createOffworldWorldModelMgr(api);
      worldMap = this.createOffworldWorldMap(this.worldCache);
      this.ensureOffworldMap(api, now);
    }
    this.activeWorldModelMgr = worldModelMgr;
    this.activeWorldMap = worldMap;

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

    if (this.offworldMode && (!this.worldCache.infoLoaded || !this.worldCache.declLoaded)) {
      this.setPauseReason('SYNC');
      return;
    }

    var attackTargets = collectDeclaredTargets(worldModelMgr, myGuildIdx);
    var defenseTargets = collectDefenseTargets(worldModelMgr, myGuildIdx);
    this.refreshSelections(worldModelMgr, attackTargets, defenseTargets);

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
    if (this.offworldMode && !this.worldCache.geometry) {
      this.ensureOffworldMap(api, now);
      this.setPauseReason('MAP');
      return;
    }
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
      var cost = calculateCost(api.warUtil, this.activeWorldMap, targetCityId);
      if (!cost) {
        this.setPauseReason(this.offworldMode && !this.worldCache.geometry ? 'MAP' : 'API');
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
    var fleetMap = warModel.myFleetMap;
    var states = api.protocol && api.protocol.FleetState || {};
    var movingState = num(states.MOVING, 2);
    var self = this;
    if (fleetMap && typeof fleetMap.forEach === 'function') {
      fleetMap.forEach(function (fleet, key) {
        var id = String(fleet && fleet.buildingId || key || '');
        if (!id || !fleet) return;
        var state = num(fleet.state, -1);
        var seen = self.speedState[id];
        if (state !== movingState) {
          if (seen) {
            seen.moving = false;
            seen.endTs = 0;
          }
          delete self.speedDone[id];
          return;
        }
        var endTs = num(fleet.moveEndTs, 0);
        if (seen && seen.moving && seen.endTs > 0 && endTs > seen.endTs + 5 && self.speedDone[id]) {
          delete self.speedDone[id];
          log('speed ruby new route ' + id + ' endTs=' + endTs);
        }
        if (!seen) seen = self.speedState[id] = { moving: false, endTs: 0 };
        seen.moving = true;
        seen.endTs = endTs;
        if (!self.speedPending[id] && !self.speedDone[id] && self.shipRepair(id).speedRuby) {
          self.speedPending[id] = {
            createdAt: now,
            count: 0,
            lastEndTs: 0,
            lastSentAt: 0,
            nextAt: 0,
            attempts: 0
          };
          log('speed pending watch ' + id + ' observed movement');
        }
      });
    }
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
        delete this.speedDone[id];
        log('speed ruby stop missing fleet ' + id);
        continue;
      }
      var state = num(movingFleet.state, -1);
      if (state !== movingState) {
        if (record.sawMoving) {
          delete this.speedPending[id];
          delete this.speedDone[id];
          log('speed ruby stop left moving ' + id + ' state=' + state);
        } else if (now - num(record.createdAt, now) > SPEED_MOVE_GRACE_MS) {
          delete this.speedPending[id];
          log('speed ruby stop not moving ' + id + ' state=' + state);
        }
        continue;
      }
      record.sawMoving = true;
      if (record.nextAt && record.nextAt > now) continue;
      if (num(record.count, 0) >= maxTimes) {
        delete this.speedPending[id];
        this.speedDone[id] = true;
        log('speed ruby done ' + id + ' ' + maxTimes + '/' + maxTimes);
        continue;
      }
      if (!isFinite(speedRuby) || speedRuby < Math.max(0, speedCost)) {
        delete this.speedPending[id];
        this.speedDone[id] = true;
        log('speed ruby skip no ruby have=' + speedRuby + ' need=' + speedCost);
        continue;
      }
      var endTs = num(movingFleet.moveEndTs, 0);
      if (!(endTs > 0)) {
        if (!record.waitEndLogged) {
          record.waitEndLogged = true;
          log('speed ruby wait endTs ' + id);
        }
        record.nextAt = now + SPEED_RUBY_GAP_MS;
        continue;
      }
      record.waitEndLogged = false;
      if (record.lastEndTs && endTs >= record.lastEndTs) {
        if (record.lastSentAt && now - record.lastSentAt > SPEED_END_WAIT_MS) {
          delete this.speedPending[id];
          this.speedDone[id] = true;
          log('speed ruby stop no decrease ' + id + ' endTs=' + endTs);
        } else {
          record.nextAt = now + SPEED_RUBY_GAP_MS;
        }
        continue;
      }
      if (num(record.attempts, 0) >= SPEED_RUBY_MAX_ATTEMPTS) {
        delete this.speedPending[id];
        this.speedDone[id] = true;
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
        this.speedDone[buildingId] = true;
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
      return api.factoryUtil.speedUpCostRuby(speedType, minutes);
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
    var watching = [];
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
      watching.push(ids[k]);
    }
    log('speed pending watch ' + (watching.length ? watching.join(',') : 'none') + ' target=' + targetCityId + ' fleets=' + ids.length);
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
    this.speedDone = Object.create(null);
    this.speedState = Object.create(null);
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
    var worldModelMgr = this.contextWorldModelMgr(this.api);
    if (worldModelMgr) {
      var city = safe(function () {
        return worldModelMgr.getCityModel(id);
      }, null);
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
    var worldModelMgr = this.contextWorldModelMgr(api);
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
    delete this.speedPending[id];
    delete this.speedDone[id];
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
      state += ' · TỐC x' + normalizeSpeedTimes(this.repairConfig.speedTimes);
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
      self.contextWorldModelMgr(api);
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
    var worldModelMgr = this.contextWorldModelMgr(api);
    if (worldModelMgr) {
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
    app.makeLabel(root.node, 'SỐ LẦN TĂNG TỐC: x' + normalizeSpeedTimes(this.repairConfig.speedTimes), 21, soft, 0, speedY, speedW, 64, {
      lineHeight: 26
    });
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
    app.makeLabel(root.node, 'Mỗi tàu tự bật hoặc tắt Ruby di chuyển; số lần áp dụng cho mỗi lượt di chuyển.', 18, soft, 0, -ph / 2 + 256, innerW, 52, {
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
