import { COMPETITORS, FRONT_MODS } from '../config/competitors.js';
import { RACE_MODES, PRIMARY_WEAPONS } from '../combat/WeaponConfig.js';
import { GRAPHICS_PRESETS, LAYER_META, TIME_PRESETS } from '../vfx/VisualStack.js';

/**
 * UI, Home Screen, 360° Inspector, 3D Map Viewer, Live Mini-Map & Mobile HUD Manager
 * for Doodh Mandi Race.
 */
export class HUD {
  constructor(callbacks) {
    this.cb = callbacks;

    this.homeOverlay = document.getElementById('home-overlay');
    this.garageOverlay = document.getElementById('garage-overlay');
    this.inspectOverlay = document.getElementById('inspect-overlay');
    this.mapviewOverlay = document.getElementById('mapview-overlay');
    this.victoryOverlay = document.getElementById('victory-overlay');
    this.victoryTitleEl = document.getElementById('victory-title');
    this.victorySubEl = document.getElementById('victory-sub');
    this.victoryStandingsCard = document.getElementById('victory-standings-card');
    this.raceHud = document.getElementById('race-hud');
    this.countdownEl = document.getElementById('countdown-overlay');

    this.rankEl = document.getElementById('hud-rank');
    this.progPctEl = document.getElementById('hud-progress-pct');
    this.spilledEl = document.getElementById('hud-spilled');
    this.standingsEl = document.getElementById('hud-standings');
    this.kmhEl = document.getElementById('hud-kmh');
    this.boostEl = document.getElementById('hud-boost');
    this.rageEl = document.getElementById('hud-rage');
    this.rageSlotEl = document.getElementById('slot-rage');
    this.rageLblEl = document.getElementById('slot-rage-lbl');
    this.primaryNameEl = document.getElementById('slot-primary-name');
    this.specialSlotEl = document.getElementById('slot-special');
    this.specialNameEl = document.getElementById('slot-special-name');
    this.combatDockEl = document.getElementById('combat-dock');
    this.fpsEl = document.getElementById('hud-fps');
    this.toastEl = document.getElementById('hud-toast');
    this.finishBanner = document.getElementById('finish-banner');
    this.finishTitle = document.getElementById('finish-title');
    this.finishSub = document.getElementById('finish-sub');
    this.finishTable = document.getElementById('finish-table');
    this.camCycleBtn = document.getElementById('btn-cam-cycle');
    this.autoGasBtn = document.getElementById('btn-autogas');
    this.inspectTruckNameEl = document.getElementById('inspect-truck-name');
    this.homeTimeBtn = document.getElementById('btn-home-time');

    this.minimapCanvas = document.getElementById('hud-minimap');
    this.minimapCtx = this.minimapCanvas ? this.minimapCanvas.getContext('2d') : null;
    this._minimapBounds = null;
    this._minimapPts = [];

    this.pill1Fill = document.getElementById('pill-1-fill');
    this.pill2Fill = document.getElementById('pill-2-fill');
    this.pill3Fill = document.getElementById('pill-3-fill');
    this.pill1 = document.getElementById('pill-1');
    this.pill2 = document.getElementById('pill-2');
    this.pill3 = document.getElementById('pill-3');

    this.fxDahiEl = document.getElementById('fx-dahi');
    this.fxWiperEl = document.getElementById('fx-wiper');
    this.fxSmokeEl = document.getElementById('fx-smoke');
    this.fxElecEl = document.getElementById('fx-electric');
    this.fxHitEl = document.getElementById('fx-hit');
    this.fxCrackEl = document.getElementById('fx-crack');
    this.dmgPopupEl = document.getElementById('dmg-popup');
    this.healthWrapEl = document.getElementById('hud-health-wrap');
    this.healthLblEl = document.getElementById('hud-health-lbl');
    this.healthValEl = document.getElementById('hud-health-val');
    this.healthFillEl = document.getElementById('hud-health-fill');
    this.gearEl = document.getElementById('hud-gear');
    this.rpmEl = document.getElementById('hud-rpm');
    this.massEl = document.getElementById('hud-mass');
    this.dmgPopupTimer = null;
    this.showcaseBannerEl = document.getElementById('showcase-banner');
    this.showcaseStepEl = document.getElementById('showcase-step');
    this.showcaseTextEl = document.getElementById('showcase-text');

    this.toastTimer = null;
    this.bindStaticButtons();
  }

