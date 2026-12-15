import { domAnimation, LazyMotion, MotionConfig } from 'motion/react';
import * as m from 'motion/react-m';
import type { ReactNode } from 'react';

/**
 * The app's one animation: content slides up a little as it arrives. Opacity stays at 1, so text is readable
 * throughout, and nothing moves for people who ask for reduced motion. LazyMotion keeps the library small.
 */
export function SlideUp({ children, className, distance = 8 }: { children: ReactNode; className?: string; distance?: number }) {
  return (
    <LazyMotion features={domAnimation}>
      <MotionConfig reducedMotion="user">
        <m.div className={className} initial={{ y: distance }} animate={{ y: 0 }} transition={{ duration: 0.35, ease: 'easeOut' }}>
          {children}
        </m.div>
      </MotionConfig>
    </LazyMotion>
  );
}
