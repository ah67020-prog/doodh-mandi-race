import * as THREE from 'three';
import { Engine } from './core/Engine.js';
import { Input } from './core/Input.js';
import { AudioManager } from './core/AudioManager.js';
import { TrackBuilder } from './world/TrackBuilder.js';
import { EnvironmentProps } from './world/EnvironmentProps.js';
import { TrafficManager } from './world/TrafficManager.js';
import { SketchfabLoader } from './world/SketchfabLoader.js';
import { COMPETITORS } from './config/competitors.js';
import { VehicleFactory } from './vehicles/VehicleFactory.js';
import { PlayerController } from './vehicles/PlayerController.js';
import { AIRacer } from './vehicles/AIRacer.js';
import { createBakedTruckAnimator } from './vehicles/threejs_truck_physics.js';
import { PRIMARY_WEAPONS } from './combat/WeaponConfig.js';
import { PickupManager } from './combat/PickupManager.js';
import { WeaponManager } from './combat/WeaponManager.js';
import { KarachiTruckCombatPhysics } from './physics/KarachiTruckCombatPhysics.js';
import { DustParticles } from './vfx/DustParticles.js';
import { DamageEffects } from './vfx/DamageEffects.js';
import { PlanarWater } from './vfx/PlanarWater.js';
import { TireTracks } from './vfx/TireTracks.js';
import { VisualStack, TIME_PRESETS } from './vfx/VisualStack.js';
import { HUD } from './ui/HUD.js';

const canvas = document.getElementById('app');

const engine = new Engine(canvas);
const input = new Input(canvas);
const audio = new AudioManager();
const track = new TrackBuilder(engine);
engine.scene.add(track.group);

const envProps = new EnvironmentProps(engine, track);
engine.scene.add(envProps.group);

const traffic = new TrafficManager(engine, track, engine.isMobile ? 14 : 24);
engine.scene.add(traffic.group);

const sketchfab = new SketchfabLoader(engine);

const pickups = new PickupManager(track);
engine.scene.add(pickups.group);

const damageVfx = new DamageEffects();
engine.scene.add(damageVfx.group);

const weapons = new WeaponManager(engine, track, audio, damageVfx);
engine.scene.add(weapons.group);

const combatPhysics = new KarachiTruckCombatPhysics(engine.scene, {
  gravity: -22.0,
  groundY: 0.0,
  getGroundY: (pos) => {
    // Sample nearest spline road elevation so falling milk cans & puddles land FLUSH on Zone 1 hills & Zone 3 asphalt!
    const uApprox = THREE.MathUtils.clamp(-pos.z / 2620, 0, 1);
    const f = track.getFrameAt(uApprox);
    return f.pos.y + 0.04;
  },
  onCanSpilled: (st) => {
    audio.playCanClang(0.8);
    if (player && st === player.combatState) {
      player.cansRemaining = Math.max(0, st.cansRemaining);
      player.spilledCans = (player.spilledCans || 0) + 1;
      // Visually remove one silver milk can from the Mazda rack as cans are tossed/spilled!
      const visCan = player.truck.cans.find((c) => c.visible);
      if (visCan) visCan.visible = false;
    }
  },
  onCannonHit: (victimState, ownerId) => {
    const victim = allRacers.find((r) => r.combatState === victimState);
    if (!victim) return;
    victim.spinoutTimer = Math.max(victim.spinoutTimer || 0, 1.5);
    victim.applyImpulse((Math.random() < 0.5 ? -1 : 1) * 5.2, 0.72, 1.8);
    if (victim !== player && victim.takeDamage) {
      const wrecked = victim.takeDamage(18, Math.random() < 0.5 ? -1 : 1, false);
      if (wrecked) {
        damageVfx.spawnExplosion(victim.worldPos.clone().add(new THREE.Vector3(0, 1.3, 0)), 1.15);
        audio.playExplosionCrash();
        hud.showToast(`💥 MILK CANNON WRECKED ${victim.truck.config.shortName}!`, 'bonus');
      } else if (ownerId === 'player') {
        player.rage = Math.min(100, (player.rage || 0) + 12);
        hud.showToast(`🥛 ROOF MILK CANNON HIT ${victim.truck.config.shortName}!`, 'bonus');
      }
    }
    audio.playImpactCrunch(false);
  },
});

const dustParticles = new DustParticles(engine.isMobile ? 140 : 520, engine.isMobile ? 48 : 160);
engine.scene.add(dustParticles.mesh);

const planarWater = new PlanarWater(track);
engine.scene.add(planarWater.group);

const tireTracks = new TireTracks(track, engine.isMobile ? 110 : 420);
engine.scene.add(tireTracks.mesh);

const visualStack = new VisualStack(engine, track, dustParticles, planarWater, tireTracks, traffic, envProps);
const factory = new VehicleFactory(engine);

const CAMERA_MODES = [
  { id: 'HIGH_CHASE', label: 'High View' },
  { id: 'HOOD', label: 'Front Hood' },
  { id: 'SKY', label: 'Sky View' },
  { id: 'LOW_CHASE', label: 'Low Chase' },
  { id: 'ORBIT', label: '360°' },
];

const isMobileViewport = engine.isMobile;

// Game, Home, Garage, 360° Inspector & 3D Map State
const state = {
  screen: 'HOME', // 'HOME' | 'GARAGE' | 'INSPECT' | 'MAP_VIEW' | 'COUNTDOWN' | 'RACING'
  prevScreen: 'HOME',
  playerDairyId: COMPETITORS[0].id,
  frontMod: COMPETITORS[0].frontMod,
  mode: 'DESI_CHAOS',
  primaryWeapon: 'MILK_CAN_TOSS',
  timeOfDay: 'GOLDEN_HOUR',
  preset: isMobileViewport ? 'ULTRA_LOW' : 'HIGH',
  layers: visualStack.layers,
  cameraModeIdx: 0,
  autoGas: false, // Manual GAS pedal by default so GAS / BRAKE / TURBO feel real (1-tap Auto-Gas toggle in HUD!)
  healthDamageEnabled: true, // Real progressive Health & Damage physics ON by default (toggleable in Garage/Settings!)
  dynamicTimeOfDay: true, // Randomly glides between Golden Hour / Harsh Noon / Pre-Dawn Fajr every 15s during stages!
};
input.setAutoGas(state.autoGas);

// 360° Interactive Truck Orbit Camera State
const truckOrbit = {
  yaw: 0.58,
  pitch: 0.24,
  dist: 7.4,
  targetY: 1.32,
  autoSpin: true,
};

// Full 3D Map Viewer Orbit/Pan State
const mapOrbit = {
  target: new THREE.Vector3(0, 2, -1250),
  yaw: 0.45,
  pitch: 0.88,
  dist: 980,
};

// In-Race 360° Orbit Camera State (when user selects 360° Camera mode mid-race)
const raceOrbit = {
  yaw: Math.PI,
  pitch: 0.26,
  dist: 8.4,
};

// Floating 3D Map Beacon Pins (shown only in MAP_VIEW so every truck is visible from 900m altitude!)
const mapBeaconGroup = new THREE.Group();
mapBeaconGroup.visible = false;
engine.scene.add(mapBeaconGroup);
const mapBeacons = [];

let player = null;
let aiRacers = [];
let allRacers = [];
let victoryTruckRoot = null;
let victoryFocusPos = new THREE.Vector3();
let victoryFireworkTick = 0;
let bakedPreviewRoot = null;
let bakedAnimator = null;
let raceElapsed = 0;
let countdownTimer = 0;
let lastCountdownStep = -1;
let potholeCooldown = 0;
let smokeTick = 0;
let curbSparkTick = 0;
let hitStopTimer = 0;
let timeShiftTimer = 15.0;
let topSpeedKmh = 0;

// Unlock procedural Web Audio on first gesture (strictly NO background music)
window.addEventListener('pointerdown', () => audio.unlock(), { once: true });
window.addEventListener('keydown', () => audio.unlock(), { once: true });

// Mobile ergonomic touch bindings (thumb-slide steer zone + big GAS/BRAKE/TURBO/FIRE) + Desktop Look-Back
input.bindSteerZone(
  document.getElementById('t-steer-zone'),
  document.getElementById('t-left'),
  document.getElementById('t-right')
);
input.bindTouchButton(document.getElementById('t-gas'), 'throttle');
input.bindTouchButton(document.getElementById('t-brake'), 'brake');
input.bindTouchButton(document.getElementById('t-boost'), 'boost');
input.bindTouchButton(document.getElementById('t-fire'), 'fire', 'fire');
input.bindTouchButton(document.getElementById('t-spec'), null, 'special');
input.bindTouchButton(document.getElementById('t-slam'), null, 'slamRight');
input.bindTouchButton(document.getElementById('t-horn'), 'horn', 'horn');
input.bindTouchButton(document.getElementById('t-back'), 'lookBack');
input.bindTouchButton(document.getElementById('slot-lookback'), 'lookBack');