  initMiniMap(track) {
    if (!track || !track.frames || !this.minimapCanvas) return;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    const pts = [];
    for (let i = 0; i < track.frames.length; i += 6) {
      const p = track.frames[i].pos;
      const u = track.frames[i].u;
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minZ = Math.min(minZ, p.z);
      maxZ = Math.max(maxZ, p.z);
      pts.push({ x: p.x, z: p.z, u });
    }
    this._minimapBounds = { minX, maxX, minZ, maxZ };
    this._minimapPts = pts;
  }

  _mapToMini(x, z) {
    const b = this._minimapBounds;
    const w = this.minimapCanvas.width;
    const h = this.minimapCanvas.height;
    const pad = 12;
    const nx = (x - b.minX) / Math.max(1, b.maxX - b.minX);
    const nz = (z - b.minZ) / Math.max(1, b.maxZ - b.minZ);
    return {
      px: pad + nx * (w - pad * 2),
      py: pad + nz * (h - pad * 2),
    };
  }

  renderMiniMap(player, allRacers) {
    const ctx = this.minimapCtx;
    if (!ctx || !this._minimapBounds) return;
    const w = this.minimapCanvas.width;
    const h = this.minimapCanvas.height;
    ctx.clearRect(0, 0, w, h);

    ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
    ctx.fillRect(0, 0, w, h);

    // Draw 3-zone track ribbon
    ctx.lineCap = 'round';
    ctx.lineWidth = 4;
    for (let i = 1; i < this._minimapPts.length; i++) {
      const a = this._minimapPts[i - 1];
      const b = this._minimapPts[i];
      const pa = this._mapToMini(a.x, a.z);
      const pb = this._mapToMini(b.x, b.z);
      ctx.strokeStyle = a.u < 0.38 ? '#34d399' : a.u < 0.62 ? '#38bdf8' : '#f59e0b';
      ctx.beginPath();
      ctx.moveTo(pa.px, pa.py);
      ctx.lineTo(pb.px, pb.py);
      ctx.stroke();
    }

    // Draw rival dots then player gold marker on top
    for (const r of allRacers) {
      if (r === player) continue;
      const p = this._mapToMini(r.worldPos.x, r.worldPos.z);
      ctx.fillStyle = r.truck.config.livery.badgeColor || '#e2e8f0';
      ctx.beginPath();
      ctx.arc(p.px, p.py, 3.6, 0, Math.PI * 2);
      ctx.fill();
    }
    if (player) {
      const pp = this._mapToMini(player.worldPos.x, player.worldPos.z);
      ctx.fillStyle = '#fde047';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(pp.px, pp.py, 5.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  bindStaticButtons() {
    // Home Screen actions
    document.getElementById('btn-home-play')?.addEventListener('click', () => this.cb.onStartRace());
    document.getElementById('btn-home-garage')?.addEventListener('click', () => this.cb.onOpenGarage());
    document.getElementById('btn-home-inspect')?.addEventListener('click', () => this.cb.onOpenInspect());
    document.getElementById('btn-home-map')?.addEventListener('click', () => this.cb.onOpenMapView());
    document.getElementById('btn-home-time')?.addEventListener('click', () => this.cb.onCycleTimeOfDay?.());

    // Garage actions
    document.getElementById('btn-garage-home')?.addEventListener('click', () => this.cb.onOpenHome());
    document.getElementById('btn-garage-inspect')?.addEventListener('click', () => this.cb.onOpenInspect());
    document.getElementById('btn-garage-map')?.addEventListener('click', () => this.cb.onOpenMapView());
    document.getElementById('btn-start-race')?.addEventListener('click', () => this.cb.onStartRace());

    // 360° Inspector & Victory 3D Angle buttons
    document.getElementById('btn-inspect-back')?.addEventListener('click', () => this.cb.onCloseViewer?.());
    document.getElementById('btn-inspect-race')?.addEventListener('click', () => this.cb.onStartRace());
    document.getElementById('btn-inspect-auto')?.addEventListener('click', (e) => {
      const on = this.cb.onToggleInspectAuto?.();
      e.currentTarget.classList.toggle('active', Boolean(on));
    });
    document.querySelectorAll('#inspect-overlay [data-angle]').forEach((btn) => {
      btn.addEventListener('click', () => this.cb.onInspectPreset?.(btn.dataset.angle));
    });
    document.getElementById('btn-victory-auto')?.addEventListener('click', (e) => {
      const on = this.cb.onToggleInspectAuto?.();
      e.currentTarget.classList.toggle('active', Boolean(on));
    });
    document.querySelectorAll('#victory-overlay [data-vangle]').forEach((btn) => {
      btn.addEventListener('click', () => this.cb.onInspectPreset?.(btn.dataset.vangle));
    });
    document.getElementById('btn-victory-standings')?.addEventListener('click', (e) => {
      this.victoryStandingsCard?.classList.toggle('open');
      e.currentTarget.classList.toggle('active', Boolean(this.victoryStandingsCard?.classList.contains('open')));
    });

    // 3D Map Viewer buttons
    document.getElementById('btn-map-close')?.addEventListener('click', () => this.cb.onCloseViewer?.());
    document.querySelectorAll('#mapview-overlay [data-zone]').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('#mapview-overlay [data-zone]').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.cb.onMapZonePreset?.(btn.dataset.zone);
      });
    });

