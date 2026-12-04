-- =============================================================================
-- SONG4ARES — Complete Supabase PostgreSQL Schema, Indexes, Triggers & RLS
-- =============================================================================
-- Run this entire script in the Supabase SQL Editor (Dashboard -> SQL Editor).

create extension if not exists pgcrypto;

-- -----------------------------------------------------------------------------
-- 1. TABLES
-- -----------------------------------------------------------------------------

-- User account profile (1:1 with auth.users)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null,
  username text not null,
  email text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists profiles_username_lower_uidx
  on public.profiles (lower(username));

-- Music personas (1 user -> N personas)
create table if not exists public.personas (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  display_name text not null,
  username text not null,
  avatar_url text,
  banner_url text,
  bio text default '',
  favorite_artist text default '',
  featured_song_id uuid, -- FK added after songs table creation
  is_public boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint personas_username_format check (username ~ '^[a-zA-Z0-9_.-]{2,32}$')
);

create unique index if not exists personas_username_lower_uidx
  on public.personas (lower(username));
create index if not exists personas_user_id_idx
  on public.personas (user_id);

-- Spotify OAuth connections (strictly private to owner)
create table if not exists public.spotify_connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  spotify_user_id text not null,
  spotify_display_name text,
  spotify_email text,
  access_token text not null,
  refresh_token text,
  token_expires_at timestamptz not null,
  scope text,
  connected_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Shared normalized artists table
create table if not exists public.artists (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  spotify_artist_id text,
  image_url text,
  created_at timestamptz not null default now()
);

create unique index if not exists artists_name_lower_uidx
  on public.artists (lower(name));
create unique index if not exists artists_spotify_id_uidx
  on public.artists (spotify_artist_id)
  where spotify_artist_id is not null and spotify_artist_id <> '';

-- Shared normalized albums table
create table if not exists public.albums (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  artist_id uuid references public.artists(id) on delete set null,
  artist_name text not null,
  artwork_url text,
  release_date text,
  spotify_album_id text,
  created_at timestamptz not null default now()
);

create unique index if not exists albums_title_artist_lower_uidx
  on public.albums (lower(title), lower(artist_name));
create unique index if not exists albums_spotify_id_uidx
  on public.albums (spotify_album_id)
  where spotify_album_id is not null and spotify_album_id <> '';