const hud = new HUD({
  onSelectDairy: async (id) => {
    state.playerDairyId = id;
    const cfg = COMPETITORS.find((c) => c.id === id) || COMPETITORS[0];
    state.frontMod = cfg.frontMod;
    const targetUrl = isMobileViewport && cfg.lodGlb ? cfg.lodGlb : cfg.customGlb;
    if (targetUrl) await factory.ensureLoaded(targetUrl);
    spawnGrid();
    hud.renderGarageOptions(state);
  },
  onSelectFrontMod: async (modFile) => {
    state.frontMod = modFile;
    if (modFile && !factory.modTemplates.has(modFile)) {
      const gltf = await engine.loadGLB(`/assets/models/mods/${modFile}`).catch(() => null);
      if (gltf) factory.modTemplates.set(modFile, gltf.scene);
    }
    if (player) player.truck.setFrontMod(modFile);
    hud.renderGarageOptions(state);
  },
  onSelectMode: (modeId) => {
    state.mode = modeId;
    pickups.setMode(modeId, state.healthDamageEnabled);
    weapons.setMode(modeId);
    if (modeId === 'DESI_CHAOS' && PRIMARY_WEAPONS[state.primaryWeapon]?.modeReq === 'FULL_GUNS') {
      state.primaryWeapon = 'MILK_CAN_TOSS';
    }
    hud.renderGarageOptions(state);
  },
  onSetHealthMode: (enabled) => {
    state.healthDamageEnabled = Boolean(enabled);
    if (player) player.healthDamageEnabled = state.healthDamageEnabled;
    pickups.setMode(state.mode, state.healthDamageEnabled);
    hud.syncHealthModeUI(state.healthDamageEnabled);
  },
  onToggleHealthMode: () => {
    state.healthDamageEnabled = !state.healthDamageEnabled;
    if (player) player.healthDamageEnabled = state.healthDamageEnabled;
    pickups.setMode(state.mode, state.healthDamageEnabled);
    hud.syncHealthModeUI(state.healthDamageEnabled);
    hud.showToast(
      state.healthDamageEnabled ? '❤️ REAL HEALTH & DAMAGE: ON (Grab 🔧 Crates to Heal!)' : '🛡️ INVINCIBLE MODE: ON',
      'bonus'
    );
  },
  onSelectPrimary: (weaponId) => {
    state.primaryWeapon = weaponId;
    hud.renderGarageOptions(state);
  },
  onSelectTimeOfDay: (timeId) => {
    state.timeOfDay = timeId;
    timeShiftTimer = 15.0;
    visualStack.applyTimePreset(timeId);
    hud.renderGarageOptions(state);
  },
  onToggleDynamicTime: () => {
    state.dynamicTimeOfDay = !state.dynamicTimeOfDay;
    timeShiftTimer = 15.0;
    hud.syncDynamicTimeUI(state.dynamicTimeOfDay);
    hud.showToast(
      state.dynamicTimeOfDay ? '🕒 DYNAMIC SKY (15s): ON' : '🕒 DYNAMIC SKY (15s): OFF (Locked)',
      'bonus'
    );
  },
  onCycleTimeOfDay: () => {
    const keys = Object.keys(TIME_PRESETS);
    const nextIdx = (keys.indexOf(state.timeOfDay) + 1) % keys.length;
    state.timeOfDay = keys[nextIdx];
    visualStack.applyTimePreset(state.timeOfDay);
    hud.renderGarageOptions(state);
  },
  onSelectPreset: (presetId) => {
    state.preset = presetId;
    visualStack.applyPreset(presetId);
    state.layers = visualStack.layers;
    hud.renderGarageOptions(state);
  },
  onToggleLayer: (key) => {
    visualStack.toggleLayer(key);
    state.layers = visualStack.layers;
  },
  onStartRace: () => startRaceCountdown(),
  onOpenHome: () => openHome(),
  onOpenGarage: () => openGarage(),
  onOpenInspect: () => openInspect(),
  onOpenMapView: () => openMapView(),
  onCloseViewer: () => closeViewer(),
  onToggleInspectAuto: () => {
    truckOrbit.autoSpin = !truckOrbit.autoSpin;
    return truckOrbit.autoSpin;
  },
  onInspectPreset: (angleId) => applyInspectPreset(angleId),
  onMapZonePreset: (zoneId) => applyMapZonePreset(zoneId),
  onCycleCamera: () => cycleRaceCamera(),
  onSelectCamera: (camId) => selectRaceCamera(camId),
  onToggleAutoGas: () => {
    state.autoGas = !state.autoGas;
    input.setAutoGas(state.autoGas);
    hud.showToast(state.autoGas ? 'AUTO-GAS: ON (Steer & Boost freely!)' : 'AUTO-GAS: OFF (Manual GAS pedal)', 'bonus');
    return state.autoGas;
  },
  onRestart: () => startRaceCountdown(),
  onToggleMute: () => {
    audio.unlock();
    const next = !audio.muted;
    audio.setMuted(next);
    return next;
  },
  onFirePrimary: () => triggerPrimaryFire(),
  onUseSpecial: () => triggerSpecialUse(),
  onHorn: () => triggerHorn(),
  onPlayBakedClip: (clipName) => playGarageBakedClip(clipName),
  onToggleShowcase: () => toggleShowcaseReel(),
});

hud.initMiniMap(track);
hud.syncAutoGasUI(state.autoGas);
hud.syncHealthModeUI(state.healthDamageEnabled);
hud.syncDynamicTimeUI(state.dynamicTimeOfDay);

function applyInspectPreset(angleId) {
  truckOrbit.autoSpin = false;
  const autoBtn = document.getElementById('btn-inspect-auto');
  if (autoBtn) autoBtn.classList.remove('active');
  switch (angleId) {
    case 'front':
      truckOrbit.yaw = Math.PI;
      truckOrbit.pitch = 0.16;
      truckOrbit.dist = 6.2;
      truckOrbit.targetY = 1.35;
      break;
    case 'sideL':
      truckOrbit.yaw = -Math.PI * 0.5;
      truckOrbit.pitch = 0.14;
      truckOrbit.dist = 7.0;
      truckOrbit.targetY = 1.3;
      break;
    case 'sideR':
      truckOrbit.yaw = Math.PI * 0.5;
      truckOrbit.pitch = 0.14;
      truckOrbit.dist = 7.0;
      truckOrbit.targetY = 1.3;
      break;
    case 'rear':
      truckOrbit.yaw = 0.0;
      truckOrbit.pitch = 0.22;
      truckOrbit.dist = 6.0;
      truckOrbit.targetY = 1.45;
      break;
    case 'tire':
      truckOrbit.yaw = -2.25;
      truckOrbit.pitch = 0.08;
      truckOrbit.dist = 3.4;
      truckOrbit.targetY = 0.55;
      break;
    case 'top':
      truckOrbit.yaw = 0.4;
      truckOrbit.pitch = 1.28;
      truckOrbit.dist = 8.8;
      truckOrbit.targetY = 1.1;
      break;
    case 'front34':
    default:
      truckOrbit.yaw = 2.48;
      truckOrbit.pitch = 0.24;
      truckOrbit.dist = 7.2;
      truckOrbit.targetY = 1.32;
      break;
  }
}

function applyMapZonePreset(zoneId) {
  if (zoneId === 'player' && player) {
    mapOrbit.target.copy(player.worldPos);
    mapOrbit.dist = 140;
    mapOrbit.pitch = 0.72;
    mapOrbit.yaw = 0.45;
  } else if (zoneId === 'farms') {
    const f = track.getFrameAt(0.18);
    mapOrbit.target.copy(f.pos);
    mapOrbit.dist = 240;
    mapOrbit.pitch = 0.65;
    mapOrbit.yaw = 0.52;
  } else if (zoneId === 'canal') {
    const f = track.getFrameAt(0.50);
    mapOrbit.target.copy(f.pos);
    mapOrbit.dist = 210;
    mapOrbit.pitch = 0.62;
    mapOrbit.yaw = -0.45;
  } else if (zoneId === 'bazaar') {
    const f = track.getFrameAt(0.82);
    mapOrbit.target.copy(f.pos);
    mapOrbit.dist = 230;
    mapOrbit.pitch = 0.66;
    mapOrbit.yaw = 0.35;
  } else {
    const mid = track.getFrameAt(0.48).pos;
    mapOrbit.target.copy(mid);
    mapOrbit.dist = 1150;
    mapOrbit.pitch = 0.92;
    mapOrbit.yaw = 0.52;
  }
}

function selectRaceCamera(camId) {
  const idx = CAMERA_MODES.findIndex((m) => m.id === camId);
  if (idx < 0) return;
  state.cameraModeIdx = idx;
  const cm = CAMERA_MODES[state.cameraModeIdx];
  hud.updateCameraLabel(cm.label, cm.id);
  hud.showToast(`🎥 VIEW: ${cm.label}${cm.id === 'ORBIT' ? ' (Drag screen to spin around truck!)' : ''}`, 'bonus');
}

function cycleRaceCamera() {
  state.cameraModeIdx = (state.cameraModeIdx + 1) % CAMERA_MODES.length;
  const cm = CAMERA_MODES[state.cameraModeIdx];
  hud.updateCameraLabel(cm.label, cm.id);
  hud.showToast(`🎥 VIEW: ${cm.label}${cm.id === 'ORBIT' ? ' (Drag screen to spin around truck!)' : ''} [V]`, 'bonus');
}

// Instant 1-5 keyboard shortcuts for switching driving views mid-race!
window.addEventListener('keydown', (e) => {
  if (state.screen !== 'RACING' && state.screen !== 'COUNTDOWN') return;
  if (e.key >= '1' && e.key <= '5') {
    const idx = parseInt(e.key, 10) - 1;
    if (CAMERA_MODES[idx]) selectRaceCamera(CAMERA_MODES[idx].id);
  }
});

function toggleShowcaseReel() {
  const started = visualStack.toggleShowcaseMode();
  const btn = document.getElementById('btn-showcase-reel');
  if (btn) btn.textContent = started ? '■ Stop [P]' : '▶ Reel [P]';
}

visualStack.onShowcaseBanner = (stepLbl, txt) => {
  hud.showShowcaseBanner(stepLbl, txt);
  if (!stepLbl && !txt) {
    const btn = document.getElementById('btn-showcase-reel');
    if (btn) btn.textContent = '▶ Reel [P]';
  }
};
visualStack.onLayersChanged = (layers) => {
  state.layers = layers;
  hud.syncLayerCheckboxes(layers);
};

