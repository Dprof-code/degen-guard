import { ScoreScale } from '@/components/home/score-scale';
import { SCORE_COPY, type ScoreKind } from '@/lib/score-explainer';
import { GlowCell, Reveal } from './motion';
import { SectionHead } from './section-head';

const KINDS: ScoreKind[] = ['entry', 'safety', 'exitability'];

export function Scores() {
  return (
    <section aria-labelledby="scores" className="rule-b">
      <SectionHead
        id="scores"
        first="Three scores."
        second="Never blended into one."
        aside="A token can look good to enter and still be dangerous to hold. Keeping the scores apart shows that. The scales show how to read each one; they are not results."
      />
      <div className="divide-line grid lg:grid-cols-3 lg:divide-x">
        {KINDS.map((kind, index) => {
          const copy = SCORE_COPY[kind];
          return (
            <GlowCell
              key={kind}
              className="border-line border-b p-6 last:border-b-0 sm:p-8 lg:border-b-0"
            >
              <Reveal delay={index * 0.08} y={28}>
                <h3 className="display text-3xl">{copy.title}</h3>
                <p className="text-accent mt-2 font-semibold">{copy.question}</p>
                <p className="text-muted mt-3">{copy.meaning}</p>
                <div className="mt-6">
                  <ScoreScale kind={kind} />
                </div>
                <p className="text-muted border-line mt-6 border-t pt-4 text-sm">{copy.caveat}</p>
              </Reveal>
            </GlowCell>
          );
        })}
      </div>
    </section>
  );
}
