import base64
import hashlib
import json
import math
import os
import re
from pathlib import Path
import sqlite3
import struct
import sys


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


def mask_email(email):
    parts = email.split("@", 1)
    local = parts[0]
    if len(local) <= 2:
        return (local[:1] or "*") + "*@" + parts[1]
    return local[:2] + "***@" + parts[1]


def inspect_profile(user_data_dir):
    root = Path(user_data_dir)
    dbpath = root / "User" / "globalStorage" / "state.vscdb"
    out = {
        "userDataDir": str(root),
        "exists": root.is_dir(),
        "dbExists": dbpath.is_file(),
        "loggedIn": False,
        "key": None,
        "maskedEmail": None,
        "plan": None,
        "models": [],
        "hasAuthSync": False,
    }
    if not dbpath.is_file():
        return out
    try:
        with sqlite3.connect(dbpath.as_uri() + "?mode=ro", uri=True, timeout=1.5) as db:
            row = db.execute(
                "SELECT value FROM ItemTable WHERE key=?",
                ("antigravityUnifiedStateSync.userStatus",),
            ).fetchone()
            auth_row = db.execute(
                "SELECT length(value) FROM ItemTable WHERE key=?",
                ('secret://{"extensionId":"google.google-antigravity","key":"antigravity.authSync"}',),
            ).fetchone()
            out["hasAuthSync"] = bool(auth_row and auth_row[0] and auth_row[0] > 0)
            last_login = db.execute(
                "SELECT value FROM ItemTable WHERE key=?",
                ("antigravity-storage.agy.onboarding.lastLoginUsername",),
            ).fetchone()
            ext_row = db.execute(
                "SELECT value FROM ItemTable WHERE key=?",
                ("google.google-antigravity",),
            ).fetchone()
    except sqlite3.Error as exc:
        out["error"] = f"sqlite_error: {exc}"
        return out

    email = None
    if row and row[0]:
        try:
            outer = first(base64.b64decode(row[0]), 1)
            status = base64.b64decode(first(first(outer, 2), 1))
            email = next(
                (
                    v.decode("utf-8", errors="ignore").strip().lower()
                    for k, v in fields(status)
                    if k in (3, 7, 38) and isinstance(v, bytes) and b"@" in v
                ),
                None,
            )
            tier_msg = first(status, 36)
            if tier_msg:
                tier_label = first(tier_msg, 2) or first(tier_msg, 3) or first(tier_msg, 1)
                if isinstance(tier_label, bytes) and tier_label:
                    out["plan"] = tier_label.decode("utf-8", errors="ignore").strip()

            models = []
            for model in values(first(status, 33), 1):
                quota = first(model, 15)
                if not quota:
                    continue
                ratio = struct.unpack("<f", first(quota, 1, bytes(4)))[0]
                if not math.isfinite(ratio) or not 0 <= ratio <= 1:
                    continue
                reset = first(first(quota, 2), 1, 0)
                models.append(
                    dict(
                        name=first(model, 1).decode("utf-8", errors="ignore"),
                        percent=round(100 * ratio),
                        reset=1000 * reset if reset else 0,
                    )
                )
            out["models"] = models
        except Exception as exc:
            out["error"] = f"decode_error: {exc}"

    recent_email = last_login[0] if last_login else None
    if not recent_email and ext_row and ext_row[0]:
        try:
            ext = json.loads(ext_row[0])
            recent_email = ext.get("antigravity-storage", {}).get("agy.onboarding.lastLoginUsername")
        except (ValueError, AttributeError):
            pass
    if isinstance(recent_email, str) and re.fullmatch(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}", recent_email.strip()):
        email = recent_email.strip().lower()

    if email:
        out["loggedIn"] = out["hasAuthSync"]
        out["key"] = hashlib.sha256(email.encode("utf-8")).hexdigest()
        out["maskedEmail"] = mask_email(email)
    return out


if __name__ == "__main__":
    dirs = sys.argv[1:]
    print(json.dumps([inspect_profile(d) for d in dirs], ensure_ascii=False))
