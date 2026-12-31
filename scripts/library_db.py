"""阿毛书屋各脚本共用的 FamilyHub RTDB 入口。

Reads: FAMILYHUB_SYNC_CREDENTIALS 指向的服务账号文件；设了 FIREBASE_DATABASE_EMULATOR_HOST 时连模拟器，不读凭据
"""

from __future__ import annotations

import os

HOUSEHOLD = os.environ.get("PUBLIC_FAMILY_HOUSEHOLD_ID", "family-household")


def household_node(household_id: str, node: str):
    """households/<household_id>/<node> 的引用。"""
    import firebase_admin
    from firebase_admin import credentials, db

    if not firebase_admin._apps:
        credential = None
        if not os.environ.get("FIREBASE_DATABASE_EMULATOR_HOST"):
            credential = credentials.Certificate(os.environ.get("FAMILYHUB_SYNC_CREDENTIALS", "C:/Users/Chi/secrets/familyhub-sync.json"))
        url = os.environ.get("PUBLIC_FIREBASE_DATABASE_URL", "https://family-hub-a9ade-default-rtdb.firebaseio.com")
        firebase_admin.initialize_app(credential, {"databaseURL": url})
    return db.reference(f"households/{household_id}/{node}")
