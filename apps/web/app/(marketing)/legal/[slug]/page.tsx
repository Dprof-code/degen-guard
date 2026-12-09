import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { LEGAL } from '@/lib/legal';

type Props = { params: Promise<{ slug: string }> };

export function generateStaticParams() {
  return Object.keys(LEGAL).map((slug) => ({ slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  return { title: LEGAL[slug]?.title ?? 'Not found' };
}

export default async function LegalPage({ params }: Props) {
  const { slug } = await params;
  const page = LEGAL[slug];
  if (!page) notFound();
  return (
    <div className="max-w-prose">
      <h1 className="mt-6 text-4xl font-bold">{page.title}</h1>
      <p className="text-muted mt-1 text-sm">Draft, last updated 9 December 2026.</p>
      <div className="mt-6 space-y-4">
        {page.paragraphs.map((text) => (
          <p key={text}>{text}</p>
        ))}
      </div>
    </div>
  );
}
