"use client";

import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

/** This page's web address, or null until the browser has taken over. */
export function useOrigin(): string | null {
  return useSyncExternalStore(
    subscribe,
    () => window.location.origin,
    () => null,
  );
}
