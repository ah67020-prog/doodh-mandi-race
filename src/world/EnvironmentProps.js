import * as THREE from 'three';
import { ZONES } from './TrackBuilder.js';
import { getCanopyShadeTexture, getRectBaseAOTexture } from '../vfx/ContactAO.js';
import {
  WIND_UNIFORM,
  applyWindSwayMaterial,
  mergeSimpleGeometries,
  createNeemFoliageTexture,
  createPalmFrondTexture,
  createScrubGrassTexture,
  createAwningTexture,
  createCorrugatedTinTexture,
  createBazaarSignTextures,
  buildNeemTreeGeometries,
  buildDatePalmGeometries,
  buildScrubGrassGeometry,
} from './KarachiPropsFactory.js';

/**
 * Realism Upgrade 11/12 — Authentic Instanced Karachi Roadside Environment (<45 draw calls total):
 * - Alpha-cutout multi-card Neem, Keekar & Date Palm trees with vertex-shader wind sway + dry scrub grass tufts
 * - Zone 1 (Cattle Colony): Real F:\Blender Barra farms, brick-and-mud tabela walls, stacked golden silage boris,
 *   bamboo fodder sheds, water troughs (khurlis), wooden fences, and grazing real buffaloes & cows
 * - Zone 2 (Flooded Malir Canal): Date palms, bridge parapets, guard bollards
 * - Zone 3 (Karachi Bazaar & Highway): Weathered concrete shopfronts, rusted corrugated tin roofs, colorful striped
 *   cloth awnings, painted Urdu/English Doodh & Chai Dhaba signboards, wooden charpais outside tea stalls,
 *   concrete utility poles with 3-strand sagging black catenary overhead wires & green Pakistani highway gantries.
 */
export class EnvironmentProps {
  constructor(engine, track) {
    this.engine = engine;
    this.track = track;
    this.group = new THREE.Group();
    this.group.name = 'KarachiEnvironmentProps';
    this._cheeringFarmers = [];
    this._cheeringFarmerInst = null;
    this._cheeringDummy = new THREE.Object3D();
    this._cattleCrossings = [];
    this._animTime = 0;
  }

  /**
   * Batches any repeated single- or multi-mesh GLB prop into THREE.InstancedMesh
   * (1 draw call per unique sub-mesh across ALL placements, preserving 100% of embedded glTF materials!).
   */
  addInstancedGLB(templateRoot, placements, castShadow = true, receiveShadow = true) {
    if (!templateRoot || !placements || placements.length === 0) return [];
    templateRoot.updateMatrixWorld(true);
    const invRoot = templateRoot.matrixWorld.clone().invert();
    const parts = [];
    templateRoot.traverse((obj) => {
      if (!obj.isMesh || !obj.geometry || !obj.material) return;
      const localMat = invRoot.clone().multiply(obj.matrixWorld);
      parts.push({ geometry: obj.geometry, material: obj.material, localMat });
    });

    const dummy = new THREE.Object3D();
    const combined = new THREE.Matrix4();
    const created = [];
    for (const part of parts) {
      const inst = new THREE.InstancedMesh(part.geometry, part.material, placements.length);
      inst.castShadow = castShadow;
      inst.receiveShadow = receiveShadow;
      for (let i = 0; i < placements.length; i++) {
        const pl = placements[i];
        dummy.position.set(pl.x, pl.y, pl.z);
        dummy.rotation.set(0, pl.yaw || 0, 0);
        const s = pl.scale ?? 1.0;
        dummy.scale.set(s, s, s);
        dummy.updateMatrix();
        combined.copy(dummy.matrix).multiply(part.localMat);
        inst.setMatrixAt(i, combined);
      }
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      this.group.add(inst);
      created.push({ inst, localMat: part.localMat });
    }
    return created;
  }

  update(dt) {
    WIND_UNIFORM.value += dt;
    this._animTime += dt;

    // Lively subtle cheering bob for instanced farmers at Bhains Colony Start & Doodh Mandi Finish (1 DC)!
    if (this._cheeringFarmerInst && this._cheeringFarmers.length > 0) {
      const d = this._cheeringDummy;
      const combined = new THREE.Matrix4();
      for (let i = 0; i < this._cheeringFarmers.length; i++) {
        const f = this._cheeringFarmers[i];
        const wave = Math.sin(this._animTime * f.freq + f.phase);
        d.position.set(f.x, f.baseY + Math.max(0, wave) * f.amp, f.z);
        d.rotation.set(0, f.yaw, Math.sin(this._animTime * (f.freq * 0.5) + f.phase) * 0.045);
        d.scale.set(1, 1, 1);
        d.updateMatrix();
        for (const part of this._cheeringFarmerInst) {
          combined.copy(d.matrix).multiply(part.localMat);
          part.inst.setMatrixAt(i, combined);
        }
      }
      for (const part of this._cheeringFarmerInst) {
        part.inst.instanceMatrix.needsUpdate = true;
      }
    }
  }

  resetCattleCrossings() {
    for (const c of this._cattleCrossings) {
      c.lateral = c.startLat;
      c.triggered = false;
      c.scared = false;
      c.hitCooldown = 0;
      const f = this.track.getFrameAt(c.u);
      const p = f.pos.clone().addScaledVector(f.right, c.lateral);
      const gy = this.track.getTerrainY(c.u, c.lateral);
      c.mesh.position.set(p.x, gy - 0.01, p.z);
      c.mesh.rotation.z = 0;
    }
  }

  /** Returns all crossing cattle currently near/on the road so traffic brakes smoothly instead of clipping through them! */
  getActiveCattle() {
    const out = [];
    for (const c of this._cattleCrossings) {
      if (Math.abs(c.lateral) < this.track.roadHalfWidth + 4.5) {
        out.push({ u: c.u, lateral: c.lateral });
      }
    }
    return out;
  }

  /** Honking Karachi pressure horn scares crossing buffaloes/cows quickly off the road! */
  scatterCrossingCattle(playerU) {
    const totalL = this.track.totalLength;
    let cleared = 0;
    for (const c of this._cattleCrossings) {
      const distAhead = (c.u - playerU) * totalL;
      if (distAhead > -12 && distAhead < 68 && Math.abs(c.lateral) < this.track.roadHalfWidth + 4.5) {
        c.triggered = true;
        c.scared = true;
        cleared++;
      }
    }
    return cleared;
  }

  /**
   * Updates Zone 1 occasional Buffalo & Sahiwal Cow road-crossing hazards.
   * Animals walk flush on the dirt track with natural gait bob & collide cleanly with racing Mazdas.
   */
  updateCattleCrossings(dt, player, aiRacers, weapons, audio, damageVfx, onPlayerHit, onEvent) {
    if (this._cattleCrossings.length === 0) return;
    const totalL = this.track.totalLength;
    const limitLat = this.track.roadHalfWidth + 8.5;

    for (const c of this._cattleCrossings) {
      if (c.hitCooldown > 0) c.hitCooldown = Math.max(0, c.hitCooldown - dt);

      // Start crossing when player or leading Mazda approaches within 115m!
      if (!c.triggered) {
        const distPlayer = (c.u - player.u) * totalL;
        if (distPlayer > 0 && distPlayer < 115) {
          c.triggered = true;
          if (distPlayer < 95 && !c.warned) {
            c.warned = true;
            onEvent(`🐃 ${c.label} CROSSING AHEAD! Honk [H] to Clear!`, 'warn');
          }
        }
      }

      if (c.triggered && Math.abs(c.lateral) < limitLat) {
        const spd = c.scared ? c.walkSpeed * 2.75 : c.walkSpeed;
        c.lateral += c.dir * spd * dt;
        c.walkPhase += dt * (c.scared ? 12.5 : 5.4);

        const f = this.track.getFrameAt(c.u);
        const p = f.pos.clone().addScaledVector(f.right, c.lateral);
        const gy = this.track.getTerrainY(c.u, c.lateral);
        const stepBob = Math.abs(Math.sin(c.walkPhase)) * (c.scared ? 0.14 : 0.06);
        c.mesh.position.set(p.x, gy - 0.01 + stepBob, p.z);
        c.mesh.rotation.z = Math.sin(c.walkPhase) * (c.scared ? 0.065 : 0.028);
      }

      // Only check collisions while animal is on or near the road surface
      if (Math.abs(c.lateral) > this.track.roadHalfWidth + 1.4 || c.hitCooldown > 0) continue;

      // Player Mazda collision
      if (Math.abs(player.u - c.u) * totalL < 3.4 && Math.abs(player.lateral - c.lateral) < 1.95) {
        c.hitCooldown = 1.6;
        c.scared = true;
        const kickSign = player.lateral >= c.lateral ? 1 : -1;
        player.applyImpulse(kickSign * 6.5, 0.56, 3.6);
        const hitPos = player.worldPos.clone().addScaledVector(player.tangent, 2.0).add(new THREE.Vector3(0, 1.0, 0));
        damageVfx?.spawnSparks(hitPos, 16, 1.0);
        weapons?.spillFallingCans(player, 2, 1.15, false);
        audio?.playImpactCrunch(false);
        const dmg = Math.min(22, Math.round(8 + Math.abs(player.speed) * 0.42));
        onPlayerHit?.(dmg, kickSign, false, `CLIPPED ${c.label}`);
        continue;
      }

      // AI Mazda avoidance / collision
      for (const ai of aiRacers) {
        if (Math.abs(ai.u - c.u) * totalL < 3.2 && Math.abs(ai.lateral - c.lateral) < 1.85) {
          c.hitCooldown = 1.2;
          c.scared = true;
          const kickSign = ai.lateral >= c.lateral ? 1 : -1;
          ai.applyImpulse(kickSign * 5.2, 0.65, 2.4);
          weapons?.spillFallingCans(ai, 1, 0.9, false);
          break;
        }
      }
    }
  }

