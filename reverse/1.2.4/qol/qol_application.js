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
          this.iconDragStart = null;
          this.iconDragPos = null;
          this.iconDragged = false;
          this.appActive = true;
          this.lifecycleBound = false;
          this.stageAutoOn = false;
          this.stageAutoTimer = null;
          this.stageAutoTicking = false;
          this.stageApi = null;
          this.stageApiPromise = null;
          this.stageNextAt = 0;
          this.stagePending = false;
          this.stagePendingAt = 0;
          this.stageAdvancingAt = 0;
          this.stageAdvancingStage = 0;
          this.stageSkipAt = 0;
          this.stageSkipStage = 0;
          this.stageFailAt = 0;
          this.stageFailStage = 0;
          this.stageOutsideSince = 0;
          this.stageStatus = 'Ải: OFF';
          this.lastStageStatus = '';
          this.stageBtn = null;
          this.stageStatusLabel = null;
          this.radarAutoOn = false;
          this.radarStatus = 'TÌNH BÁO: TẮT';
          this.lastRadarStatus = '';
          this.radarBtn = null;
          this.radarStatusLabel = null;
          this.stageReconciled = false;
          this.stageReconciling = false;
          console.log('[QOL] application.js loaded (canonical)');
        }
        init(engine) {
          cc = engine;
          System.import('./qol_production.js').then(m => m.install(this, engine)).catch(e => console.log('[QOL] production load error: ' + e));
          System.import('./qol_dualcombine.js').then(m => m.install(this, engine)).catch(e => console.log('[QOL] dualcombine load error: ' + e));
          System.import('./qol_citywar.js').then(m => m.install(this, engine)).catch(e => console.log('[QOL] citywar load error: ' + e));
          System.import('./qol_pirate.js').then(m => m.install(this, engine)).catch(e => console.log('[QOL] pirate load error: ' + e));
          System.import('./qol_radar.js').then(m => m.install(this, engine)).catch(e => console.log('[QOL] radar load error: ' + e));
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
            this.radarBtn = null;
            this.radarStatusLabel = null;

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

            this.makeLabel(panel, 'AUTO CHẾ ĐỒ', 30, new cc.Color(120, 220, 255, 255), 12, ph / 2 - 44, pw - 200, 48);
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

            this.radarBtn = this.makeButton(panel, 'AUTO TÌNH BÁO: OFF', 0, 90, 330, 52, () => {
              this.onToggleRadarAuto();
            });
            this.radarBtn.label.fontSize = 22;
            this.radarBtn.label.lineHeight = 26;
            this.stageBtn = this.makeButton(panel, 'AUTO ẢI: OFF', 0, 20, 330, 52, () => {
              this.onToggleStageAuto();
            });
            this.stageBtn.label.fontSize = 23;
            this.stageBtn.label.lineHeight = 27;
            this.radarStatusLabel = this.makeLabel(panel, this.radarStatus, 13, new cc.Color(255, 210, 130, 255), 0, -35, 360, 24);
            this.stageStatusLabel = this.makeLabel(panel, this.stageStatus, 15, new cc.Color(150, 220, 180, 255), 0, -70, 350, 24);

            this.stageBtn.label.string = 'AUTO ẢI: ' + (this.stageAutoOn ? 'BẬT' : 'TẮT');
            this.radarBtn.label.string = 'AUTO TÌNH BÁO: ' + (this.radarAutoOn ? 'BẬT' : 'TẮT');
            this.radarStatusLabel.string = this.radarStatus;
            this.stageStatusLabel.string = this.stageStatus;

            this.menuRoot.active = false;
            this.dimNode.active = false;
            this.menuVisible = false;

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
          this.bringToFront();
          console.log('[QOL] menu ' + (v ? 'shown' : 'hidden'));
        }
        setStageStatus(s) {
          this.stageStatus = s;
          if (s === this.lastStageStatus) return;
          this.lastStageStatus = s;
          if (this.stageStatusLabel && this.stageStatusLabel.isValid)
            this.stageStatusLabel.string = s;
          console.log('[QOL] ' + s);
        }
        setRadarStatus(s) {
          this.radarStatus = s;
          if (s === this.lastRadarStatus) return;
          this.lastRadarStatus = s;
          if (this.radarStatusLabel && this.radarStatusLabel.isValid)
            this.radarStatusLabel.string = s;
          console.log('[QOL] ' + s);
        }
        onToggleRadarAuto() {
          const controller = this.__qolRadar;
          if (controller && typeof controller.toggleAuto === 'function') {
            this.radarAutoOn = !!controller.toggleAuto();
          } else {
            this.radarAutoOn = !this.radarAutoOn;
          }
          if (this.radarBtn && this.radarBtn.label && this.radarBtn.label.isValid) {
            this.radarBtn.label.string = 'AUTO TÌNH BÁO: ' + (this.radarAutoOn ? 'BẬT' : 'TẮT');
          }
          console.log('[QOL] radar auto ' + (this.radarAutoOn ? 'on' : 'off'));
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
              StorageCookieKey: mods[6].StorageCookieKey,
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
        setStageFastSkip(enabled, api) {
          const a = api || this.stageApi;
          if (!a) return;
          try {
            const storage = a.BSEntry && a.BSEntry.storage;
            if (!storage) return;
            const key = (a.StorageCookieKey && a.StorageCookieKey.TEST_SKIP_SECONDS) || 'TEST_SKIP_SECONDS';
            const marker = 'QOL_STAGE_FAST_SKIP';
            if (enabled) {
              let already = false;
              try {
                if (storage.hasPrivateCookieForDay) {
                  already = !!storage.hasPrivateCookieForDay(key);
                } else if (storage.getPrivateCookie && storage.getDayKey) {
                  already = storage.getPrivateCookie(key) === storage.getDayKey();
                }
              } catch (e) {
              }
              if (!already) {
                if (storage.setPrivateCookieForDay) {
                  storage.setPrivateCookieForDay(key);
                } else if (storage.setPrivateCookie && storage.getDayKey) {
                  storage.setPrivateCookie(key, storage.getDayKey());
                } else {
                  return;
                }
                storage.setPrivateCookie(marker, 1);
                console.log('[QOL] stage fast skip cookie on');
              }
            } else {
              let owned = 0;
              try {
                if (storage.getPrivateNumber) owned = storage.getPrivateNumber(marker, 0);
              } catch (e) {
              }
              if (owned === 1 && storage.remove) {
                storage.remove(key);
                storage.setPrivateCookie(marker, 0);
                console.log('[QOL] stage fast skip cookie off');
              }
            }
          } catch (e) {
            console.log('[QOL] stage fast skip cookie error: ' + e);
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
              this.setStageFastSkip(false, api);
              console.log('[QOL] cleared stale stage auto');
            } else if (storage.getPrivateNumber('QOL_STAGE_FAST_SKIP', 0) === 1) {
              this.setStageFastSkip(false, api);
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
          this.stageAdvancingStage = 0;
          this.stageSkipAt = 0;
          this.stageSkipStage = 0;
          this.stageFailAt = 0;
          this.stageFailStage = 0;
          this.stageNextAt = 0;
          this.stageOutsideSince = 0;
          if (this.stageBtn && this.stageBtn.label && this.stageBtn.label.isValid) {
            this.stageBtn.label.string = 'AUTO ẢI: BẬT';
          }
          try {
            api.BSEntry.storage.setPrivateCookie('QOL_STAGE_AUTO', 1);
            api.BSEntry.storage.setPrivateCookie(api.StorageForeverKey.AUTO_STATE_BATTLE, 1);
            this.setStageFastSkip(true, api);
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
          this.stageAdvancingStage = 0;
          this.stageSkipAt = 0;
          this.stageSkipStage = 0;
          this.stageFailAt = 0;
          this.stageFailStage = 0;
          this.stageOutsideSince = 0;
          if (this.stageAutoTimer) {
            clearInterval(this.stageAutoTimer);
            this.stageAutoTimer = null;
          }
          if (this.stageBtn && this.stageBtn.label && this.stageBtn.label.isValid) {
            this.stageBtn.label.string = 'AUTO ẢI: TẮT';
          }
          this.setStageFastSkip(false);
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
            if (stage === 5) return false;
            const battle = api.BattleManager.instance.getBattleInc(api.EBattleType.MainLine);
            if (!battle || battle.isEnd) return false;
            if (battle.isStart === false) return false;
            if (this.stageSkipStage === stage && this.stageSkipAt && now - this.stageSkipAt < 500) return false;
            const w = ui.getWindow(api.UIWindowType.PVE_BATTLE_VIEW);
            const v = w && w.view;
            if (!v) return false;
            this.stageSkipStage = stage;
            this.stageSkipAt = now;
            if (typeof v._skipEndTime === 'number') v._skipEndTime = 0;
            if (v._btn_skip) v._btn_skip.visible = true;
            if (battle.skipBattle) {
              battle.skipBattle();
            } else if (v._onBtnSkip) {
              v._onBtnSkip();
            } else {
              return false;
            }
            this.stageNextAt = now + 2500;
            console.log('[QOL] stage skip fast ' + stage);
            return true;
          } catch (e) {
            console.log('[QOL] stage skip error: ' + e);
            return false;
          }
        }
        retryStageAfterFail(api, ui, stage) {
          try {
            const now = Date.now();
            const same = this.stageFailStage === stage && this.stageFailAt;
            if (same && now - this.stageFailAt < 1500) {
              this.setStageStatus('Ải ' + stage + ' | đang thử lại');
              return true;
            }
            const w = ui.getWindow(api.UIWindowType.BATTLE_FAILED_POP);
            const v = w && w.view;
            this.stageFailStage = stage;
            this.stageFailAt = now;
            this.stagePending = true;
            this.stagePendingAt = now;
            this.stageNextAt = now + 3000;
            this.stageAdvancingAt = 0;
            this.stageAdvancingStage = 0;
            this.stageSkipAt = 0;
            this.stageSkipStage = 0;
            if (!same && v && v._onBtnFightAgain) {
              this.setStageStatus('Ải ' + stage + ' | thua, thử lại');
              console.log('[QOL] stage retry after fail ' + stage);
              v._onBtnFightAgain();
              return true;
            }
            this.setStageStatus('Ải ' + stage + ' | thua, thử lại');
            console.log('[QOL] stage retry force ' + stage);
            if (v && v._closeSelf) {
              v._closeSelf();
            } else if (w && w.close) {
              w.close();
            }
            api.StageUtil.stageFight(stage);
            return true;
          } catch (e) {
            console.log('[QOL] stage retry error: ' + e);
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
              if (this.retryStageAfterFail(api, ui, stage)) return;
              this.setStageStatus('Ải ' + stage + ' | thua, chờ thử lại');
              return;
            }
            this.stageFailAt = 0;
            this.stageFailStage = 0;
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
              if (this.stageAdvancingStage === stage && this.stageAdvancingAt && now - this.stageAdvancingAt < 3000) {
                this.setStageStatus('Ải ' + stage + ' | đang qua ải');
                return;
              }
              this.stageAdvancingStage = stage;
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
              this.stageAdvancingStage = 0;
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
      });
    }
  };
});
