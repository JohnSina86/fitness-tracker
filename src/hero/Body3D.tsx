import { OrbitControls, PerformanceMonitor } from '@react-three/drei';
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { Bloom, EffectComposer } from '@react-three/postprocessing';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import type { MuscleKey, Sex } from '@/domain/types';
import { makeHologramMaterial } from './hologramMaterial';
import { buildBody, type Part } from './regionMap';

export interface BodyVisualState {
  /** 0–1 per muscle (recent logged training). */
  glow: Record<MuscleKey, number>;
  /** 0–1 sleep irregularity → glitch amplitude. */
  glitch: number;
  /** 0–1 stress → red breathing aura. */
  pulse: number;
}

interface Props {
  sex: Sex;
  state: BodyVisualState;
  selected: MuscleKey | null;
  onSelect: (key: MuscleKey | null) => void;
  /** App setting OR the OS "prefers reduced motion"; the parent combines them. */
  reducedMotion: boolean;
  /** False while the model is scrolled out of view or the app is hidden: no frames, no rotation. */
  active: boolean;
  /** Called when the frame budget is missed persistently; the parent swaps in the 2D map. */
  onFallback: () => void;
}

const BASE = '#1a7f8a';
const GLOW = '#fcee09';
const PULSE = '#ff0055';
const SHELL_FILL = '#07131a';
const SHELL_WIRE = '#1a7f8a';

/** Geometry for a part: a unit sphere scaled to the radii, or a capsule whose caps + body span radii[1]. */
function PartGeometry({ part }: { part: Part }) {
  if (part.shape === 'capsule') {
    const length = Math.max(0, 2 * (part.radii[1] / part.radii[0] - 1));
    return <capsuleGeometry args={[1, length, 6, 20]} />;
  }
  return <sphereGeometry args={[1, 24, 16]} />;
}

const partScale = (part: Part): [number, number, number] =>
  part.shape === 'capsule' ? [part.radii[0], part.radii[0], part.radii[2]] : part.radii;

function PartMesh({ part, material, onClick }: { part: Part; material: THREE.Material | THREE.Material[]; onClick?: (e: ThreeEvent<MouseEvent>) => void }) {
  const positions: Array<[number, number, number]> = part.mirror ? [part.pos, [-part.pos[0], part.pos[1], part.pos[2]]] : [part.pos];
  return (
    <>
      {positions.map((pos, i) => (
        <mesh key={i} position={pos} scale={partScale(part)} rotation={[0, 0, (part.tiltZ ?? 0) * (pos[0] < 0 ? -1 : 1)]} material={material} {...(onClick ? { onClick } : {})}>
          <PartGeometry part={part} />
        </mesh>
      ))}
    </>
  );
}

function Body({ sex, state, selected, onSelect, reducedMotion, active }: Omit<Props, 'onFallback'>) {
  const { regions, frame } = useMemo(() => buildBody(sex), [sex]);
  const materials = useMemo(() => Object.fromEntries(regions.map((r) => [r.key, makeHologramMaterial({ base: BASE, glow: GLOW, pulse: PULSE })])) as Record<MuscleKey, THREE.ShaderMaterial>, [regions]);
  // The shell: a dark, depth-writing fill (so regions on the far side are hidden by the
  // body, which is what gives it a silhouette) under a faint wireframe hologram.
  const shellFill = useMemo(() => new THREE.MeshBasicMaterial({ color: SHELL_FILL, transparent: true, opacity: 0.92 }), []);
  const shellWire = useMemo(() => new THREE.MeshBasicMaterial({ color: SHELL_WIRE, wireframe: true, transparent: true, opacity: 0.22, depthWrite: false }), []);
  const invalidate = useThree((s) => s.invalidate);

  useEffect(() => () => { Object.values(materials).forEach((m) => m.dispose()); shellFill.dispose(); shellWire.dispose(); }, [materials, shellFill, shellWire]);

  useEffect(() => {
    for (const r of regions) {
      const m = materials[r.key];
      m.uniforms.uGlow!.value = state.glow[r.key];
      m.uniforms.uPulse!.value = reducedMotion ? state.pulse * 0.5 : state.pulse;
      m.uniforms.uGlitch!.value = reducedMotion ? 0 : state.glitch;
      m.uniforms.uSelected!.value = selected === r.key ? 1 : 0;
    }
    invalidate();
  }, [state, selected, reducedMotion, active, regions, materials, invalidate]);

  // Time only advances when something animates (glitch or pulse), motion is allowed and the model is on screen.
  const animate = active && !reducedMotion && (state.glitch > 0 || state.pulse > 0);
  useFrame((_, dt) => {
    if (!animate) return;
    for (const m of Object.values(materials)) m.uniforms.uTime!.value += dt;
    invalidate();
  });

  return (
    <group position={[0, -0.95, 0]}>
      {frame.parts.map((p, i) => (
        <group key={`f${i}`}>
          <PartMesh part={p} material={shellFill} />
          <PartMesh part={p} material={shellWire} />
        </group>
      ))}
      {regions.map((r) => (
        <group key={r.key}>
          {r.parts.map((p, i) => (
            <PartMesh key={i} part={p} material={materials[r.key]} onClick={(e) => { e.stopPropagation(); onSelect(selected === r.key ? null : r.key); }} />
          ))}
        </group>
      ))}
    </group>
  );
}

