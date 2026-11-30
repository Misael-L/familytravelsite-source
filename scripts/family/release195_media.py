"""Exact nine-file release profile for the shared media-owner controller.

No connection, target selection, hosted deployment or automatic reopening.
Use only after guarded admission/drain and before separately qualified release
sequencing. The historical controller's five-file methods are refused here.
"""
from maintenance_replay import token
from release195_operator import ReleaseOperator, checked
from media_control import MediaController
from channel_protocol import FINAL_REPLY
import release195_maintenance as release


def acquire_transaction(nonce, *, operator=ReleaseOperator.DIRECT):
    checked(operator)
    return ("begin isolation level read committed;\nset local search_path=pg_catalog;\nset local timezone='UTC';\n" + operator.guard
            + "set local lock_timeout='4s';\nset local statement_timeout='30s';\n"
            + "set local idle_in_transaction_session_timeout='90s';\n"
            + release.window_assertion(nonce, 186, operator=operator) + """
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

    def apply_release_group(self, root):
        return self._apply_group(root, self._release_group, 195)

    def commit_release_group(self):
        return self._commit_group(195)

    def apply_qualified_five_file_group(self, root):
        self._require('captured')
        self._fail('Historical five-file method refused by the nine-file profile')

    def commit_qualified_group(self):
        self._require('migrated')
        self._fail('Historical commit method refused by the nine-file profile')
