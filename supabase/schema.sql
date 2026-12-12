-- ============================================================
-- 3x0 · Contra Squad — Salas por código (Supabase)
-- Rode este arquivo no SQL Editor do seu projeto Supabase.
-- ============================================================

create table if not exists public.contra_rooms (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  seed bigint not null,
  mode text not null default 'free',
  date_key text not null,
  scenario_id text not null,
  era_plan jsonb not null,
  host_token text not null,
  guest_token text,
  host_roll jsonb,
  guest_roll jsonb,
  result jsonb,
  format text not null default 'duel',
  max_players integer not null default 2,
  status text not null default 'open',
  bracket jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Cada jogador recebe o próprio roll de eras por vaga. O cenário é o da sala.
alter table public.contra_rooms add column if not exists host_roll jsonb;
alter table public.contra_rooms add column if not exists guest_roll jsonb;
alter table public.contra_rooms add column if not exists format text not null default 'duel';
alter table public.contra_rooms add column if not exists max_players integer not null default 2;
alter table public.contra_rooms add column if not exists status text not null default 'open';
alter table public.contra_rooms add column if not exists bracket jsonb;

create index if not exists contra_rooms_code_idx on public.contra_rooms (code);

-- Duelo 1v1 clássico: os dois lados usam esta tabela.
create table if not exists public.contra_room_picks (
  room_id uuid not null references public.contra_rooms(id) on delete cascade,
  side text not null check (side in ('host', 'guest')),
  slot integer not null check (slot >= 0 and slot < 5),
  player_id text not null,
  created_at timestamptz not null default now(),
  primary key (room_id, side, player_id),
  unique (room_id, side, slot)
);

do $$
begin
  if exists (
    select 1 from pg_constraint c
    where c.conrelid = 'public.contra_room_picks'::regclass
      and c.contype = 'p'
      and pg_get_constraintdef(c.oid) = 'PRIMARY KEY (room_id, player_id)'
  ) then
    alter table public.contra_room_picks drop constraint contra_room_picks_pkey;
  end if;
  if not exists (
    select 1 from pg_constraint c
    where c.conrelid = 'public.contra_room_picks'::regclass
      and c.contype = 'p'
  ) then
    alter table public.contra_room_picks add primary key (room_id, side, player_id);
  end if;
end $$;

create index if not exists contra_room_picks_room_idx on public.contra_room_picks (room_id);

-- Corrida no gauntlet e torneio: um registro por jogador da sala,
-- com o próprio roll e o próprio 5x5. O resultado da corrida e o
-- chaveamento do torneio ficam em JSON.
create table if not exists public.contra_room_members (
  room_id uuid not null references public.contra_rooms(id) on delete cascade,
  token text not null,
  seat integer not null check (seat >= 0 and seat < 16),
  nickname text not null,
  roll jsonb not null,
  picks jsonb not null default '[]'::jsonb,
  result jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (room_id, token),
  unique (room_id, seat)
);

create index if not exists contra_room_members_room_idx on public.contra_room_members (room_id);

alter table public.contra_rooms enable row level security;
alter table public.contra_room_picks enable row level security;
alter table public.contra_room_members enable row level security;

drop policy if exists "contra_rooms_select" on public.contra_rooms;
drop policy if exists "contra_rooms_insert" on public.contra_rooms;
drop policy if exists "contra_rooms_update" on public.contra_rooms;
drop policy if exists "contra_rooms_delete" on public.contra_rooms;
create policy "contra_rooms_select" on public.contra_rooms for select to anon using (true);
create policy "contra_rooms_insert" on public.contra_rooms for insert to anon with check (true);
create policy "contra_rooms_update" on public.contra_rooms for update to anon using (true) with check (true);
create policy "contra_rooms_delete" on public.contra_rooms for delete to anon using (true);

drop policy if exists "contra_room_picks_select" on public.contra_room_picks;
drop policy if exists "contra_room_picks_insert" on public.contra_room_picks;
drop policy if exists "contra_room_picks_delete" on public.contra_room_picks;
create policy "contra_room_picks_select" on public.contra_room_picks for select to anon using (true);
create policy "contra_room_picks_insert" on public.contra_room_picks for insert to anon with check (true);
create policy "contra_room_picks_delete" on public.contra_room_picks for delete to anon using (true);

drop policy if exists "contra_room_members_select" on public.contra_room_members;
drop policy if exists "contra_room_members_insert" on public.contra_room_members;
drop policy if exists "contra_room_members_update" on public.contra_room_members;
drop policy if exists "contra_room_members_delete" on public.contra_room_members;
create policy "contra_room_members_select" on public.contra_room_members for select to anon using (true);
create policy "contra_room_members_insert" on public.contra_room_members for insert to anon with check (true);
create policy "contra_room_members_update" on public.contra_room_members for update to anon using (true) with check (true);
create policy "contra_room_members_delete" on public.contra_room_members for delete to anon using (true);

grant usage on schema public to anon;
grant select, insert, update, delete on public.contra_rooms to anon;
grant select, insert, delete on public.contra_room_picks to anon;
grant select, insert, update, delete on public.contra_room_members to anon;
