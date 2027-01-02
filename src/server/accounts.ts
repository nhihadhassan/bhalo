import postgres from "postgres";
import { isCourseId } from "@/lib/courses";
import { cleanProgress, isObject } from "@/lib/progress-check";
import type { SavedCourse, SaveRequest } from "@/lib/progress-sync";
import { Problem } from "@/server/problem";
import type { CurriculumId } from "@/types/learning";

/** Enough to recognise a lost reply after a long time offline. */
const SAVES_REMEMBERED = 200;
/** Years of lessons come to well under this. */
export const MAX_PROGRESS_BYTES = 1_500_000;

const shared = globalThis as { bhaloSql?: postgres.Sql };

function database(): postgres.Sql {
  const url = process.env.DATABASE_URL?.trim();

  if (!url) {
    throw new Problem(503, "unavailable", "Accounts are not ready yet.");
  }

  const isLocal = ["localhost", "127.0.0.1"].includes(new URL(url).hostname);

  // A shared pooler can't keep prepared statements, and each copy of the site
  // holds its own connections, so there are few.
  return (shared.bhaloSql ??= postgres(url, {
    prepare: false,
    max: 3,
    connect_timeout: 10,
    ssl: isLocal ? false : "require",
    onnotice: () => {},
  }));
}

type Row = {
  course_id: string;
  revision: number;
  generation: number;
  saves: string[];
  progress: string;
};

const savedCourse = (row: Row): SavedCourse => ({
  progress: cleanProgress(JSON.parse(row.progress))!,
  revision: row.revision,
  generation: row.generation,
  saves: row.saves,
});

const noAccount = () =>
  new Problem(403, "no_account", "This account is no longer on Bhalo.");

/** When the account was made. It tells a device that it was deleted and made again. */
const since = (createdAt: Date) => createdAt.toISOString();

/** Gives a new learner their place, if there is one. Safe to repeat. */
export async function join(id: string): Promise<{ since: string }> {
  return database().begin(async (sql) => {
    // One at a time, so two people can't both take the last place.
    await sql`select pg_advisory_xact_lock(hashtext('bhalo.join'))`;
    const [mine] = await sql<{ created_at: Date }[]>`
      select created_at from bhalo.accounts where id = ${id}`;

    if (mine) {
      return { since: since(mine.created_at) };
    }

    const [made] = await sql<{ created_at: Date }[]>`
      insert into bhalo.accounts (id)
      select ${id} where (select count(*) from bhalo.accounts)
        < (select max_accounts from bhalo.settings)
      returning created_at`;

    if (!made) {
      throw new Problem(
        409,
        "full",
        "Bhalo has no room for new accounts right now. You can keep learning without one, and your progress stays on this device.",
      );
    }

    return { since: since(made.created_at) };
  });
}

/** Removes the account and everything saved with it. Safe to repeat. */
export async function remove(id: string): Promise<void> {
  await database()`delete from bhalo.accounts where id = ${id}`;
}

/** Every saved course, except those the device already has. */
export async function read(id: string, known: Record<string, number>) {
  const sql = database();
  const [account] = await sql<{ created_at: Date }[]>`
    select created_at from bhalo.accounts where id = ${id}`;

  if (!account) {
    throw noAccount();
  }

  const revisions = await sql<{ course_id: string; revision: number }[]>`
    select course_id, revision from bhalo.progress where account_id = ${id}`;
  const wanted = revisions
    .filter((row) => known[row.course_id] !== row.revision)
    .map((row) => row.course_id);
  const rows = wanted.length
    ? await sql<Row[]>`
        select course_id, revision, generation, saves, progress from bhalo.progress
        where account_id = ${id} and course_id in ${sql(wanted)}`
    : [];

  return {
    since: since(account.created_at),
    courses: Object.fromEntries(
      rows.filter((row) => isCourseId(row.course_id)).map((row) => [row.course_id, savedCourse(row)]),
    ) as Partial<Record<CurriculumId, SavedCourse>>,
  };
}

/** A save as it arrived, checked. Null when it makes no sense. */
export function parseSave(value: unknown): SaveRequest | null {
  if (!isObject(value)) {
    return null;
  }

  const { course, revision, saveId, replace } = value;
  const progress = cleanProgress(value.progress);

  return typeof course === "string" &&
    isCourseId(course) &&
    Number.isInteger(revision) &&
    (revision as number) >= 0 &&
    (revision as number) < 2_000_000_000 &&
    typeof saveId === "string" &&
    /^[\w-]{8,40}$/.test(saveId) &&
    typeof replace === "boolean" &&
    progress
    ? { course, revision: revision as number, saveId, replace, progress }
    : null;
}

/** Saves one course, unless another device saved first. */
export async function save(id: string, request: SaveRequest) {
  const { course, revision, saveId, replace } = request;
  const progress = JSON.stringify(request.progress);

  return database().begin(async (sql) => {
    const [account] = await sql<{ saves_today: number; max_saves_day: number }[]>`
      update bhalo.accounts set
        saves_today = case when saves_on = current_date then saves_today + 1 else 1 end,
        saves_on = current_date
      where id = ${id}
      returning saves_today, (select max_saves_day from bhalo.settings) as max_saves_day`;

    if (!account) {
      throw noAccount();
    }

    if (account.saves_today > account.max_saves_day) {
      throw new Problem(
        429,
        "too_many",
        "A lot was saved today, so the rest will be saved tomorrow. It is safe on this device.",
      );
    }

    const [saved] =
      revision === 0
        ? await sql<Row[]>`
            insert into bhalo.progress (account_id, course_id, saves, progress)
            values (${id}, ${course}, ${[saveId]}, ${progress})
            on conflict do nothing
            returning course_id, revision, generation, saves, progress`
        : await sql<Row[]>`
            update bhalo.progress set
              revision = revision + 1,
              generation = generation + ${replace ? 1 : 0},
              saves = (array_prepend(${saveId}, saves))[1:${SAVES_REMEMBERED}::int],
              progress = ${progress},
              updated_at = now()
            where account_id = ${id} and course_id = ${course} and revision = ${revision}
            returning course_id, revision, generation, saves, progress`;

    if (saved) {
      return { saved: true, current: savedCourse(saved) };
    }

    const [current] = await sql<Row[]>`
      select course_id, revision, generation, saves, progress from bhalo.progress
      where account_id = ${id} and course_id = ${course}`;

    if (!current) {
      throw noAccount();
    }

    return { saved: false, current: savedCourse(current) };
  });
}
