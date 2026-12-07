import argparse
import hashlib
import json
import shutil
import sys
import tempfile
import zipfile
from datetime import datetime, timezone
from pathlib import Path

PREFIXES = (
    "assets/assets/main/",
    "assets/assets/config_vi/",
    "assets/assets/building/",
    "assets/src/chunks/",
)
FILES = (
    "assets/application.js",
    "assets/src/import-map.json",
    "assets/src/settings.json",
    "assets/src/system.bundle.js",
)


def sha256_file(path):
    digest = hashlib.sha256()
    with open(path, "rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def find_source(repo):
    candidates = sorted((repo / "apk").glob("*.apks"))
    if not candidates:
        raise SystemExit("No .apks found in apk/")
    return candidates[0]


def open_split(source):
    if source.suffix.lower() == ".apks":
        with zipfile.ZipFile(source) as bundle:
            entries = [name for name in bundle.namelist() if name.lower().endswith("split_it.apk")]
            if not entries:
                raise SystemExit("No split_IT.apk inside .apks")
            entry = entries[0]
            tmp = tempfile.NamedTemporaryFile(prefix="split_IT_", suffix=".apk", delete=False)
            digest = hashlib.sha256()
            size = 0
            with bundle.open(entry) as src, open(tmp.name, "wb") as dst:
                while True:
                    chunk = src.read(16 * 1024 * 1024)
                    if not chunk:
                        break
                    digest.update(chunk)
                    size += len(chunk)
                    dst.write(chunk)
            tmp.close()
            return Path(tmp.name), digest.hexdigest(), entry, size, True
    return source, sha256_file(source), source.name, source.stat().st_size, False


def selected(name):
    return name in FILES or any(name.startswith(prefix) for prefix in PREFIXES)


def unwrap_cocos(obj):
    try:
        entry = obj[5][0]
        if len(entry) >= 3 and isinstance(entry[2], dict) and "data" in entry[2]:
            return str(entry[1]), entry[2]["data"]
    except (IndexError, TypeError, KeyError):
        pass
    return None, None


def safe_name(name):
    return "".join(ch if ch.isalnum() or ch in "._-" else "_" for ch in name)


def extract(split_path, out_dir):
    extracted_dir = out_dir / "extracted"
    if extracted_dir.exists():
        shutil.rmtree(extracted_dir)
    extracted_dir.mkdir(parents=True, exist_ok=True)

    records = []
    with zipfile.ZipFile(split_path) as source:
        entries = [info for info in source.infolist() if not info.is_dir() and selected(info.filename)]
        for info in entries:
            dest = extracted_dir / info.filename
            dest.parent.mkdir(parents=True, exist_ok=True)
            with source.open(info) as src, open(dest, "wb") as dst:
                shutil.copyfileobj(src, dst, 16 * 1024 * 1024)
            records.append({
                "path": info.filename,
                "size": dest.stat().st_size,
                "sha256": sha256_file(dest),
            })
    return records


def normalize(out_dir):
    extracted_dir = out_dir / "extracted"
    normalized_dir = out_dir / "normalized"
    if normalized_dir.exists():
        shutil.rmtree(normalized_dir)
    normalized_dir.mkdir(parents=True, exist_ok=True)

    records = []
    used = set()
    source_dir = extracted_dir / "assets" / "assets" / "config_vi"
    for path in sorted(source_dir.rglob("*.json")):
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
            asset_name, asset_data = unwrap_cocos(data)
        except (UnicodeDecodeError, json.JSONDecodeError):
            continue
        if not asset_name:
            continue
        base = safe_name(asset_name)
        name = base
        index = 2
        while name in used:
            name = f"{base}__{index}"
            index += 1
        used.add(name)
        output = normalized_dir / f"{name}.json"
        output.write_text(json.dumps(asset_data, ensure_ascii=False, indent=2), encoding="utf-8")
        records.append({
            "asset": asset_name,
            "source": path.relative_to(extracted_dir).as_posix(),
            "output": output.relative_to(out_dir).as_posix(),
        })

    (normalized_dir / "config_index.json").write_text(
        json.dumps(records, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    return records


def main():
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    root = Path(__file__).resolve().parents[1]
    repo = root.parent
    parser = argparse.ArgumentParser()
    parser.add_argument("--source", type=Path)
    parser.add_argument("--out", type=Path)
    parser.add_argument("--version", default="1.2.4")
    args = parser.parse_args()

    source = args.source or find_source(repo)
    out_dir = args.out or (root / args.version)
    out_dir.mkdir(parents=True, exist_ok=True)

    split_path, split_hash, split_entry, split_size, temporary = open_split(source)
    try:
        files = extract(split_path, out_dir)
    finally:
        if temporary:
            split_path.unlink(missing_ok=True)

    normalized = normalize(out_dir)
    manifest = {
        "version": args.version,
        "source": str(source.resolve()),
        "source_size": source.stat().st_size,
        "source_sha256": sha256_file(source),
        "source_kind": source.suffix.lower().lstrip("."),
        "split_entry": split_entry,
        "split_size": split_size,
        "split_sha256": split_hash,
        "extracted_at": datetime.now(timezone.utc).isoformat(),
        "selected_prefixes": list(PREFIXES),
        "selected_files": list(FILES),
        "file_count": len(files),
        "total_bytes": sum(item["size"] for item in files),
        "files": files,
        "normalized_count": len(normalized),
    }
    (out_dir / "source.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )

    print(f"source: {source}")
    print(f"split:  {split_entry} ({split_size} bytes)")
    print(f"output: {out_dir}")
    print(f"files:  {len(files)} ({manifest['total_bytes']} bytes)")
    print(f"configs normalized: {len(normalized)}")


if __name__ == "__main__":
    main()
