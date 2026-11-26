"use client";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import * as THREE from "three";
import type { OrbProps, OrbState } from "./Orb";
import { buildLayers, type LayerData, type LayerId } from "./particles";
import { FACTORS, detectQuality, watchBattery, type Quality } from "./quality";
import { fragmentShader, glowFragment, glowVertex, vertexShader } from "./shaders";

/* ------------------------------------------------------------------ look */

interface LayerStyle {
  colA: [number, number, number];
  colB: [number, number, number];
  size: number;
  bright: number;
  shear: number;
  drift: number;
  /** Which state-driven brightness this layer follows. */
  driver: "shell" | "ring" | "core" | "ember";
}

const STYLE: Record<LayerId, LayerStyle> = {
  outer: { colA: [0.5, 0.18, 0.95], colB: [0.7, 0.4, 1], size: 2.1, bright: 1.0, shear: 0, drift: 0, driver: "shell" },
  inner: { colA: [0.4, 0.14, 0.82], colB: [0.62, 0.32, 0.98], size: 1.8, bright: 0.34, shear: 0, drift: 0, driver: "shell" },
  ringTight: { colA: [0.58, 0.26, 1], colB: [0.78, 0.5, 1], size: 2.1, bright: 1.05, shear: 0, drift: 0, driver: "ring" },
  ringWide: { colA: [0.44, 0.17, 0.9], colB: [0.66, 0.38, 1], size: 1.8, bright: 0.8, shear: 0.5, drift: 0, driver: "ring" },
  core: { colA: [0.78, 0.55, 1], colB: [1, 0.94, 1], size: 1.7, bright: 1.0, shear: 0.9, drift: 0, driver: "core" },
  embers: { colA: [0.5, 0.25, 0.95], colB: [0.7, 0.45, 1], size: 1.6, bright: 0.6, shear: 0, drift: 0.07, driver: "ember" },
};

/** Per-state targets. The scene eases towards these. */
interface Target {
  swirl: number; // core swirl speed
  spin: number; // ring spin speed
  rot: number; // shell auto-rotate speed
  core: number;
  ring: number;
  ripple: number;
  pulse: number; // breathing amplitude
  pulseHz: number;
}
const TARGETS: Record<OrbState, Target> = {
  idle: { swirl: 0.35, spin: 0.1, rot: 0.1, core: 1, ring: 1, ripple: 0, pulse: 0.012, pulseHz: 0.14 },
  listening: { swirl: 0.55, spin: 0.2, rot: 0.06, core: 1.2, ring: 1.9, ripple: 1, pulse: 0.02, pulseHz: 0.4 },
  thinking: { swirl: 1.7, spin: 0.55, rot: 0.3, core: 1.9, ring: 1.25, ripple: 0.2, pulse: 0.03, pulseHz: 0.6 },
  speaking: { swirl: 0.75, spin: 0.25, rot: 0.14, core: 1.45, ring: 1.25, ripple: 0.1, pulse: 0.03, pulseHz: 0.5 },
};

/* ------------------------------------------------------------ shared stats */

export interface OrbStats {
  particlesBuilt: number;
  particlesDrawn: number;
  factor: number;
  dpr: number;
  phone: boolean;
  slowDevice: boolean;
  fps: number;
  frameMs: number;
  cpuMsPerFrame: number;
  /** Only with ?bench=1: time for the GPU to finish a frame, in ms. */
  gpuMsPerFrame: number;
  frames: number;
  running: boolean;
}

declare global {
  interface Window {
    __orbStats?: () => OrbStats;
  }
}

interface Shared {
  factor: number; // adaptive
  batteryFactor: number;
  stats: OrbStats;
}

/* ---------------------------------------------------------------- scene */

