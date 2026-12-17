-- Apply once to existing installations, or after schema.sql on a new installation.
begin;
alter table public.ball_game_photos add column if not exists status text
  not null default 'approved' check(status in ('pending','approved','rejected'));
alter table public.ball_game_photos alter column status set default 'pending';

-- Switch the player and the upload preview together. Never overwrite a newer approval.
create or replace function public.ball_publish_image(pid int, slot text, source_path text, target_path text)
returns boolean language plpgsql set search_path = public, pg_temp as $f$
begin
 if slot not in ('profileImage','actionGif') or source_path not like 'cloud:%'
    or target_path <> (case slot when 'profileImage' then 'images/' else 'gifs/' end) || substr(source_path,7)
 then raise exception 'invalid image'; end if;
 update ball_players set info=info || jsonb_build_object(slot,target_path)
 where id=pid and info->>slot=source_path;
 if not found then return false; end if;
 update ball_image_uploads set file_path=target_path
 where player_id=pid and file_path=source_path and status='approved';
 return not exists(select from ball_players where info->>'profileImage'=source_path or info->>'actionGif'=source_path)
    and not exists(select from ball_image_uploads where file_path=source_path)
    and not exists(select from ball_game_photos where file_path=source_path);
end $f$;
revoke all on function public.ball_publish_image(int,text,text,text) from public,anon,authenticated;
grant execute on function public.ball_publish_image(int,text,text,text) to service_role;
commit;
