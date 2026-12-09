import type { Metadata } from 'next';

import { GLOSSARY } from '@/lib/glossary';

export const metadata: Metadata = { title: 'Glossary' };

export default function GlossaryPage() {
  return (
    <>
      <h1 className="mt-6 text-4xl font-bold">Glossary</h1>
      <dl className="mt-6 space-y-6">
        {Object.entries(GLOSSARY).map(([id, { term, meaning }]) => (
          <div key={id} id={id} className="scroll-mt-4">
            <dt className="text-lg font-bold">{term}</dt>
            <dd className="max-w-prose">{meaning}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}