function Scene({
  layers,
  state,
  levelRef,
  reduced,
  shared,
}: {
  layers: LayerData[];
  state: OrbState;
  levelRef?: MutableRefObject<number>;
  reduced: boolean;
  shared: Shared;
}) {
  const { camera, size, gl } = useThree();
  const stateRef = useRef(state);
  stateRef.current = state;

  const tilt = useRef<THREE.Group>(null);
  const shells = useRef<THREE.Group>(null);
  const ringTight = useRef<THREE.Group>(null);
  const ringWide = useRef<THREE.Group>(null);
  const centerGlow = useRef<THREE.Mesh>(null);
  const pointer = useRef({ x: 0, y: 0 });
  const orient = useRef<{ x: number; y: number } | null>(null);
  const appliedFactor = useRef(-1);

  const mats = useMemo(() => {
    const m = {} as Record<LayerId, THREE.ShaderMaterial>;
    for (const l of layers) {
      const s = STYLE[l.id];
      m[l.id] = new THREE.ShaderMaterial({
        vertexShader,
        fragmentShader,
        transparent: true,
        depthWrite: false,
        depthTest: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uTime: { value: 0 },
          uPhase: { value: 0 },
          uShear: { value: s.shear },
          uPulse: { value: 0 },
          uRipple: { value: 0 },
          uBright: { value: s.bright },
          uSize: { value: s.size },
          uPixelRatio: { value: 1 },
          uCamDist: { value: 10 },
          uDrift: { value: s.drift },
          uPulseSize: { value: l.id === "core" ? 1.5 : 0.4 },
          uColA: { value: new THREE.Color(...s.colA) },
          uColB: { value: new THREE.Color(...s.colB) },
        },
      });
    }
    return m;
  }, [layers]);

  const geoms = useMemo(
    () =>
      layers.map((l) => {
        const g = new THREE.BufferGeometry();
        g.setAttribute("position", new THREE.BufferAttribute(l.position, 3));
        g.setAttribute("aSeed", new THREE.BufferAttribute(l.seed, 4));
        g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 3);
        return g;
      }),
    [layers],
  );

  const glowMats = useMemo(
    () => ({
      center: new THREE.ShaderMaterial({
        vertexShader: glowVertex,
        fragmentShader: glowFragment,
        transparent: true,
        depthWrite: false,
        depthTest: false,
        blending: THREE.AdditiveBlending,
        uniforms: { uColor: { value: new THREE.Color(0.86, 0.74, 1) }, uIntensity: { value: 0.85 }, uPower: { value: 2.6 } },
      }),
      mid: new THREE.ShaderMaterial({
        vertexShader: glowVertex,
        fragmentShader: glowFragment,
        transparent: true,
        depthWrite: false,
        depthTest: false,
        blending: THREE.AdditiveBlending,
        uniforms: { uColor: { value: new THREE.Color(0.5, 0.25, 0.85) }, uIntensity: { value: 0.5 }, uPower: { value: 1.5 } },
      }),
      halo: new THREE.ShaderMaterial({
        vertexShader: glowVertex,
        fragmentShader: glowFragment,
        transparent: true,
        depthWrite: false,
        depthTest: false,
        blending: THREE.AdditiveBlending,
        uniforms: { uColor: { value: new THREE.Color(0.36, 0.12, 0.62) }, uIntensity: { value: 0.3 }, uPower: { value: 2.4 } },
      }),
    }),
    [],
  );

  useEffect(
    () => () => {
      Object.values(mats).forEach((m) => m.dispose());
      geoms.forEach((g) => g.dispose());
      glowMats.center.dispose();
      glowMats.halo.dispose();
      glowMats.mid.dispose();
    },
    [mats, geoms, glowMats],
  );

  // Frame the orb: about 140 css px per unit on desktop, wider on phones so the rings fit.
  useEffect(() => {
    const cam = camera as THREE.PerspectiveCamera;
    cam.fov = 30;
    const ppu = Math.min(size.height / (size.width < 600 ? 2.6 : 3.0), size.width / 4.0);
    const visibleHeight = size.height / ppu;
    cam.position.set(0, 0, visibleHeight / (2 * Math.tan((15 * Math.PI) / 180)));
    cam.updateProjectionMatrix();
  }, [camera, size.width, size.height]);

  // Mouse and phone-tilt input.
  useEffect(() => {
    if (reduced) return;
    const onMove = (e: PointerEvent) => {
      pointer.current.x = (e.clientX / window.innerWidth - 0.5) * 2;
      pointer.current.y = (e.clientY / window.innerHeight - 0.5) * 2;
    };
    const onOrient = (e: DeviceOrientationEvent) => {
      if (e.gamma == null || e.beta == null) return;
      orient.current = {
        x: Math.max(-1, Math.min(1, e.gamma / 35)),
        y: Math.max(-1, Math.min(1, (e.beta - 50) / 35)),
      };
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("deviceorientation", onOrient, { passive: true });
    // iOS asks for motion permission after a tap.
    const ask = () => {
      const DOE = window.DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> };
      DOE?.requestPermission?.().catch(() => {});
    };
    window.addEventListener("pointerdown", ask, { once: true });
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("deviceorientation", onOrient);
      window.removeEventListener("pointerdown", ask);
    };
  }, [reduced]);

  const cur = useRef({ ...TARGETS.idle, level: 0 });
  const clock = useRef({ t: reduced ? 4 : 0, swirl: reduced ? 2.2 : 0, spin: reduced ? 1 : 0, rot: reduced ? 0.6 : 0 });
  const rot = useRef({ x: 0, y: 0 });

  useFrame((_, rawDt) => {
    const dt = reduced ? 0 : Math.min(rawDt, 0.1);
    const tgt = TARGETS[stateRef.current];
    const c = cur.current;
    const k = reduced ? 1 : 1 - Math.exp(-dt * 2.6);
    (Object.keys(tgt) as (keyof Target)[]).forEach((key) => (c[key] += (tgt[key] - c[key]) * k));

    const clk = clock.current;
    clk.t += dt;
    clk.swirl += dt * c.swirl;
    clk.spin += dt * c.spin;
    clk.rot += dt * c.rot;

    // Pulse: gentle breathing; while speaking it follows the voice volume.
    const breathing = 0.5 + 0.5 * Math.sin(clk.t * Math.PI * 2 * c.pulseHz);
    let pulse = c.pulse * (0.35 + 0.65 * breathing);
    if (stateRef.current === "speaking") {
      const target = levelRef?.current ?? 0;
      c.level += (target - c.level) * (1 - Math.exp(-dt * 14));
      pulse = 0.01 + c.level * 0.07;
    } else {
      c.level *= 0.9;
    }

    const dpr = gl.getPixelRatio();
    const camZ = camera.position.z;
    for (const l of layers) {
      const u = mats[l.id].uniforms;
      const driver = STYLE[l.id].driver;
      u.uTime.value = clk.t;
      u.uPixelRatio.value = dpr;
      u.uCamDist.value = camZ;
      u.uPulse.value = pulse;
      u.uRipple.value = driver === "ring" ? c.ripple : c.ripple * 0.35;
      u.uPhase.value = driver === "core" ? clk.swirl : driver === "ring" ? clk.spin : 0;
      const base = STYLE[l.id].bright;
      u.uBright.value = base * (driver === "core" ? c.core : driver === "ring" ? c.ring : driver === "shell" ? 0.85 + 0.15 * c.core : 1);
    }

    // Tilt towards the pointer (or the phone's tilt), eased.
    const src = orient.current ?? pointer.current;
    const tx = reduced ? 0 : src.y * 0.22;
    const ty = reduced ? 0 : src.x * 0.4;
    rot.current.x += (tx - rot.current.x) * (1 - Math.exp(-dt * 3));
    rot.current.y += (ty - rot.current.y) * (1 - Math.exp(-dt * 3));
    if (tilt.current) {
      tilt.current.rotation.x = rot.current.x;
      tilt.current.rotation.y = rot.current.y;
    }
    if (shells.current) shells.current.rotation.y = clk.rot;
    if (ringTight.current) ringTight.current.rotation.y = clk.spin * 0.6;
    if (ringWide.current) ringWide.current.rotation.y = clk.spin * 0.25;

    // Glow follows the core brightness.
    glowMats.center.uniforms.uIntensity.value = 0.55 + 0.3 * c.core + c.level * 0.5;
    glowMats.halo.uniforms.uIntensity.value = 0.26 + 0.05 * c.ring + c.level * 0.12;
    glowMats.mid.uniforms.uIntensity.value = 0.36 + 0.12 * c.core + c.level * 0.2;
    if (centerGlow.current) {
      const s = 0.62 + 0.22 * c.core + pulse * 2;
      centerGlow.current.scale.set(s, s, 1);
    }

    // Particle count: adaptive and battery factors thin each layer uniformly.
    const factor = Math.min(shared.factor, shared.batteryFactor);
    if (factor !== appliedFactor.current) {
      appliedFactor.current = factor;
      let drawn = 0;
      layers.forEach((l, i) => {
        const n = Math.max(1, Math.floor(l.count * factor));
        geoms[i].setDrawRange(0, n);
        drawn += n;
      });
      shared.stats.particlesDrawn = drawn;
      shared.stats.factor = factor;
    }
  });

  const layer = (id: LayerId) => {
    const i = layers.findIndex((l) => l.id === id);
    return <points geometry={geoms[i]} material={mats[id]} frustumCulled={false} />;
  };

  return (
    <>
      <mesh scale={[3.3, 3.3, 1]} material={glowMats.halo} renderOrder={0}>
        <planeGeometry args={[1, 1]} />
      </mesh>
      <mesh scale={[2.6, 2.6, 1]} material={glowMats.mid} renderOrder={1}>
        <planeGeometry args={[1, 1]} />
      </mesh>
      <group ref={tilt}>
        <group ref={shells}>
          {layer("inner")}
          {layer("outer")}
        </group>
        <group rotation={[0.62, 0, -0.26]}>
          <group ref={ringTight}>{layer("ringTight")}</group>
        </group>
        <group rotation={[0.64, 0, -0.28]}>
          <group ref={ringWide}>{layer("ringWide")}</group>
        </group>
        {layer("core")}
        {layer("embers")}
      </group>
      <mesh ref={centerGlow} material={glowMats.center} renderOrder={5}>
        <planeGeometry args={[1, 1]} />
      </mesh>
    </>
  );
}

