"""Read bounded native archives and prove unchanged tested runtime bytes."""

from __future__ import annotations

import hashlib
import json
import re
import tarfile
import xml.etree.ElementTree as ET
from pathlib import Path, PurePosixPath

APP_ID = 'vansor_relations'
SIGNATURE = 'appinfo/signature.json'
VERSION = re.compile(r'(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)')


def require(condition: bool, message: str) -> None:
    """Retain verification gates when Python assertions are disabled."""
    if not condition:
        raise ValueError(message)


def sha256(path: Path) -> str:
    """Hash exact artifact bytes without loading an entire archive into memory."""
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def inspect_archive(path: Path, *, signed: bool) -> dict:
    """Reject unsafe members and identify every runtime file in a stable app archive."""
    require(path.is_file() and 0 < path.stat().st_size <= 20_000_000,
            'Native archive must be a nonempty file no larger than 20 MB')
    files, seen, contents, total = {}, set(), {}, 0
    with tarfile.open(path, 'r:gz') as archive:
        for index, member in enumerate(archive):
            require(index < 12000, 'Native archive has too many members')
            name = PurePosixPath(member.name)
            require(not name.is_absolute() and name.parts and name.parts[0] == APP_ID
                    and '..' not in name.parts and '\\' not in member.name
                    and (member.isfile() or member.isdir()),
                    'Native archive contains an unsafe path or unsupported member')
            normalized = name.as_posix()
            require(normalized not in seen, 'Native archive contains duplicate paths')
            seen.add(normalized)
            if member.isdir():
                continue
            relative = name.relative_to(APP_ID).as_posix()
            require(relative != '.', 'Native archive root must be a directory')
            total += member.size
            require(0 <= member.size <= 100_000_000 and total <= 100_000_000,
                    'Uncompressed native archive exceeds its allowed size')
            with archive.extractfile(member) as stream:
                files[relative] = hashlib.file_digest(stream, 'sha256').hexdigest()
            if relative in {'appinfo/info.xml', SIGNATURE}:
                require(member.size < 512 * 1024, 'Native metadata exceeds its allowed size')
                contents[relative] = archive.extractfile(member).read()
    require('appinfo/info.xml' in contents, 'Native archive has no app metadata')
    for relative in files:
        require(all(parent.as_posix() not in files for parent in PurePosixPath(relative).parents),
                'Native archive uses a regular file as a parent directory')
    info = ET.fromstring(contents['appinfo/info.xml'])
    version = info.findtext('version', '')
    require(info.findtext('id') == APP_ID and VERSION.fullmatch(version) is not None,
            'Native archive identity or stable version is invalid')
    require((SIGNATURE in files) is signed,
            'Expected a signed archive' if signed else 'Unsigned comparison artifact already has a signature')
    if signed:
        signature = json.loads(contents[SIGNATURE])
        require(isinstance(signature, dict) and isinstance(signature.get('hashes'), dict)
                and isinstance(signature.get('certificate'), str) and bool(signature['certificate'])
                and isinstance(signature.get('signature'), str) and bool(signature['signature']),
                'Integrity signature metadata is incomplete')
    return {'version': version, 'files': files, 'sha256': sha256(path),
            'bytes': path.stat().st_size, 'metadata': contents}


def compare_runtime(unsigned: Path, signed: Path, version: str) -> dict:
    """Require the signature file to be the sole addition to tested runtime bytes."""
    before = inspect_archive(unsigned, signed=False)
    after = inspect_archive(signed, signed=True)
    require(before['version'] == after['version'] == version,
            'Tested and signed artifact versions must identify the selected release')
    expected = dict(after['files'])
    expected.pop(SIGNATURE)
    require(before['files'] == expected,
            'Signed runtime differs from the tested unsigned artifact')
    return {'status': 'passed', 'appId': APP_ID, 'version': version,
            'unsignedSha256': before['sha256'], 'signedSha256': after['sha256'],
            'unsignedFiles': len(before['files']), 'signedFiles': len(after['files']),
            'onlyAddedFile': SIGNATURE, 'allTestedRuntimeFilesUnchanged': True,
            'metadataAndSchemaFilesUnchanged': True}
