import type { QueryClient, QueryKey } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

/** A retry after a timeout must not wait on the stuck request: React Query reuses an unanswered one, so drop it first. */
export async function refetchFresh(client: QueryClient, queryKey: QueryKey, refetch: () => Promise<unknown>) {
  await client.cancelQueries({ queryKey });
  await refetch();
}

/** P-SKELETON: the longest a skeleton may show before the screen turns to its error state. */
export const SKELETON_LIMIT_MS = 10_000;

/**
 * `overdue` turns true once `loading` has lasted the limit, and false again when loading stops.
 * A new `subject` (say, a new search) or `restart` (a retry) starts a fresh limit while loading goes on.
 */
export function useSkeletonLimit(loading: boolean, subject: string | null = null, limitMs = SKELETON_LIMIT_MS) {
  const [overdue, setOverdue] = useState(false);
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (!loading) return;
    const timer = setTimeout(() => setOverdue(true), limitMs);
    return () => {
      clearTimeout(timer);
      setOverdue(false);
    };
  }, [loading, subject, round, limitMs]);
  return { overdue: loading && overdue, restart: () => setRound((r) => r + 1) };
}
