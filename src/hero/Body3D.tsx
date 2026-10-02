import { OrbitControls, PerformanceMonitor, useGLTF } from '@react-three/drei';
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { Bloom, EffectComposer } from '@react-three/postprocessing';
import { Component, memo, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as THREE from 'three';
import type { MuscleKey, Sex } from '@/domain/types';
import { bodyModelUrl, GLB_SHELL_NAME, muscleKeyOfMeshName } from './glbContract';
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
  /** Called when the frame budget is missed persistently or the GL context is lost; the parent swaps in the muscle list. */
  onFallback: () => void;
}

const BASE = '#1a7f8a';
const GLOW = '#fcee09';
const PULSE = '#ff0055';
const SHELL_FILL = '#07131a';
const SHELL_WIRE = '#1a7f8a';

interface Materials {
  regions: Record<MuscleKey, THREE.ShaderMaterial>;
  shellFill: THREE.Material;
  shellWire: THREE.Material;
}

type Select = (key: MuscleKey) => (e: ThreeEvent<MouseEvent>) => void;

/* ---------- Bundled model (primary) ---------- */

/**
 * The Blender-built body: one `body_shell` mesh plus a mesh per muscle key
 * (bilateral ones as `_L`/`_R`), drawn with the same materials as the
 * procedural figure. Node transforms are baked from the file as-is.
 */
function GlbBody({ sex, materials, select }: { sex: Sex; materials: Materials; select: Select }) {
  const { scene } = useGLTF(bodyModelUrl(sex));
  const parts = useMemo(() => {
    scene.updateMatrixWorld(true);
    const out: Array<{ name: string; key: MuscleKey | null; geometry: THREE.BufferGeometry; matrix: THREE.Matrix4 }> = [];
    scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const key = muscleKeyOfMeshName(o.name);
      if (o.name !== GLB_SHELL_NAME && key === null) return; // helper meshes, if any
      out.push({ name: o.name, key, geometry: m.geometry, matrix: o.matrixWorld.clone() });
    });
    return out;
  }, [scene]);

  return (
    <>
      {parts.map((p) =>
        p.key === null ? (
          <group key={p.name}>
            <mesh geometry={p.geometry} material={materials.shellFill} matrixAutoUpdate={false} matrix={p.matrix} />
            <mesh geometry={p.geometry} material={materials.shellWire} matrixAutoUpdate={false} matrix={p.matrix} />
          </group>
        ) : (
          <mesh key={p.name} geometry={p.geometry} material={materials.regions[p.key]} matrixAutoUpdate={false} matrix={p.matrix} onClick={select(p.key)} />
        ),
      )}
    </>
  );
}

/* ---------- Procedural figure (fallback when the model cannot load) ---------- */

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

function PartMesh({ part, material, onClick }: { part: Part; material: THREE.Material; onClick?: (e: ThreeEvent<MouseEvent>) => void }) {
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

function ProceduralBody({ sex, materials, select }: { sex: Sex; materials: Materials; select: Select }) {
  const { regions, frame } = useMemo(() => buildBody(sex), [sex]);
  return (
    <>
      {frame.parts.map((p, i) => (
        <group key={`f${i}`}>
          <PartMesh part={p} material={materials.shellFill} />
          <PartMesh part={p} material={materials.shellWire} />
        </group>
      ))}
      {regions.map((r) => (
        <group key={r.key}>
          {r.parts.map((p, i) => (
            <PartMesh key={i} part={p} material={materials.regions[r.key]} onClick={select(r.key)} />
          ))}
        </group>
      ))}
    </>
  );
}

/** A failed model load (missing file, corrupt GLB) falls back to the procedural figure instead of taking the whole view down. */
class ModelBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override componentDidCatch(error: Error) {
    console.warn('body model failed to load; using the procedural figure', error);
  }
  override render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

/* ---------- Shared materials, uniforms and animation ---------- */

function Body({ sex, state, selected, onSelect, reducedMotion, active }: Omit<Props, 'onFallback'>) {
  const materials = useMemo<Materials>(
    () => ({
      regions: Object.fromEntries(buildBody('M').regions.map((r) => [r.key, makeHologramMaterial({ base: BASE, glow: GLOW, pulse: PULSE })])) as Record<MuscleKey, THREE.ShaderMaterial>,
      // The shell: a dark, depth-writing fill (far-side regions are hidden by the body, which gives it a silhouette) under a faint wireframe hologram.
      shellFill: new THREE.MeshBasicMaterial({ color: SHELL_FILL, transparent: true, opacity: 0.92 }),
      // 25 k-triangle models make a dense wire; keep it faint so trained regions read first.
      shellWire: new THREE.MeshBasicMaterial({ color: SHELL_WIRE, wireframe: true, transparent: true, opacity: 0.09, depthWrite: false }),
    }),
    [],
  );
  const invalidate = useThree((s) => s.invalidate);

  useEffect(() => () => { Object.values(materials.regions).forEach((m) => m.dispose()); materials.shellFill.dispose(); materials.shellWire.dispose(); }, [materials]);

  useEffect(() => {
    for (const [key, m] of Object.entries(materials.regions) as Array<[MuscleKey, THREE.ShaderMaterial]>) {
      m.uniforms.uGlow!.value = state.glow[key];
      m.uniforms.uPulse!.value = reducedMotion ? state.pulse * 0.5 : state.pulse;
      m.uniforms.uGlitch!.value = reducedMotion ? 0 : state.glitch;
      m.uniforms.uSelected!.value = selected === key ? 1 : 0;
    }
    invalidate();
  }, [state, selected, reducedMotion, active, materials, invalidate]);

  // Time only advances when something animates (glitch or pulse), motion is allowed and the model is on screen.
  const animate = active && !reducedMotion && (state.glitch > 0 || state.pulse > 0);
  useFrame((_, dt) => {
    if (!animate) return;
    for (const m of Object.values(materials.regions)) m.uniforms.uTime!.value += dt;
    invalidate();
  });

  const select: Select = (key) => (e) => {
    e.stopPropagation();
    onSelect(selected === key ? null : key);
  };

  return (
    <group position={[0, -0.95, 0]}>
      <ModelBoundary fallback={<ProceduralBody sex={sex} materials={materials} select={select} />}>
        <Suspense fallback={<ProceduralBody sex={sex} materials={materials} select={select} />}>
          <GlbBody sex={sex} materials={materials} select={select} />
        </Suspense>
      </ModelBoundary>
    </group>
  );
}

/**
 * Sustained frame-budget monitor: the mean frame time over each rendered
 * second. A frame slower than a second is treated as idle time under the
 * demand loop (nothing was being drawn), anything faster counts, so a device
 * crawling at 3 fps (330 ms frames) does reach the threshold. `seconds`
 * consecutive seconds over `budgetMs` call `onSustainedMiss` once; a single
 * good second resets the count. drei's PerformanceMonitor is kept for quality
 * only: its `flipflops` counter increments on good batches too, so its
 * `onFallback` is not evidence of poor performance.
 */
const IDLE_GAP_S = 1;
function FrameBudget({ budgetMs, seconds, onSustainedMiss }: { budgetMs: number; seconds: number; onSustainedMiss: () => void }) {
  const acc = useRef({ time: 0, frames: 0, badSeconds: 0, fired: false });
  useFrame((_, dt) => {
    const a = acc.current;
    if (a.fired || dt > IDLE_GAP_S) return;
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
 * PerformanceMonitor (bloom dropped first), hand-over to the muscle list after 20 s of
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
