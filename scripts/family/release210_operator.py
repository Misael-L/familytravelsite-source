"""Closed schema210 identities; reuse the qualified native identity/TTL guards."""
from enum import Enum
from release195_operator import ReleaseOperator as PreviousOperator
from recovery_migration import literal


class ReleaseOperator(Enum):
    DIRECT = 'direct-postgres-210'
    CLI = 'cli-postgres-210'

    @property
    def _native(self): return PreviousOperator[self.name]

    @property
    def setup(self): return self._native.setup

    @property
    def guard(self): return self._native.guard

    @property
    def login(self): return self._native.login

    def admission_guard_for(self, maximum_release_seconds, *, credential_lifetime_seconds=None):
        return self._native.admission_guard_for(maximum_release_seconds, credential_lifetime_seconds=credential_lifetime_seconds)

    @property
    def context(self):
        return ("jsonb_build_object('profile'," + literal(self.value)
                + ",'requested_login'," + literal(self.login)
                + ",'session_user',session_user,'current_user',current_user,"
                "'roles',(select jsonb_agg(to_jsonb(r) order by oid) from pg_roles r "
                "where rolname in (session_user,current_user)),"
                "'memberships',(select coalesce(jsonb_agg(to_jsonb(m) order by roleid,member,grantor),'[]'::jsonb) "
                "from pg_auth_members m where member in (session_user::regrole::oid,current_user::regrole::oid)))")


def checked(operator):
    if type(operator) is not ReleaseOperator:
        raise ValueError('Explicit schema210 operator required')
    return operator