  async populate(sketchfab = null) {
    const isMob = Boolean(this.engine.isMobile);
    let barraGltf = null, buffGltf = null, cowGltf = null, farmerGltf = null;
    let mudHouseGltf = null, bazaar1Gltf = null, bazaar2Gltf = null, bazaar3Gltf = null;
    let oldTreeGltf = null, skylineGltf = null;

    if (isMob) {
      // Mobile Low-VRAM Sequential Load (~1.4 MB total vs 7.5+ MB desktop!) -> zero OOM crashes on budget phones!
      buffGltf = await this.engine.loadGLB('/assets/models/environment/buffalo_standing.glb').catch(() => null);
      cowGltf = await this.engine.loadGLB('/assets/models/environment/cow_standing.glb').catch(() => null);
      farmerGltf = await this.engine.loadGLB('/assets/models/environment/farmer_standing.glb').catch(() => null);
      mudHouseGltf = await this.engine.loadGLB('/assets/models/sketchfab/karachi_mud_house.glb').catch(() => null);
      bazaar1Gltf = await this.engine.loadGLB('/assets/models/sketchfab/karachi_bazaar_house_1.glb').catch(() => null);
      skylineGltf = await this.engine.loadGLB('/assets/models/environment/karachi_skyline_horizon.glb').catch(() => null);
    } else {
      [
        barraGltf,
        buffGltf,
        cowGltf,
        farmerGltf,
        mudHouseGltf,
        bazaar1Gltf,
        bazaar2Gltf,
        bazaar3Gltf,
        oldTreeGltf,
        skylineGltf,
      ] = await Promise.all([
        this.engine.loadGLB('/assets/models/props/barra_farm.glb').catch(() => null),
        this.engine.loadGLB('/assets/models/environment/buffalo_standing.glb').catch(() =>
          this.engine.loadGLB('/assets/models/props/real_buffalo.glb').catch(() => null)
        ),
        this.engine.loadGLB('/assets/models/environment/cow_standing.glb').catch(() =>
          this.engine.loadGLB('/assets/models/props/real_cow.glb').catch(() => null)
        ),
        this.engine.loadGLB('/assets/models/environment/farmer_standing.glb').catch(() => null),
        this.engine.loadGLB('/assets/models/sketchfab/karachi_mud_house.glb').catch(() => null),
        this.engine.loadGLB('/assets/models/sketchfab/karachi_bazaar_house_1.glb').catch(() => null),
        this.engine.loadGLB('/assets/models/sketchfab/karachi_bazaar_house_2.glb').catch(() => null),
        this.engine.loadGLB('/assets/models/sketchfab/karachi_bazaar_house_3.glb').catch(() => null),
        this.engine.loadGLB('/assets/models/sketchfab/karachi_old_tree.glb').catch(() => null),
        this.engine.loadGLB('/assets/models/environment/karachi_skyline_horizon.glb').catch(() => null),
      ]);
    }

    // Mount 360° Karachi Skyline Horizon Ring around the entire 2.6 km track for immersive 3D Map Explorer & driving views!
    if (skylineGltf?.scene) {
      const skyRing = skylineGltf.scene;
      skyRing.position.set(0, -1.6, -1310);
      skyRing.scale.set(8.2, 2.2, 8.2);
      skyRing.traverse((o) => {
        if (o.isMesh) {
          o.castShadow = false;
          o.receiveShadow = false;
        }
      });
      this.group.add(skyRing);
    }

    // Batched AO matrices -> ONLY 2 draw calls for ALL ground contact shadows across the entire 2.6km map!
    this._canopyAoSpots = [];
    this._rectAoSpots = [];

    // Shared weathered textures (skip extra normal/rough/ao brick JPGs on mobile to save GPU RAM!)
    this._tinTex = createCorrugatedTinTexture();
    this._awningTex = createAwningTexture();
    this._brickAlbedo = this.engine.loadTexture('/assets/textures/brick_albedo.jpg', 2, 2, true);
    this._brickNormal = isMob ? null : this.engine.loadTexture('/assets/textures/brick_normal.jpg', 2, 2, false);
    this._brickRough = isMob ? null : this.engine.loadTexture('/assets/textures/brick_roughness.jpg', 2, 2, false);
    this._brickAo = isMob ? null : this.engine.loadTexture('/assets/textures/brick_ao.jpg', 2, 2, false);

    // 1. Zone 1: Cattle Colony Dairy Farms (Hero Barra Farm + Instanced Tabela Walls, Sheds, Boris, Troughs, Herds & Farmers)
    this.buildZone1DairyFarms(barraGltf?.scene || null);
    this.buildRoadsideBuffaloHerds(buffGltf?.scene || null, cowGltf?.scene || null, farmerGltf?.scene || null);
    this.buildFarmWoodenFences();

    // 1.5. Scatter 10 individual Desert Mud/Concrete Village Houses along Zone 1 + Multi-Story Urban Bazaar Houses in Zone 3 + Hero Old Trees!
    this.buildKarachiDeployedLandmarks({
      mudPack: mudHouseGltf?.scene || null,
      bazaarBuildings: [bazaar1Gltf?.scene, bazaar2Gltf?.scene, bazaar3Gltf?.scene].filter(Boolean),
      oldTree: oldTreeGltf?.scene || null,
    });

    // 2. Zone 2: Flooded Malir Canal Crossing
    this.buildCanalBridgeWalls();
    this.buildCanalGuardBollards();

    // 3. Zone 3: Authentic Karachi Bazaar & Highway (Shopfronts + Gantries + Bunting + Lamps!)
    this.buildKarachiBazaarShopfronts();
    this.buildBazaarBunting();
    this.buildHighwayStreetlamps();
    this.buildKarachiHighwayGantries();

    // 4. Concrete Electric Poles + 3-Strand Sagging Black Catenary Overhead Wires (3 draw calls total!)
    this.buildUtilityPolesAndCatenaryWires();

    // 5. Realistic Alpha-Cutout Multi-Card Foliage (Neem/Keekar, Date Palms & Dry Scrub Grass with Wind Sway!)
    this.buildRealisticFoliage();

    // 5.5. Additional verified Sketchfab Spectators & Rally Trees
    if (sketchfab) {
      this.buildSketchfabWorldProps(sketchfab);
    }

    // 6. Flush all accumulated Ground Contact AO shadows into just 2 InstancedMeshes!
    this.flushGroundAO();
  }

