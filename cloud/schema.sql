-- One atomic installation in an empty CloudBase public schema.
create table ball_users (
 id serial primary key, username text unique not null, email text,
 password_hash text not null, is_admin boolean not null default false, created_at timestamptz default now()
);
create table ball_sessions (
 token_hash text primary key, user_id int not null references ball_users on delete cascade,
 expires_at timestamptz not null
);
create index on ball_sessions(expires_at);
create table ball_players (
 id serial primary key, name text not null, info jsonb not null
);
create unique index ball_normal_name on ball_players(lower(trim(name)));
create table ball_user_profiles (
 id serial primary key, auth_user_id int references ball_users on delete set null, nickname text,
 height float8, weight float8, arm_span float8, vertical_jump float8, running_jump float8,
 position text, play_style jsonb, created_at timestamptz default now()
);
create table ball_talent_scores (
 id serial primary key, user_id int not null unique references ball_user_profiles on delete cascade,
 matched_star text, matched_star_active jsonb, matched_star_fun jsonb, scores jsonb,
 comments jsonb, ai_report jsonb, version text default 'active', created_at timestamptz default now()
);
create table ball_rankings (
 id serial primary key, user_id int not null unique references ball_user_profiles on delete cascade,
 total_score float8 not null, rank_type text default 'total', created_at timestamptz default now()
);
create index on ball_rankings(total_score desc);
create table ball_video_uploads (
 id serial primary key, user_id int references ball_user_profiles on delete cascade,
 video_path text, status text, created_at timestamptz default now()
);
create table ball_duel_comparisons (
 id serial primary key, user1_id int references ball_user_profiles on delete cascade,
 user2_id int references ball_user_profiles on delete cascade, comparison_data jsonb,
 winner_id int, created_at timestamptz default now()
);
create table ball_image_uploads (
 id serial primary key, player_name text not null, player_id int references ball_players,
 image_type text check(image_type in ('profile','action')), file_path text not null,
 original_name text, uploaded_by int references ball_users on delete set null,
 status text default 'pending', created_at timestamptz default now()
);
create table ball_game_photos (
 id serial primary key, title text not null, game_date date, location text, description text,
 file_path text not null, original_name text, uploaded_by int references ball_users on delete set null,
 created_at timestamptz default now()
);
create table ball_player_submissions (
 id serial primary key, name text not null, name_cn text, nickname text, team text,
 team_abbr text, position text, height text, weight text, honors text, action_description text,
 submitted_by int references ball_users on delete set null, status text default 'pending',
 created_at timestamptz default now()
);
do $security$
declare t text;
begin
 foreach t in array array['users','sessions','players','user_profiles','talent_scores','rankings',
 'video_uploads','duel_comparisons','image_uploads','game_photos','player_submissions'] loop
   execute format('alter table public.ball_%s enable row level security',t);
   execute format('revoke all on public.ball_%s from public,anon,authenticated',t);
   execute format('grant select,insert,update,delete on public.ball_%s to service_role',t);
   if t <> 'sessions' then
     execute format('revoke all on sequence public.ball_%s_id_seq from public,anon,authenticated',t);
     execute format('grant usage,select,update on sequence public.ball_%s_id_seq to service_role',t);
   end if;
 end loop;
end $security$;

create function ball_import(payload jsonb) returns void language plpgsql set search_path = public, pg_temp as $f$
declare t text;
begin
 lock table ball_users,ball_players in exclusive mode;
 if exists(select 1 from ball_users) or exists(select 1 from ball_players) then
   raise exception 'already initialized';
 end if;
 insert into ball_players(id,name,info)
 select (p->>'id')::int,p->>'name',p-'id' from jsonb_array_elements(payload->'players') p;
 foreach t in array array['players','users','user_profiles','talent_scores','rankings',
  'video_uploads','duel_comparisons','image_uploads','game_photos','player_submissions'] loop
   if t <> 'players' then
     execute format('insert into ball_%s select * from jsonb_populate_recordset(null::ball_%s,$1)',t,t) using payload->t;
   end if;
   execute format('select setval(''ball_%s_id_seq'',coalesce(max(id),0)+1,false) from ball_%s',t,t);
 end loop;
end $f$;

create function ball_analyze(uid int, profile jsonb, result jsonb) returns int language plpgsql set search_path = public, pg_temp as $f$
declare pid int;
begin
 insert into ball_user_profiles(auth_user_id,nickname,height,weight,arm_span,vertical_jump,running_jump,position,play_style)
 values (uid,profile->>'nickname',(profile->>'height')::float8,(profile->>'weight')::float8,
 (profile->>'armSpan')::float8,(profile->>'verticalJump')::float8,(profile->>'runningJump')::float8,
 profile->>'position',profile->'playStyle') returning id into pid;
 insert into ball_talent_scores(user_id,matched_star,matched_star_active,matched_star_fun,scores,comments,ai_report)
 values(pid,result->>'matchedStar',result->'matchedStarActive',result->'matchedStarFun',result->'scores',result->'comments',result->'aiReport');
 insert into ball_rankings(user_id,total_score) values(pid,(result->>'totalScore')::float8);
 return pid;
end $f$;

create function ball_approve_image(upload_id int) returns text language plpgsql set search_path = public, pg_temp as $f$
declare u ball_image_uploads;
begin
 update ball_image_uploads set status='approved' where id=upload_id and status='pending' returning * into u;
 if not found then return null; end if;
 update ball_players set info=info || jsonb_build_object(
   case u.image_type when 'profile' then 'profileImage' else 'actionGif' end,u.file_path)
 where id=u.player_id;
 if not found then raise exception 'player not found'; end if;
 return u.file_path;
end $f$;

create function ball_approve_player(sub_id int, details jsonb) returns int language plpgsql set search_path = public, pg_temp as $f$
declare star text; pid int;
begin
 update ball_player_submissions set status='approved' where id=sub_id and status='pending' returning name into star;
 if not found then return null; end if;
 insert into ball_players(name,info) values(star,details || jsonb_build_object('name',star)) returning id into pid;
 return pid;
end $f$;

revoke all on function ball_import(jsonb),ball_analyze(int,jsonb,jsonb),ball_approve_player(int,jsonb),ball_approve_image(int) from public,anon,authenticated;
grant execute on function ball_import(jsonb),ball_analyze(int,jsonb,jsonb),ball_approve_player(int,jsonb),ball_approve_image(int) to service_role;
