"""A backup without its encryption key must stop before writing anything."""

import os
import shutil
import subprocess
from pathlib import Path

import pytest

SCRIPTS = Path(__file__).resolve().parents[3] / "scripts"

pytestmark = pytest.mark.skipif(
    shutil.which("sh") is None or not SCRIPTS.is_dir(),
    reason="needs a POSIX shell and the repository's scripts folder",
)


def run_backup(script: str, tmp_path: Path, key: str, **extra: str) -> subprocess.CompletedProcess:
    env_file = tmp_path / "env"
    env_file.write_text(f"BACKUP_ENCRYPTION_KEY={key}\n")
    compose_file = tmp_path / "compose.yml"
    compose_file.write_text("services: {}\n")
    # A pg_dump and a docker that always produce a dump, so only the key can stop the script.
    for name in ("pg_dump", "docker"):
        fake = tmp_path / name
        fake.write_text(
            '#!/bin/sh\nwhile [ "$#" -gt 0 ]; do\n'
            '  [ "$1" = "--file" ] && { echo data > "$2"; exit 0; }\n  shift\ndone\necho data\n'
        )
        fake.chmod(0o755)
    return subprocess.run(  # noqa: S603
        ["sh", str(SCRIPTS / script)],  # noqa: S607
        env={
            "PATH": f"{tmp_path}{os.pathsep}{os.environ['PATH']}",
            "HOME": str(tmp_path),
            "ENV_FILE": str(env_file),
            "COMPOSE_FILE": str(compose_file),
            "BACKUP_DIR": str(tmp_path / "backups"),
            "DATABASE_URL": "postgresql://user:secret@localhost/db",
            "BACKUP_ENCRYPTION_KEY": key,
            **extra,
        },
        capture_output=True,
        text=True,
        timeout=20,
        check=False,
    )


@pytest.mark.parametrize("script", ["backup_db.sh", "vps_backup.sh"])
@pytest.mark.parametrize("key", ["", "too-short"])
def test_backup_without_a_valid_key_writes_nothing(script: str, key: str, tmp_path: Path) -> None:
    result = run_backup(script, tmp_path, key)
    assert result.returncode != 0
    assert "BACKUP_ENCRYPTION_KEY" in result.stderr
    assert not list(tmp_path.glob("backups/*"))


@pytest.mark.skipif(shutil.which("openssl") is None, reason="needs openssl")
@pytest.mark.parametrize("script", ["backup_db.sh", "vps_backup.sh"])
def test_backup_with_a_key_leaves_only_the_encrypted_file(script: str, tmp_path: Path) -> None:
    result = run_backup(script, tmp_path, "k" * 32, BACKUP_PBKDF2_ITER="1000")
    assert result.returncode == 0, result.stderr
    assert [file.suffix for file in tmp_path.glob("backups/*")] == [".enc"]


def test_plain_backup_needs_an_explicit_request(tmp_path: Path) -> None:
    """The weekly workflow encrypts the file itself, right after this script."""
    result = run_backup("backup_db.sh", tmp_path, "", BACKUP_ALLOW_PLAINTEXT="1")
    assert result.returncode == 0, result.stderr
    assert [file.suffix for file in tmp_path.glob("backups/*")] == [".dump"]
