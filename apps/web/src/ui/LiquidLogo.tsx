import { LiquidMetal } from '@paper-design/shaders-react';
import { useMediaQuery } from './useMediaQuery';

/** The animated mark on the sign-in pages. Loaded lazily, and held still for people who ask for reduced motion. */
export default function LiquidLogo() {
  const still = useMediaQuery('(prefers-reduced-motion: reduce)');
  return <LiquidMetal shape="diamond" colorBack="#00000000" colorTint="#8fb0ff" speed={still ? 0 : 0.6} scale={0.75} style={{ width: 112, height: 112 }} />;
}
