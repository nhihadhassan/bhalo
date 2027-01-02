"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ClerkFailed, SignIn, useAuth, useClerk, useReverification, useUser } from "@clerk/react";
import { ClerkRoot } from "@/components/account/clerk-root";
import { SyncMessage, useSyncStatus } from "@/components/account/sync-message";
import { SyncRunner } from "@/components/account/sync-runner";
import { AppButton } from "@/components/ui/app-button";
import { accountsWorkAt } from "@/lib/account-config";
import {
  AccountError,
  callAccount,
  readNotes,
  setSyncStatus,
  syncNow,
  writeNotes,
  type Pulled,
} from "@/lib/account-sync";
import { COURSES } from "@/lib/courses";
import {
  clearGuestStore,
  forgetAccount,
  getOwner,
  readGuestStore,
  readLatestStore,
  replaceStore,
  showCourse,
  switchOwner,
  useOwner,
} from "@/lib/progress-store";
import { hasProgress, mergeStores, summarize } from "@/lib/progress-transfer";
import { useOrigin } from "@/lib/use-origin";
import type { CurriculumId } from "@/types/learning";

const PROBLEM = "Something went wrong. Nothing on this device was lost. Please try again.";
const wording = (error: unknown) => (error instanceof AccountError ? error.message : PROBLEM);

export function AccountPage() {
  const origin = useOrigin();

  return (
    <div className="mx-auto max-w-xl space-y-4">
      <header className="px-1">
        <h1 className="text-2xl font-black text-slate-950 dark:text-slate-50 sm:text-3xl">
          Your account
        </h1>
      </header>
      {origin === null ? (
        <Card>
          <Text>Loading…</Text>
        </Card>
      ) : accountsWorkAt(origin) ? (
        <ClerkRoot>
          <ClerkFailed>
            <Card>
              <Text>
                Sign-in could not load. Check your connection, then reload the
                page. You can keep learning meanwhile.
              </Text>
            </Card>
          </ClerkFailed>
          <Account />
          <SyncRunner />
        </ClerkRoot>
      ) : (
        <Card>
          <Text>
            Accounts are not available here yet. Your progress is saved on this
            device.
          </Text>
        </Card>
      )}
    </div>
  );
}

/** The course practised last, for a device that starts out empty. */
function latestCourse(): CurriculumId | null {
  const { byCurriculum } = readLatestStore();
  const [latest] = COURSES.map(({ id }) => ({ id, at: byCurriculum[id]?.lastActiveAt ?? "" }))
    .filter(({ at }) => at)
    .sort((a, b) => b.at.localeCompare(a.at));

  return latest?.id ?? null;
}

