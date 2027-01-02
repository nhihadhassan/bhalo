import type { Metadata } from "next";
import type { ReactNode } from "react";
import { createPageMetadata } from "@/lib/site-metadata";

// Nothing is built ahead. This lets each review page be kept after its first
// visit, so it still opens offline; otherwise Next marks it as private.
export function generateStaticParams() {
  return [];
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ unitId: string }>;
}): Promise<Metadata> {
  const { unitId } = await params;

  return createPageMetadata({
    title: "Unit Review",
    description: "Review the phrases and ideas from a completed unit.",
    path: `/unit-review/${unitId}`,
    noIndex: true,
  });
}

export default function UnitReviewIdLayout({ children }: { children: ReactNode }) {
  return children;
}
