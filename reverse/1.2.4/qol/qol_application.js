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
          this.modeOpen = false;
          this.modeBtn = null;
          this.modeList = null;
          this.modeOptions = [];
          this.modeOptionButtons = [];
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
          this.autoBtn = null;
          this.statusLabel = null;
          this.stageAutoOn = false;
          this.stageAutoTimer = null;
          this.stageAutoTicking = false;
          this.stageApi = null;
          this.stageApiPromise = null;
          this.stageNextAt = 0;
          this.stagePending = false;
          this.stagePendingAt = 0;
          this.stageAdvancingAt = 0;
          this.stageSkipAt = 0;
          this.stageOutsideSince = 0;
          this.stageStatus = 'Ải: OFF';
          this.lastStageStatus = '';
          this.stageBtn = null;
          this.stageStatusLabel = null;
          this.stageReconciled = false;
          this.stageReconciling = false;
          console.log('[QOL] application.js loaded (canonical)');
        }
        init(engine) {
          cc = engine;
          System.import('./qol_dualcombine.js').then(m => m.install(this, engine)).catch(e => console.log('[QOL] dualcombine load error: ' + e));
          System.import('./qol_citywar.js').then(m => m.install(this, engine)).catch(e => console.log('[QOL] citywar load error: ' + e));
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
              this.stageTick();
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
              this.reconcileStageAuto();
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
          n.on(cc.Node.EventType.TOUCH_START, (e) => {
            e.propagationStopped = true;
          }, this);
          n.on(cc.Node.EventType.TOUCH_MOVE, (e) => {
            e.propagationStopped = true;
          }, this);
          n.on(cc.Node.EventType.TOUCH_END, (e) => {
            e.propagationStopped = true;
            try {
              onClick();
            } catch (e2) {
              console.log('[QOL] button error: ' + e2);
            }
          }, this);
          n.on(cc.Node.EventType.TOUCH_CANCEL, (e) => {
            e.propagationStopped = true;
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
          const l = this.makeLabel(icon, 'Q', 34, new cc.Color(240, 250, 255, 255), 0, 1, 70, 44);
          try {
            l.enableOutline = true;
            l.outlineColor = new cc.Color(0, 0, 0, 255);
            l.outlineWidth = 2;
          } catch (e) {
          }
          icon.on(cc.Node.EventType.TOUCH_START, (e) => {
            e.propagationStopped = true;
            this.iconDragStart = e.getUILocation();
            this.iconDragPos = icon.getPosition();
            this.iconDragged = false;
          }, this);
          icon.on(cc.Node.EventType.TOUCH_MOVE, (e) => {
            e.propagationStopped = true;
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
          icon.on(cc.Node.EventType.TOUCH_END, (e) => {
            e.propagationStopped = true;
            const wasDrag = this.iconDragged;
            this.iconDragStart = null;
            this.iconDragPos = null;
            this.iconDragged = false;
            if (!wasDrag) this.toggleMenu();
          }, this);
          icon.on(cc.Node.EventType.TOUCH_CANCEL, (e) => {
            e.propagationStopped = true;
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
            dim.on(cc.Node.EventType.TOUCH_START, (e) => { e.propagationStopped = true; }, this);
            dim.on(cc.Node.EventType.TOUCH_MOVE, (e) => { e.propagationStopped = true; }, this);
            dim.on(cc.Node.EventType.TOUCH_END, (e) => { e.propagationStopped = true; }, this);
            dim.on(cc.Node.EventType.TOUCH_CANCEL, (e) => { e.propagationStopped = true; }, this);
            parent.addChild(dim);
            this.dimNode = dim;

            const pw = 380;
            const ph = 640;
            const panel = new cc.Node('QOL_MENU_ROOT');
            const panelUt = panel.addComponent(cc.UITransform);
            panelUt.setContentSize(pw, ph);
            const pg = panel.addComponent(cc.Graphics);
            this.panel(pg, pw, ph, 22, new cc.Color(18, 24, 40, 245), new cc.Color(80, 160, 255, 255));
            panel.on(cc.Node.EventType.TOUCH_START, (e) => { e.propagationStopped = true; }, this);
            panel.on(cc.Node.EventType.TOUCH_MOVE, (e) => { e.propagationStopped = true; }, this);
            panel.on(cc.Node.EventType.TOUCH_END, (e) => { e.propagationStopped = true; }, this);
            panel.on(cc.Node.EventType.TOUCH_CANCEL, (e) => { e.propagationStopped = true; }, this);
            parent.addChild(panel);
            panel.setPosition(0, 20, 0);
            this.menuRoot = panel;

            this.makeLabel(panel, 'AUTO CHẾ ĐỒ', 34, new cc.Color(120, 220, 255, 255), 0, ph / 2 - 44, pw - 120, 48);
            this.makeLabel(panel, 'Chọn chế độ rồi bật auto', 18, new cc.Color(150, 170, 200, 255), 0, ph / 2 - 80, pw - 40, 26);

            const titleBar = new cc.Node('QOL_TITLEBAR');
            const tbUt = titleBar.addComponent(cc.UITransform);
            tbUt.setContentSize(pw - 120, 70);
            titleBar.on(cc.Node.EventType.TOUCH_START, (e) => {
              e.propagationStopped = true;
              this.dragStart = e.getUILocation();
              this.dragPos = panel.getPosition();
            }, this);
            titleBar.on(cc.Node.EventType.TOUCH_MOVE, (e) => {
              e.propagationStopped = true;
              if (!this.dragStart) return;
              const loc = e.getUILocation();
              panel.setPosition(this.dragPos.x + (loc.x - this.dragStart.x), this.dragPos.y + (loc.y - this.dragStart.y), 0);
            }, this);
            titleBar.on(cc.Node.EventType.TOUCH_END, (e) => {
              e.propagationStopped = true;
              this.dragStart = null;
            }, this);
            panel.addChild(titleBar);
            titleBar.setPosition(0, ph / 2 - 60, 0);

            const closeBtn = this.makeButton(panel, 'X', pw / 2 - 42, ph / 2 - 42, 54, 54, () => {
              this.setMenuVisible(false);
            });
            closeBtn.node.setSiblingIndex(panel.children.length - 1);

            this.autoBtn = this.makeButton(panel, 'AUTO: OFF', 0, 135, 330, 72, () => {
              this.onToggleAuto();
            });
            this.modeBtn = this.makeButton(panel, this.orderLabel(), 0, 45, 330, 64, () => {
              this.toggleModeDropdown();
            });
            this.modeBtn.label.fontSize = 24;
            this.modeBtn.label.lineHeight = 28;
            this.stageBtn = this.makeButton(panel, 'AUTO ẢI: OFF', 0, -50, 330, 64, () => {
              this.onToggleStageAuto();
            });
            this.stageBtn.label.fontSize = 24;
            this.stageBtn.label.lineHeight = 28;
            this.statusLabel = this.makeLabel(panel, this.autoStatus, 16, new cc.Color(180, 220, 255, 255), 0, -130, 340, 38);
            this.stageStatusLabel = this.makeLabel(panel, this.stageStatus, 16, new cc.Color(150, 220, 180, 255), 0, -182, 350, 38);

            this.modeList = new cc.Node('QOL_MODE_LIST');
            const mlUt = this.modeList.addComponent(cc.UITransform);
            mlUt.setContentSize(330, 124);
            const mlG = this.modeList.addComponent(cc.Graphics);
            this.panel(mlG, 330, 124, 12, new cc.Color(12, 18, 32, 250), new cc.Color(80, 160, 255, 255));
            this.modeList.on(cc.Node.EventType.TOUCH_START, (e) => { e.propagationStopped = true; }, this);
            this.modeList.on(cc.Node.EventType.TOUCH_MOVE, (e) => { e.propagationStopped = true; }, this);
            this.modeList.on(cc.Node.EventType.TOUCH_END, (e) => { e.propagationStopped = true; }, this);
            this.modeList.on(cc.Node.EventType.TOUCH_CANCEL, (e) => { e.propagationStopped = true; }, this);
            panel.addChild(this.modeList);
            this.modeList.setPosition(0, -10, 0);
            this.modeList.active = false;
            this.modeOptions = [
              { key: 'low', label: 'LOW>HIGH' },
              { key: 'high', label: 'HIGH>LOW' }
            ];
            this.modeOptionButtons = [];
            for (let i = 0; i < this.modeOptions.length; i++) {
              const opt = this.modeOptions[i];
              const b = this.makeButton(this.modeList, opt.label, 0, 28 - i * 56, 300, 50, () => {
                this.setOrderMode(opt.key);
              });
              this.modeOptionButtons.push(b);
            }
            this.refreshModeOptions();

            this.autoBtn.label.string = 'AUTO: ' + (this.autoOn ? 'BẬT' : 'TẮT');
            this.modeBtn.label.string = this.orderLabel();
            this.stageBtn.label.string = 'AUTO ẢI: ' + (this.stageAutoOn ? 'BẬT' : 'TẮT');
            this.statusLabel.string = this.autoStatus;
            this.stageStatusLabel.string = this.stageStatus;

            this.menuRoot.active = false;
            this.dimNode.active = false;
            this.menuVisible = false;
            this.modeOpen = false;

            this.iconNode = this.makeIcon(parent, sw, sh);

            this.bringToFront();
            console.log('[QOL] icon built');
            console.log('[QOL] menu hidden');
            console.log('[QOL] menu installed');
          } catch (e) {
            console.log('[QOL] buildUI error: ' + e + ' stack=' + (e && e.stack));
          }
        }
        toggleMenu() {
          this.setMenuVisible(!this.menuVisible);
        }
        setMenuVisible(v) {
          this.menuVisible = v;
          if (this.menuRoot) this.menuRoot.active = v;
          if (this.dimNode) this.dimNode.active = v;
          if (!v) this.closeModeDropdown();
          this.bringToFront();
          console.log('[QOL] menu ' + (v ? 'shown' : 'hidden'));
        }
        setAutoStatus(s) {
          this.autoStatus = s;
          if (s === this.lastStatus) return;
          this.lastStatus = s;
          if (this.statusLabel && this.statusLabel.isValid) this.statusLabel.string = s;
          console.log('[QOL] ' + s);
        }
        setStageStatus(s) {
          this.stageStatus = s;
          if (s === this.lastStageStatus) return;
          this.lastStageStatus = s;
          if (this.stageStatusLabel && this.stageStatusLabel.isValid) this.stageStatusLabel.string = s;
          console.log('[QOL] ' + s);
        }
        orderLabel() {
          return 'CHẾ ĐỘ: ' + (this.orderMode === 'low' ? 'LOW>HIGH' : 'HIGH>LOW') + ' ▾';
        }
        modeLabel() {
          return this.orderMode === 'low' ? 'LOW>HIGH' : 'HIGH>LOW';
        }
        refreshModeOptions() {
          if (!this.modeOptionButtons) return;
          for (let i = 0; i < this.modeOptionButtons.length; i++) {
            const b = this.modeOptionButtons[i];
            const opt = this.modeOptions[i];
            if (b && b.label && b.label.isValid) {
              b.label.string = (opt.key === this.orderMode ? '✓ ' : '') + opt.label;
            }
          }
        }
        toggleModeDropdown() {
          this.setModeDropdown(!this.modeOpen);
        }
        setModeDropdown(open) {
          this.modeOpen = !!open;
          if (this.modeList) this.modeList.active = this.modeOpen;
          this.refreshModeOptions();
          this.bringToFront();
          console.log('[QOL] mode dropdown ' + (this.modeOpen ? 'shown' : 'hidden'));
        }
        closeModeDropdown() {
          if (this.modeOpen || (this.modeList && this.modeList.active)) this.setModeDropdown(false);
        }
        setOrderMode(mode) {
          if (mode !== 'low' && mode !== 'high') return;
          this.orderMode = mode;
          if (this.modeBtn && this.modeBtn.label && this.modeBtn.label.isValid) {
            this.modeBtn.label.string = this.orderLabel();
          }
          this.refreshModeOptions();
          this.closeModeDropdown();
          console.log('[QOL] order mode ' + this.orderMode);
          if (this.autoOn) {
            this.autoTick();
          } else {
            this.setAutoStatus('Order: ' + this.modeLabel());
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
        async loadStageApi() {
          if (this.stageApi) return this.stageApi;
          if (this.stageApiPromise) return this.stageApiPromise;
          this.stageApiPromise = Promise.all([
            System.import('chunks:///_virtual/StageUtil.ts'),
            System.import('chunks:///_virtual/BSEntry.ts'),
            System.import('chunks:///_virtual/GameManager.ts'),
            System.import('chunks:///_virtual/SceneType.ts'),
            System.import('chunks:///_virtual/UIManager.ts'),
            System.import('chunks:///_virtual/UIWindowType.ts'),
            System.import('chunks:///_virtual/StorageManager.ts'),
            System.import('chunks:///_virtual/GlobalDefine.ts'),
            System.import('chunks:///_virtual/BattleManager.ts')
          ]).then((mods) => {
            this.stageApi = {
              StageUtil: mods[0].StageUtil,
              BSEntry: mods[1].BSEntry,
              GameManager: mods[2].GameManager,
              SceneType: mods[3].SceneType,
              UIManager: mods[4].UIManager,
              UIWindowType: mods[5].UIWindowType,
              StorageForeverKey: mods[6].StorageForeverKey,
              EBattleType: mods[7].EBattleType,
              BattleManager: mods[8].BattleManager
            };
            console.log('[QOL] stage api ready');
            return this.stageApi;
          }).catch((e) => {
            this.stageApiPromise = null;
            console.log('[QOL] stage api error: ' + e + ' stack=' + (e && e.stack));
            throw e;
          });
          return this.stageApiPromise;
        }
        isStageContext(api) {
          try {
            const scene = api.GameManager.instance.curSceneType;
            if (scene === api.SceneType.Stage) return true;
            const ui = api.UIManager.instance;
            if (ui.isOpenedWindow(api.UIWindowType.STAGE_BATTLE_WIN_POP)) return true;
            if (ui.isOpenedWindow(api.UIWindowType.BATTLE_FAILED_POP)) return true;
            if (scene === api.SceneType.Battle && api.BattleManager.instance.getBattleInc(api.EBattleType.MainLine)) return true;
            return false;
          } catch (e) {
            return false;
          }
        }
        stageOpenLevelSafe(api, stage) {
          try {
            if (!stage || stage < 1) return null;
            const need = api.StageUtil.stageOpenLevel(stage);
            return need == null ? null : need;
          } catch (e) {
            return null;
          }
        }
        async reconcileStageAuto() {
          if (this.stageReconciled || this.stageReconciling) return;
          this.stageReconciling = true;
          try {
            const api = await this.loadStageApi();
            const model = api.BSEntry.model;
            if (!model || !model.playerInfo) return;
            if (this.stageAutoOn) {
              this.stageReconciled = true;
              return;
            }
            const storage = api.BSEntry.storage;
            if (storage.getPrivateNumber('QOL_STAGE_AUTO', 0)) {
              storage.setPrivateCookie(api.StorageForeverKey.AUTO_STATE_BATTLE, 0);
              storage.setPrivateCookie('QOL_STAGE_AUTO', 0);
              console.log('[QOL] cleared stale stage auto');
            }
            this.stageReconciled = true;
          } catch (e) {
            console.log('[QOL] stage reconcile error: ' + e);
          } finally {
            this.stageReconciling = false;
          }
        }
        async onToggleStageAuto() {
          if (this.stageAutoOn) {
            this.stopStageAuto('off');
            return;
          }
          this.setStageStatus('Ải: loading...');
          try {
            await this.loadStageApi();
            this.enableStageAuto();
          } catch (e) {
            this.stopStageAuto('api error');
            this.setStageStatus('Ải: API error');
          }
        }
        enableStageAuto() {
          const api = this.stageApi;
          if (!api) return;
          const model = api.BSEntry.model;
          if (!model || !model.playerInfo) {
            this.setStageStatus('Ải: chưa đăng nhập');
            return;
          }
          if (!this.isStageContext(api)) {
            this.setStageStatus('Ải: mở màn ải để bật');
            return;
          }
          const stage = model.getMainlineStage();
          if (!stage || stage < 2) {
            this.setStageStatus('Ải: chưa mở');
            return;
          }
          const need = this.stageOpenLevelSafe(api, stage);
          if (need == null) {
            this.setStageStatus('Ải: không có cấu hình');
            return;
          }
          if ((model.playerInfo.level || 0) < need) {
            this.setStageStatus('Ải: cần Lv ' + need + ' cho ải ' + stage);
            return;
          }
          this.stageAutoOn = true;
          this.stagePending = false;
          this.stageAdvancingAt = 0;
          this.stageSkipAt = 0;
          this.stageNextAt = 0;
          this.stageOutsideSince = 0;
          if (this.stageBtn && this.stageBtn.label && this.stageBtn.label.isValid) {
            this.stageBtn.label.string = 'AUTO ẢI: BẬT';
          }
          try {
            api.BSEntry.storage.setPrivateCookie('QOL_STAGE_AUTO', 1);
            api.BSEntry.storage.setPrivateCookie(api.StorageForeverKey.AUTO_STATE_BATTLE, 1);
          } catch (e) {
            console.log('[QOL] stage cookie error: ' + e);
          }
          try {
            const ui = api.UIManager.instance;
            if (ui.isOpenedWindow(api.UIWindowType.STAGE_BATTLE_WIN_POP)) {
              const w = ui.getWindow(api.UIWindowType.STAGE_BATTLE_WIN_POP);
              if (w && w.view && w.view._refreshAutoBtn) w.view._refreshAutoBtn();
            }
          } catch (e) {
          }
          this.setStageStatus('Ải ' + stage + ' | Lv OK');
          if (!this.stageAutoTimer) this.stageAutoTimer = setInterval(() => this.stageTick(), 1000);
          this.stageTick();
          console.log('[QOL] stage auto on');
        }
        stopStageAuto(reason) {
          const wasOn = this.stageAutoOn;
          this.stageAutoOn = false;
          this.stagePending = false;
          this.stageAdvancingAt = 0;
          this.stageSkipAt = 0;
          this.stageOutsideSince = 0;
          if (this.stageAutoTimer) {
            clearInterval(this.stageAutoTimer);
            this.stageAutoTimer = null;
          }
          if (this.stageBtn && this.stageBtn.label && this.stageBtn.label.isValid) {
            this.stageBtn.label.string = 'AUTO ẢI: TẮT';
          }
          this.clearOfficialStageAuto();
          this.setStageStatus('Ải: OFF' + (reason ? ' | ' + reason : ''));
          if (wasOn) console.log('[QOL] stage auto off ' + (reason || ''));
        }
        clearOfficialStageAuto() {
          const api = this.stageApi;
          if (!api) return;
          try {
            api.BSEntry.storage.setPrivateCookie(api.StorageForeverKey.AUTO_STATE_BATTLE, 0);
            api.BSEntry.storage.setPrivateCookie('QOL_STAGE_AUTO', 0);
          } catch (e) {
          }
          try {
            const ui = api.UIManager.instance;
            if (ui.isOpenedWindow(api.UIWindowType.STAGE_BATTLE_WIN_POP)) {
              const w = ui.getWindow(api.UIWindowType.STAGE_BATTLE_WIN_POP);
              if (w && w.view && w.view.stopAutoFight) w.view.stopAutoFight();
            }
          } catch (e) {
          }
        }
        tryStageSkip(api, ui, stage) {
          try {
            const now = Date.now();
            if (this.stageSkipAt && now - this.stageSkipAt < 2000) return false;
            const w = ui.getWindow(api.UIWindowType.PVE_BATTLE_VIEW);
            const v = w && w.view;
            if (!v || !v._btn_skip || !v._btn_skip.visible) return false;
            this.stageSkipAt = now;
            if (v._onBtnSkip) {
              v._onBtnSkip();
            } else {
              const battle = api.BattleManager.instance.getBattleInc(api.EBattleType.MainLine);
              if (!battle || !battle.skipBattle) return false;
              battle.skipBattle();
            }
            console.log('[QOL] stage skip ' + stage);
            return true;
          } catch (e) {
            console.log('[QOL] stage skip error: ' + e);
            return false;
          }
        }
        async stageTick() {
          if (!this.stageAutoOn || this.stageAutoTicking || !this.appActive) return;
          this.stageAutoTicking = true;
          try {
            const api = await this.loadStageApi();
            const model = api.BSEntry.model;
            if (!model || !model.playerInfo) {
              this.setStageStatus('Ải: chờ đăng nhập');
              return;
            }
            if (!this.isStageContext(api)) {
              const outside = Date.now();
              if (!this.stageOutsideSince) this.stageOutsideSince = outside;
              if (outside - this.stageOutsideSince < 8000) {
                this.setStageStatus('Ải: đang chuyển...');
                return;
              }
              this.stopStageAuto('rời màn ải');
              return;
            }
            this.stageOutsideSince = 0;
            const stage = model.getMainlineStage();
            const level = model.playerInfo.level || 0;
            if (!stage || stage < 2) {
              this.stopStageAuto('ải chưa mở');
              return;
            }
            const need = this.stageOpenLevelSafe(api, stage);
            if (need == null) {
              this.stopStageAuto('không có cấu hình ải');
              return;
            }
            if (level < need) {
              this.stopStageAuto('cần Lv ' + need + ' cho ải ' + stage);
              return;
            }
            const ui = api.UIManager.instance;
            const winOpen = ui.isOpenedWindow(api.UIWindowType.STAGE_BATTLE_WIN_POP);
            const failOpen = ui.isOpenedWindow(api.UIWindowType.BATTLE_FAILED_POP);
            if (failOpen) {
              this.stopStageAuto('thua ải ' + stage);
              return;
            }
            if (winOpen) {
              if (!this.stagePending) {
                this.stagePending = true;
                this.stagePendingAt = Date.now();
              }
              let stored = 0;
              try {
                stored = api.BSEntry.storage.getPrivateNumber(api.StorageForeverKey.AUTO_STATE_BATTLE, 0);
              } catch (e) {
              }
              if (stored !== 1) {
                this.stopStageAuto('auto trong popup đã tắt');
                return;
              }
              const now = Date.now();
              if (this.stageAdvancingAt && now - this.stageAdvancingAt < 10000) {
                this.setStageStatus('Ải ' + stage + ' | đang qua ải');
                return;
              }
              this.stageAdvancingAt = now;
              this.setStageStatus('Ải ' + stage + ' | qua ải ngay');
              try {
                const w = ui.getWindow(api.UIWindowType.STAGE_BATTLE_WIN_POP);
                if (w && w.view && w.view._onBtnNextLevel) {
                  w.view._onBtnNextLevel();
                  console.log('[QOL] stage next now');
                } else if (w && w.view && w.view._exitPop) {
                  if (w.view._stopAutoTimer) w.view._stopAutoTimer();
                  w.view._exitPop(true);
                  console.log('[QOL] stage exit now');
                }
              } catch (e) {
                console.log('[QOL] stage next error: ' + e);
              }
              return;
            }
            const battle = api.BattleManager.instance.getBattleInc(api.EBattleType.MainLine);
            if (battle) {
              this.stagePending = false;
              this.stageAdvancingAt = 0;
              if (this.tryStageSkip(api, ui, stage)) {
                this.setStageStatus('Ải ' + stage + ' | bỏ qua trận');
              } else {
                this.setStageStatus('Ải ' + stage + ' | đang đánh');
              }
              return;
            }
            const now = Date.now();
            if (this.stagePending && now - this.stagePendingAt < 15000) {
              this.setStageStatus('Ải ' + stage + ' | đang gửi');
              return;
            }
            if (now < this.stageNextAt) return;
            this.stagePending = true;
            this.stagePendingAt = now;
            this.stageNextAt = now + 2500;
            this.setStageStatus('Ải ' + stage + ' | bắt đầu');
            api.StageUtil.stageFight(stage);
          } catch (e) {
            console.log('[QOL] stage error: ' + e + ' stack=' + (e && e.stack));
            this.setStageStatus('Ải: error');
          } finally {
            this.stageAutoTicking = false;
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
            this.autoBtn.label.string = 'AUTO: ' + (on ? 'BẬT' : 'TẮT');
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
