System.register([], function (_export, _context) {
  "use strict";

  var CELL_LOCKED = 0;
  var CELL_HALF_LOCKED = 1;
  var CELL_UNLOCKED = 2;
  var ORDER_LIMITED = 1;
  var UISCENE_DUAL_COMBINE = 18;
  var TICK_MS = 100;
  var MERGE_GAP_MS = 0;
  var PRODUCE_MIN_GAP_MS = 100;
  var PRODUCE_RESPONSE_GAP_MS = 0;
  var PRODUCE_CD_MARGIN_MS = 50;
  var API_URLS = [
    'chunks:///_virtual/DualCombineUtil.ts',
    'chunks:///_virtual/BSEntry.ts',
    'chunks:///_virtual/UIManager.ts',
    'chunks:///_virtual/UIDefines.ts'
  ];

  function log(msg) {
    console.log('[QOL-DC] ' + msg);
  }

  function safe(fn, fallback) {
    try {
      return fn();
    } catch (e) {
      return fallback;
    }
  }

  function idOfPiece(piece) {
    if (!piece) return '';
    if (piece.pieceCfgId !== undefined && piece.pieceCfgId !== null && piece.pieceCfgId !== '') return String(piece.pieceCfgId);
    if (piece.pieceId !== undefined && piece.pieceId !== null && piece.pieceId !== '') return String(piece.pieceId);
    return '';
  }

  function idOfCell(cell) {
    return cell && cell.piece ? idOfPiece(cell.piece) : '';
  }

  function cellState(cell) {
    var n = Number(cell && cell.state);
    return isNaN(n) ? -1 : n;
  }

  function cellIdNum(cell) {
    var n = Number(cell && cell.cellId);
    return isNaN(n) ? 0 : n;
  }

  function collectCells(model) {
    var out = [];
    if (!model || !model.cells) return out;
    var cells = model.cells;
    if (typeof cells.values === 'function') {
      var it = cells.values();
      var step = it.next();
      while (!step.done) {
        if (step.value) out.push(step.value);
        step = it.next();
      }
    } else if (Array.isArray(cells)) {
      out = cells.slice();
    } else if (typeof cells === 'object') {
      for (var k in cells) {
        if (Object.prototype.hasOwnProperty.call(cells, k) && cells[k]) out.push(cells[k]);
      }
    }
    out.sort(function (a, b) {
      return cellIdNum(a) - cellIdNum(b);
    });
    return out;
  }

  function unlockedCounts(cells) {
    var counts = Object.create(null);
    for (var i = 0; i < cells.length; i++) {
      var cell = cells[i];
      if (cellState(cell) !== CELL_UNLOCKED) continue;
      var id = idOfCell(cell);
      if (!id) continue;
      counts[id] = (counts[id] || 0) + 1;
    }
    return counts;
  }

  function hasEmptyUnlockedCell(cells) {
    for (var i = 0; i < cells.length; i++) {
      var cell = cells[i];
      if (cellState(cell) === CELL_UNLOCKED && !cell.piece) return true;
    }
    return false;
  }

  function countEmptyUnlockedCells(cells) {
    var count = 0;
    for (var i = 0; i < cells.length; i++) {
      var cell = cells[i];
      if (cellState(cell) === CELL_UNLOCKED && !cell.piece) count++;
    }
    return count;
  }

  function isLimitedOrder(order) {
    return !!order && Number(order.orderType) === ORDER_LIMITED;
  }

  function isOrderActive(order, nowSec) {
    if (!order) return false;
    if (!isLimitedOrder(order)) return true;
    var expire = Number(order.expireTs) || 0;
    if (expire <= 0) return true;
    return expire > nowSec;
  }

  function orderTime(order) {
    var n = Number(order && order.expireTs);
    return isNaN(n) ? 0 : n;
  }

  function compareOrders(a, b) {
    var al = isLimitedOrder(a);
    var bl = isLimitedOrder(b);
    if (al !== bl) return al ? -1 : 1;
    if (al && bl) {
      var ae = orderTime(a);
      var be = orderTime(b);
      if (ae !== be) return ae - be;
    }
    var as = Number(a && a.slot) || 0;
    var bs = Number(b && b.slot) || 0;
    if (as !== bs) return as - bs;
    var ao = Number(a && a.orderId) || 0;
    var bo = Number(b && b.orderId) || 0;
    return ao - bo;
  }

  function activeOrders(orders, nowSec) {
    var out = [];
    for (var i = 0; i < (orders || []).length; i++) {
      var order = orders[i];
      if (order && isOrderActive(order, nowSec)) out.push(order);
    }
    out.sort(compareOrders);
    return out;
  }

  function buildDemand(orders) {
    var demand = Object.create(null);
    for (var i = 0; i < (orders || []).length; i++) {
      var reqs = orders[i] && orders[i].reqs || [];
      for (var j = 0; j < reqs.length; j++) {
        var req = reqs[j];
        var id = req && req.pieceCfgId !== undefined && req.pieceCfgId !== null ? String(req.pieceCfgId) : '';
        if (!id) continue;
        demand[id] = (demand[id] || 0) + (Number(req.count) || 0);
      }
    }
    return demand;
  }

  function buildWeight(orders) {
    var weight = Object.create(null);
    for (var i = 0; i < (orders || []).length; i++) {
      var order = orders[i];
      var base = 1000 - i * 10;
      if (isLimitedOrder(order)) {
        var expire = orderTime(order);
        base += expire > 0 ? 300 : 100;
      }
      var reqs = order && order.reqs || [];
      for (var j = 0; j < reqs.length; j++) {
        var id = reqs[j] && reqs[j].pieceCfgId !== undefined && reqs[j].pieceCfgId !== null ? String(reqs[j].pieceCfgId) : '';
        if (!id) continue;
        if (weight[id] === undefined || base > weight[id]) weight[id] = base;
      }
    }
    return weight;
  }

  function orderCompleted(order, counts) {
    var reqs = order && order.reqs || [];
    if (!reqs.length) return false;
    for (var i = 0; i < reqs.length; i++) {
      var req = reqs[i];
      var id = req && req.pieceCfgId !== undefined && req.pieceCfgId !== null ? String(req.pieceCfgId) : '';
      if (!id) return false;
      if ((counts[id] || 0) < (Number(req.count) || 0)) return false;
    }
    return true;
  }

  function findSubmitOrder(orders, cells, nowSec) {
    var list = activeOrders(orders, nowSec);
    var counts = unlockedCounts(cells);
    for (var i = 0; i < list.length; i++) {
      if (orderCompleted(list[i], counts)) return list[i];
    }
    return null;
  }

  function leadsToDemand(pieceId, getPiece, demand, maxDepth) {
    var current = pieceId ? String(pieceId) : '';
    var seen = Object.create(null);
    var depth = maxDepth || 12;
    for (var i = 0; i < depth && current; i++) {
      if ((demand[current] || 0) > 0) return current;
      if (seen[current]) break;
      seen[current] = true;
      var cfg = getPiece(current);
      if (!cfg || cfg.nextId === undefined || cfg.nextId === null || cfg.nextId === '') break;
      current = String(cfg.nextId);
    }
    return '';
  }

  function demandPath(pieceId, getPiece, need, maxDepth) {
    var current = pieceId ? String(pieceId) : '';
    var seen = Object.create(null);
    var depth = maxDepth || 16;
    for (var i = 0; i < depth && current; i++) {
      if ((need[current] || 0) > 0) return { id: current, depth: i };
      if (seen[current]) break;
      seen[current] = true;
      var cfg = getPiece(current);
      if (!cfg || cfg.nextId === undefined || cfg.nextId === null || cfg.nextId === '') break;
      current = String(cfg.nextId);
    }
    return null;
  }

  function outputInfo(entry) {
    if (!entry) return null;
    var piece = entry.piece || entry;
    var hasWeight = Object.prototype.hasOwnProperty.call(entry, 'weight');
    var weight = hasWeight ? Number(entry.weight) : 100;
    if (!isFinite(weight) || weight <= 0) return null;
    return { piece: piece, weight: weight };
  }

  function candidateScore(candidate, demand, counts, weight) {
    var score = candidate.halfLocked ? 200000 : 100000;
    var next = candidate.nextId;
    if (candidate.targetId) {
      if ((demand[next] || 0) > (counts[next] || 0)) {
        score += 30000 + (weight[next] || 0);
      } else {
        score += 10000 + (weight[candidate.targetId] || 0);
      }
    } else if (candidate.cleanup) {
      score += Math.min(2000, (counts[candidate.pieceId] || 0) * 50);
    }
    if (candidate.afterCount < candidate.required) score -= 50000;
    if (candidate.required > 0) score += Math.min(1000, candidate.required * 100);
    return score;
  }

  function findMerge(cells, orders, getPiece, nowSec) {
    var list = activeOrders(orders, nowSec);
    var counts = unlockedCounts(cells);
    var demand = buildDemand(list);
    var weight = buildWeight(list);
    var emptyCount = countEmptyUnlockedCells(cells);
    var allowCleanup = true;
    var allowBreak = emptyCount === 0;
    var safeHalf = [];
    var safeNormal = [];
    var cleanNormal = [];
    var breakHalf = [];
    var breakNormal = [];

    for (var i = 0; i < cells.length; i++) {
      var from = cells[i];
      if (cellState(from) !== CELL_UNLOCKED) continue;
      var fromId = idOfCell(from);
      if (!fromId) continue;
      var cfg = getPiece(fromId);
      if (!cfg || cfg.nextId === undefined || cfg.nextId === null || cfg.nextId === '') continue;
      var nextId = String(cfg.nextId);

      for (var j = 0; j < cells.length; j++) {
        if (i === j) continue;
        var to = cells[j];
        var toState = cellState(to);
        if (toState !== CELL_HALF_LOCKED && toState !== CELL_UNLOCKED) continue;
        if (idOfCell(to) !== fromId) continue;

        var half = toState === CELL_HALF_LOCKED;
        var afterCount = (counts[fromId] || 0) - (half ? 1 : 2);
        var required = demand[fromId] || 0;
        var safe = afterCount >= required;
        var targetId = leadsToDemand(nextId, getPiece, demand);
        var target = half ? '' : targetId;
        var cleanup = !half && !targetId && safe;
        if (!half && !target && !allowCleanup) continue;
        if (!half && !target && !safe) continue;
        if (!safe && !allowBreak) continue;

        var candidate = {
          fromCellId: cellIdNum(from),
          toCellId: cellIdNum(to),
          pieceId: fromId,
          nextId: nextId,
          targetId: targetId,
          halfLocked: half,
          safe: safe,
          cleanup: cleanup,
          afterCount: afterCount,
          required: required
        };
        candidate.score = candidateScore(candidate, demand, counts, weight);

        if (safe) {
          if (half) safeHalf.push(candidate);
          else if (target) safeNormal.push(candidate);
          else cleanNormal.push(candidate);
        } else if (half) {
          breakHalf.push(candidate);
        } else {
          breakNormal.push(candidate);
        }
      }
    }

    function best(arr) {
      arr.sort(function (a, b) {
        if (b.score !== a.score) return b.score - a.score;
        if (a.toCellId !== b.toCellId) return a.toCellId - b.toCellId;
        return a.fromCellId - b.fromCellId;
      });
      return arr.length ? arr[0] : null;
    }

    return best(safeHalf) || best(safeNormal) || best(cleanNormal) || best(breakHalf) || best(breakNormal);
  }

  function findProducer(cells, orders, getPiece, producible, canProduce, isCooling, nowSec) {
    var list = activeOrders(orders, nowSec);
    if (!list.length) return null;
    if (!hasEmptyUnlockedCell(cells)) return null;

    var counts = unlockedCounts(cells);
    var demand = buildDemand(list);
    var weight = buildWeight(list);
    var need = Object.create(null);
    var hasNeed = false;
    for (var id in demand) {
      if (!Object.prototype.hasOwnProperty.call(demand, id)) continue;
      var short = (demand[id] || 0) - (counts[id] || 0);
      if (short > 0) {
        need[id] = short;
        hasNeed = true;
      }
    }
    if (!hasNeed) return null;

    var best = null;
    for (var i = 0; i < cells.length; i++) {
      var cell = cells[i];
      if (cellState(cell) !== CELL_UNLOCKED) continue;
      var producerId = idOfCell(cell);
      if (!producerId) continue;
      if (isCooling && isCooling(cell, producerId)) continue;
      if (canProduce && !canProduce(producerId)) continue;

      var entries = producible(producerId) || [];
      var bestScore = 0;
      var targetId = '';
      var targetDepth = 0;
      for (var p = 0; p < entries.length; p++) {
        var info = outputInfo(entries[p]);
        if (!info) continue;
        var got = idOfPiece(info.piece);
        if (!got) continue;
        var path = demandPath(got, getPiece, need, 16);
        if (!path) continue;
        var chance = Math.min(1, info.weight / 100);
        var depthFactor = Math.pow(0.5, path.depth);
        var shortage = need[path.id] || 1;
        var shortageFactor = 1 + Math.min(1, shortage * 0.1);
        var priorityFactor = 1 + (weight[path.id] || 0) / 10000;
        var score = Math.round(chance * depthFactor * shortageFactor * priorityFactor * 1000000);
        if (score > bestScore || (score === bestScore && path.depth < targetDepth)) {
          bestScore = score;
          targetId = path.id;
          targetDepth = path.depth;
        }
      }

      if (bestScore > 0) {
        var candidate = {
          cellId: cellIdNum(cell),
          producerId: producerId,
          targetId: targetId,
          targetDepth: targetDepth,
          score: bestScore
        };
        if (!best || candidate.score > best.score || (candidate.score === best.score && candidate.cellId < best.cellId)) {
          best = candidate;
        }
      }
    }
    return best;
  }

  function shouldStopForNoStamina(cells, orders, producible, canProduce, nowSec) {
    var list = activeOrders(orders, nowSec);
    if (!list.length) return false;
    var counts = unlockedCounts(cells);
    var demand = buildDemand(list);
    var hasNeed = false;
    for (var id in demand) {
      if (!Object.prototype.hasOwnProperty.call(demand, id)) continue;
      if ((demand[id] || 0) > (counts[id] || 0)) {
        hasNeed = true;
        break;
      }
    }
    if (!hasNeed) return false;

    var sawProducer = false;
    for (var i = 0; i < cells.length; i++) {
      var cell = cells[i];
      if (cellState(cell) !== CELL_UNLOCKED) continue;
      var producerId = idOfCell(cell);
      if (!producerId) continue;
      var entries = producible(producerId) || [];
      if (!entries.length) continue;
      sawProducer = true;
      if (canProduce(producerId)) return false;
    }
    return sawProducer;
  }

  var apiPromise = null;

  function loadApi() {
    if (apiPromise) return apiPromise;
    apiPromise = Promise.all(API_URLS.map(function (url) {
      return System.import(url);
    })).then(function (mods) {
      var util = mods[0] && mods[0].DualCombineUtil;
      var bs = mods[1] && mods[1].BSEntry;
      var uiManager = mods[2] && mods[2].UIManager;
      var uiDefines = mods[3] && mods[3].UISceneType ? mods[3] : mods[3] && mods[3].UIDefines;
      var uiSceneType = uiDefines && (uiDefines.UISceneType || uiDefines);
      if (!util || !bs || !uiManager) throw new Error('missing DualCombine runtime modules');
      return {
        util: util,
        bs: bs,
        uiManager: uiManager,
        uiSceneType: uiSceneType || {}
      };
    }).catch(function (e) {
      apiPromise = null;
      throw e;
    });
    return apiPromise;
  }

  function serverNow(api) {
    try {
      if (api && api.bs && api.bs.timer && api.bs.timer.getServerTime) {
        var t = api.bs.timer.getServerTime();
        if (t) return t;
      }
    } catch (e) {
    }
    return Date.now() / 1000;
  }

  function getDualCombineView(api) {
    try {
      var ui = api.uiManager.instance;
      if (!ui) return null;
      var sceneType = api.uiSceneType.SCENE_DUAL_COMBINE || UISCENE_DUAL_COMBINE;
      if (ui.isUIScene && !ui.isUIScene(sceneType)) return null;
      var view = ui.getNowUISceneView ? ui.getNowUISceneView() : null;
      if (!view || view.isDisposed) return null;
      return view;
    } catch (e) {
      return null;
    }
  }

  function getDualCombineModel(api) {
    try {
      if (api && api.bs && api.bs.model && api.bs.model.dualCombine) return api.bs.model.dualCombine;
    } catch (e) {
    }
    return null;
  }

  function restoreViewRequest(view) {
    try {
      if (!view || view.isDisposed) return;
      view._isRequesting = false;
      if (view._lst_board) view._lst_board.touchable = true;
    } catch (e) {
    }
  }

  function DualCombineController(app, engine) {
    this.app = app;
    this.engine = engine;
    this.enabled = false;
    this.busyUntil = 0;
    this.token = 0;
    this.pending = null;
    this.produceReady = Object.create(null);
    this.submitBlocks = Object.create(null);
    this.menuButton = null;
    this.tickTimer = null;
    this.scheduledTick = null;
    this.loadingApi = false;
    this.lastView = null;
    this.actionCount = 0;
    this.lastError = '';
    this.pauseReason = '';
  }

  DualCombineController.prototype.start = function () {
    var self = this;
    if (this.tickTimer) return;
    this.tickTimer = setInterval(function () {
      try {
        self.attachMenuButton();
        self.tick();
      } catch (e) {
        self.lastError = String(e);
        log('tick error ' + e);
      }
    }, TICK_MS);
  };

  DualCombineController.prototype.scheduleTick = function (delay) {
    var self = this;
    if (this.scheduledTick) return;
    this.scheduledTick = setTimeout(function () {
      self.scheduledTick = null;
      try {
        self.tick();
      } catch (e) {
        self.lastError = String(e);
        log('tick error ' + e);
      }
    }, Math.max(0, delay));
  };

  DualCombineController.prototype.menuLabel = function () {
    var state = this.enabled ? 'BẬT' : 'TẮT';
    if (this.enabled && this.pauseReason) state += ' (' + this.pauseReason + ')';
    return 'AUTO GHÉP: ' + state;
  };

  DualCombineController.prototype.attachMenuButton = function () {
    var app = this.app;
    if (!app || !app.makeButton) return;
    var panel = app.menuRoot;
    if (!panel || !panel.isValid) return;
    if (this.menuButton && this.menuButton.node && this.menuButton.node.isValid && this.menuButton.node.parent === panel) {
      this.refreshMenuButton();
      return;
    }
    var self = this;
    var btn = app.makeButton(panel, this.menuLabel(), 0, -232, 330, 48, function () {
      self.toggle();
    });
    if (btn && btn.label) {
      btn.label.fontSize = 20;
      btn.label.lineHeight = 24;
    }
    this.menuButton = btn;
  };

  DualCombineController.prototype.refreshMenuButton = function () {
    var btn = this.menuButton;
    if (!btn || !btn.label || !btn.label.isValid) return;
    btn.label.string = this.menuLabel();
  };

  DualCombineController.prototype.setPauseReason = function (reason) {
    if (this.pauseReason === reason) return;
    this.pauseReason = reason;
    if (reason) log('paused ' + reason);
    else log('resumed');
    this.refreshMenuButton();
  };

  DualCombineController.prototype.toggle = function () {
    this.enabled = !this.enabled;
    this.busyUntil = Date.now() + 100;
    this.pauseReason = '';
    if (!this.enabled) this.clearPending();
    this.refreshMenuButton();
    log('auto ' + (this.enabled ? 'on' : 'off'));
    if (this.enabled) {
      var self = this;
      setTimeout(function () {
        self.tick();
      }, 120);
    }
  };

  DualCombineController.prototype.stopAuto = function (reason) {
    if (!this.enabled) return;
    this.enabled = false;
    this.pauseReason = '';
    this.clearPending();
    if (this.scheduledTick) {
      clearTimeout(this.scheduledTick);
      this.scheduledTick = null;
    }
    this.busyUntil = Date.now();
    this.refreshMenuButton();
    log('auto off (' + reason + ')');
  };

  DualCombineController.prototype.clearPending = function () {
    if (!this.pending) return;
    var pending = this.pending;
    this.pending = null;
    restoreViewRequest(pending.view);
  };

  DualCombineController.prototype.beginRequest = function (view) {
    var token = ++this.token;
    var now = Date.now();
    this.pending = {
      view: view,
      token: token,
      until: now + 7000
    };
    try {
      view._isRequesting = true;
      if (view._lst_board) view._lst_board.touchable = false;
    } catch (e) {
    }
    return token;
  };

  DualCombineController.prototype.endRequest = function (view, token) {
    var pending = this.pending;
    if (pending && (pending.view !== view || pending.token !== token)) return;
    if (pending) this.pending = null;
    restoreViewRequest(view);
  };

  DualCombineController.prototype.flushPending = function (now) {
    if (!this.pending || now <= this.pending.until) return;
    var pending = this.pending;
    this.pending = null;
    restoreViewRequest(pending.view);
    log('request timeout');
  };

  DualCombineController.prototype.tick = function () {
    var app = this.app;
    if (!this.enabled || !app || app.appActive === false) return;
    var now = Date.now();
    this.flushPending(now);
    if (now < this.busyUntil || this.loadingApi) return;

    var self = this;
    this.loadingApi = true;
    loadApi().then(function (api) {
      self.loadingApi = false;
      try {
        self.runWithApi(api, now);
      } catch (e) {
        self.lastError = String(e);
        log('run error ' + e);
      }
    }).catch(function (e) {
      self.loadingApi = false;
      self.lastError = String(e);
      log('api load error ' + e);
    });
  };

  DualCombineController.prototype.runWithApi = function (api, now) {
    if (!this.enabled) return;
    var view = getDualCombineView(api);
    if (!view) {
      if (this.pending) this.clearPending();
      this.lastView = null;
      this.setPauseReason('');
      return;
    }
    this.lastView = view;
    if (this.pending) return;
    var pauseReason = '';
    if (view._isGuiding) pauseReason = 'GUIDE';
    else if (view._isReturning || view._isRequesting) pauseReason = 'WAIT';
    else if (view._dragPiece || view._pressPiece) pauseReason = 'TOUCH';
    if (pauseReason) {
      this.setPauseReason(pauseReason);
      return;
    }
    this.setPauseReason('');

    var model = getDualCombineModel(api);
    if (!model || !model.cells) return;
    var cells = collectCells(model);
    var orders = model.orders || [];
    var nowSec = serverNow(api);
    var self = this;
    var getPiece = function (id) {
      return safe(function () {
        return api.util.pieceCfg(id);
      }, null);
    };

    var submit = findSubmitOrder(orders, cells, nowSec);
    if (submit) {
      var blocked = this.submitBlocks[submit.orderId] || 0;
      if (blocked > now) return;
      this.doSubmit(api, view, model, submit, now);
      return;
    }

    var merge = findMerge(cells, orders, getPiece, nowSec);
    if (merge) {
      this.doMerge(api, view, merge, now);
      return;
    }

    var producible = function (id) {
      var entries = safe(function () {
        return api.util.produceLibEntries(id);
      }, null);
      if (!entries || !entries.length) {
        entries = safe(function () {
          return api.util.produciblePieces(id);
        }, []);
      }
      return entries;
    };
    var canProduce = function (id) {
      return safe(function () {
        return api.util.hasEnoughStaminaToProduce(id);
      }, false);
    };
    var isCooling = function (cell, id) {
      if ((self.produceReady[cell.cellId] || 0) > Date.now()) return true;
      var item = view._boardItemMap && view._boardItemMap.get(cell.cellId);
      if (item && item.isInProduceCd && item.isInProduceCd()) return true;
      return false;
    };

    var producer = findProducer(cells, orders, getPiece, producible, canProduce, isCooling, nowSec);
    if (producer) {
      this.doProduce(api, view, producer, now);
      return;
    }
    if (shouldStopForNoStamina(cells, orders, producible, canProduce, nowSec)) {
      this.stopAuto('NO_STAMINA');
    }
  };

  DualCombineController.prototype.doSubmit = function (api, view, model, order, now) {
    var self = this;
    var orderId = order.orderId;
    this.busyUntil = now + 800;
    this.submitBlocks[orderId] = now + 8000;
    try {
      if (view._playOrderCoinFlyAnim) {
        safe(function () {
          view._playOrderCoinFlyAnim(order);
        });
      }
      api.util.submitOrder({ slot: order.slot }, function () {
        self.actionCount++;
        delete self.submitBlocks[orderId];
        if (view.isDisposed) return;
        safe(function () {
          model.removeOrderById(orderId);
        });
        safe(function () {
          if (view._refreshTopList) view._refreshTopList();
        });
        self.busyUntil = Date.now() + 500;
        log('submit order ' + orderId + ' slot ' + order.slot);
      });
      log('submit request ' + orderId);
    } catch (e) {
      this.busyUntil = now + 2000;
      this.lastError = String(e);
      log('submit error ' + e);
    }
  };

  DualCombineController.prototype.doMerge = function (api, view, merge, now) {
    var self = this;
    var started = Date.now();
    var token = this.beginRequest(view);
    this.busyUntil = started + MERGE_GAP_MS;
    try {
      api.util.move({
        fromCellId: merge.fromCellId,
        toCellId: merge.toCellId
      }, function (res) {
        self.endRequest(view, token);
        if (view.isDisposed) return;
        if (!res || !res.cells || !res.cells.length) {
          self.busyUntil = Date.now() + 2000;
          log('merge empty response');
          return;
        }
        for (var i = 0; i < res.cells.length; i++) {
          safe(function () {
            view._applyCell(res.cells[i]);
          });
        }
        safe(function () {
          view._clearCellSelected();
          if (view._mc_info) view._mc_info.itemData = null;
        });
        self.actionCount++;
        self.busyUntil = Date.now() + MERGE_GAP_MS;
        log('merge ' + merge.fromCellId + '>' + merge.toCellId + (merge.halfLocked ? ' half' : '') + ' ' + (Date.now() - started) + 'ms');
        self.scheduleTick(MERGE_GAP_MS);
      });
    } catch (e) {
      this.endRequest(view, token);
      this.busyUntil = now + 3000;
      this.lastError = String(e);
      log('merge error ' + e);
    }
  };

  DualCombineController.prototype.doProduce = function (api, view, producer, now) {
    var self = this;
    var token = this.beginRequest(view);
    this.busyUntil = now + 250;
    var cd = safe(function () {
      return Number(api.util.produceCd(producer.producerId)) || 0;
    }, 0);
    this.produceReady[producer.cellId] = now + Math.max(PRODUCE_MIN_GAP_MS, cd * 1000 + PRODUCE_CD_MARGIN_MS);
    try {
      api.util.produce({ cellId: producer.cellId }, function (res) {
        self.endRequest(view, token);
        if (view.isDisposed) return;
        if (res && res.produceCell) {
          safe(function () {
            view._applyCell(res.produceCell);
          });
        }
        if (res && res.newPiece) {
          safe(function () {
            view._applyCellData(res.newPiece);
          });
          if (view._playProduceAnim) {
            try {
              view._playProduceAnim(producer.cellId, res.newPiece, null);
            } catch (e) {
              safe(function () {
                view._applyCell(res.newPiece);
              });
            }
          } else {
            safe(function () {
              view._applyCell(res.newPiece);
            });
          }
        }
        self.actionCount++;
        self.busyUntil = Date.now() + PRODUCE_RESPONSE_GAP_MS;
        log('produce ' + producer.cellId + ' for ' + producer.targetId);
        self.scheduleTick(PRODUCE_RESPONSE_GAP_MS);
      });
    } catch (e) {
      this.endRequest(view, token);
      delete this.produceReady[producer.cellId];
      this.busyUntil = now + 3000;
      this.lastError = String(e);
      log('produce error ' + e);
    }
  };

  function hookMenu(app, controller) {
    if (!app || app.__qolDualCombineMenuHooked) {
      controller.attachMenuButton();
      return;
    }
    app.__qolDualCombineMenuHooked = true;
    var original = app.buildUI;
    if (typeof original !== 'function') return;
    app.buildUI = function (node) {
      var result = original.call(this, node);
      try {
        controller.attachMenuButton();
      } catch (e) {
        log('menu attach error ' + e);
      }
      return result;
    };
    controller.attachMenuButton();
  }

  function install(app, engine) {
    try {
      if (!app || app.__qolDualCombineInstalled) return app && app.__qolDualCombine;
      app.__qolDualCombineInstalled = true;
      var controller = new DualCombineController(app, engine);
      app.__qolDualCombine = controller;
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
    CELL_LOCKED: CELL_LOCKED,
    CELL_HALF_LOCKED: CELL_HALF_LOCKED,
    CELL_UNLOCKED: CELL_UNLOCKED,
    PRODUCE_MIN_GAP_MS: PRODUCE_MIN_GAP_MS,
    PRODUCE_RESPONSE_GAP_MS: PRODUCE_RESPONSE_GAP_MS,
    PRODUCE_CD_MARGIN_MS: PRODUCE_CD_MARGIN_MS,
    collectCells: collectCells,
    idOfPiece: idOfPiece,
    unlockedCounts: unlockedCounts,
    hasEmptyUnlockedCell: hasEmptyUnlockedCell,
    countEmptyUnlockedCells: countEmptyUnlockedCells,
    activeOrders: activeOrders,
    buildDemand: buildDemand,
    findSubmitOrder: findSubmitOrder,
    findMerge: findMerge,
    findProducer: findProducer,
    shouldStopForNoStamina: shouldStopForNoStamina,
    leadsToDemand: leadsToDemand
  });

  return {
    setters: [],
    execute: function () {
    }
  };
});
