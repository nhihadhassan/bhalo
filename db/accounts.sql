-- Learners' accounts and their saved progress. Safe to run again.
-- Its own schema, because Supabase publishes "public" through a web API.
create schema if not exists bhalo;
revoke all on schema bhalo from public;

create table if not exists bhalo.settings (
  only_row boolean primary key default true check (only_row),
  -- Keeps the site within its free plans.
  max_accounts integer not null default 10,
  max_saves_day integer not null default 2000
);
insert into bhalo.settings default values on conflict do nothing;

-- Only Clerk's ID for the person. Their email address stays with Clerk.
create table if not exists bhalo.accounts (
  id text primary key check (char_length(id) between 1 and 200),
  created_at timestamptz not null default now(),
  saves_on date not null default current_date,
  saves_today integer not null default 0
);

-- One row for each person and course.
create table if not exists bhalo.progress (
  account_id text not null references bhalo.accounts (id) on delete cascade,
  course_id text not null check (char_length(course_id) between 1 and 60),
  -- Goes up with every save, so a device can tell when another one saved first.
  revision integer not null default 1,
  -- Goes up with every reset.
  generation integer not null default 0,
  -- The latest saves, so a device whose reply was lost doesn't save twice.
  saves text[] not null,
  progress text not null,
  updated_at timestamptz not null default now(),
  primary key (account_id, course_id)
);

-- Nothing here is ever read through a web API, whatever else the host publishes.
alter table bhalo.settings enable row level security;
alter table bhalo.accounts enable row level security;
alter table bhalo.progress enable row level security;