/* --------------------------------------------------------------- driver */

const FRAME_MS = 1000 / 60;

/**
 * Owns the render loop: 60fps cap, pauses when the window is hidden or the orb is off screen,
 * and steps the particle count down if frames run slow. In reduced-motion mode it draws a still.
 */
function Driver({
  reduced,
  shared,
  state,
  adaptive,
  container,
  onFirstFrame,
}: {
  reduced: boolean;
  shared: Shared;
  state: OrbState;
  adaptive: boolean;
  container: MutableRefObject<HTMLDivElement | null>;
  onFirstFrame: () => void;
}) {
  const advance = useThree((s) => s.advance);
  const gl = useThree((s) => s.gl);
  const size = useThree((s) => s.size);
  const bench = useMemo(() => new URLSearchParams(window.location.search).get("bench") === "1", []);
  const first = useRef(true);
  const probe = useMemo(() => new Uint8Array(4), []);

  // Still frame for reduced motion; redraw when anything visible changes.
  useEffect(() => {
    if (!reduced) return;
    advance(3);
    advance(3);
    if (first.current) {
      first.current = false;
      onFirstFrame();
    }
  }, [reduced, advance, state, size.width, size.height, onFirstFrame]);

  useEffect(() => {
    if (reduced) return;
    const stats = shared.stats;
    let raf = 0;
    let prev = 0;
    let acc = 0;
    let lastRender = 0;
    let visible = true;
    let ivSum = 0, cpuSum = 0, n = 0;
    let settle = 20; // ignore the first frames while shaders compile
    let tier = 0;

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      acc += now - prev;
      prev = now;
      if (acc < FRAME_MS - 1) return; // 60fps cap
      acc = acc > FRAME_MS * 3 ? 0 : acc - FRAME_MS;

      const t0 = performance.now();
      advance(now / 1000);
      const cpu = performance.now() - t0;
      if (bench) {
        const ctx = gl.getContext();
        ctx.readPixels(0, 0, 1, 1, ctx.RGBA, ctx.UNSIGNED_BYTE, probe); // forces the GPU to finish
        stats.gpuMsPerFrame += (performance.now() - t0 - stats.gpuMsPerFrame) * 0.05;
      }
      const interval = lastRender ? now - lastRender : FRAME_MS;
      lastRender = now;
      stats.frames++;

      if (first.current) {
        first.current = false;
        onFirstFrame();
      }
      if (settle > 0) {
        settle--;
        return;
      }
      ivSum += interval;
      cpuSum += cpu;
      n++;
      if (n === 60) {
        const avg = ivSum / n;
        stats.frameMs = avg;
        stats.fps = 1000 / avg;
        stats.cpuMsPerFrame = cpuSum / n;
        // Slower than ~42fps over a second: thin the particles one step.
        if (adaptive && avg > 24 && tier < FACTORS.length - 1) {
          tier++;
          shared.factor = FACTORS[tier];
          settle = 30;
        }
        ivSum = cpuSum = n = 0;
      }
    };

    const start = () => {
      if (raf || document.hidden || !visible) return;
      prev = performance.now();
      acc = 0;
      lastRender = 0;
      ivSum = cpuSum = n = 0;
      settle = Math.max(settle, 10);
      stats.running = true;
      raf = requestAnimationFrame(frame);
    };
    const stop = () => {
      cancelAnimationFrame(raf);
      raf = 0;
      stats.running = false;
    };
    const onVis = () => (document.hidden ? stop() : start());
    document.addEventListener("visibilitychange", onVis);

    let io: IntersectionObserver | undefined;
    if (container.current && "IntersectionObserver" in window) {
      io = new IntersectionObserver(([e]) => {
        visible = e.isIntersecting;
        visible ? start() : stop();
      });
      io.observe(container.current);
    }
    start();

    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVis);
      io?.disconnect();
    };
  }, [reduced, advance, gl, bench, probe, shared, adaptive, container, onFirstFrame]);

  return null;
}