async function playGarageBakedClip(clipName) {
  const cfg = COMPETITORS.find((c) => c.id === state.playerDairyId);
  if (!cfg || !cfg.bakedPhysicsGlb || !player) return;

  hud.showToast('Loading 103-channel Bullet Baked Physics GLB...', 'bonus');
  try {
    clearBakedPreview();
    const gltf = await engine.loadGLB(cfg.bakedPhysicsGlb);
    bakedPreviewRoot = gltf.scene;
    bakedPreviewRoot.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    const f = track.getFrameAt(player.u);
    bakedPreviewRoot.position.copy(f.pos).add(new THREE.Vector3(0, 0.04, 0));
    const lookTarget = f.pos.clone().add(f.tangent);
    const mat4 = new THREE.Matrix4().lookAt(f.pos, lookTarget, f.normal);
    bakedPreviewRoot.quaternion.setFromRotationMatrix(mat4);
    bakedPreviewRoot.rotateY(Math.PI);

    player.truck.root.visible = false;
    engine.scene.add(bakedPreviewRoot);
    bakedAnimator = createBakedTruckAnimator(gltf);
    if (clipName === 'overtakeSwerve') bakedAnimator.playOvertakeSwerve();
    else if (clipName === 'rearCanSpill') bakedAnimator.playHighSpeedRearCanSpill();
    else if (clipName === 'sideRollover') bakedAnimator.playSideRolloverCrash();
    audio.playImpactCrunch(clipName === 'sideRollover');
    hud.showToast(`Playing Bullet Baked Clip: ${clipName}`, 'bonus');
  } catch (err) {
    hud.showToast(`Baked GLB error: ${err.message}`, 'hit');
  }
}

function clearBakedPreview() {
  if (bakedPreviewRoot) {
    engine.scene.remove(bakedPreviewRoot);
    bakedPreviewRoot = null;
  }
  bakedAnimator = null;
  if (player) player.truck.root.visible = true;
}

function rebuildMapBeacons() {
  while (mapBeaconGroup.children.length) mapBeaconGroup.remove(mapBeaconGroup.children[0]);
  mapBeacons.length = 0;

  const pinGeo = new THREE.ConeGeometry(4.2, 12, 8);
  pinGeo.rotateX(Math.PI);
  for (const r of allRacers) {
    const isMe = r === player;
    const mat = new THREE.MeshBasicMaterial({
      color: isMe ? 0xfde047 : new THREE.Color(r.truck.config.livery.badgeColor || '#38bdf8'),
    });
    const pin = new THREE.Mesh(pinGeo, mat);
    pin.scale.setScalar(isMe ? 1.15 : 0.85);
    mapBeaconGroup.add(pin);
    mapBeacons.push({ racer: r, pin });
  }
}

function clearRacers() {
  clearBakedPreview();
  for (const r of allRacers) {
    engine.scene.remove(r.truck.root);
  }
  player = null;
  aiRacers = [];
  allRacers = [];
  visualStack.contactShadows = [];
  visualStack.headlightCones = [];
}

function spawnGrid() {
  clearRacers();

  const playerCfg = COMPETITORS.find((c) => c.id === state.playerDairyId) || COMPETITORS[0];
  const playerTruck = factory.createTruck(playerCfg, {
    showNameplate: false,
    frontModOverride: state.frontMod,
    useLod: isMobileViewport, // Mobile uses fast 55k-tri LOD instead of 431k-tri Hero to prevent mobile OOM crashes!
  });
  engine.scene.add(playerTruck.root);
  player = new PlayerController(playerTruck, track, input);
  player.healthDamageEnabled = state.healthDamageEnabled;
  player.combatState = combatPhysics.attachToTruck(playerTruck.root, 'player', {
    bodyPivot: playerTruck.bodyPivot,
    isFlippedZ: playerTruck.isFlippedZ,
    mountTurret: false,
    mountBullbar: false,
    mountSpillBarrel: false,
    manageWheels: false,
    applyBodyTransform: false,
  });

  const gridSlots = [
    { u: 0.024, lane: -3.2 },
    { u: 0.028, lane: 3.2 },
    { u: 0.032, lane: -1.8 },
    { u: 0.036, lane: 2.2 },
    { u: 0.040, lane: -3.6 },
  ];

  // On mobile, race 3 lightweight LOD rivals (4 trucks total) to keep VRAM < 60MB & draw calls low!
  const rivalsAll = COMPETITORS.filter((c) => c.id !== playerCfg.id);
  const rivals = isMobileViewport
    ? rivalsAll.filter((c) => c.lodGlb && factory.customTemplates.has(c.lodGlb)).slice(0, 3)
    : rivalsAll;
  rivals.forEach((cfg, idx) => {
    const slot = gridSlots[idx % gridSlots.length];
    const aiTruck = factory.createTruck(cfg, { showNameplate: true, useLod: true }); // Rivals use fast AAA LOD!
    engine.scene.add(aiTruck.root);
    const ai = new AIRacer(aiTruck, track, slot.u, slot.lane);
    ai.combatState = combatPhysics.attachToTruck(aiTruck.root, cfg.id, {
      bodyPivot: aiTruck.bodyPivot,
      isFlippedZ: aiTruck.isFlippedZ,
      mountTurret: false,
      mountBullbar: false,
      mountSpillBarrel: false,
      manageWheels: false,
      applyBodyTransform: false,
    });
    aiRacers.push(ai);
  });

  allRacers = [player, ...aiRacers];
  rebuildMapBeacons();
  visualStack.attachTruckVisualLayers(allRacers);
  visualStack.applyAllLayers();
}

function clearVictoryShowcase() {
  if (victoryTruckRoot) {
    engine.scene.remove(victoryTruckRoot);
    victoryTruckRoot = null;
  }
  for (const r of allRacers) {
    if (r?.truck?.root) r.truck.root.visible = true;
  }
}

async function enterVictoryShowcase() {
  if (state.screen === 'VICTORY') return;
  state.screen = 'VICTORY';
  mapBeaconGroup.visible = false;

  const sorted = [...allRacers].sort((a, b) => b.u - a.u);
  const winnerRacer = sorted[0] || player;
  const winnerCfg = winnerRacer.truck.config;
  const myRank = sorted.indexOf(player) + 1;

  // Hide raced trucks and stage the FULL AAA HERO winning Mazda right at the Karachi Milk Mandi Finish Gantry!
  clearVictoryShowcase();
  for (const r of allRacers) {
    if (r?.truck?.root) r.truck.root.visible = false;
  }

  if (winnerCfg.customGlb) {
    await factory.ensureLoaded(winnerCfg.customGlb).catch(() => {});
  }
  const heroWinner = factory.createTruck(winnerCfg, {
    showNameplate: false,
    frontModOverride: winnerRacer === player ? state.frontMod : winnerCfg.frontMod,
    useLod: false,
  });
  victoryTruckRoot = heroWinner.root;

  const fEnd = track.getFrameAt(0.982);
  victoryFocusPos.copy(fEnd.pos);
  victoryTruckRoot.position.set(fEnd.pos.x, fEnd.pos.y + 0.04, fEnd.pos.z);
  const lookTarget = fEnd.pos.clone().add(fEnd.tangent);
  const m = new THREE.Matrix4().lookAt(fEnd.pos, lookTarget, fEnd.normal);
  victoryTruckRoot.quaternion.setFromRotationMatrix(m);
  engine.scene.add(victoryTruckRoot);

  // Set glamorous low hero 360° orbit angle around the Best Mazda!
  truckOrbit.yaw = 2.45;
  truckOrbit.pitch = 0.22;
  truckOrbit.dist = isMobileViewport ? 8.0 : 6.6;
  truckOrbit.targetY = 1.35;
  truckOrbit.autoSpin = true;
  document.getElementById('btn-victory-auto')?.classList.add('active');

  // Celebratory pressure horn + golden sparkles burst!
  audio.playPressureHorn();
  damageVfx.spawnSparks(victoryFocusPos.clone().add(new THREE.Vector3(0, 3.2, 0)), 36, 1.3, 0xfde047);
  victoryFireworkTick = 0.7;

  hud.showVictoryShowcase(winnerCfg, myRank, player, sorted, topSpeedKmh);
}

function resetRaceEntities() {
  clearVictoryShowcase();
  if (player) player.reset();
  aiRacers.forEach((ai) => ai.reset());
  traffic.reset();
  weapons.reset();
  damageVfx.reset();
  pickups.reset();
  tireTracks.reset();
}

function openHome() {
  state.screen = 'HOME';
  mapBeaconGroup.visible = false;
  hud.showCountdown('');
  hud.setScreen('HOME');
  truckOrbit.autoSpin = true;
  truckOrbit.dist = isMobileViewport ? 8.6 : 7.4;
  truckOrbit.pitch = 0.24;
  truckOrbit.targetY = 1.32;
  resetRaceEntities();
}

function openGarage() {
  state.screen = 'GARAGE';
  mapBeaconGroup.visible = false;
  hud.showCountdown('');
  hud.setScreen('GARAGE');
  truckOrbit.dist = isMobileViewport ? 8.8 : 7.8;
  resetRaceEntities();
}

function openInspect() {
  if (state.screen !== 'INSPECT') state.prevScreen = state.screen;
  state.screen = 'INSPECT';
  mapBeaconGroup.visible = false;
  hud.setScreen('INSPECT');
  truckOrbit.yaw = 2.48;
  truckOrbit.pitch = 0.22;
  truckOrbit.dist = 6.8;
  truckOrbit.targetY = 1.32;
  truckOrbit.autoSpin = true;
  const autoBtn = document.getElementById('btn-inspect-auto');
  if (autoBtn) autoBtn.classList.add('active');
}

function openMapView() {
  if (state.screen === 'MAP_VIEW') {
    closeViewer();
    return;
  }
  state.prevScreen = state.screen;
  state.screen = 'MAP_VIEW';
  mapBeaconGroup.visible = true;
  for (const r of allRacers) {
    if (r?.truck?.root) r.truck.root.visible = true;
  }
  if (engine.scene.fog && 'density' in engine.scene.fog) {
    state.savedFogDensity = engine.scene.fog.density;
    engine.scene.fog.density = 0.00022;
  }
  hud.setScreen('MAP_VIEW');
  applyMapZonePreset(state.prevScreen === 'RACING' ? 'player' : 'overview');
}

function closeViewer() {
  const backTo = state.prevScreen || 'HOME';
  state.screen = backTo;
  mapBeaconGroup.visible = false;
  if (state.savedFogDensity !== undefined && engine.scene.fog && 'density' in engine.scene.fog) {
    engine.scene.fog.density = state.savedFogDensity;
    state.savedFogDensity = undefined;
  }
  if (backTo === 'HOME' || backTo === 'GARAGE') {
    truckOrbit.dist = isMobileViewport ? 8.6 : 7.4;
    truckOrbit.pitch = 0.24;
    truckOrbit.targetY = 1.32;
    truckOrbit.autoSpin = true;
  }
  hud.setScreen(backTo);
}

