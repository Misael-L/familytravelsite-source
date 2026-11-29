"""Closed operator choices for the seven-file release; no credential access.

The CLI profile preserves the authenticated login and assumes the managed
execution role explicitly. Historical direct-login recipes remain unchanged.
"""
from enum import Enum

from maintenance_replay import ROLE_GUARD
from recovery_migration import literal


class ReleaseOperator(Enum):
    DIRECT = 'direct-postgres-193'
    CLI = 'cli-postgres-193'

    @property
    def login(self):
        return 'cli_login_postgres' if self is ReleaseOperator.CLI else 'postgres'

    @property
    def setup(self):
        return 'set role postgres;\n' if self is ReleaseOperator.CLI else ''

    @property
    def guard(self):
        if self is ReleaseOperator.DIRECT:
            return ROLE_GUARD
        return """do $cli_operator$
begin
  if session_user <> 'cli_login_postgres' or current_user <> 'postgres'
     or current_setting('is_superuser') <> 'off'
     or not exists(select 1 from pg_roles where rolname=session_user
       and rolcanlogin and not rolsuper and not rolinherit and not rolcreaterole
       and not rolcreatedb and not rolreplication and not rolbypassrls
       and rolvaliduntil is not null and isfinite(rolvaliduntil) and rolvaliduntil > clock_timestamp())
     or not exists(select 1 from pg_roles where rolname=current_user and not rolsuper and rolcanlogin)
     or not pg_has_role(session_user,'postgres','SET') then
    raise exception 'Seven-file CLI operator identity or delegation changed' using errcode='42501';
  end if;
end $cli_operator$;
"""

    @property
    def admission_guard(self):
        # Leave room for the bounded owner lease and subsequent installation /
        # reopen checks. Expiry or catalog drift later still fails closed; it
        # never authorizes silently renewing credentials in a paused window.
        if self is ReleaseOperator.DIRECT:
            return self.guard
        return self.guard + """do $cli_admission$ begin
  if not exists(select 1 from pg_roles where rolname=session_user
      and rolvaliduntil > clock_timestamp() + interval '20 minutes') then
    raise exception 'CLI credential runway insufficient before pause' using errcode='42501';
  end if;
end $cli_admission$;
"""

    def admission_guard_for(self, maximum_release_seconds, *, credential_lifetime_seconds=None):
        """Closed release budgets; reserve a minute beyond the short window.

        The caller enforces the original journal maximum. Managed five-minute
        credentials in a ten-minute journal require an explicit post-database
        handoff, not coverage of the entire journal by one credential. Neither
        profile renews a password or changes a managed role's TTL. The default
        ten-minute profile retains its twenty-minute admission.
        """
        if type(maximum_release_seconds) is not int or maximum_release_seconds not in (180, 600):
            raise ValueError('Explicit180 or600 second release budget required')
        if credential_lifetime_seconds is not None:
            if (self is not ReleaseOperator.CLI or maximum_release_seconds!=600
                    or type(credential_lifetime_seconds) is not int or credential_lifetime_seconds!=300):
                raise ValueError('Managed300-second credentials require the explicit600-second CLI window')
        elif maximum_release_seconds == 600:
            return self.admission_guard
        if self is not ReleaseOperator.CLI:
            raise ValueError('Short credential window requires the explicit CLI operator')
        return self.guard + """do $cli_admission$ begin
  if not exists(select 1 from pg_roles where rolname=session_user
      and rolvaliduntil > clock_timestamp() + interval '240 seconds') then
    raise exception 'CLI credential runway insufficient before pause' using errcode='42501';
  end if;
end $cli_admission$;
"""

    @property
    def context(self):
        # pg_roles omits password hashes. Pin identities, OIDs, catalog attributes
        # (including credential expiry) and outgoing grants, not credential bytes.
        return ("jsonb_build_object('profile'," + literal(self.value)
                + ",'requested_login'," + literal(self.login)
                + ",'session_user',session_user,'current_user',current_user,"
                "'roles',(select jsonb_agg(to_jsonb(r) order by oid) from pg_roles r "
                "where rolname in (session_user,current_user)),"
                "'memberships',(select coalesce(jsonb_agg(to_jsonb(m) order by roleid,member,grantor),'[]'::jsonb) "
                "from pg_auth_members m where member in (session_user::regrole::oid,current_user::regrole::oid)))")


def checked(operator):
    if type(operator) is not ReleaseOperator:
        raise ValueError('Explicit supported seven-file operator profile required')
    return operator