  /**
   * Scatters the 10 individual desert mud/concrete village houses from `karachi_mud_house.glb`
   * along Zone 1 (Cattle Colony), lines BOTH sides of Zone 3 (Karachi Bazaar) with
   * `karachi_bazaar_house_1/2/3.glb`, and places hero `karachi_old_tree.glb` landmarks at major junctions!
   * Keeps 100% of embedded glTF textures & materials untouched.
   */
  buildKarachiDeployedLandmarks({ mudPack, bazaarBuildings, oldTree }) {
    const enableShadows = (root) => {
      root.traverse((o) => {
        if (o.isMesh) {
          o.castShadow = true;
          o.receiveShadow = true;
        }
      });
    };

    // A. Extract individual child mud/concrete village houses from karachi_mud_house.glb -> scatter along Zone 1!
    if (mudPack) {
      mudPack.updateMatrixWorld(true);
      const childHouses = [];
      mudPack.traverse((obj) => {
        if (!obj.isMesh) return;
        const box = new THREE.Box3().setFromObject(obj);
        if (box.isEmpty()) return;
        const sz = box.getSize(new THREE.Vector3());
        if (sz.y < 0.8) return;
        const ctr = box.getCenter(new THREE.Vector3());

        const wrap = new THREE.Group();
        const clone = obj.clone(false);
        obj.matrixWorld.decompose(clone.position, clone.quaternion, clone.scale);
        clone.position.x -= ctr.x;
        clone.position.y -= box.min.y;
        clone.position.z -= ctr.z;
        clone.castShadow = true;
        clone.receiveShadow = true;
        wrap.add(clone);
        childHouses.push({ scene: wrap, w: sz.x, d: sz.z });
      });

        if (mudPack) {
          const mudSpotsByIdx = childHouses.map(() => []);
          let hIdx = 0;
          for (let u = 0.045; u < 0.36; u += 0.030) {
            const side = hIdx % 2 === 0 ? -1 : 1;
            const cIdx = hIdx % childHouses.length;
            const house = childHouses[cIdx];
            hIdx++;
            if (Math.abs(u - 0.06) < 0.015 && side === 1) continue; // Keep clear of Hero Barra Farm
            const f = this.track.getFrameAt(u);
            const lat = side * (this.track.roadHalfWidth + 14.2 + (hIdx % 3) * 2.2);
            const p = f.pos.clone().addScaledVector(f.right, lat);
            const gy = this.track.getTerrainY(u, lat);
            const yaw = Math.atan2(f.tangent.x, f.tangent.z) + (side > 0 ? Math.PI / 2 : -Math.PI / 2);

            mudSpotsByIdx[cIdx].push({ x: p.x, y: gy - 0.22, z: p.z, yaw, scale: 1.0 });
            this.addRectAO(p.x, gy, p.z, yaw, Math.max(4, house.w * 1.15), Math.max(4, house.d * 1.15));
          }
          childHouses.forEach((h, i) => {
            if (mudSpotsByIdx[i].length > 0) this.addInstancedGLB(h.scene, mudSpotsByIdx[i], false, true);
          });
        }
    }

    // B. Line BOTH sides of Zone 3 (Karachi Bazaar) with INSTANCED karachi_bazaar_house_1, 2 & 3
    // (cuts ~150 draw calls down to ~6 DC while keeping embedded textures untouched + seated flush on slopes!)
    if (bazaarBuildings.length > 0) {
      const prepared = bazaarBuildings.map((tpl) => {
        tpl.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(tpl);
        const sz = box.getSize(new THREE.Vector3());
        return { scene: tpl, w: sz.x, d: sz.z, minY: box.min.y, spots: [] };
      });

      let bIdx = 0;
      for (let u = 0.625; u <= 0.968; u += 0.024) {
        for (const side of [-1, 1]) {
          const item = prepared[bIdx % prepared.length];
          bIdx++;
          const f = this.track.getFrameAt(u);
          const lat = side * (this.track.roadHalfWidth + 14.8 + (bIdx % 2) * 1.4);
          const p = f.pos.clone().addScaledVector(f.right, lat);
          const gy = this.track.getTerrainY(u, lat);
          // Front storefront faces inward toward the Karachi Bazaar road!
          const yaw = Math.atan2(f.tangent.x, f.tangent.z) + (side > 0 ? Math.PI / 2 : -Math.PI / 2);

          // Seat -0.42m deeper into sloped Karachi terrain so ZERO corners hover above the ground!
          item.spots.push({ x: p.x, y: gy - item.minY - 0.42, z: p.z, yaw, scale: 1.0 });
          this.addRectAO(p.x, gy, p.z, yaw, Math.max(5, item.w * 1.15), Math.max(6, item.d * 1.15));
        }
      }
      for (const item of prepared) {
        this.addInstancedGLB(item.scene, item.spots, false, true);
      }
    }

    // C. Instanced Hero Landmark Old Trees at major Karachi junctions (1 DC total!)
    if (oldTree) {
      const junctions = [
        { u: 0.028, side: -1, extraLat: 13.5, scale: 1.0 },
        { u: 0.365, side: 1, extraLat: 14.0, scale: 1.05 },
        { u: 0.612, side: -1, extraLat: 14.5, scale: 0.95 },
      ];
      const spots = [];
      for (const j of junctions) {
        const f = this.track.getFrameAt(j.u);
        const lat = j.side * (this.track.roadHalfWidth + j.extraLat);
        const p = f.pos.clone().addScaledVector(f.right, lat);
        const gy = this.track.getTerrainY(j.u, lat);
        spots.push({ x: p.x, y: gy - 0.42, z: p.z, yaw: j.u * 40, scale: j.scale });
        this.addCanopyAO(p.x, gy, p.z, j.scale * 1.35);
      }
      this.addInstancedGLB(oldTree, spots, true, true);
    }
  }

  /**
   * Distributes verified Sketchfab lush nature trees & Pakistani spectators via InstancedMesh
   * cleanly across Zones 1, 2 & 3 — grounded to exact track.getTerrainY(u, lat) with minimal draw calls!
   */
  buildSketchfabWorldProps(sketchfab) {
    // A. PROP_NATURE (Instanced full-canopy Big Old Tree & Rally Hero Tree) grounded cleanly on Zone 1 & Zone 2 hills!
    const natureItems = (sketchfab.byCategory.PROP_NATURE || []).filter((it) => !it.file.includes('boulder') && !it.file.includes('olive'));
    natureItems.forEach((item, idx) => {
      const spots = [
        { u: 0.042 + idx * 0.032, side: idx % 2 === 0 ? -1 : 1, lat: 11.5 },
        { u: 0.135 + idx * 0.034, side: idx % 2 === 0 ? 1 : -1, lat: 12.8 },
        { u: 0.255 + idx * 0.030, side: idx % 2 === 0 ? -1 : 1, lat: 13.0 },
        { u: 0.365 + idx * 0.020, side: idx % 2 === 0 ? 1 : -1, lat: 14.2 },
        { u: 0.605 + idx * 0.020, side: idx % 2 === 0 ? -1 : 1, lat: 15.0 },
      ];
      const placements = [];
      for (const s of spots) {
        const f = this.track.getFrameAt(s.u);
        const lat = s.side * (this.track.roadHalfWidth + s.lat);
        const p = f.pos.clone().addScaledVector(f.right, lat);
        const groundY = this.track.getTerrainY(s.u, lat);
        const yaw = Math.atan2(f.tangent.x, f.tangent.z) + s.u * 40 + idx;
        placements.push({ x: p.x, y: groundY - 0.12, z: p.z, yaw, scale: 0.92 });
        this.addCanopyAO(p.x, groundY, p.z, 0.92 * 1.15);
      }
      this.addInstancedGLB(item.scene, placements, false, true);
    });

    // C. PROP_ROAD_DETAIL (Instanced Pakistani Spectators cheering safely behind the road shoulder!)
    const detailItems = sketchfab.byCategory.PROP_ROAD_DETAIL || [];
    detailItems.forEach((item) => {
      if (item.file.includes('spectator')) {
        const placements = [];
        for (const [u, side] of [
          [0.032, -1], [0.052, 1], [0.088, -1], [0.145, 1],
          [0.375, -1], [0.625, 1], [0.685, -1], [0.785, 1], [0.905, -1],
        ]) {
          const f = this.track.getFrameAt(u);
          const lat = side * (this.track.roadHalfWidth + 3.8);
          const p = f.pos.clone().addScaledVector(f.right, lat);
          const groundY = this.track.getTerrainY(u, lat);
          const yaw = Math.atan2(f.tangent.x, f.tangent.z) + (side > 0 ? Math.PI / 2 : -Math.PI / 2);
          placements.push({ x: p.x, y: groundY - 0.02, z: p.z, yaw, scale: 1.0 });
          this.addRectAO(p.x, groundY, p.z, yaw, 1.0, 1.0);
        }
        this.addInstancedGLB(item.scene, placements, false, true);
      }
    });
  }

  addCanopyAO(x, y, z, scale = 1.0) {
    this._canopyAoSpots.push({ x, y, z, s: scale });
  }

  addRectAO(x, y, z, yaw, w, d) {
    this._rectAoSpots.push({ x, y, z, yaw, w, d });
  }

  flushGroundAO() {
    const dummy = new THREE.Object3D();

    if (this._canopyAoSpots.length > 0) {
      const geo = new THREE.PlaneGeometry(9.2, 9.2);
      geo.rotateX(-Math.PI / 2);
      const mat = new THREE.MeshBasicMaterial({
        map: getCanopyShadeTexture(),
        transparent: true,
        opacity: 0.76,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      });
      const inst = new THREE.InstancedMesh(geo, mat, this._canopyAoSpots.length);
      this._canopyAoSpots.forEach((s, i) => {
        dummy.position.set(s.x, s.y + 0.055, s.z);
        dummy.rotation.set(0, i * 0.7, 0);
        dummy.scale.set(s.s, 1, s.s);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
      });
      this.group.add(inst);
    }

    if (this._rectAoSpots.length > 0) {
      const geo = new THREE.PlaneGeometry(1, 1);
      geo.rotateX(-Math.PI / 2);
      const mat = new THREE.MeshBasicMaterial({
        map: getRectBaseAOTexture(),
        transparent: true,
        opacity: 0.74,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      });
      const inst = new THREE.InstancedMesh(geo, mat, this._rectAoSpots.length);
      this._rectAoSpots.forEach((s, i) => {
        dummy.position.set(s.x, s.y + 0.055, s.z);
        dummy.rotation.set(0, s.yaw, 0);
        dummy.scale.set(s.w, 1, s.d);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
      });
      this.group.add(inst);
    }
  }