function Account() {
  const clerk = useClerk();
  const { getToken, isLoaded, isSignedIn, sessionId, userId } = useAuth();
  const owner = useOwner();
  const status = useSyncStatus();
  const [problem, setProblem] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [isLeaving, setIsLeaving] = useState(false);
  const entered = useRef<string | null>(null);

  const enter = useCallback(
    async (who: string) => {
      setProblem(null);

      try {
        const { since } = await callAccount<{ since: string }>(getToken, "POST", "/api/account");
        const notes = readNotes(who);

        // The account was deleted and made again, so this copy is of the old one.
        if (notes.since && notes.since !== since) {
          forgetAccount(who);
        }

        if (getOwner() !== who) {
          switchOwner(who);
        }

        writeNotes(who, { since });
        setSyncStatus({ state: "idle", message: null, savedAt: null });

        const wasEmpty = !hasProgress(readLatestStore());
        const isSaved = await syncNow(who, getToken);
        const course = isSaved && wasEmpty ? latestCourse() : null;

        if (course) {
          showCourse(course);
        }
      } catch (error) {
        if (error instanceof AccountError && error.code === "full") {
          // Nothing of theirs is kept here, so their address shouldn't be either.
          await clerk.user?.delete().catch(() => clerk.signOut());
          setNotice(error.message);
          return;
        }

        setProblem(wording(error));
      }
    },
    [clerk, getToken],
  );

  useEffect(() => {
    // Once for each sign-in. Signing out in another tab must not bring it back.
    if (!isSignedIn || !userId || !sessionId || entered.current === sessionId) {
      return;
    }

    entered.current = sessionId;
    void Promise.resolve().then(() => enter(userId));
  }, [enter, isSignedIn, sessionId, userId]);

  if (!isLoaded) {
    return (
      <Card>
        <Text>Loading…</Text>
      </Card>
    );
  }

  if (!isSignedIn || !userId) {
    return (
      <>
        {notice && (
          <Card>
            <Text>{notice}</Text>
          </Card>
        )}
        {owner && !isLeaving ? (
          <LeftBehind owner={owner} />
        ) : (
          <Card>
            <Text>
              An account is free and optional. It keeps your progress the same
              on your phone and computer. You can keep learning without one.
            </Text>
          </Card>
        )}
        <SignIn routing="hash" withSignUp forceRedirectUrl="/account" signUpForceRedirectUrl="/account" />
        <p className="px-2 text-center text-xs font-semibold leading-5 text-slate-500 dark:text-slate-400">
          By making an account you agree to the <PolicyLink href="/terms">terms</PolicyLink> and{" "}
          <PolicyLink href="/privacy">privacy policy</PolicyLink>.
        </p>
      </>
    );
  }

  if (problem || owner !== userId || status.state === "gone") {
    return (
      <Card>
        <Text>
          {problem ??
            (isLeaving
              ? "Signing out…"
              : status.state === "gone"
                ? "This account was deleted from another device. The progress on this one is still here."
                : "Opening your account…")}
        </Text>
        {(problem || status.state === "gone") && (
          <div className="mt-4 flex flex-wrap gap-3">
            <AppButton onClick={() => void enter(userId)}>
              {problem ? "Try again" : "Start a new account"}
            </AppButton>
            <AppButton
              variant="secondary"
              onClick={() => {
                setIsLeaving(true);
                void clerk.signOut({ redirectUrl: "/account" });
              }}
            >
              Sign out
            </AppButton>
          </div>
        )}
      </Card>
    );
  }

  return (
    <SignedIn
      who={userId}
      onLeave={async () => {
        setIsLeaving(true);
        forgetAccount(userId);
        await clerk.signOut({ redirectUrl: "/account" });
      }}
    />
  );
}

/** Clerk's sign-in ended by itself, so their progress is still on this device. */
function LeftBehind({ owner }: { owner: string }) {
  return (
    <Card>
      <Text>
        You are signed out, so your progress is only being saved on this
        device. Sign in again below, or take your progress off this device.
        Anything not yet in your account would be lost.
      </Text>
      <Confirmed
        label="Take my progress off this device"
        question="Take it off? What is already in your account stays there."
        confirm="Yes, take it off"
        onConfirm={async () => forgetAccount(owner)}
      />
    </Card>
  );
}

