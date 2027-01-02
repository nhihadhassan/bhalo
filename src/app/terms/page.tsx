import type { Metadata } from "next";
import Link from "next/link";
import { PolicyPage } from "@/components/layout/policy-page";
import { CLERK_KEY } from "@/lib/account-config";

const hasAccounts = CLERK_KEY !== null;

export const metadata: Metadata = {
  title: "Terms",
  description: "The terms for using Bhalo.",
  alternates: { canonical: "/terms" },
};

export default function TermsPage() {
  return (
    <PolicyPage>
      <h1>Bhalo terms</h1>
      <p>Effective {hasAccounts ? "January 2, 2027" : "December 22, 2026"}</p>
      <p>Bhalo is a free language-learning app run by one person, Nhihad Hassan, in Ontario, Canada. By using it, you agree to these terms.</p>
      <h2>For learning</h2>
      <p>Lessons, translations and pronunciation can contain mistakes, and usage differs between regions and families. Computer voices can mispronounce words. Do not rely on Bhalo for medical, legal, immigration or other important translations. It does not provide a recognized qualification.</p>
      <h2>Your progress</h2>
      <p>{hasAccounts ? "Without an account, progress" : "Progress"} is saved only in your browser. Clearing browser data, changing devices or using private browsing can erase it, and we cannot recover it.</p>
      {hasAccounts && (
        <>
          <h2>Accounts</h2>
          <p>An account is free and optional, and the number of places is limited. Keep your password to yourself. You can delete your account at any time. We may close one that harms the site or other people. Keep a backup file of any progress you could not bear to lose.</p>
        </>
      )}
      <h2>Fair use</h2>
      <p>Do not attack or overload the site, or use it for anything illegal.</p>
      <h2>Content</h2>
      <p>The project&apos;s code is released under the MIT License. Songs and services linked from Bhalo belong to their owners.</p>
      <h2>Availability</h2>
      <p>Bhalo is provided as is. It may change, stop working or close. Nothing here removes rights you have by law.</p>
      <h2>Changes and contact</h2>
      <p>If these terms change, the date at the top will change too. Questions or corrections: <a href="mailto:privacy@nhihadhassan.ca">privacy@nhihadhassan.ca</a>. See also the <Link href="/privacy">privacy page</Link>.</p>
    </PolicyPage>
  );
}