  // ──────────────────────────────────────────────────────────────────────────
  // 1. ZONE 1: KARACHI CATTLE COLONY DAIRY FARMS (INSTANCED + HERO BARRA FARM)
  // ──────────────────────────────────────────────────────────────────────────
  buildZone1DairyFarms(barraTemplate) {
    const dummy = new THREE.Object3D();

    // Place 1 Hero real F:\Blender Barra Farm compound near Cattle Colony start (grounded cleanly on terrain!)
    if (barraTemplate) {
      const heroSpots = [{ u: 0.06, side: 1 }];
      for (const hs of heroSpots) {
        const f = this.track.getFrameAt(hs.u);
        const obj = barraTemplate.clone(true);
        const lat = hs.side * (this.track.roadHalfWidth + 15.5);
        const p = f.pos.clone().addScaledVector(f.right, lat);
        const gy = this.track.getTerrainY(hs.u, lat);
        const yaw = Math.atan2(f.tangent.x, f.tangent.z) + (hs.side > 0 ? -Math.PI / 2 : Math.PI / 2);
        obj.position.set(p.x, gy - 0.08, p.z);
        obj.rotation.y = yaw;
        obj.traverse((c) => {
          if (c.isMesh) {
            c.castShadow = true;
            c.receiveShadow = true;
          }
        });
        this.group.add(obj);
        this.addRectAO(p.x, gy, p.z, yaw, 16.0, 14.0);
      }
    }

    // Collect Zone 1 Dairy Tabela compounds (Brick-and-mud walls, bamboo fodder sheds, silage boris, water troughs)
    const wallSpots = [];
    const shedSpots = [];
    const boriSpots = [];
    const troughSpots = [];

    for (let u = 0.035; u < ZONES.FARMS_DIRT.uEnd - 0.01; u += 0.048) {
      const side = Math.round(u * 100) % 2 === 0 ? 1 : -1;
      const f = this.track.getFrameAt(u);
      const yaw = Math.atan2(f.tangent.x, f.tangent.z);
      const baseLat = side * (this.track.roadHalfWidth + 11.8);
      const baseP = f.pos.clone().addScaledVector(f.right, baseLat);
      const baseGy = this.track.getTerrainY(u, baseLat);
      baseP.y = baseGy;

      // Skip overlap right on top of Hero Barra farm or Mud Houses
      if (barraTemplate && Math.abs(u - 0.06) < 0.025) continue;

      wallSpots.push({ pos: baseP, yaw, side });
      const shedLat = baseLat + side * 2.2;
      const shedP = f.pos.clone().addScaledVector(f.right, shedLat);
      shedP.y = this.track.getTerrainY(u, shedLat);
      shedSpots.push({ pos: shedP, yaw });
      this.addRectAO(baseP.x, baseGy, baseP.z, yaw, 13.0, 14.5);

      // Concrete water trough (khurli) inside yard near fence
      const troughLat = side * (this.track.roadHalfWidth + 7.2);
      const troughP = f.pos.clone().addScaledVector(f.right, troughLat);
      troughP.y = this.track.getTerrainY(u, troughLat);
      troughSpots.push({ pos: troughP, yaw });

      // Pyramid stack of 6 plump golden silage/fodder boris beside the shed
      const boriLat = side * (this.track.roadHalfWidth + 8.0);
      const stackAnchor = f.pos.clone().addScaledVector(f.right, boriLat)
        .addScaledVector(f.tangent, 4.6);
      const boriGy = this.track.getTerrainY(u, boriLat);
      for (let row = 0; row < 2; row++) {
        const count = row === 0 ? 4 : 2;
        for (let k = 0; k < count; k++) {
          const bx = stackAnchor.x + f.tangent.x * ((k - (count - 1) * 0.5) * 0.92);
          const bz = stackAnchor.z + f.tangent.z * ((k - (count - 1) * 0.5) * 0.92);
          boriSpots.push({ x: bx, y: boriGy + 0.34 + row * 0.62, z: bz, yaw: yaw + (k % 2) * 0.12 });
        }
      }
    }

    // Instanced Brick-and-Mud Tabela Walls (3-sided compound wall merged into 1 geometry)
    if (wallSpots.length > 0) {
      const wBack = new THREE.BoxGeometry(0.45, 2.15, 13.0);
      wBack.translate(4.2, 1.07, 0);
      const wL = new THREE.BoxGeometry(8.5, 2.0, 0.42);
      wL.translate(0, 1.0, -6.3);
      const wR = new THREE.BoxGeometry(8.5, 2.0, 0.42);
      wR.translate(0, 1.0, 6.3);
      const wallGeo = mergeSimpleGeometries([wBack, wL, wR]);
      const wallMat = new THREE.MeshStandardMaterial({
        color: 0xc29e76,
        map: this._brickAlbedo,
        normalMap: this._brickNormal,
        roughness: 0.96,
        metalness: 0.0,
      });
      const wallInst = new THREE.InstancedMesh(wallGeo, wallMat, wallSpots.length);
      wallInst.castShadow = true;
      wallInst.receiveShadow = true;
      wallSpots.forEach((s, i) => {
        dummy.position.set(s.pos.x, s.pos.y - 0.05, s.pos.z);
        dummy.rotation.set(0, s.yaw + (s.side < 0 ? Math.PI : 0), 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        wallInst.setMatrixAt(i, dummy.matrix);
      });
      this.group.add(wallInst);
    }

    // Instanced Bamboo Fodder Sheds (6 bamboo poles + sloped rusted corrugated tin roof = 2 draw calls)
    if (shedSpots.length > 0) {
      const poleParts = [];
      for (const px of [-2.4, 2.4]) {
        for (const pz of [-4.2, 0, 4.2]) {
          const p = new THREE.CylinderGeometry(0.08, 0.09, 3.3, 6);
          p.translate(px, 1.65, pz);
          poleParts.push(p);
        }
      }
      const bambooGeo = mergeSimpleGeometries(poleParts);
      const bambooMat = new THREE.MeshStandardMaterial({ color: 0x7c5c39, roughness: 0.94, metalness: 0.0 });
      const bambooInst = new THREE.InstancedMesh(bambooGeo, bambooMat, shedSpots.length);
      bambooInst.castShadow = true;

      const roofGeo = new THREE.BoxGeometry(6.2, 0.12, 10.2);
      roofGeo.rotateZ(0.11);
      roofGeo.translate(0, 3.35, 0);
      const roofMat = new THREE.MeshStandardMaterial({
        map: this._tinTex,
        roughness: 0.68,
        metalness: 0.45,
      });
      const roofInst = new THREE.InstancedMesh(roofGeo, roofMat, shedSpots.length);
      roofInst.castShadow = true;
      roofInst.receiveShadow = true;

      shedSpots.forEach((s, i) => {
        dummy.position.set(s.pos.x, s.pos.y - 0.05, s.pos.z);
        dummy.rotation.set(0, s.yaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        bambooInst.setMatrixAt(i, dummy.matrix);
        roofInst.setMatrixAt(i, dummy.matrix);
      });
      this.group.add(bambooInst, roofInst);
    }

    // Instanced Stacked Golden Silage Boris (1 draw call)
    if (boriSpots.length > 0) {
      const boriGeo = new THREE.BoxGeometry(1.18, 0.66, 0.78);
      const boriMat = new THREE.MeshStandardMaterial({
        color: 0xd4a554,
        roughness: 0.95,
        metalness: 0.0,
      });
      const boriInst = new THREE.InstancedMesh(boriGeo, boriMat, boriSpots.length);
      boriInst.castShadow = true;
      boriInst.receiveShadow = true;
      const col = new THREE.Color();
      boriSpots.forEach((b, i) => {
        dummy.position.set(b.x, b.y, b.z);
        dummy.rotation.set(0, b.yaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        boriInst.setMatrixAt(i, dummy.matrix);
        col.setHex(i % 3 === 0 ? 0xd8ac5c : i % 3 === 1 ? 0xc49547 : 0xe0b96e);
        boriInst.setColorAt(i, col);
      });
      boriInst.instanceColor.needsUpdate = true;
      this.group.add(boriInst);
    }

    // Instanced Concrete Buffalo Water Troughs (Khurlis) with shimmering water surface (2 draw calls)
    if (troughSpots.length > 0) {
      const tWallL = new THREE.BoxGeometry(0.18, 0.72, 3.6);
      tWallL.translate(-0.52, 0.36, 0);
      const tWallR = new THREE.BoxGeometry(0.18, 0.72, 3.6);
      tWallR.translate(0.52, 0.36, 0);
      const tEndF = new THREE.BoxGeometry(1.22, 0.72, 0.18);
      tEndF.translate(0, 0.36, -1.72);
      const tEndB = new THREE.BoxGeometry(1.22, 0.72, 0.18);
      tEndB.translate(0, 0.36, 1.72);
      const troughGeo = mergeSimpleGeometries([tWallL, tWallR, tEndF, tEndB]);
      const troughMat = new THREE.MeshStandardMaterial({ color: 0x9b9487, roughness: 0.95, metalness: 0.0 });
      const waterGeo = new THREE.PlaneGeometry(0.92, 3.3);
      waterGeo.rotateX(-Math.PI / 2);
      waterGeo.translate(0, 0.58, 0);
      const waterMat = new THREE.MeshStandardMaterial({ color: 0x3f5e5a, roughness: 0.12, metalness: 0.35 });

      const tInst = new THREE.InstancedMesh(troughGeo, troughMat, troughSpots.length);
      const wInst = new THREE.InstancedMesh(waterGeo, waterMat, troughSpots.length);
      tInst.castShadow = true;
      troughSpots.forEach((s, i) => {
        dummy.position.set(s.pos.x, s.pos.y, s.pos.z);
        dummy.rotation.set(0, s.yaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        tInst.setMatrixAt(i, dummy.matrix);
        wInst.setMatrixAt(i, dummy.matrix);
      });
      this.group.add(tInst, wInst);
    }
  }

  buildRoadsideBuffaloHerds(realBuffalo = null, realCow = null, realFarmer = null) {
    const enableShadowsOnly = (root) => {
      // Strictly preserve embedded glTF materials & textures — NEVER override mesh.material!
      root.traverse((c) => {
        if (c.isMesh) {
          c.castShadow = true;
          c.receiveShadow = true;
        }
      });
    };

    // 1. Rich Zone 1 (Cattle Colony) INSTANCED Grazing Herds of Real Water Buffaloes & Sahiwal Cows + Tending Farmers
    // (cuts ~60 cloned mesh draw calls down to 5 InstancedMesh draw calls!)
    if (realBuffalo || realCow) {
      const buffSpots = [];
      const cowSpots = [];
      const tendFarmerSpots = [];

      let herdIdx = 0;
      for (let u = 0.028; u < 0.362; u += 0.038) {
        const side = herdIdx % 2 === 0 ? -1 : 1;
        herdIdx++;
        const count = 3;
        for (let k = 0; k < count; k++) {
          const isCow = (k + herdIdx) % 2 === 1 && realCow;
          const uSpot = u + (k - 1) * 0.0042;
          const f = this.track.getFrameAt(uSpot);
          const lat = side * (this.track.roadHalfWidth + 6.0 + k * 2.15 + ((herdIdx + k) % 2) * 1.1);
          const pos = f.pos.clone().addScaledVector(f.right, lat);
          const gy = this.track.getTerrainY(uSpot, lat);
          const yaw =
            Math.atan2(f.tangent.x, f.tangent.z) +
            (side > 0 ? Math.PI * 0.5 : -Math.PI * 0.5) +
            ((k - 1) * 0.65);
          const sc = 0.94 + ((herdIdx * 7 + k * 3) % 5) * 0.04;
          const pl = { x: pos.x, y: gy - 0.015, z: pos.z, yaw, scale: sc };
          if (isCow) cowSpots.push(pl);
          else buffSpots.push(pl);
          this.addRectAO(pos.x, gy, pos.z, yaw, 2.2 * sc, 2.9 * sc);
        }

        // Standing Pakistani dairy farmer tending each cattle cluster along Zone 1!
        if (realFarmer) {
          const uFarmer = u + 0.008;
          const f = this.track.getFrameAt(uFarmer);
          const lat = side * (this.track.roadHalfWidth + 5.1);
          const pos = f.pos.clone().addScaledVector(f.right, lat);
          const gy = this.track.getTerrainY(uFarmer, lat);
          const yaw = Math.atan2(f.tangent.x, f.tangent.z) + (side > 0 ? Math.PI * 0.5 : -Math.PI * 0.5);
          tendFarmerSpots.push({ x: pos.x, y: gy - 0.01, z: pos.z, yaw, scale: 1.0 });
          this.addRectAO(pos.x, gy, pos.z, yaw, 0.95, 0.95);
        }
      }

      if (realBuffalo && buffSpots.length > 0) this.addInstancedGLB(realBuffalo, buffSpots, false, true);
      if (realCow && cowSpots.length > 0) this.addInstancedGLB(realCow, cowSpots, false, true);
      if (realFarmer && tendFarmerSpots.length > 0) this.addInstancedGLB(realFarmer, tendFarmerSpots, false, true);

      // 2. Occasional Real Water Buffalo & Sahiwal Cow Crossing Hazards strictly on Zone 1 Dirt Road!
      const crossingDefs = [
        { u: 0.088, dir: 1, useCow: false, walkSpeed: 2.15, label: 'WATER BUFFALO' },
        { u: 0.158, dir: -1, useCow: true, walkSpeed: 2.35, label: 'SAHIWAL COW' },
        { u: 0.228, dir: 1, useCow: false, walkSpeed: 2.05, label: 'WATER BUFFALO' },
        { u: 0.295, dir: -1, useCow: true, walkSpeed: 2.25, label: 'SAHIWAL COW' },
      ];
      for (const cd of crossingDefs) {
        const tpl = cd.useCow ? (realCow || realBuffalo) : (realBuffalo || realCow);
        if (!tpl) continue;
        const f = this.track.getFrameAt(cd.u);
        const startLat = -cd.dir * (this.track.roadHalfWidth + 4.8);
        const p = f.pos.clone().addScaledVector(f.right, startLat);
        const gy = this.track.getTerrainY(cd.u, startLat);
        // Blender -Y animals export to +Z forward in glTF -> atan2(dirX, dirZ) points nose directly along walk direction!
        const walkDirX = f.right.x * cd.dir;
        const walkDirZ = f.right.z * cd.dir;
        const yaw = Math.atan2(walkDirX, walkDirZ);

        const animal = tpl.clone(true);
        animal.position.set(p.x, gy - 0.01, p.z);
        animal.rotation.y = yaw;
        enableShadowsOnly(animal);
        this.group.add(animal);

        this._cattleCrossings.push({
          mesh: animal,
          u: cd.u,
          startLat,
          lateral: startLat,
          dir: cd.dir,
          walkSpeed: cd.walkSpeed,
          walkPhase: cd.u * 40,
          triggered: false,
          warned: false,
          scared: false,
          hitCooldown: 0,
          label: cd.label,
        });
      }
    }

    // 3. Instanced Cheering Pakistani Dairy Farmers at Bhains Colony Start & Doodh Mandi Finish (1 DC!)
    if (realFarmer) {
      const cheerSpots = [
        { u: 0.008, side: -1, extraLat: 3.4 },
        { u: 0.013, side: 1, extraLat: 3.5 },
        { u: 0.018, side: -1, extraLat: 3.6 },
        { u: 0.022, side: 1, extraLat: 3.4 },
        { u: 0.028, side: -1, extraLat: 3.8 },
        { u: 0.032, side: 1, extraLat: 3.7 },
        { u: 0.962, side: -1, extraLat: 3.6 },
        { u: 0.968, side: 1, extraLat: 3.6 },
        { u: 0.974, side: -1, extraLat: 3.4 },
        { u: 0.979, side: 1, extraLat: 3.4 },
        { u: 0.985, side: -1, extraLat: 3.5 },
        { u: 0.990, side: 1, extraLat: 3.5 },
      ];

      const cheerPlacements = [];
      cheerSpots.forEach((cs, idx) => {
        const f = this.track.getFrameAt(cs.u);
        const lat = cs.side * (this.track.roadHalfWidth + cs.extraLat);
        const pos = f.pos.clone().addScaledVector(f.right, lat);
        const gy = this.track.getTerrainY(cs.u, lat);
        const yaw = Math.atan2(f.tangent.x, f.tangent.z) + (cs.side > 0 ? Math.PI * 0.5 : -Math.PI * 0.5);
        cheerPlacements.push({ x: pos.x, y: gy - 0.01, z: pos.z, yaw, scale: 1.0 });
        this.addRectAO(pos.x, gy, pos.z, yaw, 0.95, 0.95);
        this._cheeringFarmers.push({
          x: pos.x,
          z: pos.z,
          yaw,
          baseY: gy - 0.01,
          freq: 5.2 + (idx % 4) * 0.85,
          phase: idx * 1.37,
          amp: 0.14 + (idx % 3) * 0.04,
        });
      });
      this._cheeringFarmerInst = this.addInstancedGLB(realFarmer, cheerPlacements, false, true);
    }

    if (realBuffalo || realCow) return;

    // Fallback instanced buffalo herd
    const bodyGeo = new THREE.BoxGeometry(0.92, 0.95, 2.05);
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0x1c1b1d, roughness: 0.92 });
    const spots = [];
    for (let u = 0.05; u < 0.36; u += 0.052) {
      const side = Math.round(u * 100) % 2 === 0 ? -1 : 1;
      const f = this.track.getFrameAt(u);
      spots.push({
        pos: f.pos.clone().addScaledVector(f.right, side * (this.track.roadHalfWidth + 6.8)),
        yaw: Math.atan2(f.tangent.x, f.tangent.z),
      });
    }
    const inst = new THREE.InstancedMesh(bodyGeo, bodyMat, spots.length);
    const dummy = new THREE.Object3D();
    spots.forEach((s, i) => {
      dummy.position.set(s.pos.x, s.pos.y + 0.85, s.pos.z);
      dummy.rotation.set(0, s.yaw, 0);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    });
    this.group.add(inst);
  }

  buildFarmWoodenFences() {
    const postGeo = new THREE.CylinderGeometry(0.08, 0.10, 1.35, 6);
    postGeo.translate(0, 0.65, 0);
    const railTop = new THREE.BoxGeometry(0.08, 0.11, 4.6);
    railTop.translate(0, 1.05, 0);
    const railMid = new THREE.BoxGeometry(0.08, 0.10, 4.6);
    railMid.translate(0, 0.58, 0);
    const fenceGeo = mergeSimpleGeometries([postGeo, railTop, railMid]);
    const fenceMat = new THREE.MeshStandardMaterial({ color: 0x6b4f35, roughness: 0.94, metalness: 0.0 });

    const spots = [];
    for (let u = 0.025; u < 0.37; u += 0.006) {
      for (const side of [-1, 1]) {
        const f = this.track.getFrameAt(u);
        const lat = side * (this.track.roadHalfWidth + 4.4);
        const p = f.pos.clone().addScaledVector(f.right, lat);
        p.y = this.track.getTerrainY(u, lat) - 0.04;
        spots.push({
          pos: p,
          yaw: Math.atan2(f.tangent.x, f.tangent.z),
        });
      }
    }
    const inst = new THREE.InstancedMesh(fenceGeo, fenceMat, spots.length);
    const dummy = new THREE.Object3D();
    spots.forEach((p, i) => {
      dummy.position.copy(p.pos);
      dummy.rotation.set(0, p.yaw, 0);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    });
    this.group.add(inst);
  }

  // ──────────────────────────────────────────────────────────────────────────
  // 2. ZONE 2: FLOODED MALIR CANAL BRIDGE PARAPETS & BOLLARDS
  // ──────────────────────────────────────────────────────────────────────────
  buildCanalBridgeWalls() {
    const wallGeo = new THREE.BoxGeometry(0.55, 1.1, 14);
    const wallMat = new THREE.MeshStandardMaterial({ color: 0x94938b, roughness: 0.95, metalness: 0.0 });
    const inst = new THREE.InstancedMesh(wallGeo, wallMat, 4);
    inst.castShadow = true;
    inst.receiveShadow = true;
    const dummy = new THREE.Object3D();
    let idx = 0;
    for (const u of [0.405, 0.595]) {
      const f = this.track.getFrameAt(u);
      const yaw = Math.atan2(f.tangent.x, f.tangent.z);
      for (const side of [-1, 1]) {
        const p = f.pos.clone().addScaledVector(f.right, side * (this.track.roadHalfWidth + 1.55));
        dummy.position.set(p.x, p.y + 0.52, p.z);
        dummy.rotation.set(0, yaw, 0);
        dummy.updateMatrix();
        inst.setMatrixAt(idx++, dummy.matrix);
        this.addRectAO(p.x, p.y, p.z, yaw, 2.2, 15.2);
      }
    }
    this.group.add(inst);
  }

  buildCanalGuardBollards() {
    const geo = new THREE.CylinderGeometry(0.16, 0.20, 1.15, 8);
    const mat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.72 });
    const spots = [];
    for (let u = 0.415; u <= 0.585; u += 0.011) {
      for (const side of [-1, 1]) {
        const f = this.track.getFrameAt(u);
        spots.push(f.pos.clone().addScaledVector(f.right, side * (this.track.roadHalfWidth + 1.1)));
      }
    }
    const inst = new THREE.InstancedMesh(geo, mat, spots.length);
    inst.castShadow = true;
    const dummy = new THREE.Object3D();
    spots.forEach((p, i) => {
      dummy.position.set(p.x, p.y + 0.52, p.z);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    });
    this.group.add(inst);
  }

