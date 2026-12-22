"""Nightly encrypted backup of the Tachles database to Drive.
Usage:
  python tools/backup.py run              # dump prod, encrypt, save to the backup folder, keep last 30
  python tools/backup.py show <file.bin>  # decrypt a backup and print it (JSON)
The encryption key lives in Credential Manager as 'tachles-backup-key' (created on first run)."""
import sys, json, pathlib, base64
from datetime import datetime, timezone
import keyring
from cryptography.fernet import Fernet
import tk

TABLES = ["businesses", "members", "diagnoses", "admins", "professionals", "rules",
          "published_plans", "task_progress", "client_tasks", "msg_templates", "client_messages",
          "client_items", "meeting_tasks"]
BUCKET = "plans"  # one folder per business: <business_id>/plan.pdf
BUCKETS = [BUCKET, "docs"]  # docs: <business_id>/<item_id>.pdf (files of client_items)
FOLDER = pathlib.Path(r"J:\האחסון שלי\ייעוץ עסקי\מערכת תכל'ס\גיבויים")
KEY_NAME = "tachles-backup-key"


def new_key() -> bytes:
    return Fernet.generate_key()


def get_key() -> bytes:
    k = keyring.get_password(KEY_NAME, tk.USER)
    if not k:
        k = new_key().decode()
        keyring.set_password(KEY_NAME, tk.USER, k)
    return k.encode()


def encrypt(data: dict, key: bytes) -> bytes:
    return Fernet(key).encrypt(json.dumps(data, ensure_ascii=False).encode("utf-8"))


def decrypt(blob: bytes, key: bytes) -> dict:
    return json.loads(Fernet(key).decrypt(blob).decode("utf-8"))


def dump_bucket(s, bucket: str = BUCKET) -> dict:
    """All files of a storage bucket as {path: base64}. Files sit one folder deep (<business_id>/<file>)."""
    root = s.base.rsplit("/rest/v1", 1)[0] + "/storage/v1"
    def ls(prefix):
        r = s.post(f"{root}/object/list/{bucket}", json={"prefix": prefix, "limit": 1000}, timeout=60)
        if r.status_code in (400, 404) and "not found" in r.text.lower():
            return None
        r.raise_for_status()
        return r.json()
    top = ls("")
    if top is None:
        return {}
    files = {}
    for item in top:
        if item.get("id"):  # a file at the root
            paths = [item["name"]]
        else:               # a folder
            paths = [f'{item["name"]}/{f["name"]}' for f in (ls(item["name"]) or []) if f.get("id")]
        for path in paths:
            r = s.get(f"{root}/object/{bucket}/{path}", timeout=120)
            r.raise_for_status()
            files[path] = base64.b64encode(r.content).decode()
    return files


def dump(env: str) -> dict:
    s = tk.rest(env)
    out, missing = {}, []
    for t in TABLES:
        r = s.get(s.base + f"/{t}?select=*", timeout=60)
        if r.status_code == 404 and "PGRST205" in r.text:  # table not created yet in this environment
            missing.append(t)
            continue
        r.raise_for_status()
        out[t] = r.json()
    return {"env": env, "at": datetime.now(timezone.utc).isoformat(), "tables": out,
            "missing_tables": missing, "files": {b: dump_bucket(s, b) for b in BUCKETS}}


def prune(folder: pathlib.Path, keep: int = 30) -> None:
    files = sorted(folder.glob("tachles-*.bin"))
    for f in files[:-keep] if len(files) > keep else []:
        f.unlink()


def run() -> pathlib.Path:
    FOLDER.mkdir(parents=True, exist_ok=True)
    data = dump("prod")
    f = FOLDER / f"tachles-{datetime.now().strftime('%Y-%m-%d')}.bin"
    f.write_bytes(encrypt(data, get_key()))
    assert decrypt(f.read_bytes(), get_key())["tables"].keys() == data["tables"].keys()
    prune(FOLDER)
    return f


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    if sys.argv[1:2] == ["run"]:
        f = run()
        d = decrypt(f.read_bytes(), get_key())
        print("saved", f.name, "| tables:", len(d["tables"]), "| missing:", d["missing_tables"] or "none",
              "| plan files:", len(d["files"][BUCKET]), "| documents:", len(d["files"].get("docs", {})), "|", sum(1 for _ in FOLDER.glob("tachles-*.bin")), "backups in folder")
    elif sys.argv[1:2] == ["show"] and len(sys.argv) == 3:
        print(json.dumps(decrypt(pathlib.Path(sys.argv[2]).read_bytes(), get_key()), ensure_ascii=False, indent=1))
    else:
        print(__doc__)
