import { PolicyPage } from "@/components/layout/policy-page";
import { MoveProgress } from "@/components/progress/move-progress";
import { createPageMetadata } from "@/lib/site-metadata";

export const metadata = createPageMetadata({
  title: "Move your progress",
  description: "Carry your Bhalo progress to another address or browser.",
  path: "/move-progress",
  noIndex: true,
});

export default function MoveProgressPage() {
  return (
    <PolicyPage>
      <h1>Move your progress</h1>
      <MoveProgress />
    </PolicyPage>
  );
}