function SignedIn({ who, onLeave }: { who: string; onLeave: () => Promise<void> }) {
  const clerk = useClerk();
  const { getToken } = useAuth();
  const { user } = useUser();
  const status = useSyncStatus();
  const email = user?.primaryEmailAddress?.emailAddress ?? "";
  const [problem, setProblem] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  async function act(run: () => Promise<void>) {
    setProblem(null);
    setIsBusy(true);

    try {
      await run();
    } catch (error) {
      setProblem(wording(error));
    } finally {
      setIsBusy(false);
    }
  }

  const erase = useReverification(async () => {
    const response = await fetch("/api/account", {
      method: "DELETE",
      headers: { Authorization: `Bearer ${await getToken({ skipCache: true })}` },
    });
    const reply = await response.json();

    if (!response.ok && !reply?.clerk_error) {
      throw new AccountError(reply?.code, reply?.error ?? PROBLEM);
    }

    if (response.ok) {
      await user?.delete();
    }

    return reply as { deleted?: boolean };
  });

  async function download() {
    const { courses, since } = await callAccount<Pulled>(getToken, "GET", "/api/progress");
    const file = new Blob([JSON.stringify({ email, accountMade: since, courses }, null, 2)], {
      type: "application/json",
    });
    const link = document.createElement("a");

    link.href = URL.createObjectURL(file);
    link.download = "bhalo-account.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  }

  return (
    <>
      <GuestProgress who={who} />

      <Card>
        <p className="break-words text-base font-black text-slate-900 dark:text-slate-50">{email}</p>
        <SyncMessage />
        {problem && (
          <p role="alert" className="mt-3 text-sm font-black text-rose-700 dark:text-rose-300">
            {problem}
          </p>
        )}
        <div className="mt-4 flex flex-wrap gap-3">
          <AppButton
            disabled={isBusy || status.state === "saving"}
            onClick={() => void act(async () => void (await syncNow(who, getToken)))}
          >
            Save now
          </AppButton>
          <AppButton variant="secondary" onClick={() => clerk.openUserProfile()}>
            Email and password
          </AppButton>
          <AppButton variant="secondary" disabled={isBusy} onClick={() => void act(download)}>
            Download my data
          </AppButton>
        </div>
      </Card>

      <Card title="Sign out">
        <Text>
          Your progress comes off this device and stays in your account.
        </Text>
        <SignOut who={who} onLeave={onLeave} />
      </Card>

      <Card title="Delete your account">
        <Text>
          This removes your sign-in and all the progress saved in your account,
          on every device. It cannot be undone. You may be asked for your
          password or an emailed code first.
        </Text>
        <Confirmed
          label="Delete my account"
          question="Delete your account and all its progress?"
          confirm="Yes, delete everything"
          onConfirm={async () => {
            const reply = await erase().catch((error: unknown) => {
              // Closing the password box is a change of mind, not a failure.
              if ((error as { code?: string })?.code === "reverification_cancelled") return null;
              throw error;
            });

            if (reply?.deleted) {
              forgetAccount(who);
              // A full load, so nothing of theirs stays on screen.
              window.location.replace(window.location.origin);
            }
          }}
        />
      </Card>
    </>
  );
}

function SignOut({ who, onLeave }: { who: string; onLeave: () => Promise<void> }) {
  const { getToken } = useAuth();
  const [isUnsaved, setIsUnsaved] = useState(false);
  const [isBusy, setIsBusy] = useState(false);

  return isUnsaved ? (
    <div role="alert" className="mt-4 space-y-3">
      <Text>
        Some progress has not reached your account yet. If you sign out now, it
        will be lost.
      </Text>
      <div className="flex flex-wrap gap-3">
        <AppButton onClick={() => setIsUnsaved(false)}>Stay signed in</AppButton>
        <AppButton variant="secondary" onClick={() => void onLeave()}>
          Sign out anyway
        </AppButton>
      </div>
    </div>
  ) : (
    <AppButton
      className="mt-4"
      variant="secondary"
      disabled={isBusy}
      onClick={async () => {
        setIsBusy(true);

        if (await syncNow(who, getToken)) {
          await onLeave();
        } else {
          setIsUnsaved(true);
          setIsBusy(false);
        }
      }}
    >
      {isBusy ? "Saving first…" : "Sign out"}
    </AppButton>
  );
}

/** Offers the progress made here before signing in. Never adds it unasked. */
function GuestProgress({ who }: { who: string }) {
  const { getToken } = useAuth();
  const [guest, setGuest] = useState(() => {
    const store = readGuestStore();

    return hasProgress(store) ? store : null;
  });
  const [isLeft, setIsLeft] = useState(() => readNotes(who).leftGuest);
  const [isBusy, setIsBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  if (!guest) {
    return message ? (
      <Card>
        <p role="status" className="text-sm font-black text-emerald-800 dark:text-emerald-200">
          {message}
        </p>
      </Card>
    ) : null;
  }

  const { lessons, xp } = summarize(guest);
  const count = Object.values(lessons).reduce((sum, each) => sum + each, 0);

  async function add() {
    setIsBusy(true);
    setMessage(null);

    try {
      // What the account has comes first, so this adds to all of it.
      if (!(await syncNow(who, getToken))) throw new Error("not reached");

      replaceStore(mergeStores(readLatestStore(), readGuestStore()));

      if (!(await syncNow(who, getToken))) throw new Error("not saved");

      clearGuestStore();
      setGuest(null);
      setMessage("Added to your account.");
    } catch {
      setMessage("That did not work. This device still has the progress. Please try again.");
    } finally {
      setIsBusy(false);
    }
  }

  return (
    <Card title={isLeft ? "Progress without an account" : "Add this device’s progress to your account?"}>
      <Text>
        This device has progress from before you signed in: {count}{" "}
        {count === 1 ? "lesson" : "lessons"} and {xp} XP. Add it only if it is
        yours.
      </Text>
      {message && (
        <p role="alert" className="mt-3 text-sm font-black text-rose-700 dark:text-rose-300">
          {message}
        </p>
      )}
      <div className="mt-4 flex flex-wrap gap-3">
        <AppButton disabled={isBusy} onClick={() => void add()}>
          {isBusy ? "Adding…" : isLeft ? "Add it to my account" : "Yes, add it"}
        </AppButton>
        {!isLeft && (
          <AppButton
            variant="secondary"
            disabled={isBusy}
            onClick={() => {
              writeNotes(who, { leftGuest: true });
              setIsLeft(true);
            }}
          >
            No, keep it separate
          </AppButton>
        )}
      </div>
    </Card>
  );
}

function Confirmed({
  confirm,
  label,
  onConfirm,
  question,
}: {
  confirm: string;
  label: string;
  onConfirm: () => Promise<void>;
  question: string;
}) {
  const [isAsking, setIsAsking] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const danger =
    "inline-flex min-h-11 items-center rounded-xl px-4 text-sm font-black transition disabled:opacity-55";

  if (!isAsking) {
    return (
      <button
        type="button"
        onClick={() => setIsAsking(true)}
        className={`${danger} mt-4 border border-rose-300 bg-white text-rose-700 hover:bg-rose-100 dark:border-rose-400/30 dark:bg-white/10 dark:text-rose-200 dark:hover:bg-rose-400/20`}
      >
        {label}
      </button>
    );
  }

  return (
    <div className="mt-4 space-y-3">
      <p className="text-sm font-black text-slate-900 dark:text-slate-50">{question}</p>
      {problem && (
        <p role="alert" className="text-sm font-black text-rose-700 dark:text-rose-300">
          {problem}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={isBusy}
          onClick={async () => {
            setIsBusy(true);
            setProblem(null);
            await onConfirm().catch((error: unknown) => setProblem(wording(error)));
            setIsBusy(false);
          }}
          className={`${danger} bg-rose-700 text-white hover:bg-rose-600`}
        >
          {isBusy ? "One moment…" : confirm}
        </button>
        <button
          type="button"
          disabled={isBusy}
          onClick={() => setIsAsking(false)}
          className={`${danger} bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-white/10 dark:text-slate-100 dark:hover:bg-white/20`}
        >
          Cancel
        </button>
      </div>
    </div>
  );
}

function Card({ children, title }: { children: ReactNode; title?: string }) {
  return (
    <section className="rounded-3xl border border-slate-200 bg-white p-5 dark:border-white/10 dark:bg-white/[0.05]">
      {title && (
        <h2 className="mb-2 text-base font-black text-slate-900 dark:text-slate-50">{title}</h2>
      )}
      {children}
    </section>
  );
}

const Text = ({ children }: { children: ReactNode }) => (
  <p className="text-sm font-semibold leading-6 text-slate-600 dark:text-slate-300">{children}</p>
);

const PolicyLink = ({ children, href }: { children: ReactNode; href: string }) => (
  <Link href={href} className="text-violet-700 underline underline-offset-4 dark:text-violet-300">
    {children}
  </Link>
);
