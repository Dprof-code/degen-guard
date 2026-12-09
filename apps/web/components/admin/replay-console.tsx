'use client';

import type { ReplayRunView, ScenarioInfo } from '@degenguard/validation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { useMe } from '@/components/auth/use-me';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ApiError } from '@/lib/api';
import { ERROR_COPY } from '@/lib/errors';
import { listRuns, listScenarios, purgeReplay, startReplay, stopReplay } from '@/lib/replay-api';

const RUNS_KEY = ['admin', 'replay', 'runs'] as const;
/** The worker moves a run from starting to running within seconds. */
const RUNS_POLL_MS = 3_000;

const STATUS_COPY: Record<ReplayRunView['status'], string> = {
  STARTING: 'Starting',
  RUNNING: 'Playing',
  STOPPED: 'Stopped',
  FAILED: 'Failed',
};

const failure = (error: unknown) =>
  error instanceof ApiError ? ERROR_COPY[error.code] : ERROR_COPY.ERR_INTERNAL;

export function ReplayConsole() {
  const { data: me, isPending } = useMe();
  if (isPending) return <p className="text-muted mt-6">Loading…</p>;
  if (me?.user.role !== 'admin') {
    return <p className="mt-6">Only admins can use the replay console.</p>;
  }
  return <Console />;
}

function Console() {
  const queryClient = useQueryClient();
  const scenarios = useQuery({
    queryKey: ['admin', 'replay', 'scenarios'],
    queryFn: listScenarios,
  });
  const runs = useQuery({ queryKey: RUNS_KEY, queryFn: listRuns, refetchInterval: RUNS_POLL_MS });
  const refresh = () => queryClient.invalidateQueries({ queryKey: RUNS_KEY });

  const stop = useMutation({ mutationFn: stopReplay, onSuccess: refresh });
  const purge = useMutation({ mutationFn: purgeReplay, onSuccess: refresh });
  const active = runs.data?.find((r) => r.status === 'STARTING' || r.status === 'RUNNING');
  const error = stop.error ?? purge.error;

  return (
    <div className="mt-6 space-y-8">
      {error && (
        <p role="alert" className="text-critical-fg">
          {failure(error)}
        </p>
      )}

      <section aria-labelledby="scenarios">
        <h2 id="scenarios" className="font-display text-xl font-bold">
          Scenarios
        </h2>
        {active && (
          <p className="text-muted mt-1">
            A replay is {active.status === 'STARTING' ? 'starting' : 'playing'}. Stop it to start
            another.
          </p>
        )}
        {scenarios.isError && <p className="text-critical-fg mt-2">{failure(scenarios.error)}</p>}
        <ul className="mt-3 space-y-4">
          {scenarios.data?.map((scenario) => (
            <ScenarioCard
              key={scenario.name}
              scenario={scenario}
              disabled={active !== undefined}
              onStarted={refresh}
            />
          ))}
        </ul>
      </section>

      <section aria-labelledby="runs">
        <h2 id="runs" className="font-display text-xl font-bold">
          Runs
        </h2>
        {runs.data?.length === 0 && <p className="text-muted mt-2">No runs yet.</p>}
        <ul className="mt-3 space-y-3">
          {runs.data?.map((run) => (
            <RunRow
              key={run.id}
              run={run}
              busy={stop.isPending || purge.isPending}
              onStop={() => {
                stop.mutate(run.id);
              }}
              onPurge={() => {
                purge.mutate(run.id);
              }}
            />
          ))}
        </ul>
      </section>
    </div>
  );
}

export function ScenarioCard({
  scenario,
  disabled,
  onStarted,
}: {
  scenario: ScenarioInfo;
  disabled: boolean;
  onStarted: () => unknown;
}) {
  const [speed, setSpeed] = useState(String(Math.min(scenario.speed, 20)));
  const [target, setTarget] = useState('');
  const start = useMutation({
    mutationFn: () =>
      startReplay(scenario.name, {
        speed: Number(speed),
        ...(target.trim() ? { targetUserId: target.trim() } : {}),
      }),
    onSuccess: onStarted,
  });
  const speedOk = Number(speed) >= 1 && Number(speed) <= 20;

  return (
    <li className="border-line rounded-lg border p-4">
      <h3 className="font-semibold">{scenario.name}</h3>
      {scenario.description && <p className="text-muted mt-1">{scenario.description}</p>}
      <form
        className="mt-3 flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          start.mutate();
        }}
      >
        <label className="block">
          <span className="text-sm">Speed (1 to 20)</span>
          <Input
            type="number"
            min={1}
            max={20}
            step="any"
            value={speed}
            aria-invalid={!speedOk}
            onChange={(e) => {
              setSpeed(e.target.value);
            }}
            className="w-28"
          />
        </label>
        <label className="block min-w-60 flex-1">
          <span className="text-sm">Send alerts to (user id, empty for you)</span>
          <Input
            value={target}
            onChange={(e) => {
              setTarget(e.target.value);
            }}
          />
        </label>
        <Button type="submit" disabled={disabled || !speedOk || start.isPending}>
          Start replay
        </Button>
      </form>
      {start.isError && (
        <p role="alert" className="text-critical-fg mt-2">
          {failure(start.error)}
        </p>
      )}
    </li>
  );
}

export function RunRow({
  run,
  busy,
  onStop,
  onPurge,
}: {
  run: ReplayRunView;
  busy: boolean;
  onStop: () => void;
  onPurge: () => void;
}) {
  const playing = run.status === 'STARTING' || run.status === 'RUNNING';
  return (
    <li className="border-line rounded-lg border p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-semibold">
            {run.scenario} <span className="text-muted font-normal">at {run.speed}×</span>
          </p>
          <p className="text-muted text-sm">
            {STATUS_COPY[run.status]}, started {new Date(run.startedAt).toLocaleString()}
            {run.purgedAt && ', data removed'}
          </p>
          {run.simMint && <p className="text-muted text-sm break-all">Token {run.simMint}</p>}
          {run.error && <p className="text-critical-fg text-sm">{run.error}</p>}
        </div>
        <div className="flex gap-2">
          {playing ? (
            <Button variant="quiet" disabled={busy} onClick={onStop}>
              Stop
            </Button>
          ) : (
            run.simMint &&
            !run.purgedAt && (
              <Button variant="quiet" disabled={busy} onClick={onPurge}>
                Remove its data
              </Button>
            )
          )}
        </div>
      </div>
    </li>
  );
}
