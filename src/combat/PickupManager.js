import * as THREE from 'three';
import { getAllowedSpecials } from './WeaponConfig.js';

/**
 * Floating, rotating pickup crates placed along risky Karachi racing lines:
 * - Golden Milk Can Crates (Desi Chaos specials)
 * - Red/Yellow Ammo Crates (Full Guns specials)
 * - Glowing Emerald 🔧 Repair Wrench Crates (+35 Truck Health & Fire Extinguisher!)
 */
export class PickupManager {
  constructor(track) {
    this.track = track;
    this.group = new THREE.Group();
    this.group.name = 'CombatPickupCrates';
    this.mode = 'DESI_CHAOS';
    this.healthEnabled = true;
    this.crates = [];

    this.buildCrates();
  }

  makeCrateTexture(bg, border, stripe, icon, label) {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 256, 256);

    // Wooden/metal slat planks + corner steel brackets
    ctx.strokeStyle = stripe;
    ctx.lineWidth = 6;
    for (let y = 38; y < 230; y += 46) {
      ctx.beginPath();
      ctx.moveTo(14, y);
      ctx.lineTo(242, y);
      ctx.stroke();
    }
    ctx.strokeStyle = border;
    ctx.lineWidth = 18;
    ctx.strokeRect(9, 9, 238, 238);

    // Center badge circle
    ctx.fillStyle = 'rgba(11, 17, 32, 0.84)';
    ctx.beginPath();
    ctx.arc(128, 118, 62, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = border;
    ctx.lineWidth = 6;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 64px system-ui, sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(icon, 128, 120);

    ctx.font = '900 28px system-ui, sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(label, 128, 214);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  buildCrates() {
    const geo = new THREE.BoxGeometry(1.38, 1.38, 1.38);
    const repairGeo = new THREE.BoxGeometry(1.75, 1.75, 1.75); // Oversized green Repair Kit for instant visibility!
    const goldTex = this.makeCrateTexture('#b45309', '#fde047', '#92400e', '🥛', 'SPECIAL');
    const ammoTex = this.makeCrateTexture('#991b1b', '#fca5a5', '#7f1d1d', '🔥', 'AMMO');
    const repairTex = this.makeCrateTexture('#047857', '#6ee7b7', '#065f46', '🔧', '+35 HP');

    const goldMat = new THREE.MeshStandardMaterial({
      map: goldTex,
      emissive: 0xd97706,
      emissiveIntensity: 0.25,
      roughness: 0.42,
      metalness: 0.25,
    });
    const ammoMat = new THREE.MeshStandardMaterial({
      map: ammoTex,
      emissive: 0xdc2626,
      emissiveIntensity: 0.30,
      roughness: 0.40,
      metalness: 0.30,
    });
    const repairMat = new THREE.MeshStandardMaterial({
      map: repairTex,
      emissive: 0x10b981,
      emissiveIntensity: 0.48,
      roughness: 0.30,
      metalness: 0.22,
    });
    const crossGeoH = new THREE.BoxGeometry(1.22, 0.32, 1.84);
    const crossGeoV = new THREE.BoxGeometry(0.32, 1.22, 1.84);
    const crossMat = new THREE.MeshBasicMaterial({ color: 0xffffff });

    let idx = 0;
    for (let u = 0.08; u <= 0.92; u += 0.055) {
      const f = this.track.getFrameAt(u);
      for (const side of [-1, 1]) {
        idx++;
        const isRepair = idx % 4 === 0; // Generous green 🔧 Repair Kits across all 3 zones!
        const isAmmo = !isRepair && side > 0 && Math.round(u * 100) % 2 === 0;
        const lat = side * (2.6 + ((Math.round(u * 230) + side) % 3) * 1.1);
        const pos = f.pos.clone().addScaledVector(f.right, lat);

        let mesh;
        if (isRepair) {
          mesh = new THREE.Group();
          const box = new THREE.Mesh(repairGeo, repairMat);
          mesh.add(box, new THREE.Mesh(crossGeoH, crossMat), new THREE.Mesh(crossGeoV, crossMat));
        } else {
          mesh = new THREE.Mesh(geo, isAmmo ? ammoMat : goldMat);
        }
        mesh.position.set(pos.x, pos.y + (isRepair ? 1.38 : 1.18), pos.z);
        this.group.add(mesh);

        this.crates.push({
          mesh,
          u,
          lateral: lat,
          baseY: pos.y + (isRepair ? 1.38 : 1.18),
          isAmmo,
          isRepair,
          respawnTimer: 0,
        });
      }
    }
  }

  setMode(modeId, healthEnabled = this.healthEnabled) {
    this.mode = modeId;
    this.healthEnabled = healthEnabled;
    this.group.visible = modeId !== 'CLEAN' || healthEnabled;
    for (const c of this.crates) {
      c.respawnTimer = 0;
      if (c.isRepair) {
        c.mesh.visible = Boolean(healthEnabled);
      } else if (modeId === 'CLEAN') {
        c.mesh.visible = false;
      } else {
        c.mesh.visible = modeId === 'FULL_GUNS' ? true : !c.isAmmo;
      }
    }
  }

  reset() {
    this.setMode(this.mode, this.healthEnabled);
  }

  update(dt, elapsedSec, player, aiRacers, onPickup, onRepair = null) {
    if (this.mode === 'CLEAN' && !this.healthEnabled) return;
    const totalL = this.track.totalLength;

    for (const c of this.crates) {
      const allowed = c.isRepair
        ? this.healthEnabled
        : this.mode === 'FULL_GUNS' || (this.mode === 'DESI_CHAOS' && !c.isAmmo);
      if (!allowed) {
        c.mesh.visible = false;
        continue;
      }

      if (c.respawnTimer > 0) {
        c.respawnTimer -= dt;
        if (c.respawnTimer <= 0) c.mesh.visible = true;
        continue;
      }

      c.mesh.rotation.y = elapsedSec * 2.1 + c.u * 20;
      c.mesh.rotation.x = Math.sin(elapsedSec * 2.4 + c.u * 12) * 0.25;
      c.mesh.position.y = c.baseY + Math.sin(elapsedSec * 3.5 + c.u * 30) * 0.22;

      // Check player pickup
      if (Math.abs(player.u - c.u) * totalL < 3.6 && Math.abs(player.lateral - c.lateral) < 2.3) {
        c.respawnTimer = c.isRepair ? 9.0 : 6.0;
        c.mesh.visible = false;
        if (c.isRepair) {
          onRepair?.(player, true);
        } else {
          const pool = getAllowedSpecials(this.mode, c.isAmmo);
          if (pool.length > 0) {
            const picked = pool[Math.floor(Math.random() * pool.length)];
            onPickup(player, picked, true);
          }
        }
        continue;
      }

      // Check AI racer pickup
      for (const ai of aiRacers) {
        if (Math.abs(ai.u - c.u) * totalL < 3.4 && Math.abs(ai.lateral - c.lateral) < 2.0) {
          c.respawnTimer = 6.0;
          c.mesh.visible = false;
          if (c.isRepair) {
            onRepair?.(ai, false);
          } else {
            const pool = getAllowedSpecials(this.mode, c.isAmmo);
            if (pool.length > 0) {
              const favs = ai.truck.config.combatStyle?.favoriteSpecials || [];
              const preferred = pool.filter((p) => favs.includes(p.id));
              const picked =
                preferred.length > 0 && Math.random() < 0.7
                  ? preferred[Math.floor(Math.random() * preferred.length)]
                  : pool[Math.floor(Math.random() * pool.length)];
              onPickup(ai, picked, false);
            }
          }
          break;
        }
      }
    }
  }
}
