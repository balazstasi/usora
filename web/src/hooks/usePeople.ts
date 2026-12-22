"use client";

import { usePrivy } from "@privy-io/react-auth";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef } from "react";
import { useUsora } from "@/hooks/useUsora";
import type { Agreement } from "@/lib/agreements";
import { walletProof, type Profile } from "@/lib/profile";
import { walletClient } from "@/lib/wallet";

const post = async <T,>(path: string, body: unknown, token: string | null) => {
  const res = await fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
  const json = (await res.json()) as T & { ok: boolean; error?: string };
  if (!json.ok) throw new Error(json.error || "That didn’t work, try again.");
  return json;
};

/** My name and reminder settings. `profile` stays undefined while loading, or when the server has no database. */
export function useProfile() {
  const me = useUsora();
  const { user, getAccessToken } = usePrivy();
  const qc = useQueryClient();
  const { address, wallet } = me;
  const userId = user?.id;
  const email = user?.email?.address ?? user?.google?.email ?? null;

  const q = useQuery({
    queryKey: ["profile", userId, address],
    enabled: !!userId && !!address,
    staleTime: 5 * 60_000,
    retry: 1,
    queryFn: async () => (await post<{ profile: Profile }>("/api/me", { address }, await getAccessToken())).profile,
  });
  const profile = q.data;

  const save = useCallback(
    async (change: { name?: string; reminders?: boolean; sync?: boolean }) => {
      if (!address || !userId) throw new Error("Sign in first.");
      // A wallet from outside Usora has to say it's mine before my name shows up on it.
      const signature = change.name && profile && !profile.owned && wallet ? await (await walletClient(wallet)).signMessage({ message: walletProof(userId, address) }) : undefined;
      const saved = await post<{ profile: Profile }>("/api/me", { address, signature, ...change }, await getAccessToken());
      qc.setQueryData(["profile", userId, address], saved.profile);
      qc.invalidateQueries({ queryKey: ["people"] });
    },
    [address, userId, profile, wallet, getAccessToken, qc],
  );

  // The email was added or changed since the server last looked.
  const synced = useRef<string | null>(null);
  useEffect(() => {
    if (!profile || !email || profile.email === email || synced.current === email) return;
    synced.current = email;
    save({ sync: true }).catch(() => {});
  }, [profile, email, save]);

  return { profile, settled: !me.authenticated || q.isFetched, save };
}

export type Names = { lender: string | null; borrower: string | null; /** Goes into links I share. */ t: string | null };

/** Names of the people in these loans, by loan id. `t` comes from the link I opened, if any. */
export function usePeople(loans: Agreement[], t: string | null = null) {
  const { getAccessToken } = usePrivy();
  const { address } = useUsora();
  const { settled } = useProfile();
  const ids = [...new Set(loans.map((a) => a.id.toString()))].slice(0, 200);
  const q = useQuery({
    // Somebody joining a loan changes who's in it, so look again.
    queryKey: ["people", address, ids, t, loans.map((a) => a.lender + a.borrower).join()],
    enabled: settled && ids.length > 0,
    staleTime: 60_000,
    retry: 1,
    placeholderData: (old) => old,
    queryFn: async () => (await post<{ people: Record<string, Names> }>("/api/people", { ids, t }, await getAccessToken())).people,
  });
  return { people: q.data ?? {}, settled: q.isFetched || q.isError };
}
