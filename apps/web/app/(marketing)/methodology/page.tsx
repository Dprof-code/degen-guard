import type { Metadata } from 'next';

import { v1 } from '@degenguard/scoring';

import { describeMethodology } from '@/lib/methodology';
import { PageHeader } from '@/components/ui/panel';

export const metadata: Metadata = { title: 'How scores are worked out' };

const NAMES = { entry: 'Entry', safety: 'Safety', exitability: 'Exitability' } as const;

export default function MethodologyPage() {
  const m = describeMethodology(v1);
  return (
    <>
      <PageHeader title="How scores are worked out" />
      <div className="max-w-3xl">
        <p className="mt-2 max-w-prose">
          Version <strong>{m.version}</strong>. This page is built from the same settings the
          scoring uses, so it always matches. Scores describe current data. They are indicators, not
          predictions, and the three are never merged into one number.
        </p>
        <p className="mt-2 max-w-prose">
          If less than {String(m.minCoveragePct)}% of the data behind a score is available, we show
          “Not enough data” instead of a number. Missing data is never counted as zero.
        </p>

        {m.scores.map((score) => (
          <section key={score.kind} aria-labelledby={`${score.kind}-h`} className="mt-10">
            <h2 id={`${score.kind}-h`} className="text-2xl font-bold">
              {NAMES[score.kind]}
            </h2>
            <ul className="mt-3 space-y-4">
              {score.factors.map((factor) => (
                <li key={factor.code}>
                  <p className="font-semibold">
                    {factor.name}: {String(factor.weightPct)}% of the score
                  </p>
                  <p className="text-muted text-sm">
                    Made from{' '}
                    {factor.inputs.map((i) => `${i.name} (${String(i.weightPct)}%)`).join(', ')}.
                  </p>
                </li>
              ))}
            </ul>
          </section>
        ))}

        <section aria-labelledby="caps-h" className="mt-10">
          <h2 id="caps-h" className="text-2xl font-bold">
            Risks that cap a score
          </h2>
          <p className="mt-2 max-w-prose">
            Strong momentum can never hide a serious risk. These limits apply whatever the other
            numbers say.
          </p>
          <ul className="mt-3 list-disc space-y-1 pl-5">
            {m.caps.map((cap) => (
              <li key={cap.when}>
                <strong>{cap.when}.</strong> {cap.effect}
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="flags-h" className="mt-10">
          <h2 id="flags-h" className="text-2xl font-bold">
            Where warnings start
          </h2>
          <ul className="mt-3 list-disc space-y-1 pl-5">
            {m.flags.map((flag) => (
              <li key={flag.label}>
                {flag.label}: {flag.value}
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="labels-h" className="mt-10">
          <h2 id="labels-h" className="text-2xl font-bold">
            What the words mean
          </h2>
          <div className="overflow-x-auto">
            <table className="mt-3 w-full text-left text-sm">
              <caption className="sr-only">Score bands and their labels</caption>
              <thead className="text-muted">
                <tr>
                  <th scope="col" className="py-2 pr-3 font-medium">
                    Score from
                  </th>
                  <th scope="col" className="py-2 pr-3 font-medium">
                    Entry
                  </th>
                  <th scope="col" className="py-2 pr-3 font-medium">
                    Safety
                  </th>
                  <th scope="col" className="py-2 font-medium">
                    Exitability
                  </th>
                </tr>
              </thead>
              <tbody>
                {m.bands.map((band) => (
                  <tr key={band.from} className="border-line border-t">
                    <td className="py-2 pr-3 tabular-nums">{String(band.from)}</td>
                    <td className="py-2 pr-3">{band.labels.entry}</td>
                    <td className="py-2 pr-3">{band.labels.safety}</td>
                    <td className="py-2">{band.labels.exitability}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </>
  );
}
