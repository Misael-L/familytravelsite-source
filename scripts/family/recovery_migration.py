"""Bind an offline replay transaction to immutable source and its migration role.

The rehearsal ledger stores the original file as one text-array element. It is
not a claim to reproduce the Supabase CLI's statement-splitting representation.
No network, connection string or database execution is provided by this module.
"""
from hashlib import sha256
import re


def literal(value):
    return "'" + value.replace("'", "''") + "'"


def migration_parts(name, body, expected_sha256):
    """Validate immutable source and return its body and exact ledger receipt."""
    if not re.fullmatch(r'[0-9]{14}_[a-z0-9_]+\.sql', name):
        raise ValueError('Invalid migration filename')
    if sha256(body).hexdigest() != expected_sha256:
        raise ValueError('Migration source hash changed')
    source = body.decode('utf-8')
    # A sealed predecessor ends NOTIFY and the outer COMMIT on the same line.
    # Recognize only those exact immutable bytes; the ledger still stores source.
    parse_source = source
    if (name == '20261205004932_family_file_workspace_and_selection.sql'
            and expected_sha256 == '21a8056c79a96c6dec02a07a43c478af8c0719586ee02ee4896dcd0e7dd9b6ee'):
        suffix = "notify pgrst,'reload schema';commit;\n"
        if not source.endswith(suffix):
            raise ValueError('Sealed inline transaction boundary changed')
        parse_source = source[:-len('commit;\n')] + '\ncommit;\n'
    lines = parse_source.splitlines(keepends=True)
    begins = [i for i, line in enumerate(lines) if re.fullmatch(r'\s*begin;\s*', line, re.I)]
    commits = [i for i, line in enumerate(lines) if re.fullmatch(r'\s*commit;\s*', line, re.I)]
    if len(begins) != 1 or len(commits) != 1 or begins[0] >= commits[0]:
        raise ValueError('Expected one explicit outer transaction')
    first, last = begins[0], commits[0]
    if any(line.strip() and not line.lstrip().startswith('--')
           for line in lines[:first] + lines[last + 1:]):
        raise ValueError('SQL outside the explicit transaction')
    version, title = name[:-4].split('_', 1)
    inner = ''.join(lines[first + 1:last])
    ledger = ('insert into supabase_migrations.schema_migrations(version,name,statements) values ('
              + literal(version) + ',' + literal(title) + ',array[' + literal(source) + ']::text[]);\n')
    return inner, ledger


def replay_transaction(name, body, expected_sha256, *, inject_failure=False):
    inner, ledger = migration_parts(name, body, expected_sha256)
    role_guard = """do $replay_role$
begin
  if current_user <> 'postgres' or session_user <> 'postgres'
     or current_setting('is_superuser') <> 'off' then
    raise exception 'Replay requires the direct managed migration login' using errcode='42501';
  end if;
end;
$replay_role$;
"""
    return ('begin;\n' + role_guard + inner + '\n' + ledger
            + ('select 1/0;\n' if inject_failure else '') + 'commit;\n')
