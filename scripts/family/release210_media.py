"""Exact fifteen-file release profile for the shared media-owner controller.

No connection, target selection, hosted deployment or automatic reopening.
Use only after guarded admission/drain and before separately qualified release
sequencing. The historical controller's five-file methods are refused here.
"""
from maintenance_replay import token
from release210_operator import ReleaseOperator, checked
from media_control import MediaController, ownership_assertion, probe_query
from channel_protocol import FINAL_REPLY
import release210_maintenance as release


def acquire_transaction(nonce, *, operator=ReleaseOperator.DIRECT):
    checked(operator)
    return ("begin isolation level read committed;\nset local search_path=pg_catalog;\nset local timezone='UTC';\n" + operator.guard
            + "set local lock_timeout='4s';\nset local statement_timeout='30s';\n"
            + "set local idle_in_transaction_session_timeout='90s';\n"
            + release.window_assertion(nonce, 195, operator=operator) + """
lock table storage.buckets, storage.s3_multipart_uploads,
  storage.s3_multipart_uploads_parts in share mode;
lock table storage.objects in exclusive mode;
""" + FINAL_REPLY + "select json_build_object('media_barrier_ready',true,'nonce'," + token(nonce)
            + ",'pid',pg_backend_pid(),'isolation',current_setting('transaction_isolation'),"
            + "'backend_start',(select backend_start from pg_stat_activity where pid=pg_backend_pid()),"
            + "'xact_start',(select xact_start from pg_stat_activity where pid=pg_backend_pid()),"
            + "'xid',pg_current_xact_id()::text);\n")


class ReleaseController(MediaController):
    def __init__(self, *args, operator=ReleaseOperator.DIRECT, **options):
        checked(operator)
        self._role_guard, self._session_setup = operator.guard, operator.setup
        self._window_check = lambda nonce, count: release.window_assertion(nonce, count, operator=operator)
        self._acquire_transaction = lambda nonce: acquire_transaction(nonce, operator=operator)
        self._release_group = lambda root, nonce: release.migration_group(root, nonce, operator=operator)
        super().__init__(*args, **options)
        self._ledger = 195

    def apply_release_group(self, root):
        self._require('captured')
        self._pause()
        self._probe('before_migration')
        try:
            group = self._release_group(root, self._nonce)
        except Exception:
            self._fail('Qualified schema210 migration source changed')
        challenge = self._challenge()
        response = self._request(
            ownership_assertion(self._identity, 195, window_check=self._window_check, role_guard=self._role_guard)
            + group + probe_query(self._nonce, challenge, 'after_migration', 210,
                                  window_check=self._window_check, role_guard=self._role_guard))
        self._accept(response, challenge, 'after_migration', 210)
        self._ledger, self._phase = 210, 'migrated'

    def commit_release_group(self):
        return self._commit_group(210)

    def apply_qualified_five_file_group(self, root):
        self._require('captured')
        self._fail('Historical five-file method refused by the fifteen-file profile')

    def commit_qualified_group(self):
        self._require('migrated')
        self._fail('Historical commit method refused by the fifteen-file profile')
