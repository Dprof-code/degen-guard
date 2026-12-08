import type { z } from 'zod';

type Path = readonly PropertyKey[];

export type Read<T> = { ok: true; data: T; problems: string[] } | { ok: false; problems: string[] };

const isContainer = (value: unknown): value is Record<PropertyKey, unknown> =>
  typeof value === 'object' && value !== null;

function valueAt(root: unknown, path: Path): unknown {
  return path.reduce<unknown>((node, key) => (isContainer(node) ? node[key] : undefined), root);
}

function blank(root: unknown, path: Path) {
  const key = path.at(-1);
  const parent = valueAt(root, path.slice(0, -1));
  if (key !== undefined && key !== '__proto__' && isContainer(parent)) parent[key] = null;
}

/** Removes the list rows (objects or tuples) that contain the given paths. */
function dropRows(root: unknown, paths: Path[]) {
  const doomed = new Map<unknown[], Set<number>>();
  for (const path of paths) {
    for (let depth = path.length; depth > 0; depth--) {
      const index = path[depth - 1];
      const list = valueAt(root, path.slice(0, depth - 1));
      if (typeof index !== 'number' || !Array.isArray(list) || !isContainer(list[index])) continue;
      const rows = doomed.get(list) ?? new Set<number>();
      doomed.set(list, rows.add(index));
      break;
    }
  }
  for (const [list, rows] of doomed) {
    for (const index of [...rows].sort((a, b) => b - a)) list.splice(index, 1);
  }
}

/**
 * Validates a provider response, keeping as much as can be trusted: a bad field
 * becomes `null` (missing), and a list row that is still unreadable is dropped.
 * `problems` names fields only, never their values.
 */
export function readResponse<S extends z.ZodType>(schema: S, body: unknown): Read<z.output<S>> {
  const first = schema.safeParse(body);
  if (first.success) return { ok: true, data: first.data, problems: [] };

  const problems = first.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.code}`);
  const copy = structuredClone(body);

  for (const issue of first.error.issues) blank(copy, issue.path);
  const second = schema.safeParse(copy);
  if (second.success) return { ok: true, data: second.data, problems };

  dropRows(
    copy,
    second.error.issues.map((issue) => issue.path),
  );
  const third = schema.safeParse(copy);
  return third.success ? { ok: true, data: third.data, problems } : { ok: false, problems };
}
