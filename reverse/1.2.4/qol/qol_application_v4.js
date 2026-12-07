System.register([], function (_export, _context) {
  "use strict";

  var Application, cc;
  _export("Application", void 0);
  return {
    setters: [],
    execute: function () {
      _export("Application", Application = class Application {
        constructor() {
          this.settingsPath = 'src/settings.json';
          this.showFPS = false;
          this.menuRoot = null;
          this.dimNode = null;
          this.iconNode = null;
          this.menuVisible = false;
          this.uiHidden = false;
          this.lastInstallTry = 0;
          this.iconDragStart = null;
          this.iconDragPos = null;
          this.iconDragged = false;
          this.autoOn = false;
          this.autoTimer = null;
          this.autoTicking = false;
          this.factoryApi = null;
          this.factoryApiPromise = null;
          this.autoStatus = 'Auto: OFF';
          this.lastStatus = '';
          this.autoStartCooldown = new Map();
          this.pendingByBuilding = new Map();
          this.lastCollectAt = 0;
          this.nextStartAt = 0;
          this.factoryCursor = 0;
          this.orderMode = 'low';
          this.appActive = true;
          this.lifecycleBound = false;
          this.collectBtn = null;
          this.autoBtn = null;
          this.orderBtn = null;
          this.statusLabel = null;
          console.log('[QOL] application.js loaded v4');
        }
        init(engine) {
          cc = engine;
          this.bindLifecycle();
          cc.game.onPostBaseInitDelegate.add(this.onPostInitBase.bind(this));
          cc.game.onPostSubsystemInitDelegate.add(this.onPostSystemInit.bind(this));
        }
        bindLifecycle() {
          if (this.lifecycleBound) return;
          try {
            if (!cc || !cc.game || !cc.game.on) return;
            const Game = cc.Game || {};
            const hide = Game.EVENT_HIDE || 'game_on_hide';
            const show = Game.EVENT_SHOW || 'game_on_show';
            cc.game.on(hide, () => {
              this.appActive = false;
              console.log('[QOL] app hidden');
            }, this);
            cc.game.on(show, () => {
              this.appActive = true;
              console.log('[QOL] app shown');
              this.autoTick();
            }, this);
            this.lifecycleBound = true;
          } catch (e) {
            console.log('[QOL] lifecycle error: ' + e);
          }
        }
        onPostInitBase() {
        }
        onPostSystemInit() {
        }
        start() {
          return cc.game.init({
            debugMode: false ? cc.DebugMode.INFO : cc.DebugMode.ERROR,
            settingsPath: this.settingsPath,
            overrideSettings: {
              profiling: {
                showFPS: this.showFPS
              }
            }
          }).then(() => {
            cc.game.run();
            this.watch();
          });
        }
        watch() {
          const loop = () => {
            try {
              this.ensureInstalled();
            } catch (e) {
              console.log('[QOL] watch error: ' + e);
            }
            setTimeout(loop, 2000);
          };
          setTimeout(loop, 3000);
        }
        getCanvas() {
          const scene = cc.director.getScene();
          return scene ? scene.getComponentInChildren(cc.Canvas) : null;
        }
        ensureInstalled() {
          const canvas = this.getCanvas();
          if (!canvas) return;
          const node = canvas.node;
          const iconOk = this.iconNode && this.iconNode.isValid && this.iconNode.parent === node;
          const menuOk = this.menuRoot && this.menuRoot.isValid && this.menuRoot.parent === node;
          if (!iconOk || !menuOk) {
            this.buildUI(node);
            return;
          }
          this.bringToFront();
        }
        bringToFront() {
          if (!this.menuRoot || !this.menuRoot.isValid || !this.menuRoot.parent) return;
          const p = this.menuRoot.parent;
          const n = p.children.length;
          const set = (node, idx) => {
            if (node && node.isValid && node.parent === p) {
              node.setSiblingIndex(Math.max(0, Math.min(n - 1, idx)));
            }
          };
          if (this.dimNode && this.dimNode.isValid) set(this.dimNode, n - 3);
          set(this.menuRoot, n - 2);
          if (this.iconNode && this.iconNode.isValid) set(this.iconNode, n - 1);
        }
        panel(g, w, h, radius, bg, border) {
          g.clear();
          g.fillColor = new cc.Color(0, 0, 0, 150);
          g.roundRect(-w / 2 + 10, -h / 2 - 10, w, h, radius);
          g.fill();
          g.fillColor = bg;
          g.roundRect(-w / 2, -h / 2, w, h, radius);
          g.fill();
          if (border) {
            g.strokeColor = border;
            g.lineWidth = 2;
            g.roundRect(-w / 2, -h / 2, w, h, radius);
            g.stroke();
          }
        }
        makeLabel(parent, text, size, color, x, y, w, h) {
          const n = new cc.Node('QOL_Label_' + text);
          const t = n.addComponent(cc.UITransform);
          t.setContentSize(w, h);
          const l = n.addComponent(cc.Label);
          l.string = text;
          l.fontSize = size;
          l.lineHeight = size + 4;
          l.color = color;
          l.horizontalAlign = cc.Label.HorizontalAlign.CENTER;
          l.verticalAlign = cc.Label.VerticalAlign.CENTER;
          parent.addChild(n);
          n.setPosition(x, y, 0);
          return l;
        }
        makeButton(parent, text, x, y, w, h, onClick) {
          const n = new cc.Node('QOL_Btn_' + text);
          const t = n.addComponent(cc.UITransform);
          t.setContentSize(w, h);
          const g = n.addComponent(cc.Graphics);
          this.panel(g, w, h, 12, new cc.Color(40, 52, 80, 255), new cc.Color(90, 140, 200, 255));
          const l = this.makeLabel(n, text, 28, new cc.Color(240, 245, 255, 255), 0, 0, w - 20, h - 10);
          n.on(cc.Node.EventType.TOUCH_END, () => {
            try {
              onClick();
            } catch (e) {
              console.log('[QOL] button error: ' + e);
            }
          }, this);
          parent.addChild(n);
          n.setPosition(x, y, 0);
          return { node: n, label: l };
        }
        makeIcon(parent, sw, sh) {
          const icon = new cc.Node('QOL_ICON');
          const ut = icon.addComponent(cc.UITransform);
          ut.setContentSize(84, 84);
          const g = icon.addComponent(cc.Graphics);
          g.fillColor = new cc.Color(0, 0, 0, 120);
          g.circle(3, -4, 38);
          g.fill();
          g.fillColor = new cc.Color(28, 70, 120, 235);
          g.circle(0, 0, 38);
          g.fill();
          g.strokeColor = new cc.Color(100, 190, 255, 255);
          g.lineWidth = 2;
          g.circle(0, 0, 36);
          g.stroke();
          try {
            icon.addComponent(cc.BlockInputEvents);
          } catch (e) {
          }
          const l = this.makeLabel(icon, 'Q', 34, new cc.Color(240, 250, 255, 255), 0, 1, 70, 44);
          try {
            l.enableOutline = true;
            l.outlineColor = new cc.Color(0, 0, 0, 255);
            l.outlineWidth = 2;
          } catch (e) {
          }
          icon.on(cc.Node.EventType.TOUCH_START, (e) => {
            this.iconDragStart = e.getUILocation();
            this.iconDragPos = icon.getPosition();
            this.iconDragged = false;
          }, this);
          icon.on(cc.Node.EventType.TOUCH_MOVE, (e) => {
            if (!this.iconDragStart) return;
            const loc = e.getUILocation();
            const dx = loc.x - this.iconDragStart.x;
            const dy = loc.y - this.iconDragStart.y;
            if (Math.abs(dx) + Math.abs(dy) > 10) this.iconDragged = true;
            const margin = 50;
            const x = Math.max(-sw / 2 + margin, Math.min(sw / 2 - margin, this.iconDragPos.x + dx));
            const y = Math.max(-sh / 2 + margin, Math.min(sh / 2 - margin, this.iconDragPos.y + dy));
            icon.setPosition(x, y, 0);
          }, this);
          icon.on(cc.Node.EventType.TOUCH_END, () => {
            const wasDrag = this.iconDragged;
            this.iconDragStart = null;
            this.iconDragPos = null;
            this.iconDragged = false;
            if (!wasDrag) this.toggleMenu();
          }, this);
          icon.on(cc.Node.EventType.TOUCH_CANCEL, () => {
            this.iconDragStart = null;
            this.iconDragPos = null;
            this.iconDragged = false;
          }, this);
          parent.addChild(icon);
          icon.setPosition(sw / 2 - 64, sh / 2 - 200, 0);
          return icon;
        }
        buildUI(canvasNode) {
          try {
            this.bindLifecycle();
            const parent = canvasNode;
            const ut = parent.getComponent(cc.UITransform);
            const size = ut ? ut.contentSize : { width: 720, height: 1280 };
            const sw = size.width || 720;
            const sh = size.height || 1280;
            console.log('[QOL] buildUI canvas=' + parent.name + ' size=' + sw + 'x' + sh);

            if (this.iconNode && this.iconNode.isValid) this.iconNode.destroy();
            if (this.menuRoot && this.menuRoot.isValid) this.menuRoot.destroy();
            if (this.dimNode && this.dimNode.isValid) this.dimNode.destroy();
            this.iconNode = null;
            this.menuRoot = null;
            this.dimNode = null;

            const dim = new cc.Node('QOL_DIM');
            const dimUt = dim.addComponent(cc.UITransform);
            dimUt.setContentSize(sw, sh);
            const dimG = dim.addComponent(cc.Graphics);
            dimG.fillColor = new cc.Color(0, 0, 0, 90);
            dimG.rect(-sw / 2, -sh / 2, sw, sh);
            dimG.fill();
            dim.on(cc.Node.EventType.TOUCH_END, () => {}, this);
            dim.on(cc.Node.EventType.TOUCH_START, () => {}, this);
            dim.on(cc.Node.EventType.TOUCH_MOVE, () => {}, this);
            parent.addChild(dim);
            this.dimNode = dim;

            const pw = 470;
            const ph = 780;
            const panel = new cc.Node('QOL_MENU_ROOT');
            const panelUt = panel.addComponent(cc.UITransform);
            panelUt.setContentSize(pw, ph);
            const pg = panel.addComponent(cc.Graphics);
            this.panel(pg, pw, ph, 22, new cc.Color(18, 24, 40, 245), new cc.Color(80, 160, 255, 255));
            panel.on(cc.Node.EventType.TOUCH_END, () => {}, this);
            panel.on(cc.Node.EventType.TOUCH_START, () => {}, this);
            panel.on(cc.Node.EventType.TOUCH_MOVE, () => {}, this);
            parent.addChild(panel);
            panel.setPosition(90, 40, 0);
            this.menuRoot = panel;

            this.makeLabel(panel, 'QOL MENU', 36, new cc.Color(120, 220, 255, 255), 0, ph / 2 - 48, pw - 120, 50);
            this.makeLabel(panel, 'Local overlay - no server', 18, new cc.Color(150, 170, 200, 255), 0, ph / 2 - 84, pw - 40, 26);

            const titleBar = new cc.Node('QOL_TITLEBAR');
            const tbUt = titleBar.addComponent(cc.UITransform);
            tbUt.setContentSize(pw - 120, 70);
            titleBar.on(cc.Node.EventType.TOUCH_START, (e) => {
              this.dragStart = e.getUILocation();
              this.dragPos = panel.getPosition();
            }, this);
            titleBar.on(cc.Node.EventType.TOUCH_MOVE, (e) => {
              if (!this.dragStart) return;
              const loc = e.getUILocation();
              panel.setPosition(this.dragPos.x + (loc.x - this.dragStart.x), this.dragPos.y + (loc.y - this.dragStart.y), 0);
            }, this);
            titleBar.on(cc.Node.EventType.TOUCH_END, () => {
              this.dragStart = null;
            }, this);
            panel.addChild(titleBar);
            titleBar.setPosition(0, ph / 2 - 60, 0);

            const closeBtn = this.makeButton(panel, 'X', pw / 2 - 42, ph / 2 - 42, 54, 54, () => {
              this.setMenuVisible(false);
            });
            closeBtn.node.setSiblingIndex(panel.children.length - 1);

            this.uiBtn = this.makeButton(panel, 'UI: SHOW', 0, 230, 390, 64, () => {
              this.toggleUi();
            });
            this.collectBtn = this.makeButton(panel, 'COLLECT ALL', 0, 150, 390, 64, () => {
              this.onCollectAll();
            });
            this.autoBtn = this.makeButton(panel, 'AUTO PRODUCE: OFF', 0, 70, 390, 64, () => {
              this.onToggleAuto();
            });
            this.orderBtn = this.makeButton(panel, 'ORDER: LOW>HIGH', 0, -10, 390, 64, () => {
              this.onToggleOrder();
            });
            this.makeButton(panel, 'RESET UI', 0, -90, 390, 64, () => {
              this.uiHidden = false;
              const ui = this.getCanvas() ? this.getCanvas().node.getChildByName('UIRoot') : null;
              if (ui) ui.active = true;
              this.uiBtn.label.string = 'UI: SHOW';
            });
            this.makeButton(panel, 'HIDE MENU', 0, -170, 390, 64, () => {
              this.setMenuVisible(false);
            });

            this.statusLabel = this.makeLabel(panel, this.autoStatus, 20, new cc.Color(180, 220, 255, 255), 0, -240, 430, 44);
            this.makeLabel(panel, 'All factories - client-side', 16, new cc.Color(140, 160, 190, 255), 0, -286, 430, 26);
            this.makeLabel(panel, 'F1: UI   F3: MENU', 18, new cc.Color(140, 160, 190, 255), 0, -ph / 2 + 36, pw - 40, 30);

            this.autoBtn.label.string = 'AUTO PRODUCE: ' + (this.autoOn ? 'ON' : 'OFF');
            this.orderBtn.label.string = this.orderLabel();
            this.statusLabel.string = this.autoStatus;

            this.menuRoot.active = false;
            this.dimNode.active = false;
            this.menuVisible = false;

            this.iconNode = this.makeIcon(parent, sw, sh);

            this.installKeys();
            this.bringToFront();
            console.log('[QOL] icon built');
            console.log('[QOL] menu hidden');
            console.log('[QOL] menu installed');
          } catch (e) {
            console.log('[QOL] buildUI error: ' + e + ' stack=' + (e && e.stack));
          }
        }
        installKeys() {
          if (this.keysInstalled) return;
          this.keysInstalled = true;
          try {
            cc.input.on(cc.Input.EventType.KEY_DOWN, (e) => {
              console.log('[QOL] key down: ' + e.keyCode);
              if (e.keyCode === 112 || e.keyCode === 131) this.toggleUi();
              if (e.keyCode === 114 || e.keyCode === 133) this.toggleMenu();
            }, this);
            console.log('[QOL] keys installed');
          } catch (e) {
            console.log('[QOL] keys error: ' + e);
          }
        }
        toggleMenu() {
          this.setMenuVisible(!this.menuVisible);
        }
        setMenuVisible(v) {
          this.menuVisible = v;
          if (this.menuRoot) this.menuRoot.active = v;
          if (this.dimNode) this.dimNode.active = v;
          this.bringToFront();
          console.log('[QOL] menu ' + (v ? 'shown' : 'hidden'));
        }
        toggleUi() {
          try {
            const canvas = this.getCanvas();
            if (!canvas) return;
            const ui = canvas.node.getChildByName('UIRoot');
            if (!ui) {
              console.log('[QOL] UIRoot not found');
              return;
            }
            this.uiHidden = !this.uiHidden;
            ui.active = !this.uiHidden;
            if (this.uiBtn) this.uiBtn.label.string = 'UI: ' + (this.uiHidden ? 'HIDDEN' : 'SHOW');
            console.log('[QOL] UIRoot active=' + ui.active);
          } catch (e) {
            console.log('[QOL] toggleUi error: ' + e);
          }
        }
        setAutoStatus(s) {
          this.autoStatus = s;
          if (s === this.lastStatus) return;
          this.lastStatus = s;
          if (this.statusLabel && this.statusLabel.isValid) this.statusLabel.string = s;
          console.log('[QOL] ' + s);
        }
        orderLabel() {
          return this.orderMode === 'low' ? 'ORDER: LOW>HIGH' : 'ORDER: HIGH>LOW';
        }
        onToggleOrder() {
          this.orderMode = this.orderMode === 'low' ? 'high' : 'low';
          if (this.orderBtn && this.orderBtn.label && this.orderBtn.label.isValid) {
            this.orderBtn.label.string = this.orderLabel();
          }
          console.log('[QOL] order mode ' + this.orderMode);
          if (this.autoOn) {
            this.autoTick();
          } else {
            this.setAutoStatus('Order: ' + (this.orderMode === 'low' ? 'LOW>HIGH' : 'HIGH>LOW'));
          }
        }
        async loadFactoryApi() {
          if (this.factoryApi) return this.factoryApi;
          if (this.factoryApiPromise) return this.factoryApiPromise;
          this.factoryApiPromise = Promise.all([
            System.import('chunks:///_virtual/FactoryUtil.ts'),
            System.import('chunks:///_virtual/BSEntry.ts'),
            System.import('chunks:///_virtual/GameUtils.ts'),
            System.import('chunks:///_virtual/PlayerUtil.ts'),
            System.import('chunks:///_virtual/VipUtil.ts'),
            System.import('chunks:///_virtual/NetworkManager.ts'),
            System.import('chunks:///_virtual/ProtocolCodec.js')
          ]).then((mods) => {
            this.factoryApi = {
              FactoryUtil: mods[0].FactoryUtil,
              BSEntry: mods[1].BSEntry,
              GameUtils: mods[2].GameUtils,
              PlayerUtil: mods[3].PlayerUtil,
              VipUtil: mods[4].VipUtil,
              NetworkManager: mods[5].NetworkManager,
              newMsg: mods[6].newMsg
            };
            console.log('[QOL] factory api ready');
            return this.factoryApi;
          }).catch((e) => {
            this.factoryApiPromise = null;
            console.log('[QOL] factory api error: ' + e + ' stack=' + (e && e.stack));
            throw e;
          });
          return this.factoryApiPromise;
        }
        async onCollectAll() {
          try {
            const api = await this.loadFactoryApi();
            api.FactoryUtil.batchGotFactoryProduce();
            this.setAutoStatus('Collect sent');
            console.log('[QOL] collect sent');
          } catch (e) {
            this.setAutoStatus('Collect error');
          }
        }
        async onToggleAuto() {
          if (this.autoOn) {
            this.setAuto(false);
            return;
          }
          this.setAutoStatus('Auto: loading...');
          try {
            await this.loadFactoryApi();
            this.setAuto(true);
          } catch (e) {
            this.setAuto(false);
            this.setAutoStatus('Auto: API error');
          }
        }
        setAuto(on) {
          this.autoOn = on;
          if (this.autoBtn && this.autoBtn.label && this.autoBtn.label.isValid) {
            this.autoBtn.label.string = 'AUTO PRODUCE: ' + (on ? 'ON' : 'OFF');
          }
          if (on) {
            if (!this.autoTimer) this.autoTimer = setInterval(() => this.autoTick(), 1000);
            this.setAutoStatus('Auto: ON | ' + (this.orderMode === 'low' ? 'LOW>HIGH' : 'HIGH>LOW'));
            this.autoTick();
          } else {
            if (this.autoTimer) {
              clearInterval(this.autoTimer);
              this.autoTimer = null;
            }
            this.setAutoStatus('Auto: OFF');
          }
        }
        maxProductStock(api) {
          try {
            const v = (api.PlayerUtil.paramOf('产品存量初始上限') || 0) + (api.VipUtil.effect('加工品存量上限') || 0);
            return v > 0 ? v : 999999;
          } catch (e) {
            return 999999;
          }
        }
        getFactoryBuildings(water) {
          const all = water.getAllBuilding ? water.getAllBuilding() : [];
          const out = [];
          for (let i = 0; i < all.length; i++) {
            const b = all[i];
            if (!b || !b.isFactory || !b.isFactory()) continue;
            if (!b.factory || !b.factory.factoryQ) continue;
            out.push(b);
          }
          return out;
        }
        countFinishedProduct(buildings, itemId) {
          let n = 0;
          for (let i = 0; i < buildings.length; i++) {
            const fp = buildings[i].factory.finishedProducts || [];
            for (let j = 0; j < fp.length; j++) {
              if (fp[j].id === itemId) n += fp[j].num || 0;
            }
          }
          return n;
        }
        pendingProductCount(itemId) {
          let n = 0;
          this.pendingByBuilding.forEach((arr) => {
            for (let i = 0; i < arr.length; i++) {
              if (arr[i].productId === itemId) n++;
            }
          });
          return n;
        }
        pendingQueueCount(buildingId) {
          const arr = this.pendingByBuilding.get(buildingId);
          return arr ? arr.length : 0;
        }
        pendingCostReserved(itemId) {
          let n = 0;
          this.pendingByBuilding.forEach((arr) => {
            for (let i = 0; i < arr.length; i++) {
              const cost = arr[i].cost || [];
              for (let j = 0; j < cost.length; j++) {
                if (cost[j][0] === itemId) n += cost[j][1] || 0;
              }
            }
          });
          return n;
        }
        countQueuedProduct(buildings, itemId) {
          let n = this.pendingProductCount(itemId);
          for (let i = 0; i < buildings.length; i++) {
            const q = buildings[i].factory.factoryQ || [];
            for (let j = 0; j < q.length; j++) {
              if (q[j].productId === itemId) n++;
            }
          }
          return n;
        }
        isAssetsEnoughWithPending(api, costItem) {
          if (!costItem || !costItem.length) return true;
          try {
            if (!api.GameUtils.isAssetsEnough(costItem)) return false;
          } catch (e) {
            return false;
          }
          for (let i = 0; i < costItem.length; i++) {
            const itemId = costItem[i][0];
            const need = costItem[i][1] || 0;
            if (!need) continue;
            const have = api.GameUtils.getAssetNum(itemId) || 0;
            if (have - this.pendingCostReserved(itemId) < need) return false;
          }
          return true;
        }
        addPending(buildingId, recipe, queueLenAtSend, now) {
          const cost = (recipe.costItem || []).map((c) => [c[0], c[1] || 0]);
          let arr = this.pendingByBuilding.get(buildingId);
          if (!arr) {
            arr = [];
            this.pendingByBuilding.set(buildingId, arr);
          }
          arr.push({
            productId: recipe.itemId,
            queueLenAtSend,
            at: now,
            cost
          });
        }
        removeLastPending(buildingId) {
          const arr = this.pendingByBuilding.get(buildingId);
          if (!arr || !arr.length) return;
          arr.pop();
          if (!arr.length) this.pendingByBuilding.delete(buildingId);
        }
        prunePending(byId, now) {
          this.pendingByBuilding.forEach((arr, buildingId) => {
            const b = byId.get(buildingId);
            const qLen = b && b.factory && b.factory.factoryQ ? b.factory.factoryQ.length : 0;
            while (arr.length && (now - arr[0].at > 10000 || qLen > arr[0].queueLenAtSend)) {
              arr.shift();
            }
            if (!arr.length) this.pendingByBuilding.delete(buildingId);
          });
        }
        pickRecipe(api, b, buildings) {
          const list = api.FactoryUtil.produceCfgs(b.buildType) || [];
          if (!list.length) return null;
          const maxStock = this.maxProductStock(api);
          const recipes = [];
          for (let i = 0; i < list.length; i++) {
            const r = list[i];
            if (!r || !r.itemId || !Array.isArray(r.costItem) || !r.costItem.length) continue;
            if (b.level < (r.unlockLevel || 0)) continue;
            recipes.push(r);
          }
          recipes.sort((a, b2) => {
            const levelA = a.unlockLevel || 0;
            const levelB = b2.unlockLevel || 0;
            if (levelA !== levelB) return this.orderMode === 'low' ? levelA - levelB : levelB - levelA;
            const timeA = a.produceTime || 0;
            const timeB = b2.produceTime || 0;
            return this.orderMode === 'low' ? timeA - timeB : timeB - timeA;
          });
          for (let i = 0; i < recipes.length; i++) {
            const r = recipes[i];
            const queued = this.countQueuedProduct(buildings, r.itemId);
            const stock = (api.GameUtils.getAssetNum(r.itemId) || 0) + this.countFinishedProduct(buildings, r.itemId);
            if (stock + queued >= maxStock) continue;
            if (!this.isAssetsEnoughWithPending(api, r.costItem)) continue;
            return r;
          }
          return null;
        }
        async autoTick() {
          if (!this.autoOn || this.autoTicking || !this.appActive) return;
          this.autoTicking = true;
          try {
            const api = await this.loadFactoryApi();
            const water = api.BSEntry.model.water;
            if (!water) {
              this.setAutoStatus('Auto: waiting login');
              return;
            }
            const now = Date.now();
            const buildings = this.getFactoryBuildings(water);
            const byId = new Map();
            for (let i = 0; i < buildings.length; i++) byId.set(buildings[i].id, buildings[i]);
            this.prunePending(byId, now);
            if (now - this.lastCollectAt >= 8000) {
              this.lastCollectAt = now;
              try {
                api.FactoryUtil.batchGotFactoryProduce();
              } catch (e) {
              }
            }
            let official = false;
            try {
              const serverNow = api.BSEntry.timer.getServerTime();
              official = !!(water.autoProduceForever || (water.autoProduceEndTime || 0) > serverNow);
            } catch (e) {
            }
            if (official) {
              this.setAutoStatus('Auto: ON | official active');
              return;
            }
            if (!buildings.length) {
              this.setAutoStatus('Auto: ON | no factory');
              return;
            }
            if (now < this.nextStartAt) return;
            const queueMax = api.FactoryUtil.param('制造位上限') || 6;
            let queueFull = 0;
            let start = null;
            const n = buildings.length;
            for (let offset = 0; offset < n; offset++) {
              const idx = (this.factoryCursor + offset) % n;
              const b = buildings[idx];
              const pending = this.pendingQueueCount(b.id);
              if (b.factory.factoryQ.length + pending >= queueMax) {
                queueFull++;
                continue;
              }
              const last = this.autoStartCooldown.get(b.id) || 0;
              if (now - last < 2500) continue;
              const recipe = this.pickRecipe(api, b, buildings);
              if (!recipe) continue;
              start = {
                b,
                recipe,
                idx
              };
              break;
            }
            if (!start) {
              this.setAutoStatus(queueFull === buildings.length ? 'Auto: ON | all queues full' : 'Auto: ON | waiting resources/stock');
              return;
            }
            const b = start.b;
            const recipe = start.recipe;
            const queueLen = b.factory.factoryQ.length;
            const msg = api.newMsg('StartFactoryProduceRequest', {
              buildingId: b.id,
              productId: recipe.itemId
            });
            this.addPending(b.id, recipe, queueLen, now);
            try {
              api.NetworkManager.instance.sendMessage(msg, () => {
                console.log('[QOL] start response ' + b.id);
              });
            } catch (e) {
              this.removeLastPending(b.id);
              throw e;
            }
            this.autoStartCooldown.set(b.id, now);
            this.nextStartAt = now + 1200;
            this.factoryCursor = (start.idx + 1) % buildings.length;
            console.log('[QOL] auto start ' + b.buildType + ' ' + b.id + ' -> ' + recipe.itemId + ' order=' + this.orderMode);
            this.setAutoStatus('Auto: ON | ' + (this.orderMode === 'low' ? 'LOW>HIGH' : 'HIGH>LOW') + ' | queued ' + b.buildType);
          } catch (e) {
            console.log('[QOL] auto error: ' + e + ' stack=' + (e && e.stack));
            this.setAutoStatus('Auto: error');
          } finally {
            this.autoTicking = false;
          }
        }
      });
    }
  };
});