/* -------------------------------------------------------------- component */

function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduced(mq.matches);
    const on = () => setReduced(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return reduced;
}

function webglAvailable() {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}

/** Plain CSS stand-in when WebGL is missing. */
function Fallback() {
  return (
    <div
      aria-hidden
      className="absolute inset-0"
      style={{
        background:
          "radial-gradient(circle at 50% 50%, rgba(235,220,255,0.9) 0, rgba(166,110,255,0.55) 6%, rgba(107,63,160,0.35) 22%, rgba(60,25,110,0.18) 40%, transparent 62%)",
      }}
    />
  );
}

export function OrbCanvas({ state, levelRef, className }: OrbProps) {
  const reduced = usePrefersReducedMotion();
  const box = useRef<HTMLDivElement>(null);
  const [quality, setQuality] = useState<Quality | null>(null);
  const [supported, setSupported] = useState(true);
  const [ready, setReady] = useState(false);
  const params = useMemo(() => {
    const q = new URLSearchParams(typeof window === "undefined" ? "" : window.location.search);
    return { adaptive: q.get("adaptive") !== "0", total: Number(q.get("particles")) || 0 };
  }, []);

  useEffect(() => {
    setSupported(webglAvailable());
    const q = detectQuality();
    if (params.total) q.total = params.total;
    setQuality(q);
  }, [params.total]);

  const layers = useMemo(() => (quality ? buildLayers(quality.total) : null), [quality]);

  const shared = useMemo<Shared>(
    () => ({
      factor: 1,
      batteryFactor: 1,
      stats: {
        particlesBuilt: 0,
        particlesDrawn: 0,
        factor: 1,
        dpr: 1,
        phone: false,
        slowDevice: false,
        fps: 0,
        frameMs: 0,
        cpuMsPerFrame: 0,
        gpuMsPerFrame: 0,
        frames: 0,
        running: false,
      },
    }),
    [],
  );

  useEffect(() => {
    if (!layers || !quality) return;
    shared.stats.particlesBuilt = layers.reduce((a, l) => a + l.count, 0);
    shared.stats.dpr = quality.dpr;
    shared.stats.phone = quality.phone;
    shared.stats.slowDevice = quality.slowDevice;
    window.__orbStats = () => ({ ...shared.stats });
    const stopBattery = watchBattery((f) => (shared.batteryFactor = f));
    return () => {
      stopBattery();
      delete window.__orbStats;
    };
  }, [layers, quality, shared]);

  const onFirstFrame = useMemo(() => () => setReady(true), []);

  return (
    <div
      ref={box}
      className={className}
      style={{ opacity: ready || !supported ? 1 : 0, transition: "opacity 900ms var(--ease-out-expo)" }}
      aria-hidden
    >
      {!supported && <Fallback />}
      {supported && layers && quality && (
        <Canvas
          frameloop="never"
          flat
          dpr={quality.dpr}
          gl={{ antialias: false, alpha: true, powerPreference: "high-performance", preserveDrawingBuffer: false }}
          camera={{ fov: 30, near: 0.1, far: 100, position: [0, 0, 10] }}
          style={{ position: "absolute", inset: 0 }}
        >
          <Scene layers={layers} state={state} levelRef={levelRef} reduced={reduced} shared={shared} />
          <Driver reduced={reduced} shared={shared} state={state} adaptive={params.adaptive} container={box} onFirstFrame={onFirstFrame} />
        </Canvas>
      )}
    </div>
  );
}
