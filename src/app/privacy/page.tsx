import type { Metadata } from "next";
import { PolicyPage } from "@/components/layout/policy-page";

export const metadata: Metadata = {
  title: "Privacy",
  description: "What Bhalo stores, and which companies help run it.",
  alternates: { canonical: "/privacy" },
};

export default function PrivacyPage() {
  return (
    <PolicyPage>
      <h1>Bhalo privacy</h1>
      <p>Effective December 23, 2026</p>
      <p>Bhalo is a free language-learning app run by one person, Nhihad Hassan, in Ontario, Canada. You do not need an account. Your learning progress stays in your browser and is not sent to us.</p>
      <h2>What stays on your device</h2>
      <ul>
        <li>Completed lessons, streaks, points and practice days.</li>
        <li>Your mistakes, including answers you typed, so you can review them.</li>
        <li>What you are due to practise next.</li>
        <li>Your light or dark theme.</li>
        <li>Copies of pages and lessons, so parts of Bhalo work offline.</li>
      </ul>
      <p>Bhalo has no ads, no analytics and no tracking cookies.</p>
      <h2>Moving it</h2>
      <p>You can move your progress to another browser, or to a new Bhalo address, with a link, a code or a backup file. Your device makes these, and nothing is sent to us. Keep them private: anyone who has one can see your progress and the answers you typed.</p>
      <h2>Erasing it</h2>
      <p>You can reset one course or all courses in Settings. A backup copy of your progress may stay in the browser after a reset. To remove everything, clear this site&apos;s data in your browser. We cannot restore it, because we never had a copy.</p>
      <h2>Sound</h2>
      <p>Some words use recordings that come with Bhalo. Others use your browser&apos;s built-in voice. Some browsers and devices create that voice online, which means the text being read may go to the company that makes them. Bhalo does not use your microphone or camera.</p>
      <h2>Other companies</h2>
      <p><strong>Vercel</strong> hosts Bhalo and receives the ordinary technical details needed to deliver a web page, such as your IP address. It may process them outside Canada. Bhalo&apos;s pages do not load content from other companies.</p>
      <p>Links to Spotify, Apple Music and YouTube open only if you choose them. Those services then follow their own privacy policies.</p>
      <h2>Changes and contact</h2>
      <p>If this page changes, the date at the top will change too. Questions or complaints: <a href="mailto:privacy@nhihadhassan.ca">privacy@nhihadhassan.ca</a>. We hold no account or progress records to look up. You can also contact the <a href="https://www.priv.gc.ca/en/">Office of the Privacy Commissioner of Canada</a>.</p>
    </PolicyPage>
  );
}
