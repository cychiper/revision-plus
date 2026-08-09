'use client';

import { useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';

/** Confetti — decorative particle burst. One-shot, auto-unmounts after
 *  `duration`. aria-hidden + pointer-events-none. Returns null when
 *  prefers-reduced-motion (the global CSS reset also clamps animation
 *  duration, but we short-circuit to render nothing). Pure Framer Motion,
 *  no library. Particles are 6-10px rounded squares, randomly colored from
 *  the passed palette (default celebration + tier colors). */

interface ConfettiProps {
  count: number;
  /** Origin of the burst, as a viewport-relative fraction (0..1) or 'top'
   *  for a screen-wide rain from the top edge. */
  origin?: { x: number; y: number } | 'top';
  colors?: string[];
  /** Whether particles fall downward (gravity). Default true for 'top',
   *  false for a radial burst. */
  fall?: boolean;
  /** Total animation duration in ms (default 800). */
  duration?: number;
}

const DEFAULT_COLORS = ['#EC4899', '#2563EB', '#0D9488', '#F59E0B'];

interface Particle {
  id: number;
  x: number; // horizontal offset in % of container
  y: number; // vertical start in % (for 'top' rain)
  drift: number; // horizontal drift in px
  fall: number; // vertical fall in px
  rotate: number; // rotation in deg
  size: number; // px
  color: string;
  delay: number; // ms
}

export default function Confetti({
  count,
  origin = { x: 0.5, y: 0.5 },
  colors = DEFAULT_COLORS,
  fall,
  duration = 800,
}: ConfettiProps) {
  const reduceMotion = useReducedMotion();
  const [visible, setVisible] = useState(true);

  const isTop = origin === 'top';
  const shouldFall = fall ?? isTop;

  // Generate particles once (lazy useState initializer — runs once on mount;
  // Math.random is impure so it cannot live in render or useMemo per React 19's
  // purity rule, but a lazy initializer is the sanctioned escape hatch).
  const [particles] = useState<Particle[]>(() =>
    Array.from({ length: count }, (_, i) => {
      if (isTop) {
        return {
          id: i,
          x: Math.random() * 100,
          y: -10 - Math.random() * 20,
          drift: (Math.random() - 0.5) * 80,
          fall: 80 + Math.random() * 40,
          rotate: Math.random() * 360,
          size: 6 + Math.random() * 4,
          color: colors[Math.floor(Math.random() * colors.length)],
          delay: Math.random() * 150,
        };
      }
      // Radial burst from the origin point.
      const angle = Math.random() * Math.PI * 2;
      const dist = 30 + Math.random() * 50;
      return {
        id: i,
        x: 0,
        y: 0,
        drift: Math.cos(angle) * dist,
        fall: Math.sin(angle) * dist,
        rotate: Math.random() * 360,
        size: 6 + Math.random() * 4,
        color: colors[Math.floor(Math.random() * colors.length)],
        delay: Math.random() * 80,
      };
    }),
  );

  if (reduceMotion) return null;
  if (!visible) return null;

  const containerStyle: React.CSSProperties = isTop
    ? { position: 'absolute', inset: 0, overflow: 'hidden', pointerEvents: 'none' }
    : {
        position: 'absolute',
        left: `${(origin as { x: number; y: number }).x * 100}%`,
        top: `${(origin as { x: number; y: number }).y * 100}%`,
        width: 0,
        height: 0,
        pointerEvents: 'none',
      };

  return (
    <div style={containerStyle} aria-hidden>
      {particles.map((p) => (
        <motion.span
          key={p.id}
          style={{
            position: 'absolute',
            left: isTop ? `${p.x}%` : 0,
            top: isTop ? `${p.y}%` : 0,
            width: p.size,
            height: p.size,
            borderRadius: 2,
            backgroundColor: p.color,
          }}
          initial={{ opacity: 1, x: 0, y: 0, rotate: 0 }}
          animate={{
            opacity: 0,
            x: shouldFall ? p.drift : p.drift,
            y: shouldFall ? p.fall : p.fall,
            rotate: p.rotate,
          }}
          transition={{
            duration: duration / 1000,
            delay: p.delay / 1000,
            ease: 'easeOut',
          }}
          onAnimationComplete={() => {
            // Unmount after the last particle finishes.
            if (p.id === count - 1) {
              // Defer to next tick so the exit isn't janky.
              setTimeout(() => setVisible(false), 0);
            }
          }}
        />
      ))}
    </div>
  );
}