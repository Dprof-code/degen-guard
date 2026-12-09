'use client';

import { useState, type SyntheticEvent } from 'react';

import { ApiError } from '@/lib/api';
import { startEmail, verifyEmail } from '@/lib/auth-api';
import { cn } from '@/lib/cn';
import { Button } from '../ui/button';
import { Input } from '../ui/input';

type Props = {
  link?: boolean;
  /** Taller fields and a full-width pill button, for the sign-in page. */
  wide?: boolean;
  onDone: (result?: { isNewUser: boolean }) => void;
};

export function EmailCodeForm({ link = false, wide = false, onDone }: Props) {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setProblem(null);
    try {
      await work();
    } catch (error) {
      setProblem(error instanceof ApiError ? error.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  }

  const sendCode = (event: SyntheticEvent) => {
    event.preventDefault();
    void run(async () => {
      await startEmail(email.trim(), link);
      setStep('code');
    });
  };

  const checkCode = (event: SyntheticEvent) => {
    event.preventDefault();
    void run(async () => {
      onDone(await verifyEmail(email.trim(), code.trim(), link));
    });
  };

  return (
    <form onSubmit={step === 'email' ? sendCode : checkCode} noValidate className="space-y-3">
      <div>
        <label htmlFor="email" className="font-semibold">
          Email address
        </label>
        <Input
          id="email"
          type="email"
          inputMode="email"
          autoComplete="email"
          value={email}
          onChange={(event) => {
            setEmail(event.target.value);
          }}
          readOnly={step === 'code'}
          className={cn('mt-1', wide && 'min-h-12 rounded-xl')}
        />
      </div>
      {step === 'code' && (
        <div>
          <label htmlFor="code" className="font-semibold">
            6-digit code
          </label>
          <p className="text-muted text-sm">
            We sent it to {email.trim()}. It works for 10 minutes.
          </p>
          <Input
            id="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={code}
            onChange={(event) => {
              setCode(event.target.value.replace(/\D/g, ''));
            }}
            className={cn('mt-1 tracking-widest', wide && 'min-h-12 rounded-xl')}
          />
        </div>
      )}
      {problem && (
        <p role="alert" className="text-critical-fg font-semibold">
          {problem}
        </p>
      )}
      <div className={cn('flex flex-wrap gap-2', wide && 'flex-col')}>
        <Button
          type="submit"
          className={cn(wide && 'min-h-12 w-full rounded-full')}
          disabled={busy || email.trim() === '' || (step === 'code' && code.length !== 6)}
        >
          {step === 'email' ? 'Email me a code' : link ? 'Link this email' : 'Sign in'}
        </Button>
        {step === 'code' && (
          <Button
            variant="quiet"
            className={cn(wide && 'min-h-12 w-full rounded-full')}
            disabled={busy}
            onClick={() => {
              setStep('email');
              setCode('');
              setProblem(null);
            }}
          >
            Use another email
          </Button>
        )}
      </div>
    </form>
  );
}
