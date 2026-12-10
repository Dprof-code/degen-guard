import { Bento } from '@/components/landing/bento';
import { BuildTabs } from '@/components/landing/build-tabs';
import { Hero } from '@/components/landing/hero';
import { Motion, SmoothScroll } from '@/components/landing/motion';
import { Scores } from '@/components/landing/scores';
import { Closing, Steps, Trust } from '@/components/landing/steps';
import { Strip } from '@/components/landing/strip';

/** The landing page: one ruled frame, each section divided by hairlines. */
export function GuestHome() {
  return (
    <Motion>
      <SmoothScroll />
      <div className="frame">
        <Hero />
        <Strip />
        <Scores />
        <Bento />
        <BuildTabs />
        <Steps />
        <Trust />
        <Closing />
      </div>
    </Motion>
  );
}
