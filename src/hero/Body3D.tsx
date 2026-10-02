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
  reducedMotion: boolean;
  /** Called when the frame budget is missed persistently; the parent swaps in the 2D map. */
  onFallback: () => void;
}

const BASE = '#1a7f8a';
const GLOW = '#fcee09';
const PULSE = '#ff0055';
const FRAME_COLOR = '#2a2f3a';

function PartMesh({ part, material, onClick }: { part: Part; material: THREE.Material; onClick?: (e: ThreeEvent<MouseEvent>) => void }) {
  const positions: Array<[number, number, number]> = part.mirror ? [part.pos, [-part.pos[0], part.pos[1], part.pos[2]]] : [part.pos];
  return (
    <>
      {positions.map((pos, i) => (
        <mesh key={i} position={pos} scale={part.radii} rotation={[0, 0, (part.tiltZ ?? 0) * (pos[0] < 0 ? -1 : 1)]} material={material} {...(onClick ? { onClick } : {})}>
          <sphereGeometry args={[1, 24, 16]} />
        </mesh>
      ))}
    </>
  );
}

function Body({ sex, state, selected, onSelect, reducedMotion }: Omit<Props, 'onFallback'>) {
  const { regions, frame } = useMemo(() => buildBody(sex), [sex]);
  const materials = useMemo(() => Object.fromEntries(regions.map((r) => [r.key, makeHologramMaterial({ base: BASE, glow: GLOW, pulse: PULSE })])) as Record<MuscleKey, THREE.ShaderMaterial>, [regions]);
  const frameMaterial = useMemo(() => makeHologramMaterial({ base: FRAME_COLOR, glow: FRAME_COLOR, pulse: PULSE, opacity: 0.7 }), []);
  const invalidate = useThree((s) => s.invalidate);

  useEffect(() => () => { Object.values(materials).forEach((m) => m.dispose()); frameMaterial.dispose(); }, [materials, frameMaterial]);

  useEffect(() => {
    for (const r of regions) {
      const m = materials[r.key];
      m.uniforms.uGlow!.value = state.glow[r.key];
      m.uniforms.uPulse!.value = reducedMotion ? state.pulse * 0.5 : state.pulse;
      m.uniforms.uGlitch!.value = reducedMotion ? 0 : state.glitch;
      m.uniforms.uSelected!.value = selected === r.key ? 1 : 0;
    }
    frameMaterial.uniforms.uGlitch!.value = reducedMotion ? 0 : state.glitch;
    invalidate();
  }, [state, selected, reducedMotion, regions, materials, frameMaterial, invalidate]);

  // Time only advances when something animates (glitch or pulse) and motion is allowed.
  const animate = !reducedMotion && (state.glitch > 0 || state.pulse > 0);
  useFrame((_, dt) => {
    if (!animate) return;
    for (const m of [...Object.values(materials), frameMaterial]) m.uniforms.uTime!.value += dt;
    invalidate();
  });

  return (
    <group position={[0, -0.95, 0]}>
      {frame.parts.map((p, i) => <PartMesh key={`f${i}`} part={p} material={frameMaterial} />)}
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
 * The 3D hero. DPR capped, demand-driven frames (continuous only while an
 * effect animates), adaptive quality via PerformanceMonitor, bloom dropped
 * first; persistent misses hand over to the 2D map.
 */
export const Body3D = memo(function Body3D({ sex, state, selected, onSelect, reducedMotion, onFallback }: Props) {
  const [quality, setQuality] = useState<'high' | 'low'>('high');
  const misses = useRef(0);
  const animate = !reducedMotion && (state.glitch > 0 || state.pulse > 0);

  return (
    <Canvas
      dpr={[1, 1.5]}
      frameloop={animate ? 'always' : 'demand'}
      camera={{ position: [0, 0.15, 2.6], fov: 35 }}
      gl={{ antialias: quality === 'high', alpha: true, powerPreference: 'low-power' }}
      onCreated={({ gl }) => gl.setClearColor(0x000000, 0)}
      onPointerMissed={() => onSelect(null)}
      style={{ touchAction: 'pan-y' }}
    >
      <PerformanceMonitor
        bounds={() => [30, 60]}
        flipflops={3}
        onDecline={() => setQuality('low')}
        onIncline={() => setQuality('high')}
        onFallback={() => {
          misses.current += 1;
          if (misses.current >= 2) onFallback();
          else setQuality('low');
        }}
      />
      <ambientLight intensity={0.2} />
      <Body sex={sex} state={state} selected={selected} onSelect={onSelect} reducedMotion={reducedMotion} />
      <OrbitControls enablePan={false} enableZoom={false} minPolarAngle={Math.PI / 2.6} maxPolarAngle={Math.PI / 1.7} autoRotate={!reducedMotion} autoRotateSpeed={0.6} makeDefault />
      {quality === 'high' && (
        <EffectComposer multisampling={0}>
          <Bloom luminanceThreshold={0.55} luminanceSmoothing={0.3} intensity={0.9} mipmapBlur />
        </EffectComposer>
      )}
    </Canvas>
  );
});