function startRaceCountdown() {
  clearBakedPreview();
  audio.unlock();
  mapBeaconGroup.visible = false;
  raceElapsed = 0;
  timeShiftTimer = 15.0;
  topSpeedKmh = 0;
  raceFpsSamples = [];
  raceDcSamples = [];
  logged10sTelemetry = false;
  potholeCooldown = 0;
  countdownTimer = 2.6;
  lastCountdownStep = 4;
  state.screen = 'COUNTDOWN';
  state.cameraModeIdx = 0;
  hud.updateCameraLabel(CAMERA_MODES[0].label, CAMERA_MODES[0].id);

  hud.setScreen('COUNTDOWN');
  hud.finishBanner.style.display = 'none';
  pairCollisionCooldowns.clear();
  combatPhysics.reset();
  for (const r of allRacers) {
    if (r.combatState) {
      r.combatState.rollAngle = 0;
      r.combatState.rollVel = 0;
      r.combatState.pitchAngle = 0;
      r.combatState.pitchVel = 0;
      r.combatState.heaveY = 0;
      r.combatState.heaveVel = 0;
      r.combatState.isRolledOver = false;
      r.combatState.rolloverTimer = 0;
      r.combatState.slipTimer = 0;
      r.combatState.slamCooldown = 0;
      r.combatState.damage = 0;
      r.combatState.cansRemaining = 24;
    }
  }
  resetRaceEntities();
  envProps.resetCattleCrossings();
  pickups.setMode(state.mode, state.healthDamageEnabled);
  weapons.setMode(state.mode);

  const f0 = track.getFrameAt(player.u);
  engine.camera.position.copy(f0.pos).addScaledVector(f0.tangent, -10.5).add(new THREE.Vector3(0, 4.4, 0));
}

function triggerPrimaryFire() {
  if (!player || state.screen !== 'RACING' || state.mode === 'CLEAN') return;
  const wId = player.overdriveTimer > 0 ? 'TWIN_GUNS' : state.primaryWeapon;
  const cd = player.overdriveTimer > 0 ? 0.09 : PRIMARY_WEAPONS[wId].cooldown;
  if (player.primaryCooldown > 0) return;

  // In MILK_CAN_TOSS mode, check remaining cans and toss a REAL tumbling Milk Can + pop-off Lid + Milk Puddle from Anchor_Tailgate!
  if (wId === 'MILK_CAN_TOSS') {
    if (player.combatState && player.combatState.cansRemaining <= 0) {
      player.primaryCooldown = 0.65;
      hud.showToast('🥛 OUT OF MILK CANS! Grab a Track Crate to Restock!', 'warn');
      return;
    }
    player.primaryCooldown = cd;
    if (player.combatState) {
      const lateralThrow = (player.steerSmooth || 0) * -2.8 + (Math.random() - 0.5) * 1.4;
      combatPhysics.spawnFallingMilkCan(player.combatState, Math.max(12, player.speed), lateralThrow);
      player.cansRemaining = player.combatState.cansRemaining;
    }
    // Also lob forward arcing milk can at rival ahead so FIRE [F] hits both ahead and behind!
    weapons.firePrimary(player, wId, allRacers, true, (m, k) => hud.showToast(m, k));
    return;
  }

  player.primaryCooldown = cd;

  // Fire physical Roof Milk-Cannon shot from Anchor_RoofTurret auto-aiming at nearest rival ahead!
  if (player.combatState) {
    const target = weapons.findTargetAhead(player, allRacers, 85);
    const aimDir = player.tangent.clone();
    if (target) {
      const origin = player.worldPos.clone().add(new THREE.Vector3(0, 2.7, 0));
      aimDir.copy(target.worldPos).add(new THREE.Vector3(0, 1.4, 0)).sub(origin).normalize();
    }
    combatPhysics.fireRoofCannon(player.combatState, aimDir);
  }
  weapons.firePrimary(player, wId, allRacers, true, (m, k) => hud.showToast(m, k));
}

function triggerSpecialUse() {
  if (!player || state.screen !== 'RACING' || state.mode === 'CLEAN') return;

  // If holding a collected crate special, fire it AND drop dynamic milk cans when appropriate;
  // otherwise ⚡ SPEC always drops a 3-can dynamic Milk Trap behind your truck from Anchor_Tailgate!
  if (player.heldSpecial) {
    const sid = player.heldSpecial.id;
    player.heldSpecial = null;
    if (sid === 'CAN_AVALANCHE' && player.combatState) {
      for (let k = -1; k <= 1; k++) {
        combatPhysics.spawnFallingMilkCan(player.combatState, player.speed, k * 2.2);
      }
    }
    weapons.useSpecial(player, sid, allRacers, (m, k) => hud.showToast(m, k));
    return;
  }

  if (player.combatState && player.combatState.cansRemaining > 0) {
    for (let k = -1; k <= 1; k++) {
      combatPhysics.spawnFallingMilkCan(player.combatState, player.speed, k * 2.0);
    }
    hud.showToast(`🥛 DROPPED 3-CAN MILK SLICK TRAP! (${player.combatState.cansRemaining} cans left)`, 'bonus');
  }
}

function triggerHorn() {
  audio.unlock();
  audio.playPressureHorn();
  if (!player || state.screen !== 'RACING') return;
  const ahead = weapons.findTargetAhead(player, allRacers, 65);
  const swerved = traffic.triggerHornSwerve(player.u, ahead ? ahead.lateral : 0);
  const clearedCattle = envProps.scatterCrossingCattle(player.u);
  if (clearedCattle > 0) {
    hud.showToast(`🐃 PRESSURE HORN CLEARED CATTLE CROSSING!`, 'bonus');
  } else if (swerved > 0) {
    hud.showToast(`PRESSURE HORN! ${swerved} Bikes/Rickshaws Swerved!`, 'bonus');
  }
}

input.on('reset', () => {
  if (state.screen === 'RACING' || state.screen === 'COUNTDOWN') startRaceCountdown();
});
input.on('showcase', () => toggleShowcaseReel());
input.on('camCycle', () => {
  if (state.screen === 'RACING' || state.screen === 'COUNTDOWN') cycleRaceCamera();
});
input.on('mapToggle', () => openMapView());
input.on('fire', triggerPrimaryFire);
input.on('special', triggerSpecialUse);
input.on('horn', triggerHorn);
input.on('slamLeft', () => {
  if (player && state.screen === 'RACING' && player.slamCooldown <= 0) {
    player.slamCooldown = 1.45;
    if (player.combatState) {
      const impX = combatPhysics.triggerSideSlam(player.combatState, -1);
      if (impX) player.lateralVel += impX * 0.45;
    }
    weapons.performSideSlam(player, -1, aiRacers, (m, k) => hud.showToast(m, k));
  }
});
input.on('slamRight', () => {
  if (player && state.screen === 'RACING' && player.slamCooldown <= 0) {
    player.slamCooldown = 1.45;
    const slamDir = input.steer < -0.2 ? -1 : 1;
    if (player.combatState) {
      const impX = combatPhysics.triggerSideSlam(player.combatState, slamDir);
      if (impX) player.lateralVel += impX * 0.45;
    }
    weapons.performSideSlam(player, slamDir, aiRacers, (m, k) => hud.showToast(m, k));
  }
});

function applyPlayerRealDamage(amount, dirSign, ignite, label, isCollision = true) {
  if (!player || !state.healthDamageEnabled) return;
  const beforeHp = player.health;
  const rawDmg = Math.max(2, Math.round(amount));
  const wrecked = player.takeDamage(rawDmg, dirSign, ignite, isCollision);
  const actualDmg = Math.round(beforeHp - player.health);
  if (actualDmg <= 0 && !wrecked) return; // Absorbed cleanly by collision i-frames!
  if (wrecked) {
    hitStopTimer = 0.045;
    const boomPos = player.worldPos.clone().add(new THREE.Vector3(0, 1.3, 0));
    damageVfx.spawnExplosion(boomPos, 1.3);
    weapons.spillFallingCans(player, 6, 1.5, false);
    audio.playExplosionCrash();
    hud.showDamagePopup('💥 TRUCK WRECKED! ROLLOVER!', 'wreck');
    hud.showToast('💥 TRUCK WRECKED! Roadside Mechanic Recovering...', 'hit');
  } else {
    hud.showDamagePopup(`-${actualDmg} HP`, 'dmg');
    if (player.health <= 18) {
      hud.showToast(`🔥 ${label}! ENGINE ON FIRE (${Math.round(player.health)}%) — GRAB 🔧 REPAIR!`, 'hit');
    } else if (player.health <= 35) {
      hud.showToast(`💨 ${label}! ENGINE SMOKING (${Math.round(player.health)}%)`, 'hit');
    } else if (label) {
      hud.showToast(`${label} (-${actualDmg} HP)`, 'hit');
    }
  }
}

const pairCollisionCooldowns = new Map();

