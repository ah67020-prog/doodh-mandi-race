/**
 * Phase 5.5B Combat & Sabotage Configuration.
 * 3 Race Modes (CLEAN, DESI_CHAOS, FULL_GUNS) + 3-Slot Loadout System.
 */
export const RACE_MODES = {
  CLEAN: { id: 'CLEAN', label: 'Clean Race', desc: 'Pure Karachi driving, drafting & traffic — zero weapons.' },
  DESI_CHAOS: { id: 'DESI_CHAOS', label: 'Desi Dairy Chaos', desc: 'Milk-can toss, can avalanche, dahi mortar, smoke, buffaloes & side slams.' },
  FULL_GUNS: { id: 'FULL_GUNS', label: 'Full Guns & Mayhem', desc: 'All Desi Chaos + Twin Guns, Scattergun, Milk Jet, Patakha Rockets & Overdrive.' },
};

// Slot 1 — Garage Primary Mount (F / Left Click / FIRE)
export const PRIMARY_WEAPONS = {
  MILK_CAN_TOSS: {
    id: 'MILK_CAN_TOSS',
    label: 'Milk Can Toss',
    short: 'CAN TOSS',
    modeReq: 'DESI_CHAOS',
    cooldown: 0.72,
    damage: 34,
    icon: '🥛',
  },
  KUTTRA_BLADES: {
    id: 'KUTTRA_BLADES',
    label: 'Kuttra Blades',
    short: 'KUTTRA DISC',
    modeReq: 'DESI_CHAOS',
    cooldown: 0.85,
    damage: 36,
    icon: '⚙️',
  },
  TWIN_GUNS: {
    id: 'TWIN_GUNS',
    label: 'Twin Roof Guns',
    short: 'TWIN GUNS',
    modeReq: 'FULL_GUNS',
    cooldown: 0.12,
    damage: 12,
    icon: '🔫',
  },
  SCATTERGUN: {
    id: 'SCATTERGUN',
    label: 'Roof Scattergun',
    short: 'BANDOOK',
    modeReq: 'FULL_GUNS',
    cooldown: 0.65,
    damage: 38,
    icon: '💥',
  },
  MILK_JET: {
    id: 'MILK_JET',
    label: 'Pressure Milk Jet',
    short: 'MILK JET',
    modeReq: 'FULL_GUNS',
    cooldown: 0.22,
    damage: 14,
    icon: '💦',
  },
};

// Slot 2 — Track Crate Specials (G / Right Click / SPECIAL)
export const SPECIAL_WEAPONS = {
  CAN_AVALANCHE:   { id: 'CAN_AVALANCHE',   label: 'Tailgate Can Avalanche', modeReq: 'DESI_CHAOS', icon: '🛢️' },
  DAHI_MORTAR:     { id: 'DAHI_MORTAR',     label: 'Dahi Yogurt Mortar',     modeReq: 'DESI_CHAOS', icon: '🥣' },
  TOCHEN_GRAPPLE:  { id: 'TOCHEN_GRAPPLE',  label: 'Tochen Tow Slingshot',   modeReq: 'DESI_CHAOS', icon: '⛓️' },
  KUNDA_ZAP:       { id: 'KUNDA_ZAP',       label: 'Karachi Kunda Zap',      modeReq: 'DESI_CHAOS', icon: '⚡' },
  MILK_SLICK:      { id: 'MILK_SLICK',      label: 'Spilled Milk Slick',     modeReq: 'DESI_CHAOS', icon: '💧' },
  CHARPAI_TRAP:    { id: 'CHARPAI_TRAP',    label: 'Charpai Nail Trap',      modeReq: 'DESI_CHAOS', icon: '🛏️' },
  BHAINS_STAMPEDE: { id: 'BHAINS_STAMPEDE', label: 'Bhains Stampede',        modeReq: 'DESI_CHAOS', icon: '🐃' },
  PATAKHA_ROCKET:  { id: 'PATAKHA_ROCKET',  label: 'Patakha Homing Rocket',  modeReq: 'FULL_GUNS',  icon: '🚀' },
  DRUM_BARRAGE:    { id: 'DRUM_BARRAGE',    label: 'Milk-Drum Barrage',      modeReq: 'FULL_GUNS',  icon: '💣' },
};

export function getAllowedSpecials(modeId, isAmmoCrate = false) {
  if (modeId === 'CLEAN') return [];
  const all = Object.values(SPECIAL_WEAPONS);
  if (modeId === 'DESI_CHAOS') {
    return all.filter((s) => s.modeReq === 'DESI_CHAOS');
  }
  if (isAmmoCrate) {
    return all.filter((s) => s.modeReq === 'FULL_GUNS' || s.id === 'KUNDA_ZAP' || s.id === 'TOCHEN_GRAPPLE');
  }
  return all;
}
