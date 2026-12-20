begin;

-- Additive, no changes to existing write grants or moderation RPCs.
alter table public.chess_club_messages add column if not exists voice jsonb;
alter table public.chess_club_messages drop constraint if exists chess_club_messages_kind_check;
alter table public.chess_club_messages add constraint chess_club_messages_kind_check
  check (kind in ('text','challenge','voice'));
alter table public.chess_club_messages drop constraint if exists chess_voice_shape;
alter table public.chess_club_messages add constraint chess_voice_shape check (
  case when kind='voice' and deleted_at is null then coalesce(
    parent_id is null and fen is null and jsonb_typeof(voice)='object'
    and jsonb_typeof(voice->'moves')='array' and jsonb_array_length(voice->'moves') <= 120
    and (voice->>'duration_ms')::int between 1 and 90000
    and voice->>'mime' in ('audio/webm;codecs=opus','audio/mp4')
    and length(voice->>'start_fen') between 10 and 200
    and voice->>'audio_path' like club_id::text||'/'||author_id::text||'/%', false)
  else voice is null end);
create unique index if not exists voice_path_idx on public.chess_club_messages ((voice->>'audio_path')) where voice is not null;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('schach-treff-voice','schach-treff-voice',false,2000000,array['audio/webm','audio/mp4'])
on conflict(id) do update set public=false,file_size_limit=excluded.file_size_limit,
  allowed_mime_types=excluded.allowed_mime_types;

-- The server reserves a fresh, unguessable key before uploading under the caller's JWT.
-- An abandoned reservation becomes a cleanup job even if the server crashes.
create table if not exists public.schach_voice_files (
  path text primary key check(path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}[.](webm|mp4)$'),
  expires_at timestamptz default now()+interval '10 minutes',
  published boolean not null default false
);
alter table public.schach_voice_files enable row level security;
revoke all on public.schach_voice_files from public,anon,authenticated;
grant select,insert,update,delete on public.schach_voice_files to service_role;
create index if not exists voice_due on public.schach_voice_files(expires_at) where expires_at is not null;

create or replace function public.schach_voice_access(p text, op text) returns boolean
language sql stable security definer set search_path='' as $$
 select exists (
   select 1 from public.chess_club_members m join public.chess_clubs c on c.id=m.club_id
   join public.schach_voice_files f on f.path=p
   left join public.chess_club_messages msg on msg.voice is not null and msg.voice->>'audio_path'=p and msg.club_id=c.id
   where m.user_id=auth.uid() and c.id::text=split_part(p,'/',1)
     and (c.kind='room' or c.slug='chessaz-deutsch') and c.slug<>'world-chat'
     and case when op='insert' then not f.published and f.expires_at>now() and split_part(p,'/',2)=m.user_id::text
       else f.published and msg.id is not null and msg.deleted_at is null
         and (msg.hidden_at is null or m.role in ('admin','moderator'))
         and (op='read' or (op='delete' and (msg.author_id=m.user_id or m.role in ('admin','moderator')))) end
 );
$$;
revoke all on function public.schach_voice_access(text,text) from public,anon;
grant execute on function public.schach_voice_access(text,text) to authenticated;
drop policy if exists voice_read on storage.objects;
create policy voice_read on storage.objects for select to authenticated
 using(bucket_id='schach-treff-voice' and public.schach_voice_access(name,'read'));
drop policy if exists voice_insert on storage.objects;
create policy voice_insert on storage.objects for insert to authenticated
 with check(bucket_id='schach-treff-voice' and public.schach_voice_access(name,'insert'));
drop policy if exists voice_delete on storage.objects;
create policy voice_delete on storage.objects for delete to authenticated
 using(bucket_id='schach-treff-voice' and public.schach_voice_access(name,'delete'));


-- Permissive policies combine with OR. Keep isolation even if a different
-- bucket's legacy policy accidentally grants access to all storage objects.
drop policy if exists voice_read_guard on storage.objects;
create policy voice_read_guard on storage.objects as restrictive for select to authenticated
 using(bucket_id<>'schach-treff-voice' or public.schach_voice_access(name,'read'));
drop policy if exists voice_insert_guard on storage.objects;
create policy voice_insert_guard on storage.objects as restrictive for insert to authenticated
 with check(bucket_id<>'schach-treff-voice' or public.schach_voice_access(name,'insert'));
drop policy if exists voice_delete_guard on storage.objects;
create policy voice_delete_guard on storage.objects as restrictive for delete to authenticated
 using(bucket_id<>'schach-treff-voice' or public.schach_voice_access(name,'delete'));
drop policy if exists voice_update_guard on storage.objects;
create policy voice_update_guard on storage.objects as restrictive for update to authenticated
 using(bucket_id<>'schach-treff-voice') with check(bucket_id<>'schach-treff-voice');
drop policy if exists voice_anon_guard on storage.objects;
create policy voice_anon_guard on storage.objects as restrictive for all to anon
 using(bucket_id<>'schach-treff-voice') with check(bucket_id<>'schach-treff-voice');

create or replace function public.schach_voice_lifecycle() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if tg_op='INSERT' then
   if new.kind='voice' then
     update public.schach_voice_files set published=true, expires_at=null
       where path=new.voice->>'audio_path' and not published and expires_at>now()
       and exists(select from public.chess_club_members m join public.chess_clubs c on c.id=m.club_id
         where m.club_id=new.club_id and m.user_id=new.author_id
           and (c.kind='room' or c.slug='chessaz-deutsch') and c.slug<>'world-chat');
     if not found then raise exception 'invalid voice reservation'; end if;
   end if;
   return new;
 end if;
 if old.voice is not null and (tg_op='DELETE' or new.deleted_at is not null) then
   update public.schach_voice_files set expires_at=now() where path=old.voice->>'audio_path';
   if tg_op='UPDATE' then new.voice=null; end if;
 end if;
 if tg_op='DELETE' then return old; end if;
 return new;
end $$;
revoke all on function public.schach_voice_lifecycle() from public,anon,authenticated;
drop trigger if exists schach_voice_lifecycle on public.chess_club_messages;
create trigger schach_voice_lifecycle before insert or update of deleted_at or delete on public.chess_club_messages
 for each row execute function public.schach_voice_lifecycle();

commit;
