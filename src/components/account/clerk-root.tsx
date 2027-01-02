"use client";

import type { ReactNode } from "react";
import { ClerkProvider } from "@clerk/react";
import { CLERK_KEY } from "@/lib/account-config";

/**
 * Loads Clerk, in Bhalo's colours. Only the account page and signed-in
 * learners ever get here, so guests load nothing from Clerk.
 */
export function ClerkRoot({ children }: { children: ReactNode }) {
  return (
    <ClerkProvider
      publishableKey={CLERK_KEY!}
      telemetry={false}
      signInUrl="/account"
      signUpUrl="/account"
      afterSignOutUrl="/account"
      appearance={{
        variables: {
          colorPrimary: "var(--brand-primary)",
          colorPrimaryForeground: "#ffffff",
          colorBackground: "var(--surface)",
          colorForeground: "var(--foreground)",
          colorMutedForeground: "var(--ink-soft)",
          colorInput: "var(--background)",
          colorInputForeground: "var(--foreground)",
          colorNeutral: "var(--foreground)",
          fontFamily: "inherit",
          borderRadius: "0.9rem",
        },
        elements: {
          rootBox: { width: "100%" },
          cardBox: { width: "100%", boxShadow: "none" },
          formFieldInput: { minHeight: "2.75rem", fontSize: "1rem" },
          formButtonPrimary: { minHeight: "2.75rem" },
          // Deleting is on Bhalo's page, because it must remove progress too.
          profileSection__danger: { display: "none" },
        },
      }}
    >
      {children}
    </ClerkProvider>
  );
}
