import * as THREE from 'three';
import { getAllowedSpecials } from './WeaponConfig.js';

/**
 * Floating, rotating pickup crates placed along risky Karachi racing lines.
 * - Golden Milk Can Crates (Desi Chaos specials)
 * - Red/Yellow Ammo Crates (Full Guns specials)
 * Respawn 6 seconds after collection; hidden with zero overhead in CLEAN mode.
 */
export class PickupManager {
  constructor(track) {
    this.track = track;
    this.group = new THREE.Group();
    this.group.name = 'CombatPickupCrates';
    this.mode = 'DESI_CHAOS';
    this.crates = [];

    this.buildCrates();
  }

  buildCrates() {
    const geo = new THREE.BoxGeometry(1.35, 1.35, 1.35);
    const goldMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xd97706,
      emissiveIntensity: 0.45,
      roughness: 0.25,
      metalness: 0.65,
    });
    const ammoMat = new THREE.MeshStandardMaterial({
      color: 0xdc2626,
      emissive: 0xef4444,
      emissiveIntensity: 0.55,
      roughness: 0.3,
      metalness: 0.55,
    });

    for (let u = 0.08; u <= 0.92; u += 0.055) {
      const f = this.track.getFrameAt(u);
      // Place pair of crates across risky inner/outer lines
      for (const side of [-1, 1]) {
        const isAmmo = side > 0 && Math.round(u * 100) % 2 === 0;
        const lat = side * (2.6 + ((Math.round(u * 230) + side) % 3) * 1.1);
        const pos = f.pos.clone().addScaledVector(f.right, lat);

        const mesh = new THREE.Mesh(geo, isAmmo ? ammoMat : goldMat);
        mesh.position.set(pos.x, pos.y + 1.15, pos.z);
        mesh.castShadow = true;
        this.group.add(mesh);

        this.crates.push({
          mesh,
          u,
          lateral: lat,
          baseY: pos.y + 1.15,
          isAmmo,
          respawnTimer: 0,
        });
      }
    }
  }

  setMode(modeId) {
    this.mode = modeId;
    this.group.visible = modeId !== 'CLEAN';
    for (const c of this.crates) {
      c.respawnTimer = 0;
      c.mesh.visible = modeId === 'FULL_GUNS' ? true : !c.isAmmo;
    }
  }

  reset() {
    this.setMode(this.mode);
  }

  update(dt, elapsedSec, player, aiRacers, onPickup) {
    if (this.mode === 'CLEAN') return;
    const totalL = this.track.totalLength;

    for (const c of this.crates) {
      if (this.mode === 'DESI_CHAOS' && c.isAmmo) {
        c.mesh.visible = false;
        continue;
      }

      if (c.respawnTimer > 0) {
        c.respawnTimer -= dt;
        if (c.respawnTimer <= 0) c.mesh.visible = true;
        continue;
      }

      // Spin & hover animation
      c.mesh.rotation.y = elapsedSec * 2.1 + c.u * 20;
      c.mesh.rotation.x = Math.sin(elapsedSec * 2.4 + c.u * 12) * 0.25;
      c.mesh.position.y = c.baseY + Math.sin(elapsedSec * 3.5 + c.u * 30) * 0.22;

      // Check player pickup
      if (Math.abs(player.u - c.u) * totalL < 3.6 && Math.abs(player.lateral - c.lateral) < 2.2) {
        c.respawnTimer = 6.0;
        c.mesh.visible = false;
        const pool = getAllowedSpecials(this.mode, c.isAmmo);
        if (pool.length > 0) {
          const picked = pool[Math.floor(Math.random() * pool.length)];
          onPickup(player, picked, true);
        }
        continue;
      }

      // Check AI racer pickup
      for (const ai of aiRacers) {
        if (Math.abs(ai.u - c.u) * totalL < 3.4 && Math.abs(ai.lateral - c.lateral) < 2.0) {
          c.respawnTimer = 6.0;
          c.mesh.visible = false;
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
          break;
        }
      }
    }
  }
}
