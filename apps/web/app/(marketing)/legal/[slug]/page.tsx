import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { LEGAL } from '@/lib/legal';
import { PageHeader } from '@/components/ui/panel';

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
    <>
      <PageHeader
        title={<>{page.title}</>}
        description={<>Draft, last updated 9 December 2026.</>}
      />
      <div className="max-w-prose">
        <div className="mt-6 space-y-4">
          {page.paragraphs.map((text) => (
            <p key={text}>{text}</p>
          ))}
        </div>
      </div>
    </>
  );
}
