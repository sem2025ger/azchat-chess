begin;
alter table public.chess_club_messages drop constraint chess_club_messages_kind_check,
 add constraint chess_club_messages_kind_check check(kind in ('text','challenge','voice','club_board'));
create policy kb_no_post on public.chess_club_messages as restrictive for insert to authenticated,anon
 with check(kind <> 'club_board');
create policy kb_no_edit on public.chess_club_messages as restrictive for update to authenticated,anon
 using(kind <> 'club_board') with check(kind <> 'club_board');
create policy kb_private on public.chess_club_messages as restrictive for select to authenticated
 using(kind <> 'club_board' or private.my_club_member(club_id));

create table public.kb_seasons(
 season date primary key check(extract(day from season)=1),
 game jsonb not null,
 pieces jsonb not null check(jsonb_array_length(pieces) between 18 and 24)
);
create table public.kb_days(
 day date primary key, puzzle jsonb not null
);
create table public.kb_entries(
 season date references public.kb_seasons, club uuid references public.chess_clubs on delete cascade,
 primary key(season,club)
);
create table public.kb_players(
 season date, actor uuid, club uuid not null,
 primary key(season,actor), unique(season,actor,club),
 foreign key(season,club) references public.kb_entries on delete cascade
);
create table public.kb_solves(
 day date, actor uuid, club uuid not null, season date not null,
 slot integer check(slot between 1 and 24), piece jsonb,
 primary key(day,actor), unique(season,club,slot),
 check(season=date_trunc('month',day::timestamp)::date),
 check((slot is null)=(piece is null)),
 foreign key(season,actor,club) references public.kb_players(season,actor,club) on delete cascade
);
do $$
declare t text;
begin
 foreach t in array array['kb_seasons','kb_days','kb_entries','kb_players','kb_solves'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public,anon,authenticated,service_role',t);
  execute format('grant select,insert on public.%I to service_role',t);
 end loop;
end $$;

-- Row locking requires UPDATE on at least one column.
grant update (club) on public.kb_entries to service_role;

-- Only the verified server invokes this. p_limit comes from server code, never HTTP.
create function public.kb_award(p_actor uuid,p_club uuid,p_day date,p_limit integer)
returns text language plpgsql set search_path=public,pg_temp as $$
declare
 s date:=date_trunc('month',p_day::timestamp)::date;
 n integer; today_count integer; token jsonb;
begin
 if p_limit is null or p_limit<1 then raise exception 'limit'; end if;
 perform 1 from kb_entries e join chess_clubs c on c.id=e.club
  join chess_club_members m on m.club_id=c.id
  where e.season=s and e.club=p_club and c.kind='room' and c.slug not in ('world-chat','chessaz-deutsch')
  and m.user_id=p_actor for update of e for key share of m,c;
 if not found or p_day is distinct from (clock_timestamp() at time zone 'Europe/Berlin')::date
 or not exists(select from kb_days where day=p_day) then raise exception 'unavailable'; end if;
 insert into kb_players values(s,p_actor,p_club) on conflict do nothing;
 if not exists(select from kb_players where season=s and actor=p_actor and club=p_club) then return 'practice'; end if;
 if exists(select from kb_solves where day=p_day and actor=p_actor) then return 'repeat'; end if;
 select count(slot),count(slot) filter(where day=p_day) into n,today_count
 from kb_solves where season=s and club=p_club;
 if today_count<p_limit then select pieces->n into token from kb_seasons where season=s; end if;
 insert into kb_solves values(p_day,p_actor,p_club,s,case when token is not null then n+1 end,token);
 if token is null then return 'participant'; end if;
 insert into chess_club_messages(club_id,author_id,kind,body) values(p_club,p_actor,'club_board',token::text);
 return 'placed';
end $$;
revoke all on function public.kb_award from public,anon,authenticated;
grant execute on function public.kb_award to service_role;

create function public.kb_join(p_actor uuid,p_club uuid) returns void language sql set search_path='' as $$
 insert into public.kb_entries
 select date_trunc('month',now() at time zone 'Europe/Berlin')::date,c.id
 from public.chess_clubs c join public.chess_club_members m on m.club_id=c.id
 where c.id=p_club and c.kind='room' and c.slug not in ('world-chat','chessaz-deutsch')
 and m.user_id=p_actor and (m.role='admin' or c.created_by=p_actor) on conflict do nothing
$$;
revoke all on function public.kb_join from public,anon,authenticated;
grant execute on function public.kb_join to service_role;

-- Aggregate before PostgREST pagination. Freeze the tie-break at the close of finish day.
create function public.kb_standings(p_season date) returns table(name text,board jsonb,finished date,solvers bigint)
language sql stable set search_path=public,pg_temp as $$
 with teams as (
 select c.name,c.id,coalesce(jsonb_agg(a.piece order by slot) filter(where slot is not null),'[]') board,
 max(a.day) filter(where slot=jsonb_array_length(g.pieces)) finished
 from kb_entries e join chess_clubs c on c.id=e.club join kb_seasons g using(season)
 left join kb_solves a using(season,club) where e.season=p_season group by c.id
 )
 select t.name,t.board,t.finished,(select count(distinct actor) from kb_solves a
 where a.season=p_season and a.club=t.id and a.day<=t.finished)
 from teams t order by jsonb_array_length(t.board) desc,t.finished,4 desc,t.name,t.id
$$;
revoke all on function public.kb_standings from public,anon,authenticated;
grant execute on function public.kb_standings to service_role;
commit;
