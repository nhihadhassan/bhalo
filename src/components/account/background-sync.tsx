"use client";

import { ClerkRoot } from "@/components/account/clerk-root";
import { SyncRunner } from "@/components/account/sync-runner";

export default function BackgroundSync() {
  return (
    <ClerkRoot>
      <SyncRunner />
    </ClerkRoot>
  );
}
