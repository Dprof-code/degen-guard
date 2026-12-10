'use client';

import Lenis from 'lenis';
import {
  animate,
  motion,
  MotionConfig,
  useInView,
  useMotionValue,
  useReducedMotion,
} from 'motion/react';
import { useEffect, useRef, type PointerEvent, type ReactNode } from 'react';

import { cn } from '@/lib/cn';

/** Every animation under here follows the person's reduced-motion setting. */
export function Motion({ children }: { children: ReactNode }) {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
}

/** Smooth wheel scrolling for the landing page only; off when motion is reduced. */
export function SmoothScroll() {
  const reduce = useReducedMotion();
  useEffect(() => {
    if (reduce) return;
    const lenis = new Lenis({ duration: 1.05, wheelMultiplier: 0.95 });
    let frame = 0;
    const tick = (time: number) => {
      lenis.raf(time);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      lenis.destroy();
    };
  }, [reduce]);
  return null;
}

/** Fades and lifts into place the first time it scrolls into view. */
export function Reveal({
  children,
  delay = 0,
  y = 22,
  className,
  as = 'div',
}: {
  children: ReactNode;
  delay?: number;
  y?: number;
  className?: string;
  as?: 'div' | 'li' | 'section';
}) {
  const Tag = motion[as];
  return (
    <Tag
      className={className}
      initial={{ opacity: 0, y, filter: 'blur(6px)' }}
      whileInView={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
      viewport={{ once: true, margin: '0px 0px -12% 0px' }}
      transition={{ duration: 0.7, delay, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </Tag>
  );
}

/** Sets --mx and --my to the pointer position inside the element, for the glow. */
export function glowHandlers() {
  return {
    onPointerMove(event: PointerEvent<HTMLElement>) {
      const box = event.currentTarget.getBoundingClientRect();
      event.currentTarget.style.setProperty('--mx', `${String(event.clientX - box.left)}px`);
      event.currentTarget.style.setProperty('--my', `${String(event.clientY - box.top)}px`);
    },
  };
}

/** A cell that glows under the pointer. */
export function GlowCell({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn('cell', className)} {...glowHandlers()}>
      {children}
    </div>
  );
}

/** Counts up to a whole number the first time it is seen. */
export function CountUp({ to, className }: { to: number; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const seen = useInView(ref, { once: true, margin: '0px 0px -10% 0px' });
  const value = useMotionValue(0);
  const reduce = useReducedMotion();

  useEffect(() => {
    const node = ref.current;
    if (!node || reduce) return;
    // The page is sent with the real number; after it loads, the count starts from zero.
    node.textContent = '0';
    const unsubscribe = value.on('change', (latest) => {
      node.textContent = String(Math.round(latest));
    });
    if (seen) {
      const controls = animate(value, to, { duration: 1.4, ease: [0.22, 1, 0.36, 1] });
      return () => {
        controls.stop();
        unsubscribe();
      };
    }
    return unsubscribe;
  }, [seen, to, value, reduce]);

  return (
    <span ref={ref} className={cn('num', className)}>
      {to}
    </span>
  );
}