function resolveTruckCollisions() {
  const nowSec = raceElapsed;
  const totalL = track.totalLength;
  const roadLimit = track.roadHalfWidth + 1.2;

  for (let i = 0; i < allRacers.length; i++) {
    for (let j = i + 1; j < allRacers.length; j++) {
      const a = allRacers[i];
      const b = allRacers[j];
      const longDist = Math.abs(a.u - b.u) * totalL;
      const latDist = a.lateral - b.lateral;
      const absLat = Math.abs(latDist);
      const minLong = 5.45;
      const minLat = 2.32;

      if (longDist < minLong && absLat < minLat) {
        // Hard physical push-out separation (ZERO trucks crisscrossing or overlapping!)
        const push = latDist >= 0 ? 1 : -1;
        const ovLat = minLat - absLat;
        const ovLong = minLong - longDist;
        if (ovLat < ovLong) {
          a.lateral = THREE.MathUtils.clamp(a.lateral + push * (ovLat * 0.55 + 0.08), -roadLimit, roadLimit);
          b.lateral = THREE.MathUtils.clamp(b.lateral - push * (ovLat * 0.55 + 0.08), -roadLimit, roadLimit);
        } else {
          const uPush = a.u >= b.u ? 1 : -1;
          const uSep = (ovLong * 0.55 + 0.1) / totalL;
          a.u = THREE.MathUtils.clamp(a.u + uPush * uSep, 0.008, 0.996);
          b.u = THREE.MathUtils.clamp(b.u - uPush * uSep, 0.008, 0.996);
        }

        // Per-pair cooldown (0.90s) so rubbing fenders never applies multi-tick damage!
        const pairKey = `${i}_${j}`;
        const lastHit = pairCollisionCooldowns.get(pairKey) || -10;
        if (nowSec - lastHit < 0.90) continue;
        pairCollisionCooldowns.set(pairKey, nowSec);

        // Normal relative impact velocity + 1D mass-weighted inelastic impulse (e = 0.18 -> heavy 4.8T steel grinding!)
        const vRelLat = Math.abs((a.lateralVel || 0) - (b.lateralVel || 0));
        const vRelLong = Math.abs((a.speed || 0) - (b.speed || 0));
        const vRel = vRelLat + 0.35 * vRelLong;

        const mA = a.currentMassKg || 4400;
        const mB = b.currentMassKg || 4400;
        const invMassSum = 1 / mA + 1 / mB;
        const jImp = ((1 + 0.18) * Math.max(2.4, Math.min(12.0, vRel))) / invMassSum;
        const dvA = THREE.MathUtils.clamp(jImp / mA, 1.4, 5.2);
        const dvB = THREE.MathUtils.clamp(jImp / mB, 1.4, 5.2);

        const contactPos = a.worldPos.clone().lerp(b.worldPos, 0.5).add(new THREE.Vector3(0, 1.15, 0));
        damageVfx.spawnSparks(contactPos, vRel > 6 ? 18 : 10, vRel > 6 ? 1.05 : 0.72);
        if (vRel > 7.0) damageVfx.spawnDebris(contactPos, 4, 0.85);

        const heavyRam = vRel > 9.5 || (a.isBoosting && vRel > 6.5) || (b.isBoosting && vRel > 6.5);
        // Gentle fender rubs (< 3.0 m/s) produce sparks & grinding ONLY (0 HP damage!)
        const scaledCollisionDmg = vRel < 3.0 ? 0 : Math.min(16, Math.round((vRel - 2.4) * 1.65));

        if (a.combatState && b.combatState && vRel >= 3.0) {
          combatPhysics.resolveTruckCollision(a.combatState, b.combatState, Math.min(14, vRel));
        }

        if (a === player) {
          player.applyImpulse(push * dvA, vRel < 3.0 ? 0.96 : 0.91, heavyRam ? 2.1 : 1.1);
          if (scaledCollisionDmg > 0) {
            if (heavyRam) weapons.spillFallingCans(player, 1, 0.9, false);
            applyPlayerRealDamage(scaledCollisionDmg, push, false, `RUBBED ${b.truck.config.shortName}`, true);
          }
        }
        if (b === player) {
          player.applyImpulse(-push * dvB, vRel < 3.0 ? 0.96 : 0.91, heavyRam ? 2.1 : 1.1);
          if (scaledCollisionDmg > 0) {
            if (heavyRam) weapons.spillFallingCans(player, 1, 0.9, false);
            applyPlayerRealDamage(scaledCollisionDmg, -push, false, `RUBBED ${a.truck.config.shortName}`, true);
          }
        }
        if (a !== player) {
          a.applyImpulse(push * dvA, heavyRam ? 0.80 : 0.93, heavyRam ? 1.0 : 0.35);
          const aiDmg = nowSec < 7.0 || vRel < 3.0 ? 0 : Math.min(18, Math.round(scaledCollisionDmg * 1.15));
          // Routine pack bumps NEVER trigger AI rollover — only heavy high-energy rams!
          const wrecked = aiDmg > 0 ? a.takeDamage?.(aiDmg, push, false, heavyRam && vRel > 10.5) : false;
          if (wrecked) {
            hitStopTimer = 0.042;
            damageVfx.spawnExplosion(contactPos, 1.15);
            weapons.spillFallingCans(a, 5, 1.35, false);
            audio.playExplosionCrash();
            hud.showDamagePopup(`💥 ${a.truck.config.shortName} WRECKED!`, 'wreck');
            hud.showToast(`💥 HEAVY RAM! ${a.truck.config.shortName} CRASHED! 🔥`, 'bonus');
          } else if (heavyRam) {
            weapons.spillFallingCans(a, 1, 0.85, false);
          }
        }
        if (b !== player) {
          b.applyImpulse(-push * dvB, heavyRam ? 0.80 : 0.93, heavyRam ? 1.0 : 0.35);
          const aiDmg = nowSec < 7.0 || vRel < 3.0 ? 0 : Math.min(18, Math.round(scaledCollisionDmg * 1.15));
          const wrecked = aiDmg > 0 ? b.takeDamage?.(aiDmg, -push, false, heavyRam && vRel > 10.5) : false;
          if (wrecked) {
            hitStopTimer = 0.042;
            damageVfx.spawnExplosion(contactPos, 1.15);
            weapons.spillFallingCans(b, 5, 1.35, false);
            audio.playExplosionCrash();
            hud.showDamagePopup(`💥 ${b.truck.config.shortName} WRECKED!`, 'wreck');
            hud.showToast(`💥 HEAVY RAM! ${b.truck.config.shortName} CRASHED! 🔥`, 'bonus');
          } else if (heavyRam) {
            weapons.spillFallingCans(b, 1, 0.85, false);
          }
        }
        audio.playImpactCrunch(heavyRam);
      }
    }
  }
}

function checkPotholeHits(dt) {
  if (potholeCooldown > 0) potholeCooldown = Math.max(0, potholeCooldown - dt);
  const totalL = track.totalLength;

  for (const ph of track.potholes) {
    if (potholeCooldown <= 0 && player.speed > 7) {
      const longM = Math.abs(player.u - ph.u) * totalL;
      const latM = Math.abs(player.lateral - ph.lateral);
      if (longM < ph.radius + 1.8 && latM < ph.radius + 0.85) {
        potholeCooldown = 1.15;
        const pDir = Math.random() < 0.5 ? -1 : 1;
        player.applyImpulse(pDir * 2.8, 0.82, 4.0);
        weapons.spillFallingCans(player, 2, 1.05, false);
        audio.playImpactCrunch(false);
        const khaddaDmg = Math.min(18, Math.round(5 + player.speed * 0.4));
        applyPlayerRealDamage(khaddaDmg, pDir, false, 'KHADDA SUSPENSION HIT');
      }
    }
    for (const ai of aiRacers) {
      const longM = Math.abs(ai.u - ph.u) * totalL;
      const latM = Math.abs(ai.lateral - ph.lateral);
      if (longM < ph.radius + 1.4 && latM < ph.radius + 0.7 && ai.slowTimer <= 0) {
        ai.applyImpulse((Math.random() - 0.5) * 2.2, 0.86, 0.5);
        weapons.spillFallingCans(ai, 1, 0.8, false);
      }
    }
  }
}

function updateAICombat() {
  if (state.mode === 'CLEAN') return;
  for (const ai of aiRacers) {
    if (ai.attackCooldown > 0 || ai.finished) continue;
    const agg = ai.truck.config.stats.aggression || 0.75;
    ai.attackCooldown = 4.5 + (1 - agg) * 5.0 + Math.random() * 3.0;

    if (ai.heldSpecial) {
      const sid = ai.heldSpecial.id;
      ai.heldSpecial = null;
      weapons.useSpecial(ai, sid, allRacers, (m, k) => hud.showToast(m, k));
      continue;
    }

    const target = weapons.findTargetAhead(ai, allRacers, 60);
    if (target && Math.random() < agg) {
      let prim = ai.truck.config.combatStyle?.primary || 'MILK_CAN_TOSS';
      if (state.mode === 'DESI_CHAOS' && PRIMARY_WEAPONS[prim]?.modeReq === 'FULL_GUNS') {
        prim = 'MILK_CAN_TOSS';
      }
      weapons.firePrimary(ai, prim, allRacers, false, (m, k) => hud.showToast(m, k));
    }
  }
}

async function init() {
  const splashEl = document.getElementById('boot-splash');
  const splashFill = document.getElementById('boot-bar-fill');
  const splashMsg = document.getElementById('boot-msg');
  const setBoot = (pct, msg) => {
    if (splashFill) splashFill.style.width = `${Math.round(pct)}%`;
    if (splashMsg) splashMsg.textContent = msg;
  };

  if (isMobileViewport) {
    // MOBILE CRASH-PROOF SEQUENTIAL BOOT: loads 1 asset at a time with 1 Draco worker -> zero OOM crashes!
    setBoot(12, 'Loading Karachi Mazda Trucks (Mobile Lite)...');
    await factory.preload(COMPETITORS, (frac) => setBoot(12 + frac * 34, `Loading Trucks (${Math.round(frac * 100)}%)...`));

    setBoot(48, 'Loading Combat & Milk Cans...');
    await weapons.init();
    const canGltf = await engine.loadGLB('/assets/models/combat/milk_can_dynamic.glb').catch(() => null);
    const weaponsGltf = await engine.loadGLB('/assets/models/combat/truck_combat_weapons.glb').catch(() => null);
    combatPhysics.registerCombatAssets(canGltf, weaponsGltf);

    setBoot(66, 'Building Karachi Farms, Canal & Bazaar...');
    await envProps.populate(null);

    setBoot(86, 'Spawning Karachi Road Traffic...');
    await traffic.init(null);
  } else {
    setBoot(20, 'Loading Karachi 3D Assets...');
    const [, , , canGltf, weaponsGltf] = await Promise.all([
      sketchfab.loadAll(),
      factory.preload(COMPETITORS),
      weapons.init(),
      engine.loadGLB('/assets/models/combat/milk_can_dynamic.glb').catch(() => null),
      engine.loadGLB('/assets/models/combat/truck_combat_weapons.glb').catch(() => null),
    ]);
    combatPhysics.registerCombatAssets(canGltf, weaponsGltf);
    setBoot(72, 'Populating Karachi World & Traffic...');
    await Promise.all([envProps.populate(sketchfab), traffic.init(sketchfab)]);
  }

  setBoot(96, 'Starting Engines...');
  visualStack.applyPreset(state.preset);
  state.layers = visualStack.layers;
  spawnGrid();
  hud.renderGarageOptions(state);
  hud.setScreen('HOME');
  setBoot(100, 'Ready!');
  if (splashEl) {
    splashEl.style.opacity = '0';
    setTimeout(() => { splashEl.style.display = 'none'; }, 280);
  }
}

