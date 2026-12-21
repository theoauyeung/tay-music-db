-- Migration 015: choosing the album a play belongs to (data/musicbrainz/album-choice.ts)

-- What MusicBrainz links each Spotify album to, asked once per album.
-- A null release group: MusicBrainz had no link when asked (asked again after 30 days).
CREATE TABLE IF NOT EXISTS spotify_album_links (
  spotify_album_id   text PRIMARY KEY,
  release_group_mbid uuid,
  release_mbid       uuid,
  checked_at         timestamptz NOT NULL DEFAULT now()
);

-- Albums set by hand, by Spotify album or, for plays without one, by artist and album name.
CREATE TABLE IF NOT EXISTS album_overrides (
  id                 bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  spotify_album_id   text,
  artist_name        text,
  album_name         text,
  release_group_mbid uuid NOT NULL,
  note               text,
  created_at         timestamptz NOT NULL DEFAULT now(),
  CHECK (spotify_album_id IS NOT NULL OR (artist_name IS NOT NULL AND album_name IS NOT NULL))
);

CREATE UNIQUE INDEX IF NOT EXISTS album_overrides_spotify_idx
  ON album_overrides(spotify_album_id) WHERE spotify_album_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS album_overrides_name_idx
  ON album_overrides(lower(artist_name), lower(album_name)) WHERE spotify_album_id IS NULL;

GRANT ALL ON TABLE public.spotify_album_links TO service_role, postgres;
GRANT ALL ON TABLE public.album_overrides TO service_role, postgres;
