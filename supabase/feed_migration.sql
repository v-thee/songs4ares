-- =============================================================================
-- SONG4ARES — Additive Social Feed Migration (Safe on existing databases)
-- =============================================================================
-- Run this in Supabase SQL Editor to persist feed likes, bookmarks & comments.
-- Does NOT drop or reset any existing tables or data.

create table if not exists public.feed_reactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  persona_id uuid references public.personas(id) on delete set null,
  target_type text not null check (target_type in ('song', 'playlist', 'playlist_update', 'lyric')),
  target_id uuid not null,
  reaction_type text not null check (reaction_type in ('like', 'bookmark')),
  created_at timestamptz not null default now(),
  unique (user_id, target_type, target_id, reaction_type)
);

create index if not exists feed_reactions_target_idx
  on public.feed_reactions (target_type, target_id, reaction_type);
create index if not exists feed_reactions_user_idx
  on public.feed_reactions (user_id, reaction_type);

alter table public.feed_reactions enable row level security;

drop policy if exists "feed_reactions_select" on public.feed_reactions;
create policy "feed_reactions_select"
  on public.feed_reactions for select
  using (
    reaction_type = 'like'
    or auth.uid() = user_id
  );

drop policy if exists "feed_reactions_insert_own" on public.feed_reactions;
create policy "feed_reactions_insert_own"
  on public.feed_reactions for insert
  with check (auth.uid() = user_id);

drop policy if exists "feed_reactions_delete_own" on public.feed_reactions;
create policy "feed_reactions_delete_own"
  on public.feed_reactions for delete
  using (auth.uid() = user_id);

-- Feed comments posted under a user's persona
create table if not exists public.feed_comments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  persona_id uuid not null references public.personas(id) on delete cascade,
  target_type text not null check (target_type in ('song', 'playlist', 'playlist_update', 'lyric')),
  target_id uuid not null,
  body text not null check (char_length(btrim(body)) between 1 and 600),
  created_at timestamptz not null default now()
);

create index if not exists feed_comments_target_idx
  on public.feed_comments (target_type, target_id, created_at asc);

alter table public.feed_comments enable row level security;

drop policy if exists "feed_comments_select" on public.feed_comments;
create policy "feed_comments_select"
  on public.feed_comments for select
  using (public.can_view_persona(persona_id));

drop policy if exists "feed_comments_insert_own" on public.feed_comments;
create policy "feed_comments_insert_own"
  on public.feed_comments for insert
  with check (auth.uid() = user_id and public.owns_persona(persona_id));

drop policy if exists "feed_comments_delete_own" on public.feed_comments;
create policy "feed_comments_delete_own"
  on public.feed_comments for delete
  using (auth.uid() = user_id and public.owns_persona(persona_id));
