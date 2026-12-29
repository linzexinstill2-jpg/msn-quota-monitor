import base64
import hashlib
import json
import math
import os
from pathlib import Path
import sqlite3
import struct


def fields(data):
    pos = 0

    def number():
        nonlocal pos
        result = 0
        for shift in range(0, 70, 7):
            byte = data[pos]
            pos += 1
            result |= (byte & 127) << shift
            if byte < 128:
                return result
        raise ValueError("invalid integer")

    while pos < len(data):
        tag = number()
        wire = tag & 7
        if wire == 0:
            value = number()
        else:
            size = number() if wire == 2 else {1: 8, 5: 4}[wire]
            value = data[pos:pos + size]
            if len(value) != size:
                raise ValueError("truncated")
            pos += size
        yield tag >> 3, value


def values(data, key):
    return [v for k, v in fields(data) if k == key]


def first(data, key, default=b""):
    return next(iter(values(data, key)), default)


def snapshot(dbpath):
    with sqlite3.connect(dbpath.as_uri() + "?mode=ro", uri=True, timeout=1) as db:
        row = db.execute("SELECT value FROM ItemTable WHERE key=?",
                         ("antigravityUnifiedStateSync.userStatus",)).fetchone()
    if not row:
        return
    outer = first(base64.b64decode(row[0]), 1)
    status = base64.b64decode(first(first(outer, 2), 1))
    email = next((v.decode().strip().lower() for k, v in fields(status)
                  if k in (3, 7, 38) and isinstance(v, bytes) and b"@" in v), None)
    if not email:
        return
    models = []
    for model in values(first(status, 33), 1):
        quota = first(model, 15)
        if not quota:
            continue
        ratio = struct.unpack("<f", first(quota, 1, bytes(4)))[0]
        if not math.isfinite(ratio) or not 0 <= ratio <= 1:
            continue
        reset = first(first(quota, 2), 1, 0)
        models.append(dict(name=first(model, 1).decode(), percent=round(100 * ratio),
                           reset=1000 * reset))
    parts = email.split("@", 1)
    local = parts[0]
    masked = (local[:2] + "***@" + parts[1]) if len(local) > 2 else ((local[:1] or "*") + "*@" + parts[1])
    return dict(key=hashlib.sha256(email.encode()).hexdigest(), maskedEmail=masked, models=models)


if __name__ == "__main__":
    root = Path(os.environ["APPDATA"]) / "Antigravity IDE/User"
    paths = [root / "globalStorage/state.vscdb", *root.glob("profiles/*/globalStorage/state.vscdb")]
    result = []
    for path in paths:
        if path.is_file():
            try:
                record = snapshot(path)
                if record and record["models"]:
                    result.append(record)
            except (OSError, sqlite3.Error, ValueError, KeyError, IndexError, struct.error):
                continue
    print(json.dumps(result))
