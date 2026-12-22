-- Who people are and which emails went out. Loans and money live in the contract, not here.
-- Safe to run again: pnpm db:push

create table if not exists users (
  id text primary key, -- Privy user id
  name text,
  email text, -- verified by Privy, never typed in by hand
  reminders boolean not null default true,
  created_at timestamptz not null default now(),
  synced_at timestamptz not null default now()
);

-- Only wallets somebody proved to own: linked in Privy, or signed for.
create table if not exists wallets (
  address text primary key, -- lower case
  user_id text not null references users (id) on delete cascade
);
create index if not exists wallets_user_id on wallets (user_id);

-- One row per email, so nobody gets the same one twice. Without sent_at it still has to go out.
create table if not exists notices (
  loan text not null, -- contract:id
  key text not null,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  primary key (loan, key)
);