  // ──────────────────────────────────────────────────────────────────────────
  // 3. ZONE 3: AUTHENTIC KARACHI BAZAAR SHOPFRONTS, TIN ROOFS, AWNINGS,
  //    URDU/ENGLISH DOODH & CHAI DHABA SIGNBOARDS & WOODEN CHARPAIS (INSTANCED!)
  // ──────────────────────────────────────────────────────────────────────────
  buildKarachiBazaarShopfronts() {
    const shops = [];
    const charpais = [];

    for (let u = 0.628; u <= 0.968; u += 0.028) {
      for (const side of [-1, 1]) {
        const f = this.track.getFrameAt(u);
        const yaw = Math.atan2(f.tangent.x, f.tangent.z) + (side > 0 ? -Math.PI / 2 : Math.PI / 2);
        const pos = f.pos.clone().addScaledVector(f.right, side * (this.track.roadHalfWidth + 6.4));
        const signIdx = Math.abs(Math.round(u * 100) + (side > 0 ? 1 : 0)) % 4;
        shops.push({ pos, yaw, side, signIdx });
        this.addRectAO(pos.x, f.pos.y, pos.z, yaw, 7.2, 6.2);

        // Place authentic wooden woven charpais outside Chai Dhaba & Doodh tea stalls!
        if (signIdx === 1 || signIdx === 0) {
          const cp = f.pos.clone().addScaledVector(f.right, side * (this.track.roadHalfWidth + 2.85));
          charpais.push({ pos: cp, yaw: yaw + Math.PI / 2 });
        }
      }
    }

    const dummy = new THREE.Object3D();
    const col = new THREE.Color();

    // 3A. Weathered Concrete Shopfront Bodies + Rolling Shutter Recess (1 draw call)
    const bodyGeo = new THREE.BoxGeometry(5.6, 3.6, 4.4);
    bodyGeo.translate(0, 1.8, 0);
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0xd9cbb8,
      map: this._brickAlbedo,
      normalMap: this._brickNormal,
      roughness: 0.95,
      metalness: 0.0,
    });
    const bodyInst = new THREE.InstancedMesh(bodyGeo, bodyMat, shops.length);
    bodyInst.castShadow = true;
    bodyInst.receiveShadow = true;

    // 3B. Rusted Corrugated Tin Overhang Roofs (1 draw call)
    const tinGeo = new THREE.BoxGeometry(6.1, 0.14, 5.4);
    tinGeo.rotateX(0.14);
    tinGeo.translate(0, 3.72, 0.35);
    const tinMat = new THREE.MeshStandardMaterial({
      map: this._tinTex,
      roughness: 0.66,
      metalness: 0.48,
    });
    const tinInst = new THREE.InstancedMesh(tinGeo, tinMat, shops.length);
    tinInst.castShadow = true;

    // 3C. Colorful Striped Pakistani Cloth Awnings (1 draw call, per-instance bazaar colors!)
    const awningGeo = new THREE.BoxGeometry(5.4, 0.09, 2.2);
    awningGeo.rotateX(0.32);
    awningGeo.translate(0, 2.75, 2.95);
    const awningMat = new THREE.MeshStandardMaterial({
      map: this._awningTex,
      roughness: 0.88,
      metalness: 0.0,
    });
    const awningInst = new THREE.InstancedMesh(awningGeo, awningMat, shops.length);
    awningInst.castShadow = true;
    const awningColors = [0xdc2626, 0x16a34a, 0x2563eb, 0xd97706, 0x0d9488];

    // 3D. Steel Counter / Shutter Facade (1 draw call)
    const counterGeo = new THREE.BoxGeometry(4.4, 1.15, 0.85);
    counterGeo.translate(0, 0.58, 2.35);
    const counterMat = new THREE.MeshStandardMaterial({ color: 0xb8c4cc, roughness: 0.32, metalness: 0.72 });
    const counterInst = new THREE.InstancedMesh(counterGeo, counterMat, shops.length);

    shops.forEach((s, i) => {
      dummy.position.set(s.pos.x, s.pos.y - 0.04, s.pos.z);
      dummy.rotation.set(0, s.yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      bodyInst.setMatrixAt(i, dummy.matrix);
      tinInst.setMatrixAt(i, dummy.matrix);
      awningInst.setMatrixAt(i, dummy.matrix);
      counterInst.setMatrixAt(i, dummy.matrix);

      col.setHex(i % 3 === 0 ? 0xe0d2be : i % 3 === 1 ? 0xcabaa4 : 0xd6c4ac);
      bodyInst.setColorAt(i, col);
      col.setHex(awningColors[i % awningColors.length]);
      awningInst.setColorAt(i, col);
    });
    bodyInst.instanceColor.needsUpdate = true;
    awningInst.instanceColor.needsUpdate = true;
    this.group.add(bodyInst, tinInst, awningInst, counterInst);

    // 3E. Painted Urdu/English Doodh & Chai Dhaba Signboards (4 instanced batches = 4 draw calls!)
    const signTextures = createBazaarSignTextures();
    const signGeo = new THREE.PlaneGeometry(5.1, 1.45);
    signGeo.translate(0, 3.65, 2.28);

    for (let st = 0; st < 4; st++) {
      const subset = shops.filter((s) => s.signIdx === st);
      if (subset.length === 0) continue;
      const sMat = new THREE.MeshStandardMaterial({
        map: signTextures[st],
        roughness: 0.55,
        metalness: 0.05,
        emissive: 0x241d12,
        emissiveIntensity: 0.35,
      });
      const sInst = new THREE.InstancedMesh(signGeo, sMat, subset.length);
      subset.forEach((s, idx) => {
        dummy.position.set(s.pos.x, s.pos.y - 0.04, s.pos.z);
        dummy.rotation.set(0, s.yaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        sInst.setMatrixAt(idx, dummy.matrix);
      });
      this.group.add(sInst);
    }

    // 3F. Wooden Charpais (Traditional Woven Cots) outside Chai Dhabas (2 draw calls total!)
    if (charpais.length > 0) {
      const frameParts = [];
      const railL = new THREE.BoxGeometry(0.08, 0.08, 1.95);
      railL.translate(-0.48, 0.45, 0);
      const railR = new THREE.BoxGeometry(0.08, 0.08, 1.95);
      railR.translate(0.48, 0.45, 0);
      const endF = new THREE.BoxGeometry(1.04, 0.08, 0.08);
      endF.translate(0, 0.45, -0.94);
      const endB = new THREE.BoxGeometry(1.04, 0.08, 0.08);
      endB.translate(0, 0.45, 0.94);
      frameParts.push(railL, railR, endF, endB);
      for (const lx of [-0.46, 0.46]) {
        for (const lz of [-0.90, 0.90]) {
          const leg = new THREE.CylinderGeometry(0.045, 0.04, 0.48, 6);
          leg.translate(lx, 0.24, lz);
          frameParts.push(leg);
        }
      }
      const woodGeo = mergeSimpleGeometries(frameParts);
      const woodMat = new THREE.MeshStandardMaterial({ color: 0x6f4b2a, roughness: 0.92, metalness: 0.0 });
      const weaveGeo = new THREE.BoxGeometry(0.90, 0.04, 1.82);
      weaveGeo.translate(0, 0.46, 0);
      const weaveMat = new THREE.MeshStandardMaterial({ color: 0xd9c293, roughness: 0.95, metalness: 0.0 });

      const cWoodInst = new THREE.InstancedMesh(woodGeo, woodMat, charpais.length);
      const cWeaveInst = new THREE.InstancedMesh(weaveGeo, weaveMat, charpais.length);
      cWoodInst.castShadow = true;
      charpais.forEach((c, i) => {
        dummy.position.set(c.pos.x, c.pos.y, c.pos.z);
        dummy.rotation.set(0, c.yaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        cWoodInst.setMatrixAt(i, dummy.matrix);
        cWeaveInst.setMatrixAt(i, dummy.matrix);
      });
      this.group.add(cWoodInst, cWeaveInst);
    }
  }

  buildBazaarBuildings() {
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshStandardMaterial({
      color: 0xd9c7b2,
      map: this._brickAlbedo,
      normalMap: this._brickNormal,
      roughnessMap: this._brickRough,
      aoMap: this._brickAo,
      aoMapIntensity: 1.2,
      roughness: 0.94,
      metalness: 0.0,
    });

    const placements = [];
    for (let u = 0.625; u <= 0.975; u += 0.022) {
      for (const side of [-1, 1]) {
        const f = this.track.getFrameAt(u);
        const w = 9 + ((Math.round(u * 500) + (side > 0 ? 3 : 0)) % 5);
        const h = 9.0 + ((Math.round(u * 700) + (side > 0 ? 1 : 4)) % 11);
        const d = 10 + (Math.round(u * 300) % 4);
        const pos = f.pos.clone().addScaledVector(f.right, side * (this.track.roadHalfWidth + 15.8));
        const yaw = Math.atan2(f.tangent.x, f.tangent.z);
        placements.push({
          pos,
          yaw,
          scale: new THREE.Vector3(w, h, d),
          tint: (Math.round(u * 100) + side) % 3 === 0 ? 0xe5d3bd : (Math.round(u * 100) % 2 === 0 ? 0xc7bba8 : 0xd6b89e),
        });
        this.addRectAO(pos.x, pos.y, pos.z, yaw, w + 2.5, d + 2.5);
      }
    }

    const inst = new THREE.InstancedMesh(geo, mat, placements.length);
    inst.castShadow = true;
    inst.receiveShadow = true;
    const dummy = new THREE.Object3D();
    const col = new THREE.Color();

    placements.forEach((p, idx) => {
      dummy.position.set(p.pos.x, p.pos.y + p.scale.y * 0.5 - 0.1, p.pos.z);
      dummy.rotation.set(0, p.yaw, 0);
      dummy.scale.copy(p.scale);
      dummy.updateMatrix();
      inst.setMatrixAt(idx, dummy.matrix);
      col.setHex(p.tint);
      inst.setColorAt(idx, col);
    });
    inst.instanceColor.needsUpdate = true;
    this.group.add(inst);
  }

  buildBazaarBunting() {
    const flagGeo = new THREE.BoxGeometry(0.45, 0.36, 0.04);
    const flagMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.72 });
    const palette = [0x16a34a, 0xfacc15, 0xef4444, 0x38bdf8, 0xf97316, 0xec4899];

    const flags = [];
    for (let u = 0.65; u <= 0.95; u += 0.05) {
      const f = this.track.getFrameAt(u);
      const yaw = Math.atan2(f.tangent.x, f.tangent.z);
      for (let s = -7; s <= 7; s++) {
        const lat = s * 1.15;
        const sag = (1 - Math.abs(s) / 7) * 0.75;
        const p = f.pos.clone().addScaledVector(f.right, lat);
        flags.push({
          pos: new THREE.Vector3(p.x, f.pos.y + 6.9 - sag, p.z),
          yaw,
          color: palette[Math.abs(s + Math.round(u * 100)) % palette.length],
        });
      }
    }

    const inst = new THREE.InstancedMesh(flagGeo, flagMat, flags.length);
    const dummy = new THREE.Object3D();
    const col = new THREE.Color();
    flags.forEach((fl, i) => {
      dummy.position.copy(fl.pos);
      dummy.rotation.set(0, fl.yaw, 0);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
      col.setHex(fl.color);
      inst.setColorAt(i, col);
    });
    inst.instanceColor.needsUpdate = true;
    this.group.add(inst);
  }

  buildHighwayStreetlamps() {
    const poleGeo = new THREE.CylinderGeometry(0.11, 0.14, 7.2, 6);
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.6, roughness: 0.45 });
    const lampGeo = new THREE.BoxGeometry(0.9, 0.18, 0.36);
    const lampMat = new THREE.MeshStandardMaterial({
      color: 0xfef08a,
      emissive: 0xffb347,
      emissiveIntensity: 1.8,
      roughness: 0.25,
    });

    const items = [];
    for (let u = 0.625; u <= 0.97; u += 0.028) {
      const f = this.track.getFrameAt(u);
      const yaw = Math.atan2(f.tangent.x, f.tangent.z);
      for (const side of [-1, 1]) {
        items.push({
          pos: f.pos.clone().addScaledVector(f.right, side * (this.track.roadHalfWidth + 1.35)),
          yaw,
          side,
          right: f.right.clone(),
        });
      }
    }

    const poles = new THREE.InstancedMesh(poleGeo, poleMat, items.length);
    const lamps = new THREE.InstancedMesh(lampGeo, lampMat, items.length);
    const dummy = new THREE.Object3D();

    items.forEach((it, i) => {
      dummy.position.set(it.pos.x, it.pos.y + 3.6, it.pos.z);
      dummy.rotation.set(0, it.yaw, 0);
      dummy.updateMatrix();
      poles.setMatrixAt(i, dummy.matrix);

      const lp = it.pos.clone().addScaledVector(it.right, -it.side * 0.75);
      dummy.position.set(lp.x, it.pos.y + 7.15, lp.z);
      dummy.updateMatrix();
      lamps.setMatrixAt(i, dummy.matrix);
    });
    this.group.add(poles, lamps);
  }

  buildKarachiHighwayGantries() {
    const gantries = [
      { u: 0.37, title: 'MALIR CANAL CROSSING  ▼  FLOODED AHEAD', bg: '#065f46', border: '#fde047' },
      { u: 0.63, title: 'NEW KARACHI BAZAAR  •  SURJANI MILK MANDI', bg: '#065f46', border: '#ffffff' },
      { u: 0.85, title: 'LAST 400M  •  KARACHI MILK MANDI EXPRESS', bg: '#064e3b', border: '#fbbf24' },
    ];
    const postMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.7, roughness: 0.38 });
    const span = this.track.roadHalfWidth * 2 + 2.8;

    for (const g of gantries) {
      const f = this.track.getFrameAt(g.u);
      const grp = new THREE.Group();
      grp.position.copy(f.pos);
      grp.rotation.y = Math.atan2(f.tangent.x, f.tangent.z);

      for (const s of [-1, 1]) {
        const p = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 7.6, 8), postMat);
        p.position.set(s * (span * 0.5), 3.8, 0);
        p.castShadow = true;
        grp.add(p);
      }

      const c = document.createElement('canvas');
      c.width = 1024;
      c.height = 176;
      const ctx = c.getContext('2d');
      ctx.fillStyle = g.bg;
      ctx.fillRect(0, 0, 1024, 176);
      ctx.strokeStyle = g.border;
      ctx.lineWidth = 10;
      ctx.strokeRect(8, 8, 1008, 160);
      ctx.fillStyle = '#ffffff';
      ctx.font = '900 42px system-ui, Impact, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(g.title, 512, 88, 940);

      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      const board = new THREE.Mesh(
        new THREE.BoxGeometry(span + 0.4, 1.85, 0.3),
        new THREE.MeshStandardMaterial({ map: tex, roughness: 0.42 })
      );
      board.position.set(0, 6.8, 0);
      board.castShadow = true;
      grp.add(board);
      this.group.add(grp);
    }
  }

  // ──────────────────────────────────────────────────────────────────────────
  // 4. INSTANCED CONCRETE UTILITY POLES + 3-STRAND SAGGING CATENARY WIRES
  // ──────────────────────────────────────────────────────────────────────────
  buildUtilityPolesAndCatenaryWires() {
    // Tapered Karachi concrete pole + twin iron crossbars merged into 1 instanced geometry
    const shaft = new THREE.CylinderGeometry(0.13, 0.22, 8.6, 7);
    shaft.translate(0, 4.3, 0);
    const barTop = new THREE.BoxGeometry(2.1, 0.11, 0.11);
    barTop.translate(0, 8.2, 0);
    const barLow = new THREE.BoxGeometry(1.7, 0.10, 0.10);
    barLow.translate(0, 7.5, 0);
    const poleGeo = mergeSimpleGeometries([shaft, barTop, barLow]);
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x8f8d84, roughness: 0.94, metalness: 0.04 });

    const poleData = [];
    for (let u = 0.02; u < 0.98; u += 0.028) {
      const f = this.track.getFrameAt(u);
      // Offset poles & wires cleanly 5.5m further outside the Zone 2 Flooded Canal so wires NEVER cross over the drivable canal road!
      const extraCanalOut = u > 0.36 && u < 0.64 ? 5.6 : 0.0;
      const lat = this.track.roadHalfWidth + 3.55 + extraCanalOut;
      const p = f.pos.clone().addScaledVector(f.right, lat);
      p.y = this.track.getTerrainY(u, lat) - 0.05;
      const yaw = Math.atan2(f.tangent.x, f.tangent.z);
      poleData.push({ pos: p, yaw, right: f.right.clone() });
    }

    const inst = new THREE.InstancedMesh(poleGeo, poleMat, poleData.length);
    inst.castShadow = true;
    const dummy = new THREE.Object3D();
    poleData.forEach((pd, i) => {
      dummy.position.copy(pd.pos);
      dummy.rotation.set(0, pd.yaw, 0);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    });
    this.group.add(inst);

    // 3-strand smooth parabolic catenary sagging black overhead wires (1 draw call!)
    const pts = [];
    const wireOffsets = [
      [-0.85, 8.25, 1.35],
      [0.0,   8.25, 1.15],
      [0.85,  7.55, 1.55],
    ];
    const segs = 6;
    const pA = new THREE.Vector3();
    const pB = new THREE.Vector3();
    const prev = new THREE.Vector3();
    const curr = new THREE.Vector3();

    for (let i = 0; i < poleData.length - 1; i++) {
      const a = poleData[i];
      const b = poleData[i + 1];
      for (const [latOff, yOff, sagDepth] of wireOffsets) {
        pA.copy(a.pos).addScaledVector(a.right, latOff);
        pA.y += yOff;
        pB.copy(b.pos).addScaledVector(b.right, latOff);
        pB.y += yOff;

        prev.copy(pA);
        for (let s = 1; s <= segs; s++) {
          const t = s / segs;
          curr.lerpVectors(pA, pB, t);
          // True parabolic catenary droop: 4*t*(1-t) peaks at 1.0 at midpoint!
          curr.y -= 4.0 * t * (1.0 - t) * sagDepth;
          pts.push(prev.x, prev.y, prev.z, curr.x, curr.y, curr.z);
          prev.copy(curr);
        }
      }
    }

    const wireGeo = new THREE.BufferGeometry();
    wireGeo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const wireMat = new THREE.LineBasicMaterial({ color: 0x111318 });
    this.group.add(new THREE.LineSegments(wireGeo, wireMat));
  }

  // ──────────────────────────────────────────────────────────────────────────
  // 5. REALISTIC ALPHA-CUTOUT MULTI-CARD NEEM, KEEKAR, DATE PALMS & SCRUB GRASS
  // ──────────────────────────────────────────────────────────────────────────
  buildRealisticFoliage() {
    const dummy = new THREE.Object3D();
    const col = new THREE.Color();

    // 5A. Neem & Keekar Trees (multi-card alphaTest: 0.5 + wind sway + backlit rim = 2 draw calls!)
    const { trunkGeo: neemTrunkGeo, canopyGeo: neemCanopyGeo } = buildNeemTreeGeometries();
    const barkMat = new THREE.MeshStandardMaterial({ color: 0x5c4734, roughness: 0.96, metalness: 0.0 });
    const neemLeafMat = new THREE.MeshStandardMaterial({
      map: createNeemFoliageTexture(),
      alphaTest: 0.5,
      side: THREE.DoubleSide,
      roughness: 0.92,
      metalness: 0.0,
      envMapIntensity: 0.35,
    });
    applyWindSwayMaterial(neemLeafMat, 0.22, 2.2);

    const neemSpots = [];
    // Roadside Neem/Keekar trees along Zone 1 & distant hills — every trunk grounded to exact terrain Y!
    for (let u = 0.025; u < 0.62; u += 0.028) {
      const side = Math.round(u * 100) % 2 === 0 ? -1 : 1;
      const f = this.track.getFrameAt(u);
      const lat = side * (this.track.roadHalfWidth + 7.6 + ((Math.round(u * 230)) % 3) * 1.4);
      const p = f.pos.clone().addScaledVector(f.right, lat);
      const gy = this.track.getTerrainY(u, lat);
      p.y = gy;
      const sc = 0.95 + ((u * 29) % 0.42);
      neemSpots.push({ pos: p, yaw: u * 47, scale: sc, tint: (Math.round(u * 100) % 2 === 0) ? 0xeef5d8 : 0xdbe6bd });
      this.addCanopyAO(p.x, gy, p.z, sc);

      // Background valley trees grounded on undulating hills!
      for (const bSide of [-1, 1]) {
        const bLat = bSide * (24 + ((Math.round(u * 417) + (bSide > 0 ? 7 : 0)) % 22));
        const bp = f.pos.clone().addScaledVector(f.right, bLat);
        bp.y = this.track.getTerrainY(u, bLat);
        neemSpots.push({ pos: bp, yaw: u * 93 + bSide, scale: 1.05 + ((u * 19) % 0.55), tint: 0xd9e0c0 });
      }
    }

    const neemTrunks = new THREE.InstancedMesh(neemTrunkGeo, barkMat, neemSpots.length);
    const neemCanopies = new THREE.InstancedMesh(neemCanopyGeo, neemLeafMat, neemSpots.length);
    neemTrunks.castShadow = true;
    neemCanopies.castShadow = true;
    neemCanopies.receiveShadow = true;
    neemSpots.forEach((s, i) => {
      dummy.position.set(s.pos.x, s.pos.y - 0.08, s.pos.z);
      dummy.rotation.set(0, s.yaw, 0);
      dummy.scale.setScalar(s.scale);
      dummy.updateMatrix();
      neemTrunks.setMatrixAt(i, dummy.matrix);
      neemCanopies.setMatrixAt(i, dummy.matrix);
      col.setHex(s.tint);
      neemCanopies.setColorAt(i, col);
    });
    neemCanopies.instanceColor.needsUpdate = true;
    this.group.add(neemTrunks, neemCanopies);

    // 5B. Iconic Karachi Date Palm Trees along Malir Canal banks & Bazaar edges (2 draw calls!)
    const { trunkGeo: palmTrunkGeo, frondGeo: palmFrondGeo } = buildDatePalmGeometries();
    const palmBarkMat = new THREE.MeshStandardMaterial({ color: 0x6b563e, roughness: 0.96, metalness: 0.0 });
    const palmFrondMat = new THREE.MeshStandardMaterial({
      map: createPalmFrondTexture(),
      alphaTest: 0.5,
      side: THREE.DoubleSide,
      roughness: 0.88,
      metalness: 0.0,
      envMapIntensity: 0.4,
    });
    applyWindSwayMaterial(palmFrondMat, 0.34, 5.2);

    const palmSpots = [];
    // Dense date palms lining Zone 2 Malir Canal banks + scattered palms in Zone 1 & Zone 3 (grounded to exact terrain!)
    for (let u = 0.36; u < 0.65; u += 0.022) {
      for (const side of [-1, 1]) {
        const f = this.track.getFrameAt(u);
        const lat = side * (this.track.roadHalfWidth + 11.5 + ((Math.round(u * 311) + side) % 5) * 2.1);
        const p = f.pos.clone().addScaledVector(f.right, lat);
        const gy = this.track.getTerrainY(u, lat);
        p.y = gy;
        const sc = 0.92 + ((u * 37) % 0.38);
        palmSpots.push({ pos: p, yaw: u * 61 + side, scale: sc });
        this.addCanopyAO(p.x, gy, p.z, sc * 0.85);
      }
    }
    for (let u = 0.07; u < 0.94; u += 0.095) {
      const side = Math.round(u * 100) % 2 === 0 ? 1 : -1;
      const f = this.track.getFrameAt(u);
      const lat = side * (this.track.roadHalfWidth + 19.5);
      const p = f.pos.clone().addScaledVector(f.right, lat);
      p.y = this.track.getTerrainY(u, lat);
      palmSpots.push({ pos: p, yaw: u * 73, scale: 1.05 });
    }

    const palmTrunks = new THREE.InstancedMesh(palmTrunkGeo, palmBarkMat, palmSpots.length);
    const palmFronds = new THREE.InstancedMesh(palmFrondGeo, palmFrondMat, palmSpots.length);
    palmTrunks.castShadow = true;
    palmFronds.castShadow = true;
    palmSpots.forEach((s, i) => {
      dummy.position.set(s.pos.x, s.pos.y - 0.1, s.pos.z);
      dummy.rotation.set(0, s.yaw, 0);
      dummy.scale.setScalar(s.scale);
      dummy.updateMatrix();
      palmTrunks.setMatrixAt(i, dummy.matrix);
      palmFronds.setMatrixAt(i, dummy.matrix);
    });
    this.group.add(palmTrunks, palmFronds);

    // 5C. Dry Karachi Roadside Scrub Grass Tufts along Zone 1 dirt shoulders & Zone 2 canal banks (1 draw call!)
    const grassGeo = buildScrubGrassGeometry();
    const grassMat = new THREE.MeshStandardMaterial({
      map: createScrubGrassTexture(),
      alphaTest: 0.5,
      side: THREE.DoubleSide,
      roughness: 0.95,
      metalness: 0.0,
    });
    applyWindSwayMaterial(grassMat, 0.14, 0.15);

    const grassSpots = [];
    for (let u = 0.015; u < 0.62; u += 0.0045) {
      for (const side of [-1, 1]) {
        const f = this.track.getFrameAt(u);
        const jitter = ((Math.sin(u * 913 + side * 7) * 0.5 + 0.5) * 4.2);
        const lat = side * (this.track.roadHalfWidth + 1.35 + jitter);
        const p = f.pos.clone().addScaledVector(f.right, lat);
        p.y = this.track.getTerrainY(u, lat);
        grassSpots.push({
          pos: p,
          yaw: u * 180 + side,
          scale: 0.72 + ((Math.cos(u * 421) * 0.5 + 0.5) * 0.65),
        });
      }
    }

    const grassInst = new THREE.InstancedMesh(grassGeo, grassMat, grassSpots.length);
    grassSpots.forEach((s, i) => {
      dummy.position.set(s.pos.x, s.pos.y - 0.05, s.pos.z);
      dummy.rotation.set(0, s.yaw, 0);
      dummy.scale.setScalar(s.scale);
      dummy.updateMatrix();
      grassInst.setMatrixAt(i, dummy.matrix);
    });
    this.group.add(grassInst);
  }
}
