import type { ReactNode } from 'react';

import { Reveal } from './motion';

/** A section opener: a two-tone headline on the left, one line of context on the right. */
export function SectionHead({
  id,
  first,
  second,
  aside,
}: {
  id: string;
  first: string;
  second: string;
  aside: ReactNode;
}) {
  return (
    <div className="rule-b grid items-end gap-6 px-6 py-12 sm:px-10 sm:py-16 lg:grid-cols-[1.25fr_1fr]">
      <Reveal>
        <h2 id={id} className="display text-[clamp(2rem,4.2vw,3.4rem)]">
          {first}
          <br />
          <span className="soft">{second}</span>
        </h2>
      </Reveal>
      <Reveal delay={0.1}>
        <p className="text-muted max-w-md lg:ml-auto">{aside}</p>
      </Reveal>
    </div>
  );
}
