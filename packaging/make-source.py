"""Build the public source offer from an audited file list. No runtime files."""
from pathlib import Path, PurePosixPath
from zipfile import ZipFile, ZIP_DEFLATED, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
MANIFEST = ROOT / 'packaging/source-files.txt'
OUTPUT = ROOT / 'web/public/cxy/source.zip'
PREFIX = 'chaoxinyun-new-api/'
FILES = MANIFEST.read_text(encoding='utf-8').splitlines()
seen = set()
temp = OUTPUT.with_suffix('.tmp')
with ZipFile(temp, mode='w', compression=ZIP_DEFLATED, compresslevel=6) as z:
    for line in FILES:
        mode, name = line.split(' ', 1)
        rel = PurePosixPath(name)
        source = ROOT.joinpath(*rel.parts)
        if (mode not in ('644','755') or not source.is_file() or
            not source.resolve().is_relative_to(ROOT) or '..' in rel.parts or
            rel.is_absolute() or name in seen or source.is_symlink() or
            rel.name in {'.env', 'source.zip', 'source.tmp'} or
            any(p in rel.parts for p in ('.git', 'node_modules', '__pycache__')) or
            source.suffix.lower() in ('.dpapi', '.db', '.sqlite', '.log', '.gguf')):
            raise ValueError(f'Unsafe, missing or duplicate source entry: {name}')
        seen.add(name)
        entry = ZipInfo(PREFIX + name, date_time=(2026, 12, 16, 0, 0, 0))
        entry.create_system = 3
        entry.external_attr = (0o100000 | int(mode, 8)) << 16
        z.writestr(entry, source.read_bytes(), compress_type=ZIP_DEFLATED, compresslevel=6)
with ZipFile(temp) as z:
    if z.testzip() is not None:
        raise RuntimeError('Source archive integrity check failed')
temp.replace(OUTPUT)
print('Packaged', len(seen), 'source files into', OUTPUT.name)