/**
 * Sustained frame-budget monitor: the mean frame time over each rendered
 * second, counted only across consecutive frames (gaps longer than 250 ms are
 * idle time under the demand loop, not slowness). `seconds` consecutive
 * seconds over `budgetMs` call `onSustainedMiss` once; a single good second
 * resets the count. drei's PerformanceMonitor is kept for quality only: its
 * `flipflops` counter increments on good batches too, so its `onFallback` is
 * not evidence of poor performance.
 */
function FrameBudget({ budgetMs, seconds, onSustainedMiss }: { budgetMs: number; seconds: number; onSustainedMiss: () => void }) {
  const acc = useRef({ time: 0, frames: 0, badSeconds: 0, fired: false });
  useFrame((_, dt) => {
    const a = acc.current;
    if (a.fired || dt > 0.25) return;
    a.time += dt;
    a.frames += 1;
    if (a.time < 1) return;
    const meanMs = (a.time / a.frames) * 1000;
    a.badSeconds = meanMs > budgetMs ? a.badSeconds + 1 : 0;
    a.time = 0;
    a.frames = 0;
    if (a.badSeconds >= seconds) {
      a.fired = true;
      onSustainedMiss();
    }
  });
  return null;
}

/**
 * The 3D hero. DPR capped, demand-driven frames (continuous only while an
 * effect animates), nothing at all while off screen, adaptive quality via
 * PerformanceMonitor (bloom dropped first), hand-over to 2D after 20 s of
 * sustained frame-budget misses or on a lost WebGL context.
 */
export const Body3D = memo(function Body3D({ sex, state, selected, onSelect, reducedMotion, active, onFallback }: Props) {
  const [quality, setQuality] = useState<'high' | 'low'>('high');
  const animate = active && !reducedMotion && (state.glitch > 0 || state.pulse > 0);

  return (
    <Canvas
      dpr={[1, 1.5]}
      frameloop={!active ? 'never' : animate ? 'always' : 'demand'}
      camera={{ position: [0, 0.15, 2.6], fov: 35 }}
      gl={{ antialias: quality === 'high', alpha: true, powerPreference: 'low-power' }}
      onCreated={({ gl }) => {
        gl.setClearColor(0x000000, 0);
        gl.domElement.addEventListener('webglcontextlost', (e) => {
          e.preventDefault();
          onFallback();
        });
      }}
      onPointerMissed={() => onSelect(null)}
      style={{ touchAction: 'pan-y' }}
    >
      <PerformanceMonitor bounds={() => [30, 60]} onDecline={() => setQuality('low')} onIncline={() => setQuality('high')} />
      <FrameBudget budgetMs={33} seconds={20} onSustainedMiss={onFallback} />
      <ambientLight intensity={0.2} />
      <Body sex={sex} state={state} selected={selected} onSelect={onSelect} reducedMotion={reducedMotion} active={active} />
      <OrbitControls enablePan={false} enableZoom={false} minPolarAngle={Math.PI / 2.6} maxPolarAngle={Math.PI / 1.7} autoRotate={active && !reducedMotion} autoRotateSpeed={0.6} makeDefault />
      {quality === 'high' && (
        <EffectComposer multisampling={0}>
          <Bloom luminanceThreshold={0.55} luminanceSmoothing={0.3} intensity={0.9} mipmapBlur />
        </EffectComposer>
      )}
    </Canvas>
  );
});
