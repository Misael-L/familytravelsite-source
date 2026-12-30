-- Retire only this named inactive preparation. Active/changed jobs refuse.
begin;
set local search_path=pg_catalog;
set local lock_timeout='5s';
do $retire$
declare job record;
begin
 if current_user<>'postgres'then raise exception 'Operator required'using errcode='42501';end if;
 if not has_any_column_privilege(current_user,'cron.job','UPDATE')then raise exception 'Reviewed operator row-lock privilege on cron.job required'using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtextextended('family-photo-tracking-scheduler-prepare-v1',0));
 select*into strict job from cron.job where jobname='family-photo-tracking-v1'for update;
 if job.active or job.username<>'postgres'or job.schedule<>'* * * * *'
 or job.command is distinct from $cmd$select net.http_post(
 url:=(select decrypted_secret from vault.decrypted_secrets where name='family_photo_tracking_endpoint_v1'),
 headers:=jsonb_build_object('Content-Type','application/json','x-cron-secret',(select decrypted_secret from vault.decrypted_secrets where name='family_photo_tracking_cron_v1')),
 body:='{}'::jsonb,timeout_milliseconds:=20000);$cmd$then raise exception 'Exact inactive preparation required; preserve changed job'using errcode='55000';end if;
 perform cron.unschedule(job.jobid);
end;
$retire$;
commit;
