import type { Metadata } from "next";
import { PolicyPage } from "@/components/layout/policy-page";
import { CLERK_KEY } from "@/lib/account-config";

const hasAccounts = CLERK_KEY !== null;

export const metadata: Metadata = {
  title: "Privacy",
  description: "What Bhalo stores, and which companies help run it.",
  alternates: { canonical: "/privacy" },
};

export default function PrivacyPage() {
  return (
    <PolicyPage>
      <h1>Bhalo privacy</h1>
      <p>Effective {hasAccounts ? "January 2, 2027" : "December 23, 2026"}</p>
      <p>Bhalo is a free language-learning app run by one person, Nhihad Hassan, in Ontario, Canada. You do not need an account. {hasAccounts ? "Without one, your learning progress stays in your browser and is not sent to us. With one, it is also saved in your account." : "Your learning progress stays in your browser and is not sent to us."}</p>
      <h2>What stays on your device</h2>
      <ul>
        <li>Completed lessons, streaks, points and practice days.</li>
        <li>Your mistakes, including answers you typed, so you can review them.</li>
        <li>What you are due to practise next.</li>
        <li>Your light or dark theme.</li>
        <li>Copies of pages and lessons, so parts of Bhalo work offline.</li>
      </ul>
      <p>Bhalo has no ads, no analytics and no tracking cookies.</p>
      {hasAccounts && (
        <>
          <h2>If you make an account</h2>
          <ul>
            <li>Your email address, your password if you set one, and details of your sign-ins are kept by <strong>Clerk</strong>, the company that runs our sign-in. We never see your password.</li>
            <li>Your progress is saved in our database: everything in the list above except your theme and the offline copies. That includes answers you typed. It is stored under a number from Clerk, not your email address.</li>
            <li>We use these only to sign you in and keep your devices in step. We do not sell or share them, or use them for advertising.</li>
            <li>Progress from before you signed in is added only if you say yes.</li>
            <li>While you are signed in, pages load Clerk&apos;s code and Clerk uses the cookies and browser storage it needs to keep you signed in. Cloudflare may check that a person, not a program, is signing up. Guests load nothing from either, except on the account page.</li>
            <li>Signing out takes your progress off that device. If your sign-in simply runs out, it stays there until you sign in again or remove it.</li>
          </ul>
          <p>On the account page you can download your data, or delete your account with everything saved in it. Deleting takes effect right away in our database. Copies in routine backups can last up to 30 days more.</p>
        </>
      )}
      <h2>Moving it</h2>
      <p>You can move your progress to another browser, or to a new Bhalo address, with a link, a code or a backup file. Your device makes these, and nothing is sent to us. Keep them private: anyone who has one can see your progress and the answers you typed.</p>
      <h2>Erasing it</h2>
      <p>You can reset one course or all courses in Settings. A backup copy of your progress may stay in the browser after a reset. To remove everything, clear this site&apos;s data in your browser. {hasAccounts ? "We cannot restore it. If you are signed in, a reset also clears that progress from your account and your other devices." : "We cannot restore it, because we never had a copy."}</p>
      <h2>Sound</h2>
      <p>Some words use recordings that come with Bhalo. Others use your browser&apos;s built-in voice. Some browsers and devices create that voice online, which means the text being read may go to the company that makes them. Bhalo does not use your microphone or camera.</p>
      <h2>Other companies</h2>
      <p><strong>Vercel</strong> hosts Bhalo and receives the ordinary technical details needed to deliver a web page, such as your IP address. It may process them outside Canada. {hasAccounts ? "For guests, Bhalo's lessons load nothing from other companies." : "Bhalo's pages do not load content from other companies."}</p>
      {hasAccounts && (
        <p><strong>Clerk</strong> runs sign-in and <strong>Supabase</strong> stores saved progress, only for people with an account. Both may process it outside Canada, where that country&apos;s laws apply.</p>
      )}
      <p>Links to Spotify, Apple Music and YouTube open only if you choose them. Those services then follow their own privacy policies.</p>
      <h2>Changes and contact</h2>
      <p>If this page changes, the date at the top will change too. Questions or complaints: <a href="mailto:privacy@nhihadhassan.ca">privacy@nhihadhassan.ca</a>. {hasAccounts ? "You can ask to see, correct or delete what we hold about you." : "We hold no account or progress records to look up."} You can also contact the <a href="https://www.priv.gc.ca/en/">Office of the Privacy Commissioner of Canada</a>.</p>
    </PolicyPage>
  );
}
