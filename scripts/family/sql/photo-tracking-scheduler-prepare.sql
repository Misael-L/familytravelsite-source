-- Preparation only. Run with psql as postgres against a separately qualified
-- target after independent release admission. No secrets or URLs are embedded.
-- Existing Vault entries (created outside this packet):
-- family_photo_tracking_endpoint_v1 : exact hosted dispatch endpoint
-- family_photo_tracking_cron_v1     : separate random 32..256-character secret
-- This does NOT create Vault entries, enable a worker, or activate a cron job.
-- The local Edge candidate intentionally refuses hosted targets. An admitted
-- hosted Edge profile and exact-artifact checks remain prerequisites to activation.
begin;
set local search_path=pg_catalog;
set local lock_timeout='5s';
set local statement_timeout='30s';
do $prepare$
declare endpoint text;secret text;prepared bigint;v_command text;
begin
 if current_user<>'postgres' or to_regclass('family_auth.photo_tracking_export_install_v1')is null
 or family_auth.photo_tracking_export_contract_v1()is distinct from(select installed_contract from family_auth.photo_tracking_export_install_v1 where singleton)then
  raise exception 'Exact qualified tracking/export installation required'using errcode='55000';end if;
 if not exists(select from pg_extension where extname='pg_cron')or not exists(select from pg_extension where extname='pg_net')
 or to_regclass('vault.decrypted_secrets')is null then raise exception 'Pre-existing Cron, Net and Vault required'using errcode='55000';end if;
 perform pg_advisory_xact_lock(hashtextextended('family-photo-tracking-scheduler-prepare-v1',0));
 -- pg_net stores plaintext request headers. Refuse unsafe queue visibility;
 -- do not change shared extension ACLs or place a service-role key in cron.
 if exists(select from pg_roles r where r.rolcanlogin and r.rolname<>'postgres'and not r.rolsuper
 and(has_table_privilege(r.oid,'net.http_request_queue','SELECT')or has_column_privilege(r.oid,'net.http_request_queue','headers','SELECT')))
 or exists(select from unnest(array['anon','authenticated'])role where (has_table_privilege(role,'net.http_request_queue','SELECT')or has_column_privilege(role,'net.http_request_queue','headers','SELECT')))then
  raise exception 'Review request queue access before preparing credentialed scheduling'using errcode='42501';end if;
 if not has_any_column_privilege(current_user,'cron.job','UPDATE')then raise exception 'Reviewed operator row-lock privilege on cron.job required'using errcode='42501';end if;
 if exists(select from cron.job where jobname='family-photo-tracking-v1')then raise exception 'Named schedule already exists; inspect rather than replace'using errcode='55000';end if;
 if(select count(*)from vault.decrypted_secrets where name='family_photo_tracking_endpoint_v1')<>1
 or(select count(*)from vault.decrypted_secrets where name='family_photo_tracking_cron_v1')<>1 then raise exception 'Exactly two named operator Vault entries required'using errcode='55000';end if;
 select decrypted_secret into endpoint from vault.decrypted_secrets where name='family_photo_tracking_endpoint_v1';
 select decrypted_secret into secret from vault.decrypted_secrets where name='family_photo_tracking_cron_v1';
 if endpoint!~'^https://[a-z0-9]{20}[.]supabase[.]co/functions/v1/dispatch-photo-downloads$'
 or length(secret)not between 32 and 256 or secret~'[[:cntrl:]]'then raise exception 'Exact endpoint and bounded dedicated secret required'using errcode='22023';end if;
 v_command:=$cmd$select net.http_post(
 url:=(select decrypted_secret from vault.decrypted_secrets where name='family_photo_tracking_endpoint_v1'),
 headers:=jsonb_build_object('Content-Type','application/json','x-cron-secret',(select decrypted_secret from vault.decrypted_secrets where name='family_photo_tracking_cron_v1')),
 body:='{}'::jsonb,timeout_milliseconds:=20000);$cmd$;
 select cron.schedule('family-photo-tracking-v1','* * * * *',v_command)into prepared;
 -- Creation and disabling commit together: no visible active interval.
 perform cron.alter_job(prepared,active:=false);
 if not exists(select from cron.job where jobid=prepared and not active and username='postgres'and jobname='family-photo-tracking-v1'and schedule='* * * * *'and cron.job.command=v_command)then
  raise exception 'Inactive scheduler preparation differs'using errcode='55000';end if;
end;
$prepare$;
commit;