let lastMs = performance.now();
let fpsFrames = 0;
let fpsAccum = 0;
let currentFps = 60;
let camYawLag = 0;
let raceFpsSamples = [];
let raceDcSamples = [];
let logged10sTelemetry = false;
const camTarget = new THREE.Vector3();
const camDesired = new THREE.Vector3();

function animate() {
  requestAnimationFrame(animate);
  const now = performance.now();
  let dt = Math.min((now - lastMs) * 0.001, 0.05);
  lastMs = now;
  // Micro Hit-Stop (40ms @ 0.35x dt) on heavy SLAM knockouts & AI crash wrecks for weighty combat punch!
  if (hitStopTimer > 0) {
    hitStopTimer = Math.max(0, hitStopTimer - dt);
    dt *= 0.35;
  }

  fpsFrames++;
  fpsAccum += dt;
  if (fpsAccum >= 0.5) {
    currentFps = Math.round(fpsFrames / fpsAccum);
    const dcNow = engine.getDrawCalls();
    hud.updateFps(currentFps, dcNow);
    if (state.screen === 'RACING' && !logged10sTelemetry) {
      raceFpsSamples.push(currentFps);
      raceDcSamples.push(dcNow);
      if (raceElapsed >= 9.5) {
        logged10sTelemetry = true;
        const avgFps = Math.round(raceFpsSamples.reduce((a, b) => a + b, 0) / Math.max(1, raceFpsSamples.length));
        const minFps = Math.min(...raceFpsSamples);
        const avgDc = Math.round(raceDcSamples.reduce((a, b) => a + b, 0) / Math.max(1, raceDcSamples.length));
        console.info(`[RACE_10S_TELEMETRY] avgFps=${avgFps} minFps=${minFps} avgDC=${avgDc}`);
      }
    }
    fpsFrames = 0;
    fpsAccum = 0;
  }

  track.update(dt);
  envProps.update(dt);
  const orb = input.consumeOrbitDeltas();

  if (player) {
    if (state.screen === 'HOME' || state.screen === 'GARAGE' || state.screen === 'INSPECT') {
      engine.setSpeedBlur(0);
      if (bakedAnimator) bakedAnimator.update(dt);

      // Interactive 360° drag/swipe + scroll/pinch orbit around the selected Mazda!
      if (orb.dragging || Math.abs(orb.yaw) > 0.0001 || Math.abs(orb.pitch) > 0.0001) {
        truckOrbit.yaw += orb.yaw;
        truckOrbit.pitch = THREE.MathUtils.clamp(truckOrbit.pitch + orb.pitch, 0.04, 1.38);
      } else if (truckOrbit.autoSpin) {
        truckOrbit.yaw += dt * (state.screen === 'INSPECT' ? 0.36 : 0.28);
      }
      if (Math.abs(orb.zoom) > 0.0001) {
        truckOrbit.dist = THREE.MathUtils.clamp(truckOrbit.dist + orb.zoom * 0.45, 2.8, 16.0);
      }

      const cosP = Math.cos(truckOrbit.pitch);
      const sinP = Math.sin(truckOrbit.pitch);
      const sideOffset = state.screen === 'GARAGE' && !isMobileViewport ? -1.35 : 0;

      engine.camera.fov = THREE.MathUtils.lerp(engine.camera.fov, isMobileViewport ? 56 : 48, Math.min(1, dt * 6));
      engine.camera.updateProjectionMatrix();

      engine.camera.position.set(
        player.worldPos.x + Math.sin(truckOrbit.yaw) * cosP * truckOrbit.dist + (sideOffset ? -sideOffset * 0.4 : 0),
        player.worldPos.y + truckOrbit.targetY + sinP * truckOrbit.dist,
        player.worldPos.z + Math.cos(truckOrbit.yaw) * cosP * truckOrbit.dist
      );
      engine.camera.lookAt(player.worldPos.x + sideOffset, player.worldPos.y + truckOrbit.targetY, player.worldPos.z);
      engine.updateSunAnchor(player.worldPos);
      dustParticles.update(dt, player, [], track);
      planarWater.update(dt, player.worldPos, engine.scene.fog);
      visualStack.update(player.worldPos, dt);
    } else if (state.screen === 'VICTORY') {
      engine.setSpeedBlur(0);
      // 360° Interactive Champion Spotlight Orbit around the Winning Best Mazda!
      if (orb.dragging || Math.abs(orb.yaw) > 0.0001 || Math.abs(orb.pitch) > 0.0001) {
        truckOrbit.yaw += orb.yaw;
        truckOrbit.pitch = THREE.MathUtils.clamp(truckOrbit.pitch + orb.pitch, 0.05, 1.32);
      } else if (truckOrbit.autoSpin) {
        truckOrbit.yaw += dt * 0.42;
      }
      if (Math.abs(orb.zoom) > 0.0001) {
        truckOrbit.dist = THREE.MathUtils.clamp(truckOrbit.dist + orb.zoom * 0.45, 3.0, 14.0);
      }

      const cosP = Math.cos(truckOrbit.pitch);
      const sinP = Math.sin(truckOrbit.pitch);
      engine.camera.fov = THREE.MathUtils.lerp(engine.camera.fov, isMobileViewport ? 54 : 46, Math.min(1, dt * 6));
      engine.camera.updateProjectionMatrix();
      engine.camera.position.set(
        victoryFocusPos.x + Math.sin(truckOrbit.yaw) * cosP * truckOrbit.dist,
        victoryFocusPos.y + truckOrbit.targetY + sinP * truckOrbit.dist,
        victoryFocusPos.z + Math.cos(truckOrbit.yaw) * cosP * truckOrbit.dist
      );
      engine.camera.lookAt(victoryFocusPos.x, victoryFocusPos.y + truckOrbit.targetY, victoryFocusPos.z);

      // Periodic golden celebratory spark bursts above the winning Mazda!
      victoryFireworkTick -= dt;
      if (victoryFireworkTick <= 0) {
        victoryFireworkTick = 1.15;
        const burstPos = victoryFocusPos
          .clone()
          .add(new THREE.Vector3((Math.random() - 0.5) * 4.5, 3.6 + Math.random() * 1.4, (Math.random() - 0.5) * 4.5));
        damageVfx.spawnSparks(burstPos, 24, 1.15, Math.random() < 0.5 ? 0xfde047 : 0xf97316);
      }
      damageVfx.update(dt, engine.camera, []);
      engine.updateSunAnchor(victoryFocusPos);
      visualStack.update(victoryFocusPos, dt);
    } else if (state.screen === 'MAP_VIEW') {
      engine.setSpeedBlur(0);
      // Full Interactive 3D Map Explorer Camera (orbit + pan + zoom over entire 2.6 km Karachi map!)
      mapOrbit.yaw += orb.yaw;
      mapOrbit.pitch = THREE.MathUtils.clamp(mapOrbit.pitch + orb.pitch, 0.22, 1.48);
      if (Math.abs(orb.zoom) > 0.0001) {
        mapOrbit.dist = THREE.MathUtils.clamp(mapOrbit.dist * (1 + orb.zoom * 0.06), 70, 1750);
      }
      if (Math.abs(orb.panX) > 0.001 || Math.abs(orb.panZ) > 0.001) {
        const panScale = mapOrbit.dist * 0.0015;
        const cosY = Math.cos(mapOrbit.yaw);
        const sinY = Math.sin(mapOrbit.yaw);
        mapOrbit.target.x -= (orb.panX * cosY + orb.panZ * sinY) * panScale;
        mapOrbit.target.z -= (-orb.panX * sinY + orb.panZ * cosY) * panScale;
      }

      const cosP = Math.cos(mapOrbit.pitch);
      const sinP = Math.sin(mapOrbit.pitch);
      engine.camera.fov = 52;
      engine.camera.far = 3600;
      engine.camera.updateProjectionMatrix();
      engine.camera.position.set(
        mapOrbit.target.x + Math.sin(mapOrbit.yaw) * cosP * mapOrbit.dist,
        mapOrbit.target.y + sinP * mapOrbit.dist,
        mapOrbit.target.z + Math.cos(mapOrbit.yaw) * cosP * mapOrbit.dist
      );
      engine.camera.lookAt(mapOrbit.target);

      // Float pulsing 3D beacon cones above all 6 trucks so they stand out across the entire map!
      const bob = Math.sin(now * 0.006) * 4.5;
      for (const b of mapBeacons) {
        b.pin.position.set(b.racer.worldPos.x, b.racer.worldPos.y + 22 + bob, b.racer.worldPos.z);
        b.pin.rotation.y += dt * 2.5;
      }
      engine.updateSunAnchor(mapOrbit.target);
      visualStack.update(mapOrbit.target, dt);
    } else {
      // COUNTDOWN or RACING
      if (engine.camera.far > 2000) {
        engine.camera.far = 1600;
        engine.camera.updateProjectionMatrix();
      }

      if (state.screen === 'COUNTDOWN') {
        countdownTimer -= dt;
        const step = Math.ceil(countdownTimer);
        if (step !== lastCountdownStep && step > 0) {
          lastCountdownStep = step;
          hud.showCountdown(String(step));
          audio.playCanClang(0.6);
        }
        if (countdownTimer <= 0) {
          state.screen = 'RACING';
          hud.showCountdown('CHALO!');
          audio.playPressureHorn();
          setTimeout(() => hud.showCountdown(''), 700);
        }
      }

      const racing = state.screen === 'RACING';
      if (racing) {
        raceElapsed += dt;
        // Randomly transition Time of Day smoothly every 15 seconds across stages!
        if (state.dynamicTimeOfDay && !visualStack.showcaseActive) {
          timeShiftTimer -= dt;
          if (timeShiftTimer <= 0) {
            timeShiftTimer = 15.0;
            const choices = Object.keys(TIME_PRESETS).filter((k) => k !== state.timeOfDay);
            const nextTimeId = choices[Math.floor(Math.random() * choices.length)] || 'GOLDEN_HOUR';
            state.timeOfDay = nextTimeId;
            visualStack.transitionTimePreset(nextTimeId, 2.2);
            hud.renderGarageOptions(state);
            const ico = nextTimeId === 'KARACHI_NOON' ? '☀️' : nextTimeId === 'FAJR_DAWN' ? '🌙' : '🌅';
            hud.showToast(`${ico} TIME SHIFT: ${TIME_PRESETS[nextTimeId].label}!`, 'bonus');
          }
        }
      }

      const wasDrafting = player.isDrafting;
      player.update(dt, raceElapsed, racing, aiRacers);
      if (racing && player.isDrafting && !wasDrafting && player.draftTimer > 0.35) {
        hud.showToast('💨 SLIPSTREAM DRAFT! +SPEED & +TURBO!', 'bonus');
      }
      topSpeedKmh = Math.max(topSpeedKmh, player.speedKmh);

      if (racing) {
        // Holding FIRE auto-repeats ANY primary weapon smoothly (great for mobile 1-thumb play!)
        if (input.firing || player.overdriveTimer > 0) {
          triggerPrimaryFire();
        }
        if (input.brake && player.speed > 10 && Math.random() < dt * 7) {
          audio.playBrakeScreech();
        }
        if (player.isBoosting) {
          smokeTick -= dt;
          if (smokeTick <= 0) {
            smokeTick = 0.28;
            weapons.spawnExhaustSmoke(player);
          }
        }
        // Curb-grinding scraping sparks when rubbing the yellow/black Karachi highway curb!
        if (player.curbGrinding && player.speed > 6) {
          curbSparkTick -= dt;
          if (curbSparkTick <= 0) {
            curbSparkTick = 0.08;
            const cf = track.getFrameAt(player.u);
            const sparkPos = player.worldPos
              .clone()
              .addScaledVector(cf.right, player.curbSide * 1.1)
              .add(new THREE.Vector3(0, 0.45, 0));
            damageVfx.spawnSparks(sparkPos, 5, 0.65);
          }
        }
      }

      for (const ai of aiRacers) {
        ai.update(dt, player.u, allRacers, raceElapsed, racing, traffic.vehicles);
        // Distance-cull far-behind / far-ahead rival meshes during racing to keep Draw Calls ultra-low (< 180 DC!)
        const relM = (ai.u - player.u) * track.totalLength;
        ai.truck.root.visible = relM > -35 && relM < 185;
      }

      if (racing) {
        const activeCattle = [...envProps.getActiveCattle(), ...weapons.getActiveCattle()];
        const trafficEvents = traffic.update(dt, player, aiRacers, activeCattle);
        if (trafficEvents.playerHit) {
          const heavy = trafficEvents.playerHit.heavy;
          const hitPos = player.worldPos.clone().addScaledVector(player.tangent, 2.2).add(new THREE.Vector3(0, 1.1, 0));
          damageVfx.spawnSparks(hitPos, heavy ? 32 : 20, heavy ? 1.4 : 1.05);
          damageVfx.spawnDebris(hitPos, heavy ? 12 : 6, heavy ? 1.25 : 0.9);
          if (heavy) damageVfx.spawnExplosion(hitPos, 0.9);
          weapons.spillFallingCans(player, heavy ? 4 : 2, heavy ? 1.35 : 1.0, false);
          if (heavy) audio.playExplosionCrash();
          else audio.playImpactCrunch(false);

          // Velocity-based real crash damage (high-speed bus/truck crash = huge HP loss!)
          const speedDmg = Math.round((heavy ? 18 : 9) + Math.abs(player.speed) * (heavy ? 0.72 : 0.36));
          applyPlayerRealDamage(speedDmg, Math.random() < 0.5 ? -1 : 1, heavy, `CRASHED INTO ${trafficEvents.playerHit.label}`);
        } else if (trafficEvents.nearMiss) {
          player.applyNearMissBoost();
          player.rage = Math.min(100, player.rage + 16);
          hud.showToast(`⚡ NEAR MISS (${trafficEvents.nearMiss.label}) +SPEED SURGE & +TURBO!`, 'bonus');
        }

        pickups.update(
          dt,
          raceElapsed,
          player,
          aiRacers,
          (racer, spec, isPl) => {
            racer.heldSpecial = spec;
            if (isPl && player.combatState) {
              player.combatState.cansRemaining = Math.min(24, player.combatState.cansRemaining + 6);
              player.cansRemaining = player.combatState.cansRemaining;
              let shown = 0;
              for (const c of player.truck.cans) {
                if (!c.visible && shown < 6) {
                  c.visible = true;
                  shown++;
                }
              }
              hud.showToast(`PICKED UP: ${spec.icon} ${spec.label} [G] (+6 Cans!)`, 'bonus');
            }
          },
          (racer, isPl) => {
            if (isPl) {
              player.heal(35);
              if (player.combatState) {
                player.combatState.cansRemaining = Math.min(24, player.combatState.cansRemaining + 8);
                player.cansRemaining = player.combatState.cansRemaining;
                for (const c of player.truck.cans) c.visible = true;
              }
              audio.playRepairChime();
              hud.showDamagePopup('+35 HP 🔧', 'heal');
              hud.showToast(`🔧 ROADSIDE MECHANIC REPAIR! Health: ${Math.round(player.health)}%`, 'bonus');
            } else {
              racer.stability = Math.min(100, (racer.stability ?? 100) + 35);
              racer.fireTimer = 0;
              racer.updateNameplate?.();
            }
          }
        );

        updateAICombat();
        weapons.update(dt, player, aiRacers, allRacers, (m, k) => hud.showToast(m, k));
        envProps.updateCattleCrossings(
          dt,
          player,
          aiRacers,
          weapons,
          audio,
          damageVfx,
          applyPlayerRealDamage,
          (m, k) => hud.showToast(m, k)
        );
        checkPotholeHits(dt);
        resolveTruckCollisions();

        // Update KarachiTruckCombatPhysics (top-heavy Mazda roll/pitch, NOS flames, lid-popping cans, milk puddles & roof shots!)
        const allCombatStates = [];
        const pFrame = track.getFrameAt(player.u);
        if (player.combatState) {
          const pAccel = player.brakeIntensity > 0.2 ? -player.brakeIntensity : (input.throttle ? 1 : 0);
          const pBump = pFrame.zone.id === 'FARMS_DIRT' ? Math.sin(player.u * 1400) * 0.35 : 0;
          combatPhysics.updateTruckDynamics(player.combatState, dt, {
            speed: player.speed,
            steer: player.steerSmooth || 0,
            accel: pAccel,
            nos: player.isBoosting,
            roadBump: pBump,
          });
          // Sync puddle fishtail slip & dynamic roll shock into player's bodyPivot!
          if (player.combatState.slipTimer > 0 && player.spinoutTimer < 0.35) {
            player.spinoutTimer = Math.max(player.spinoutTimer, player.combatState.slipTimer * 0.7);
            hud.showToast('🥛 SLIPPED ON SPILLED MILK PUDDLE!', 'hit');
          }
          if (player.truck.bodyPivot && player.rolloverTimer <= 0) {
            const extraRoll = THREE.MathUtils.clamp(player.combatState.rollAngle * 0.28, -0.10, 0.10);
            player.truck.bodyPivot.rotation.z = THREE.MathUtils.clamp(player.truck.bodyPivot.rotation.z + extraRoll, -0.32, 0.32);
            player.truck.bodyPivot.position.y += Math.abs(Math.sin(extraRoll)) * 1.04;
            player.truck.bodyPivot.rotation.x = THREE.MathUtils.clamp(
              player.bodyPitch + player.combatState.pitchAngle * 0.30,
              -0.14,
              0.12
            );
          }
          allCombatStates.push(player.combatState);
        }

        for (const ai of aiRacers) {
          if (!ai.combatState) continue;
          const aiSteer = THREE.MathUtils.clamp((ai.targetLane - ai.lateral) * 0.35, -1, 1);
          combatPhysics.updateTruckDynamics(ai.combatState, dt, {
            speed: ai.speed,
            steer: aiSteer,
            accel: ai.brakeIntensity > 0.3 ? -0.8 : 0.65,
            nos: ai.speed > 28,
            roadBump: 0,
          });
          if (ai.combatState.slipTimer > 0) {
            ai.spinoutTimer = Math.max(ai.spinoutTimer, ai.combatState.slipTimer * 0.8);
          }
          if (ai.truck.bodyPivot && ai.rolloverTimer <= 0) {
            const extraRoll = THREE.MathUtils.clamp(ai.combatState.rollAngle * 0.28, -0.10, 0.10);
            ai.truck.bodyPivot.rotation.z = THREE.MathUtils.clamp(ai.bodyRoll + extraRoll, -0.28, 0.28);
            ai.truck.bodyPivot.position.y += Math.abs(Math.sin(extraRoll)) * 1.04;
            // NEVER use += on rotation.x! Assign directly so AI trucks NEVER somersault upside-down!
            ai.truck.bodyPivot.rotation.x = THREE.MathUtils.clamp(ai.combatState.pitchAngle * 0.28, -0.06, 0.06);
          }
          allCombatStates.push(ai.combatState);
        }

        combatPhysics.updateWorldFX(dt, allCombatStates);
      }

      damageVfx.update(dt, engine.camera, allRacers);
      dustParticles.update(dt, player, aiRacers, track);
      tireTracks.update(dt, player, allRacers);
      planarWater.update(dt, player.worldPos, engine.scene.fog);
      visualStack.update(player.worldPos, dt);

      const frameNow = track.getFrameAt(player.u);
      audio.updateEngine(player.speedKmh, player.isBoosting, frameNow.inWater, frameNow.zone.id, player.rpm);

      // Camera system: High View / Front Hood / Sky View / Low Chase / 360° Orbit + Look-Back ('C' / 👁️ BACK)
      const isPortrait = window.innerWidth < window.innerHeight;
      const camMode = CAMERA_MODES[state.cameraModeIdx].id;
      // Speed-gated motion blur / chromatic aberration: 0 at normal cruise, subtle edge rush only >105 km/h or Turbo!
      const over105 = THREE.MathUtils.clamp((player.speedKmh - 105) / 35, 0, 1);
      const speedBlurTarget =
        camMode === 'HIGH_CHASE' || camMode === 'LOW_CHASE' || camMode === 'HOOD'
          ? Math.min(1.0, over105 * 0.55 + (player.turboSpool || 0) * 0.48)
          : 0;
      engine.setSpeedBlur(speedBlurTarget);

      const lookingBack = input.lookBack;

      if (lookingBack) {
        // Dedicated Rear-View Look-Back camera: watch rivals & milk cans chasing right behind your tailgate!
        engine.camera.fov = THREE.MathUtils.lerp(engine.camera.fov, isPortrait ? 68 : 60, Math.min(1, dt * 10));
        engine.camera.updateProjectionMatrix();
        camDesired
          .copy(player.worldPos)
          .addScaledVector(player.tangent, 6.4)
          .add(new THREE.Vector3(0, 3.6, 0));
        engine.camera.position.copy(camDesired);
        camTarget.copy(player.worldPos).addScaledVector(player.tangent, -20).add(new THREE.Vector3(0, 1.9, 0));
        engine.camera.lookAt(camTarget);
      } else if (camMode === 'ORBIT') {
        // Live 360° Orbit Camera while driving — drag anywhere to inspect your truck from every side!
        raceOrbit.yaw += orb.yaw;
        raceOrbit.pitch = THREE.MathUtils.clamp(raceOrbit.pitch + orb.pitch, 0.08, 1.25);
        raceOrbit.dist = THREE.MathUtils.clamp(raceOrbit.dist + orb.zoom * 0.4, 4.2, 18.0);
        const cosP = Math.cos(raceOrbit.pitch);
        const sinP = Math.sin(raceOrbit.pitch);
        const truckHeading = Math.atan2(player.tangent.x, player.tangent.z);
        const worldYaw = truckHeading + raceOrbit.yaw;
        engine.camera.fov = THREE.MathUtils.lerp(engine.camera.fov, 58, Math.min(1, dt * 6));
        engine.camera.updateProjectionMatrix();
        camDesired.set(
          player.worldPos.x + Math.sin(worldYaw) * cosP * raceOrbit.dist,
          player.worldPos.y + 1.65 + sinP * raceOrbit.dist,
          player.worldPos.z + Math.cos(worldYaw) * cosP * raceOrbit.dist
        );
        engine.camera.position.lerp(camDesired, Math.min(1, dt * 10));
        engine.camera.lookAt(player.worldPos.x, player.worldPos.y + 1.65, player.worldPos.z);
      } else if (camMode === 'HOOD') {
        // 100% Unobstructed Front Windshield / Bumper-Hood POV (pure road ahead, zero roof/cage blocking!)
        const fwdSpd = Math.max(0, player.speed);
        const hoodFov = (isPortrait ? 74 : 68) + Math.min(10, fwdSpd * 0.25) + (player.isBoosting ? 6.0 : 0);
        engine.camera.fov = THREE.MathUtils.lerp(engine.camera.fov, hoodFov, Math.min(1, dt * 8));
        engine.camera.updateProjectionMatrix();
        camDesired
          .copy(player.worldPos)
          .addScaledVector(player.tangent, 2.35)
          .add(new THREE.Vector3(0, 2.12 + (player.suspensionY || 0) * 0.4, 0));
        engine.camera.position.copy(camDesired);
        camTarget.copy(player.worldPos).addScaledVector(player.tangent, 42).add(new THREE.Vector3(0, 1.55, 0));
        engine.camera.lookAt(camTarget);
      } else if (camMode === 'SKY') {
        // High Tilted Arcade Sky View — crystal-clear visibility of curves, traffic, cattle & rivals way ahead!
        engine.camera.fov = THREE.MathUtils.lerp(engine.camera.fov, isPortrait ? 62 : 56, Math.min(1, dt * 5));
        engine.camera.updateProjectionMatrix();
        camDesired
          .copy(player.worldPos)
          .addScaledVector(player.tangent, isPortrait ? -21 : -17.5)
          .add(new THREE.Vector3(0, isPortrait ? 18.5 : 14.5, 0));
        engine.camera.position.lerp(camDesired, Math.min(1, dt * 6.5));
        camTarget.copy(player.worldPos).addScaledVector(player.tangent, 26).add(new THREE.Vector3(0, 1.2, 0));
        engine.camera.lookAt(camTarget);
      } else {
        // HIGH_CHASE (Default — sits cleanly ABOVE the 2.8m gold cage so road ahead is 100% visible!)
        // or LOW_CHASE (Tight dramatic rally chase behind the milk cans)
        const isLow = camMode === 'LOW_CHASE';
        const fwdSpd = Math.max(0, player.speed);
        const baseFov = isLow ? (isPortrait ? 68 : 57) : (isPortrait ? 66 : 58);
        // Dynamic Speed / Turbo / Near-Miss FOV spring (+6 deg top speed, +9 deg Turbo/Near-Miss!)
        const targetFov =
          baseFov +
          Math.min(6.5, (fwdSpd / 32) * 6.5) +
          (player.turboSpool || 0) * 8.5 +
          (player.nearMissBurst > 0 ? 4.5 : 0) -
          player.brakeIntensity * 3.0;
        engine.camera.fov = THREE.MathUtils.lerp(engine.camera.fov, targetFov, Math.min(1, dt * 6));
        engine.camera.updateProjectionMatrix();

        camYawLag = THREE.MathUtils.lerp(
          camYawLag,
          (player.lateralVel || 0) * 0.14 + (player.headingOffset || 0) * 1.9,
          Math.min(1, dt * 4.5)
        );

        // Trauma-squared (trauma^2) silky camera shake: sharp on impact/curb scrape, zero jittery tail!
        const inDirtRough = frameNow.zone.id === 'FARMS_DIRT' || Math.abs(player.lateral) > frameNow.roadHalfWidth - 0.6;
        const traumaSq = (player.camTrauma || 0) * (player.camTrauma || 0);
        const shakeMag =
          (Math.abs(player.speed) / 34) * (inDirtRough ? 0.036 : 0.012) +
          traumaSq * 0.34 +
          (player.turboSpool || 0) * 0.025;
        const shakeX = Math.sin(now * 0.043) * shakeMag;
        const shakeY = Math.cos(now * 0.057) * shakeMag * 0.78;

        const backDist =
          (isLow ? (isPortrait ? 9.0 : 7.8) : (isPortrait ? 10.6 : 9.4)) +
          (player.isBoosting ? 0.45 : 0);
        const camH = isLow
          ? (isPortrait ? 3.65 : 3.30)
          : (isPortrait ? 5.35 : 4.55);
        const lookAhead = isLow ? 16.0 : 22.0;
        const targetY = isLow ? 1.75 : 1.70;

        camDesired
          .copy(player.worldPos)
          .addScaledVector(player.tangent, -backDist)
          .addScaledVector(frameNow.right, -camYawLag)
          .add(new THREE.Vector3(shakeX, camH + shakeY, 0));

        // Responsive chase tracking so player truck NEVER drifts out of frame at 140 km/h!
        engine.camera.position.lerp(camDesired, Math.min(1, dt * 11.5));
        camTarget
          .copy(player.worldPos)
          .addScaledVector(player.tangent, lookAhead)
          .addScaledVector(frameNow.right, camYawLag * 0.35)
          .add(new THREE.Vector3(0, targetY, 0));
        engine.camera.lookAt(camTarget);
        // Subtle arcade camera horizon bank into high-speed turns!
        engine.camera.rotateZ(THREE.MathUtils.clamp(-camYawLag * 0.015, -0.04, 0.04));
      }

      engine.updateSunAnchor(player.worldPos);
      hud.updateRaceHud(player, allRacers, raceElapsed, topSpeedKmh);
      if (player.finished) {
        enterVictoryShowcase();
      }
    }
  }

  engine.render();
}