-- Collected songs per persona
create table if not exists public.songs (
  id uuid primary key default gen_random_uuid(),
  persona_id uuid not null references public.personas(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  artist_id uuid references public.artists(id) on delete set null,
  album_id uuid references public.albums(id) on delete set null,
  title text not null,
  artist_name text not null,
  album_title text not null default '',
  artwork_url text,
  spotify_track_id text,
  spotify_url text,
  duration_ms integer,
  release_year text,
  dedupe_key text not null default '',
  added_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists songs_persona_dedupe_uidx
  on public.songs (persona_id, dedupe_key);
create unique index if not exists songs_persona_spotify_uidx
  on public.songs (persona_id, spotify_track_id)
  where spotify_track_id is not null and spotify_track_id <> '';
create index if not exists songs_persona_added_idx
  on public.songs (persona_id, added_at desc);
create index if not exists songs_user_id_idx
  on public.songs (user_id);

-- Link personas.featured_song_id -> songs.id
alter table public.personas
  drop constraint if exists personas_featured_song_id_fkey;
alter table public.personas
  add constraint personas_featured_song_id_fkey
  foreign key (featured_song_id) references public.songs(id) on delete set null;

-- Captions, favorite quotations, and user-provided / licensed lyrics per song
create table if not exists public.song_notes (
  id uuid primary key default gen_random_uuid(),
  song_id uuid not null unique references public.songs(id) on delete cascade,
  persona_id uuid not null references public.personas(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  caption text not null default '',
  quote text not null default '',
  lyrics_text text not null default '',
  lyrics_source text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists song_notes_persona_idx
  on public.song_notes (persona_id);

-- Favorites per persona
create table if not exists public.favorites (
  id uuid primary key default gen_random_uuid(),
  persona_id uuid not null references public.personas(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  song_id uuid not null references public.songs(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (persona_id, song_id)
);

create index if not exists favorites_persona_idx
  on public.favorites (persona_id);

-- Playlists per persona
create table if not exists public.playlists (
  id uuid primary key default gen_random_uuid(),
  persona_id uuid not null references public.personas(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  description text not null default '',
  cover_url text,
  is_featured boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists playlists_persona_idx
  on public.playlists (persona_id, created_at desc);

-- Ordered songs inside playlists
create table if not exists public.playlist_songs (
  id uuid primary key default gen_random_uuid(),
  playlist_id uuid not null references public.playlists(id) on delete cascade,
  song_id uuid not null references public.songs(id) on delete cascade,
  position integer not null default 0,
  added_at timestamptz not null default now(),
  unique (playlist_id, song_id)
);

create index if not exists playlist_songs_order_idx
  on public.playlist_songs (playlist_id, position asc, added_at asc);

-- -----------------------------------------------------------------------------
-- 2. TRIGGERS & HELPER FUNCTIONS
-- -----------------------------------------------------------------------------

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

drop trigger if exists trg_personas_updated_at on public.personas;
create trigger trg_personas_updated_at
  before update on public.personas
  for each row execute function public.set_updated_at();

drop trigger if exists trg_spotify_connections_updated_at on public.spotify_connections;
create trigger trg_spotify_connections_updated_at
  before update on public.spotify_connections
  for each row execute function public.set_updated_at();

drop trigger if exists trg_songs_updated_at on public.songs;
create trigger trg_songs_updated_at
  before update on public.songs
  for each row execute function public.set_updated_at();

drop trigger if exists trg_song_notes_updated_at on public.song_notes;
create trigger trg_song_notes_updated_at
  before update on public.song_notes
  for each row execute function public.set_updated_at();

drop trigger if exists trg_playlists_updated_at on public.playlists;
create trigger trg_playlists_updated_at
  before update on public.playlists
  for each row execute function public.set_updated_at();

-- Compute deterministic dedupe key to prevent duplicate songs in a persona
create or replace function public.compute_song_dedupe_key()
returns trigger
language plpgsql
as $$
begin
  if new.spotify_track_id is not null and btrim(new.spotify_track_id) <> '' then
    new.dedupe_key := 'sp:' || btrim(new.spotify_track_id);
  else
    new.dedupe_key := 'man:' || lower(btrim(new.title))
      || '::' || lower(btrim(new.artist_name))
      || '::' || lower(btrim(coalesce(new.album_title, '')));
  end if;
  return new;
end;
$$;

drop trigger if exists trg_songs_dedupe_key on public.songs;
create trigger trg_songs_dedupe_key
  before insert or update on public.songs
  for each row execute function public.compute_song_dedupe_key();

-- Auto-create profile and initial default persona upon auth signup
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_display text;
  v_username text;
begin
  v_display := coalesce(nullif(btrim(new.raw_user_meta_data->>'display_name'), ''), split_part(new.email, '@', 1));
  v_username := lower(regexp_replace(
    coalesce(nullif(btrim(new.raw_user_meta_data->>'username'), ''), split_part(new.email, '@', 1)),
    '[^a-zA-Z0-9_.-]', '', 'g'
  ));

  if length(v_username) < 2 then
    v_username := 'ares_' || substr(replace(new.id::text, '-', ''), 1, 6);
  end if;

  -- Ensure uniqueness fallback if race condition occurs
  if exists (select 1 from public.profiles where lower(username) = lower(v_username)) then
    v_username := substr(v_username, 1, 24) || '_' || substr(replace(new.id::text, '-', ''), 1, 4);
  end if;

  insert into public.profiles (id, display_name, username, email)
  values (new.id, v_display, v_username, new.email)
  on conflict (id) do nothing;

  if not exists (select 1 from public.personas where lower(username) = lower(v_username)) then
    insert into public.personas (user_id, display_name, username, bio, is_public)
    values (new.id, v_display, v_username, 'Personal music archive dedicated to Ares.', false);
  end if;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Safe username availability RPC (exposes only boolean, never emails/profiles)
create or replace function public.is_username_available(candidate text, exclude_persona_id uuid default null)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_clean text;
begin
  v_clean := lower(btrim(coalesce(candidate, '')));
  if v_clean !~ '^[a-z0-9_.-]{2,32}$' then
    return false;
  end if;

  if exclude_persona_id is null then
    if exists (select 1 from public.profiles where lower(username) = v_clean) then
      return false;
    end if;
    if exists (select 1 from public.personas where lower(username) = v_clean) then
      return false;
    end if;
  else
    if exists (select 1 from public.personas where lower(username) = v_clean and id <> exclude_persona_id) then
      return false;
    end if;
  end if;

  return true;
end;
$$;

revoke all on function public.is_username_available(text, uuid) from public;
grant execute on function public.is_username_available(text, uuid) to anon, authenticated;

-- -----------------------------------------------------------------------------
-- 3. ROW LEVEL SECURITY (RLS)
-- -----------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.personas enable row level security;
alter table public.spotify_connections enable row level security;
alter table public.artists enable row level security;
alter table public.albums enable row level security;
alter table public.songs enable row level security;
alter table public.song_notes enable row level security;
alter table public.favorites enable row level security;
alter table public.playlists enable row level security;
alter table public.playlist_songs enable row level security;

-- Helper expression: check if persona is owned by caller
create or replace function public.owns_persona(target_persona_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.personas p
    where p.id = target_persona_id and p.user_id = auth.uid()
  );
$$;

create or replace function public.can_view_persona(target_persona_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.personas p
    where p.id = target_persona_id
      and (p.is_public = true or p.user_id = auth.uid())
  );
$$;

-- PROFILES: strictly owner-only
drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own"
  on public.profiles for select
  using (auth.uid() = id);

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own"
  on public.profiles for insert
  with check (auth.uid() = id);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
  on public.profiles for update
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- PERSONAS: public if is_public=true, otherwise strictly owner-only
drop policy if exists "personas_select" on public.personas;
create policy "personas_select"
  on public.personas for select
  using (is_public = true or auth.uid() = user_id);

drop policy if exists "personas_insert_own" on public.personas;
create policy "personas_insert_own"
  on public.personas for insert
  with check (auth.uid() = user_id);

drop policy if exists "personas_update_own" on public.personas;
create policy "personas_update_own"
  on public.personas for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "personas_delete_own" on public.personas;
create policy "personas_delete_own"
  on public.personas for delete
  using (auth.uid() = user_id);

-- SPOTIFY CONNECTIONS: strictly owner-only
drop policy if exists "spotify_connections_select_own" on public.spotify_connections;
create policy "spotify_connections_select_own"
  on public.spotify_connections for select
  using (auth.uid() = user_id);

drop policy if exists "spotify_connections_insert_own" on public.spotify_connections;
create policy "spotify_connections_insert_own"
  on public.spotify_connections for insert
  with check (auth.uid() = user_id);

drop policy if exists "spotify_connections_update_own" on public.spotify_connections;
create policy "spotify_connections_update_own"
  on public.spotify_connections for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "spotify_connections_delete_own" on public.spotify_connections;
create policy "spotify_connections_delete_own"
  on public.spotify_connections for delete
  using (auth.uid() = user_id);

-- ARTISTS & ALBUMS: readable by all, writable by authenticated users
drop policy if exists "artists_select_all" on public.artists;
create policy "artists_select_all"
  on public.artists for select
  using (true);

drop policy if exists "artists_insert_auth" on public.artists;
create policy "artists_insert_auth"
  on public.artists for insert
  with check (auth.role() = 'authenticated');

drop policy if exists "artists_update_auth" on public.artists;
create policy "artists_update_auth"
  on public.artists for update
  using (auth.role() = 'authenticated');

drop policy if exists "albums_select_all" on public.albums;
create policy "albums_select_all"
  on public.albums for select
  using (true);

drop policy if exists "albums_insert_auth" on public.albums;
create policy "albums_insert_auth"
  on public.albums for insert
  with check (auth.role() = 'authenticated');

drop policy if exists "albums_update_auth" on public.albums;
create policy "albums_update_auth"
  on public.albums for update
  using (auth.role() = 'authenticated');

-- SONGS: viewable if persona is public or owned by caller; writable only by persona owner
drop policy if exists "songs_select" on public.songs;
create policy "songs_select"
  on public.songs for select
  using (public.can_view_persona(persona_id));

drop policy if exists "songs_insert_own" on public.songs;
create policy "songs_insert_own"
  on public.songs for insert
  with check (auth.uid() = user_id and public.owns_persona(persona_id));

drop policy if exists "songs_update_own" on public.songs;
create policy "songs_update_own"
  on public.songs for update
  using (auth.uid() = user_id and public.owns_persona(persona_id))
  with check (auth.uid() = user_id and public.owns_persona(persona_id));

drop policy if exists "songs_delete_own" on public.songs;
create policy "songs_delete_own"
  on public.songs for delete
  using (auth.uid() = user_id and public.owns_persona(persona_id));

-- SONG NOTES
drop policy if exists "song_notes_select" on public.song_notes;
create policy "song_notes_select"
  on public.song_notes for select
  using (public.can_view_persona(persona_id));

drop policy if exists "song_notes_insert_own" on public.song_notes;
create policy "song_notes_insert_own"
  on public.song_notes for insert
  with check (auth.uid() = user_id and public.owns_persona(persona_id));

drop policy if exists "song_notes_update_own" on public.song_notes;
create policy "song_notes_update_own"
  on public.song_notes for update
  using (auth.uid() = user_id and public.owns_persona(persona_id))
  with check (auth.uid() = user_id and public.owns_persona(persona_id));

drop policy if exists "song_notes_delete_own" on public.song_notes;
create policy "song_notes_delete_own"
  on public.song_notes for delete
  using (auth.uid() = user_id and public.owns_persona(persona_id));

-- FAVORITES
drop policy if exists "favorites_select" on public.favorites;
create policy "favorites_select"
  on public.favorites for select
  using (public.can_view_persona(persona_id));

drop policy if exists "favorites_insert_own" on public.favorites;
create policy "favorites_insert_own"
  on public.favorites for insert
  with check (auth.uid() = user_id and public.owns_persona(persona_id));

drop policy if exists "favorites_delete_own" on public.favorites;
create policy "favorites_delete_own"
  on public.favorites for delete
  using (auth.uid() = user_id and public.owns_persona(persona_id));

-- PLAYLISTS
drop policy if exists "playlists_select" on public.playlists;
create policy "playlists_select"
  on public.playlists for select
  using (public.can_view_persona(persona_id));

drop policy if exists "playlists_insert_own" on public.playlists;
create policy "playlists_insert_own"
  on public.playlists for insert
  with check (auth.uid() = user_id and public.owns_persona(persona_id));

drop policy if exists "playlists_update_own" on public.playlists;
create policy "playlists_update_own"
  on public.playlists for update
  using (auth.uid() = user_id and public.owns_persona(persona_id))
  with check (auth.uid() = user_id and public.owns_persona(persona_id));

drop policy if exists "playlists_delete_own" on public.playlists;
create policy "playlists_delete_own"
  on public.playlists for delete
  using (auth.uid() = user_id and public.owns_persona(persona_id));

-- PLAYLIST SONGS
drop policy if exists "playlist_songs_select" on public.playlist_songs;
create policy "playlist_songs_select"
  on public.playlist_songs for select
  using (
    exists (
      select 1 from public.playlists pl
      where pl.id = playlist_id and public.can_view_persona(pl.persona_id)
    )
  );

drop policy if exists "playlist_songs_insert_own" on public.playlist_songs;
create policy "playlist_songs_insert_own"
  on public.playlist_songs for insert
  with check (
    exists (
      select 1 from public.playlists pl
      where pl.id = playlist_id and pl.user_id = auth.uid()
    )
  );

drop policy if exists "playlist_songs_update_own" on public.playlist_songs;
create policy "playlist_songs_update_own"
  on public.playlist_songs for update
  using (
    exists (
      select 1 from public.playlists pl
      where pl.id = playlist_id and pl.user_id = auth.uid()
    )
  );

drop policy if exists "playlist_songs_delete_own" on public.playlist_songs;
create policy "playlist_songs_delete_own"
  on public.playlist_songs for delete
  using (
    exists (
      select 1 from public.playlists pl
      where pl.id = playlist_id and pl.user_id = auth.uid()
    )
  );

-- -----------------------------------------------------------------------------
-- 4. SUPABASE STORAGE BUCKET & POLICIES
-- -----------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'media',
  'media',
  true,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp', 'image/gif']
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "media_public_read" on storage.objects;
create policy "media_public_read"
  on storage.objects for select
  using (bucket_id = 'media');

drop policy if exists "media_owner_upload" on storage.objects;
create policy "media_owner_upload"
  on storage.objects for insert
  with check (
    bucket_id = 'media'
    and auth.role() = 'authenticated'
    and auth.uid()::text = (storage.foldername(name))[1]
  );

drop policy if exists "media_owner_update" on storage.objects;
create policy "media_owner_update"
  on storage.objects for update
  using (
    bucket_id = 'media'
    and auth.uid()::text = (storage.foldername(name))[1]
  );

drop policy if exists "media_owner_delete" on storage.objects;
create policy "media_owner_delete"
  on storage.objects for delete
  using (
    bucket_id = 'media'
    and auth.uid()::text = (storage.foldername(name))[1]
  );

-- -----------------------------------------------------------------------------
-- 5. SOCIAL FEED REACTIONS & COMMENTS
-- -----------------------------------------------------------------------------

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
  using (reaction_type = 'like' or auth.uid() = user_id);

drop policy if exists "feed_reactions_insert_own" on public.feed_reactions;
create policy "feed_reactions_insert_own"
  on public.feed_reactions for insert
  with check (auth.uid() = user_id);

drop policy if exists "feed_reactions_delete_own" on public.feed_reactions;
create policy "feed_reactions_delete_own"
  on public.feed_reactions for delete
  using (auth.uid() = user_id);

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