    const closeGfxDrawer = () => {
      document.getElementById('gfx-drawer')?.classList.remove('open');
      document.getElementById('btn-gfx-toggle')?.classList.remove('active');
    };
    // In-Race HUD buttons
    document.getElementById('btn-open-garage')?.addEventListener('click', () => { closeGfxDrawer(); this.cb.onOpenHome(); });
    document.getElementById('btn-drawer-garage')?.addEventListener('click', () => { closeGfxDrawer(); this.cb.onOpenGarage(); });
    document.getElementById('btn-restart')?.addEventListener('click', () => { closeGfxDrawer(); this.cb.onRestart(); });
    document.getElementById('btn-gfx-close')?.addEventListener('click', () => closeGfxDrawer());
    document.getElementById('btn-race-again')?.addEventListener('click', () => this.cb.onRestart());
    document.getElementById('btn-finish-garage')?.addEventListener('click', () => this.cb.onOpenHome());
    document.getElementById('btn-cam-cycle')?.addEventListener('click', () => this.cb.onCycleCamera?.());
    document.querySelectorAll('#view-switch-bar [data-cam]').forEach((btn) => {
      btn.addEventListener('click', () => this.cb.onSelectCamera?.(btn.dataset.cam));
    });
    document.getElementById('btn-race-map')?.addEventListener('click', () => this.cb.onOpenMapView?.());
    document.getElementById('minimap-box')?.addEventListener('click', () => this.cb.onOpenMapView?.());

    this.autoGasBtn?.addEventListener('click', () => {
      const active = this.cb.onToggleAutoGas?.();
      this.autoGasBtn.classList.toggle('active', Boolean(active));
      this.autoGasBtn.textContent = active ? '🚗 Auto: ON' : '🚗 Auto';
    });