window.__doodhRace = {
  openHome,
  openGarage,
  openInspect,
  openMapView,
  previewVictory: () => enterVictoryShowcase(),
  cycleRaceCamera,
  startRace: startRaceCountdown,
  setLookBack: (flag) => {
    input.touch.lookBack = Boolean(flag);
  },
  selectDairy: (id) => {
    state.playerDairyId = id;
    const cfg = COMPETITORS.find((c) => c.id === id) || COMPETITORS[0];
    state.frontMod = cfg.frontMod;
    spawnGrid();
    hud.renderGarageOptions(state);
  },
  inspectAngle: (a) => applyInspectPreset(a),
  mapZone: (z) => applyMapZonePreset(z),
  setPreset: (presetId) => {
    state.preset = presetId;
    visualStack.applyPreset(presetId);
    state.layers = visualStack.layers;
    hud.renderGarageOptions(state);
  },
  setTimeOfDay: (timeId) => {
    state.timeOfDay = timeId;
    visualStack.applyTimePreset(timeId);
    hud.renderGarageOptions(state);
  },
  getPerfStats: () => ({
    screen: state.screen,
    preset: state.preset,
    fps: currentFps,
    drawCalls: engine.getDrawCalls(),
    postProcessing: engine.postProcessingEnabled,
    pixelRatio: engine.renderer.getPixelRatio(),
    sketchfabLoaded: sketchfab.loadedFiles.length,
    sketchfabFailed: sketchfab.failedFiles.length,
  }),
};

init();
animate();
