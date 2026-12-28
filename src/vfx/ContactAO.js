import * as THREE from 'three';

let _chassisAoTex = null;
let _wheelAoTex = null;
let _canopyAoTex = null;
let _rectAoTex = null;

/** Soft elliptical baked-AO shadow texture for vehicle undersides. */
export function getChassisAOTexture() {
  if (_chassisAoTex) return _chassisAoTex;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(128, 128, 22, 128, 128, 122);
  g.addColorStop(0.0, 'rgba(6, 5, 4, 0.88)');
  g.addColorStop(0.48, 'rgba(10, 8, 6, 0.68)');
  g.addColorStop(0.78, 'rgba(14, 11, 8, 0.26)');
  g.addColorStop(1.0, 'rgba(14, 11, 8, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  _chassisAoTex = new THREE.CanvasTexture(c);
  return _chassisAoTex;
}

/** Tight, dense contact-patch AO texture directly underneath each rubber tire. */
export function getWheelAOTexture() {
  if (_wheelAoTex) return _wheelAoTex;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 8, 64, 64, 60);
  g.addColorStop(0.0, 'rgba(0, 0, 0, 0.94)');
  g.addColorStop(0.55, 'rgba(4, 3, 2, 0.58)');
  g.addColorStop(1.0, 'rgba(4, 3, 2, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  _wheelAoTex = new THREE.CanvasTexture(c);
  return _wheelAoTex;
}

/** Deep cool dappled shade pocket beneath Karachi neem/keekar tree canopies. */
export function getCanopyShadeTexture() {
  if (_canopyAoTex) return _canopyAoTex;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(128, 128, 18, 128, 128, 122);
  g.addColorStop(0.0, 'rgba(12, 18, 22, 0.72)');
  g.addColorStop(0.55, 'rgba(16, 22, 24, 0.48)');
  g.addColorStop(0.85, 'rgba(18, 22, 22, 0.16)');
  g.addColorStop(1.0, 'rgba(18, 22, 22, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  // Subtle dappled leaf light holes
  ctx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 24; i++) {
    const ang = i * 2.39996;
    const rad = 22 + (i % 5) * 18;
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.beginPath();
    ctx.arc(128 + Math.cos(ang) * rad, 128 + Math.sin(ang) * rad, 7 + (i % 4) * 3, 0, Math.PI * 2);
    ctx.fill();
  }
  _canopyAoTex = new THREE.CanvasTexture(c);
  return _canopyAoTex;
}

/** Rectangular feathered base-contact AO texture for doodh shops, barra walls & awnings. */
export function getRectBaseAOTexture() {
  if (_rectAoTex) return _rectAoTex;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(128, 128, 30, 128, 128, 126);
  g.addColorStop(0.0, 'rgba(8, 7, 5, 0.80)');
  g.addColorStop(0.68, 'rgba(12, 10, 8, 0.52)');
  g.addColorStop(1.0, 'rgba(12, 10, 8, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  _rectAoTex = new THREE.CanvasTexture(c);
  return _rectAoTex;
}