    document.getElementById('btn-gfx-toggle')?.addEventListener('click', (e) => {
      const drawer = document.getElementById('gfx-drawer');
      drawer.classList.toggle('open');
      e.currentTarget.classList.toggle('active', drawer.classList.contains('open'));
    });

    const syncMuteUI = (nowMuted) => {
      const b1 = document.getElementById('btn-mute');
      const b2 = document.getElementById('btn-home-mute');
      if (b1) {
        b1.textContent = nowMuted ? '🔇' : '🔊';
        b1.classList.toggle('active', !nowMuted);
      }
      if (b2) {
        b2.textContent = nowMuted ? '🔇 MUTED' : '🔊 SFX';
        b2.classList.toggle('active', !nowMuted);
      }
    };
    document.getElementById('btn-mute')?.addEventListener('click', () => syncMuteUI(this.cb.onToggleMute()));
    document.getElementById('btn-home-mute')?.addEventListener('click', () => syncMuteUI(this.cb.onToggleMute()));

    document.getElementById('slot-primary')?.addEventListener('click', () => this.cb.onFirePrimary());
    document.getElementById('slot-special')?.addEventListener('click', () => this.cb.onUseSpecial());
    document.getElementById('slot-horn')?.addEventListener('click', () => this.cb.onHorn());
    document.getElementById('btn-baked-swerve')?.addEventListener('click', () => this.cb.onPlayBakedClip?.('overtakeSwerve'));
    document.getElementById('btn-baked-spill')?.addEventListener('click', () => this.cb.onPlayBakedClip?.('rearCanSpill'));
    document.getElementById('btn-baked-rollover')?.addEventListener('click', () => this.cb.onPlayBakedClip?.('sideRollover'));
    document.getElementById('btn-showcase-reel')?.addEventListener('click', () => this.cb.onToggleShowcase?.());
    document.getElementById('btn-g-health-real')?.addEventListener('click', () => this.cb.onSetHealthMode?.(true));
    document.getElementById('btn-g-health-inv')?.addEventListener('click', () => this.cb.onSetHealthMode?.(false));
    document.getElementById('btn-toggle-health-mode')?.addEventListener('click', () => this.cb.onToggleHealthMode?.());
    document.getElementById('btn-toggle-dyn-time')?.addEventListener('click', () => this.cb.onToggleDynamicTime?.());
  }

  syncDynamicTimeUI(enabled) {
    const btn = document.getElementById('btn-toggle-dyn-time');
    if (btn) {
      btn.classList.toggle('active', Boolean(enabled));
      btn.textContent = enabled ? '🕒 Auto Sky (15s): ON' : '🕒 Auto Sky (15s): OFF';
    }
  }

  syncHealthModeUI(enabled) {
    document.getElementById('btn-g-health-real')?.classList.toggle('active', Boolean(enabled));
    document.getElementById('btn-g-health-inv')?.classList.toggle('active', !enabled);
    const inRaceBtn = document.getElementById('btn-toggle-health-mode');
    if (inRaceBtn) {
      inRaceBtn.classList.toggle('active', Boolean(enabled));
      inRaceBtn.textContent = enabled ? '❤️ Health Damage: ON' : '🛡️ Health: INVINCIBLE';
    }
    if (this.healthWrapEl) {
      this.healthWrapEl.style.display = enabled ? 'block' : 'none';
    }
  }

  showDamagePopup(text, kind = 'dmg') {
    if (!this.dmgPopupEl) return;
    this.dmgPopupEl.textContent = text;
    this.dmgPopupEl.className = `show ${kind}`;
    clearTimeout(this.dmgPopupTimer);
    this.dmgPopupTimer = setTimeout(() => {
      this.dmgPopupEl.className = '';
    }, 850);
  }

  setScreen(screen) {
    this.homeOverlay.style.display = screen === 'HOME' ? 'flex' : 'none';
    this.garageOverlay.style.display = screen === 'GARAGE' ? 'flex' : 'none';
    this.inspectOverlay.style.display = screen === 'INSPECT' ? 'flex' : 'none';
    this.mapviewOverlay.style.display = screen === 'MAP_VIEW' ? 'flex' : 'none';
    if (this.victoryOverlay) this.victoryOverlay.style.display = screen === 'VICTORY' ? 'flex' : 'none';
    const isRace = screen === 'COUNTDOWN' || screen === 'RACING';
    this.raceHud.style.display = isRace ? 'block' : 'none';
    if (screen !== 'VICTORY' && this.victoryStandingsCard) {
      this.victoryStandingsCard.classList.remove('open');
    }
  }

  showVictoryShowcase(winnerCfg, myRank, player, sorted, topSpeedKmh) {
    this.setScreen('VICTORY');
    if (this.victoryTitleEl) {
      this.victoryTitleEl.textContent =
        myRank === 1
          ? `🏆 P1 BEST MAZDA — ${winnerCfg.name} WINS!`
          : `🏆 BEST MAZDA: ${winnerCfg.name} (You Finished P${myRank})`;
    }
    if (this.victorySubEl) {
      this.victorySubEl.textContent =
        `Time: ${player.finishTime.toFixed(1)}s • Top Speed: ${topSpeedKmh} km/h • Health: ${Math.round(player.health)}% • Cans Spilled: ${player.spilledCans}`;
    }
    if (this.finishTable) {
      this.finishTable.innerHTML = sorted
        .map(
          (r, i) =>
            `<div class="st-row${r === player ? ' me' : ''}"><span>${i === 0 ? '🏆 ' : ''}P${i + 1} ${r.truck.config.shortName}</span><span>${Math.round(r.u * 100)}%</span></div>`
        )
        .join('');
    }
    // Show standings card expanded by default on wide desktop, tucked neatly behind button on mobile so 3D truck shines!
    if (this.victoryStandingsCard) {
      this.victoryStandingsCard.classList.toggle('open', window.innerWidth >= 900);
    }
  }

  updateCameraLabel(label, modeId = '') {
    if (this.camCycleBtn) this.camCycleBtn.textContent = `📷 ${label}`;
    if (modeId) {
      document.querySelectorAll('#view-switch-bar [data-cam]').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.cam === modeId);
      });
    }
  }

  syncAutoGasUI(active) {
    if (this.autoGasBtn) {
      this.autoGasBtn.classList.toggle('active', Boolean(active));
      this.autoGasBtn.textContent = active ? '🚗 Auto: ON' : '🚗 Auto';
    }
  }

  showShowcaseBanner(stepLabel, text) {
    if (!this.showcaseBannerEl) return;
    if (!stepLabel && !text) {
      this.showcaseBannerEl.classList.remove('show');
      return;
    }
    this.showcaseStepEl.textContent = stepLabel;
    this.showcaseTextEl.textContent = text;
    this.showcaseBannerEl.classList.add('show');
  }

  syncLayerCheckboxes(layers) {
    const box = document.getElementById('layer-toggles');
    if (!box) return;
    const inputs = box.querySelectorAll('input[type="checkbox"]');
    LAYER_META.forEach((item, idx) => {
      if (inputs[idx]) inputs[idx].checked = Boolean(layers[item.key]);
    });
  }

  showGarage(visible) {
    this.setScreen(visible ? 'GARAGE' : 'RACING');
  }

  renderGarageOptions(state) {
    const selectedCfg = COMPETITORS.find((c) => c.id === state.playerDairyId) || COMPETITORS[0];
    if (this.inspectTruckNameEl) {
      this.inspectTruckNameEl.textContent = `🔄 360° INSPECT — ${selectedCfg.name}`;
    }
    if (this.homeTimeBtn && TIME_PRESETS[state.timeOfDay]) {
      const ico = state.timeOfDay === 'KARACHI_NOON' ? '☀️' : state.timeOfDay === 'FAJR_DAWN' ? '🌙' : '🌅';
      this.homeTimeBtn.textContent = `${ico} ${TIME_PRESETS[state.timeOfDay].label}`;
    }

    // 1. Dairy Truck Selector (both Home Screen Quick Strip AND Garage!)
    for (const boxId of ['home-trucks', 'g-trucks']) {
      const truckBox = document.getElementById(boxId);
      if (!truckBox) continue;
      truckBox.innerHTML = '';
      COMPETITORS.forEach((c) => {
        const b = document.createElement('button');
        b.textContent = c.shortName;
        b.style.borderLeft = `4px solid ${c.livery.badgeColor}`;
        if (c.id === state.playerDairyId) b.classList.add('active');
        b.addEventListener('click', () => this.cb.onSelectDairy(c.id));
        truckBox.appendChild(b);
      });
    }

    // 2. Front Attachment Selector
    const modBox = document.getElementById('g-mods');
    if (modBox) {
      modBox.innerHTML = '';
      FRONT_MODS.forEach((m) => {
        const b = document.createElement('button');
        b.textContent = m.label;
        if (m.id === state.frontMod) b.classList.add('active');
        b.addEventListener('click', () => this.cb.onSelectFrontMod(m.id));
        modBox.appendChild(b);
      });
    }

    // 3. Race Mode Selector
    const modeBox = document.getElementById('g-modes');
    if (modeBox) {
      modeBox.innerHTML = '';
      for (const m of Object.values(RACE_MODES)) {
        const b = document.createElement('button');
        b.textContent = m.label;
        if (m.id === state.mode) b.classList.add('active');
        b.addEventListener('click', () => this.cb.onSelectMode(m.id));
        modeBox.appendChild(b);
      }
    }
    const modeDesc = document.getElementById('g-mode-desc');
    if (modeDesc) modeDesc.textContent = RACE_MODES[state.mode].desc;

    // 4. Slot 1 Primary Weapon Selector
    const primBox = document.getElementById('g-primary');
    if (primBox) {
      primBox.innerHTML = '';
      for (const w of Object.values(PRIMARY_WEAPONS)) {
        const allowed = state.mode === 'FULL_GUNS' || (state.mode === 'DESI_CHAOS' && w.modeReq === 'DESI_CHAOS');
        const b = document.createElement('button');
        b.textContent = `${w.icon} ${w.label}`;
        b.disabled = !allowed;
        if (!allowed) b.style.opacity = '0.35';
        if (w.id === state.primaryWeapon) b.classList.add('active');
        b.addEventListener('click', () => this.cb.onSelectPrimary(w.id));
        primBox.appendChild(b);
      }
    }

    // 4.5. Time of Day
    for (const boxId of ['g-time', 'time-buttons']) {
      const box = document.getElementById(boxId);
      if (!box) continue;
      box.innerHTML = '';
      for (const [id, t] of Object.entries(TIME_PRESETS)) {
        const b = document.createElement('button');
        b.textContent = t.label;
        if (id === state.timeOfDay) b.classList.add('active');
        b.addEventListener('click', () => this.cb.onSelectTimeOfDay?.(id));
        box.appendChild(b);
      }
    }

    // 5. Graphics Presets
    for (const boxId of ['g-presets', 'preset-buttons']) {
      const box = document.getElementById(boxId);
      if (!box) continue;
      box.innerHTML = '';
      for (const [id, p] of Object.entries(GRAPHICS_PRESETS)) {
        const b = document.createElement('button');
        b.textContent = p.label;
        if (id === state.preset) b.classList.add('active');
        b.addEventListener('click', () => this.cb.onSelectPreset(id));
        box.appendChild(b);
      }
    }

    // 6. 12-Layer Realism Toggles
    const lBox = document.getElementById('layer-toggles');
    if (lBox) {
      lBox.innerHTML = '';
      for (const item of LAYER_META) {
        const lbl = document.createElement('label');
        lbl.className = 'layer-item';
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = Boolean(state.layers[item.key]);
        cb.addEventListener('change', () => this.cb.onToggleLayer(item.key));
        const span = document.createElement('span');
        span.textContent = `L${item.num}: ${item.label}`;
        lbl.append(cb, span);
        lBox.appendChild(lbl);
      }
    }

    // Sync combat dock visibility & Slot 1 label
    this.combatDockEl.style.display = state.mode === 'CLEAN' ? 'none' : 'flex';
    const pw = PRIMARY_WEAPONS[state.primaryWeapon];
    if (pw) this.primaryNameEl.textContent = `${pw.icon} ${pw.short}`;
    const bakedSec = document.getElementById('g-baked-sec');
    if (bakedSec) {
      bakedSec.style.display = selectedCfg && selectedCfg.bakedPhysicsGlb ? 'block' : 'none';
    }
  }

  showCountdown(text) {
    if (!text) {
      this.countdownEl.style.display = 'none';
      return;
    }
    this.countdownEl.textContent = text;
    this.countdownEl.style.display = 'flex';
  }

  showToast(msg, kind = '') {
    this.toastEl.textContent = msg;
    this.toastEl.className = `toast show ${kind}`;
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.toastEl.classList.remove('show'), 1550);
  }

  updateFps(fps, drawCalls) {
    if (this.fpsEl) this.fpsEl.textContent = `${fps} FPS • ${drawCalls} DC`;
  }

  updateRaceHud(player, allRacers, raceElapsed, topSpeedKmh) {
    const sorted = [...allRacers].sort((a, b) => b.u - a.u);
    const myRank = sorted.indexOf(player) + 1;

    this.rankEl.textContent = `P${myRank}`;
    this.progPctEl.textContent = `${Math.round(player.u * 100)}%`;
    const cansLeft = Math.max(0, Math.min(24, player.cansRemaining ?? 24));
    this.spilledEl.textContent = `🥛 Cans: ${cansLeft}/24`;
    this.spilledEl.style.color = cansLeft <= 0 ? '#f87171' : cansLeft <= 8 ? '#fb923c' : '#fde047';
    if (this.primaryNameEl && this.primaryNameEl.textContent.includes('CAN')) {
      this.primaryNameEl.textContent = `🥛 CAN TOSS (${cansLeft})`;
    }
    this.kmhEl.textContent = String(player.speedKmh);
    if (this.gearEl) this.gearEl.textContent = player.gear === 'R' ? 'R' : `G${player.gear}`;
    if (this.rpmEl) {
      const rpmPct = Math.max(8, Math.min(100, ((player.rpm - 800) / 2600) * 100));
      this.rpmEl.style.width = `${Math.round(rpmPct)}%`;
    }
    if (this.massEl) {
      this.massEl.textContent = `KM/H • ${(player.currentMassKg / 1000).toFixed(1)}T`;
    }

    // Live Truck Health Bar + Critical Fire Warning + Cracked Windshield Overlay!
    const hp = Math.round(player.health ?? 100);
    if (this.healthFillEl && this.healthValEl && this.healthLblEl && this.healthWrapEl) {
      this.healthFillEl.style.width = `${hp}%`;
      this.healthValEl.textContent = `${hp}%`;
      if (player.rolloverTimer > 0) {
        this.healthFillEl.style.background = '#ef4444';
        this.healthLblEl.textContent = '💥 WRECKED (TOW...)';
        this.healthLblEl.style.color = '#fca5a5';
        this.healthWrapEl.classList.add('crit');
      } else if (hp < 38) {
        this.healthFillEl.style.background = 'linear-gradient(90deg, #b91c1c, #ef4444)';
        this.healthLblEl.textContent = '🔥 ENGINE FIRE!';
        this.healthLblEl.style.color = '#f87171';
        this.healthWrapEl.classList.add('crit');
      } else if (hp < 68) {
        this.healthFillEl.style.background = 'linear-gradient(90deg, #d97706, #fbbf24)';
        this.healthLblEl.textContent = '⚠️ DAMAGED';
        this.healthLblEl.style.color = '#fde047';
        this.healthWrapEl.classList.remove('crit');
      } else {
        this.healthFillEl.style.background = 'linear-gradient(90deg, #16a34a, #4ade80)';
        this.healthLblEl.textContent = '❤️ HEALTH';
        this.healthLblEl.style.color = '#4ade80';
        this.healthWrapEl.classList.remove('crit');
      }
    }
    if (this.fxCrackEl) {
      const crackOp = !player.healthDamageEnabled || hp >= 50 ? 0 : hp < 25 ? 0.78 : 0.36;
      this.fxCrackEl.style.opacity = String(crackOp);
    }

    this.boostEl.style.width = `${Math.round(player.boostCharge)}%`;
    this.rageEl.style.width = `${Math.round(player.rage)}%`;
    this.rageSlotEl.classList.toggle('overdrive', player.overdriveTimer > 0);
    this.rageLblEl.textContent = player.overdriveTimer > 0 ? '🔥 GATLING OVERDRIVE!' : 'OVERDRIVE RAGE';

    // Update Segmented 3-Zone Progress Pills
    const u = player.u;
    const p1 = Math.max(0, Math.min(1, u / 0.38)) * 100;
    const p2 = Math.max(0, Math.min(1, (u - 0.38) / 0.24)) * 100;
    const p3 = Math.max(0, Math.min(1, (u - 0.62) / 0.365)) * 100;
    this.pill1Fill.style.width = `${p1}%`;
    this.pill2Fill.style.width = `${p2}%`;
    this.pill3Fill.style.width = `${p3}%`;
    this.pill1.classList.toggle('active-zone', u < 0.38);
    this.pill2.classList.toggle('active-zone', u >= 0.38 && u < 0.62);
    this.pill3.classList.toggle('active-zone', u >= 0.62);

    if (player.heldSpecial) {
      this.specialSlotEl.classList.add('ready');
      this.specialNameEl.textContent = `${player.heldSpecial.icon} ${player.heldSpecial.label.split(' ')[0]}`;
    } else {
      this.specialSlotEl.classList.remove('ready');
      this.specialNameEl.textContent = 'Collect Crate';
    }

    this.standingsEl.innerHTML = sorted
      .map(
        (r, i) =>
          `<div class="st-row${r === player ? ' me' : ''}"><span>P${i + 1} ${r.truck.config.shortName}</span><span>${Math.round(r.u * 100)}%</span></div>`
      )
      .join('');

    this.renderMiniMap(player, allRacers);

    // Windshield Hit Overlays
    if (player.dahiTimer > 0) {
      this.fxDahiEl.style.opacity = String(Math.min(1, player.dahiTimer * 0.55));
      this.fxWiperEl.style.display = 'block';
      const sweep = Math.sin(raceElapsed * 10) * 52;
      this.fxWiperEl.style.transform = `translateX(-50%) rotate(${sweep}deg)`;
    } else {
      this.fxDahiEl.style.opacity = '0';
      this.fxWiperEl.style.display = 'none';
    }
    this.fxSmokeEl.style.opacity =
      player.smokeBlindTimer > 0 ? String(Math.min(0.88, player.smokeBlindTimer * 0.5)) : '0';
    this.fxElecEl.style.opacity =
      player.electricTimer > 0 ? String(0.35 + Math.abs(Math.sin(raceElapsed * 28)) * 0.5) : '0';
    if (this.fxHitEl) {
      this.fxHitEl.style.opacity =
        player.hitShakeTimer > 0 ? String(Math.min(0.85, player.hitShakeTimer * 2.1)) : '0';
    }
  }
}
