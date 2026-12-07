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
          console.log('[QOL] application.js loaded');
        }
        init(engine) {
          cc = engine;
          cc.game.onPostBaseInitDelegate.add(this.onPostInitBase.bind(this));
          cc.game.onPostSubsystemInitDelegate.add(this.onPostSystemInit.bind(this));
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
            const ph = 560;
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

            this.uiBtn = this.makeButton(panel, 'UI: SHOW', 0, 70, 390, 72, () => {
              this.toggleUi();
            });
            this.makeButton(panel, 'HIDE MENU', 0, -20, 390, 72, () => {
              this.setMenuVisible(false);
            });
            this.makeButton(panel, 'RESET UI', 0, -110, 390, 72, () => {
              this.uiHidden = false;
              const ui = this.getCanvas() ? this.getCanvas().node.getChildByName('UIRoot') : null;
              if (ui) ui.active = true;
              this.uiBtn.label.string = 'UI: SHOW';
            });

            this.makeLabel(panel, 'F1: UI   F3: MENU', 18, new cc.Color(140, 160, 190, 255), 0, -ph / 2 + 40, pw - 40, 30);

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
      });
    }
  };
});
