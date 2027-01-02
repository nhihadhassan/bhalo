"use client";

import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { accountsWorkAt } from "@/lib/account-config";
import { useOwner } from "@/lib/progress-store";
import { useOrigin } from "@/lib/use-origin";

const BackgroundSync = dynamic(() => import("@/components/account/background-sync"), {
  ssr: false,
});

/** Runs the sync on every page for signed-in learners, and nothing for guests. */
export function AccountRoot() {
  const origin = useOrigin();
  const owner = useOwner();
  const pathname = usePathname();
  // Clerk can't load offline, so it waits until this device has been online.
  const [hasBeenOnline, setHasBeenOnline] = useState(false);

  useEffect(() => {
    const update = () => navigator.onLine && setHasBeenOnline(true);

    update();
    window.addEventListener("online", update);
    return () => window.removeEventListener("online", update);
  }, []);

  // The account page runs its own.
  return accountsWorkAt(origin) && owner && hasBeenOnline && pathname !== "/account" ? (
    <BackgroundSync />
  ) : null;
}
