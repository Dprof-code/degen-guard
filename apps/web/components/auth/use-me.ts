'use client';

import { useQuery } from '@tanstack/react-query';

import { getMe } from '@/lib/auth-api';

export const ME_KEY = ['me'] as const;

/** The signed-in account; `data` is null for a guest. */
export const useMe = () => useQuery({ queryKey: ME_KEY, queryFn: getMe, staleTime: 60_000 });
