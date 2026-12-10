import type { Metadata } from 'next';

import { GLOSSARY } from '@/lib/glossary';
import { PageHeader } from '@/components/ui/panel';

export const metadata: Metadata = { title: 'Glossary' };

export default function GlossaryPage() {
  return (
    <>
      <PageHeader title="Glossary" />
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
