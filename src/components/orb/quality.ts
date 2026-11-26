/** Starting particle budget and pixel ratio, from the device. Adaptive drops come later. */
export interface Quality {
  total: number;
  dpr: number;
  phone: boolean;
  slowDevice: boolean;
}

export const PARTICLES_DESKTOP = 60000;
export const PARTICLES_PHONE = 20000;
/** Fractions of the particle budget the adaptive loop steps through. */
export const FACTORS = [1, 0.7, 0.5, 0.35] as const;

export function detectQuality(): Quality {
  const phone = window.matchMedia("(max-width: 767px)").matches || window.matchMedia("(pointer: coarse)").matches;
  const nav = navigator as Navigator & { deviceMemory?: number };
  const slowDevice = (nav.hardwareConcurrency ?? 8) <= 4 || (nav.deviceMemory ?? 8) <= 4;
  const base = phone ? PARTICLES_PHONE : PARTICLES_DESKTOP;
  return {
    total: Math.round(base * (slowDevice ? 0.6 : 1)),
    dpr: Math.min(window.devicePixelRatio || 1, 2),
    phone,
    slowDevice,
  };
}

interface BatteryManager extends EventTarget {
  charging: boolean;
  level: number;
}

/** Calls back with a particle factor (1, 0.7 or 0.5) as the battery state changes. Chromium/Electron only. */
export function watchBattery(onFactor: (f: number) => void): () => void {
  const nav = navigator as Navigator & { getBattery?: () => Promise<BatteryManager> };
  if (!nav.getBattery) return () => {};
  let off = () => {};
  nav
    .getBattery()
    .then((b) => {
      const update = () => onFactor(b.charging ? 1 : b.level < 0.2 ? 0.5 : 0.7);
      update();
      b.addEventListener("chargingchange", update);
      b.addEventListener("levelchange", update);
      off = () => {
        b.removeEventListener("chargingchange", update);
        b.removeEventListener("levelchange", update);
      };
    })
    .catch(() => {});
  return () => off();
}
