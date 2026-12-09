'use client';

import { useEffect, useState } from 'react';

import { relativeTime } from '@/lib/format';

/** "Data as of 14:02 (2 min ago)", in the reader's own time zone. */
export function AsOf({ at }: { at: string }) {
  // The time zone and "now" are only known in the browser.
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => {
      setNow(Date.now());
    };
    tick();
    const timer = setInterval(tick, 15_000);
    return () => {
      clearInterval(timer);
    };
  }, []);

  const clock = new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return (
    <time dateTime={at} title={at} className="text-muted text-sm">
      {now === null ? 'Data as of …' : `Data as of ${clock} (${relativeTime(at, now)})`}
    </time>
  );
}
