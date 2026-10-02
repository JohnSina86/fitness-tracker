import { useTranslation } from 'react-i18next';
import type { MuscleKey, Sex } from '@/domain/types';
import { buildBody, type Part, type Side } from './regionMap';
import type { BodyVisualState } from './Body3D';

interface Props {
  sex: Sex;
  state: BodyVisualState;
  selected: MuscleKey | null;
  onSelect: (key: MuscleKey | null) => void;
}

/**
 * 2D fallback: front and back silhouettes projected from the same region map
 * (X/Y of each part), so keys and shapes match the 3D body. No motion.
 */
export function BodyMap2D({ sex, state, selected, onSelect }: Props) {
  const { t } = useTranslation();
  const { regions, frame } = buildBody(sex);
  const views: Array<{ side: Side; label: string; flip: number }> = [
    { side: 'front', label: t('hero.front'), flip: 1 },
    { side: 'back', label: t('hero.back'), flip: -1 },
  ];
  const sx = 150; // px per metre
  const toX = (x: number, flip: number) => 130 + x * flip * sx;
  const toY = (y: number) => 290 - y * sx;

  const ellipses = (p: Part, flip: number, props: React.SVGProps<SVGEllipseElement>) =>
    (p.mirror ? [p.pos[0], -p.pos[0]] : [p.pos[0]]).map((x, i) => (
      <ellipse key={i} cx={toX(x, flip)} cy={toY(p.pos[1])} rx={p.radii[0] * sx} ry={p.radii[1] * sx} transform={p.tiltZ ? `rotate(${(-p.tiltZ * 180) / Math.PI * (x < 0 ? -1 : 1)} ${toX(x, flip)} ${toY(p.pos[1])})` : undefined} {...props} />
    ));

  return (
    <div className="row" style={{ justifyContent: 'center', gap: 8 }}>
      {views.map((v) => (
        <svg key={v.side} viewBox="0 0 260 300" width="48%" role="img" aria-label={v.label} style={{ maxWidth: 220 }}>
          <title>{v.label}</title>
          {frame.parts.map((p, i) => ellipses(p, v.flip, { key: `f${i}`, fill: 'none', stroke: 'var(--ui-border-muted)', strokeWidth: 1 }))}
          {regions
            .filter((r) => r.side === 'both' || r.side === v.side)
            .map((r) => {
              const g = state.glow[r.key];
              return r.parts.map((p, i) =>
                ellipses(p, v.flip, {
                  key: `${r.key}${i}`,
                  fill: g > 0 ? 'var(--ui-accent)' : 'var(--ui-cyan)',
                  fillOpacity: 0.08 + 0.7 * g,
                  stroke: selected === r.key ? 'var(--ui-cyan)' : 'var(--ui-border-muted)',
                  strokeWidth: selected === r.key ? 2 : 1,
                  style: { cursor: 'pointer' },
                  onClick: () => onSelect(selected === r.key ? null : r.key),
                  tabIndex: 0,
                  onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') onSelect(selected === r.key ? null : r.key); },
                  'aria-label': t(`muscles.${r.key}`),
                  role: 'button',
                }),
              );
            })}
          <text x="130" y="296" textAnchor="middle" fill="var(--ui-text-muted)" fontSize="11">{v.label}</text>
        </svg>
      ))}
    </div>
  );
}
