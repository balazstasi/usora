"use client";

import { Home } from "@/components/Home";
import { Onboarding } from "@/components/Onboarding";
import { Loading } from "@/components/ui";
import { useUsora } from "@/hooks/useUsora";

export default function Page() {
  const me = useUsora();
  if (!me.ready) return <Loading />;
  return me.authenticated ? <Home /> : <Onboarding />;
}
