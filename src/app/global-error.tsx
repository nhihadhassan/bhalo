"use client";

import "./globals.css";
import ErrorScreen from "./error";

/** Replaces the root layout, so it has to supply the document itself. */
export default function GlobalError({ reset }: { reset: () => void }) {
  return (
    <html lang="en">
      <body className="font-sans antialiased">
        <ErrorScreen reset={reset} />
      </body>
    </html>
  );
}
