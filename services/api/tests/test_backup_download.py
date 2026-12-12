import io
import json
import zipfile
from hashlib import sha256
from uuid import uuid4

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from services.api.app import offline_transfer
from services.api.app.config import Settings, get_settings
from services.api.app.models import CurrentUser
from services.api.app.security import educator, get_gateway


@pytest.fixture
def classroom():
    owner = uuid4()
    pupil_ids = [str(uuid4()), str(uuid4())]
    package = str(uuid4())
    archive_id = str(uuid4())
    account = CurrentUser(id=owner, name="Test educator", email="teacher@example.com",
                          role="educator", status="active", grade_levels=[3])
    doc = json.dumps({
        "format": "linguakids-field-collection-v2", "account_id": str(owner),
        "device_id": str(uuid4()), "package_id": package,
        "students": [{"id": pupil, "adult_id": str(owner), "grade_level": 3, "nickname": "Test pupil"}
                     for pupil in pupil_ids],
        "attempts": [],
    }).encode()
    output = io.BytesIO()
    with zipfile.ZipFile(output, "w") as archive:
        archive.writestr("collection.json", doc)
        archive.writestr("manifest.json", json.dumps({
            "collection.json": {"bytes": len(doc), "sha256": sha256(doc).hexdigest()},
        }))
    raw = output.getvalue()
    checksum = sha256(raw).hexdigest()
    object_path = f"{owner}/{package}/{checksum}.zip"
    return account, pupil_ids, archive_id, raw, checksum, object_path


@pytest.mark.parametrize("change, expected", [
    ("none", 200),
    ("adviser_transfer", 403),
    ("pupil_grade_changed", 403),
    ("teacher_grade_changed", 403),
    ("different_educator", 404),
    ("damaged_archive", 422),
])
def test_saved_backup_checks_current_classroom(classroom, change, expected, monkeypatch):
    account, pupils, archive_id, original, checksum, object_path = classroom
    owner = account.id
    pupils_remaining = pupils[:1] if change == "adviser_transfer" else pupils
    if change == "teacher_grade_changed":
        account.grade_levels = [4]
    if change == "different_educator":
        account.id = uuid4()
    settings = Settings(supabase_url="https://backup.example.com", supabase_secret_key="sb_secret_fixture")
    storage_reads = []

    class Gateway:
        async def _request(self, method, table, *, params):
            assert method == "GET"
            if table == "offline_collection_archives":
                assert params["id"] == f"eq.{archive_id}"
                return ([{"object_path": object_path, "checksum": checksum}]
                        if params["owner_id"] == f"eq.{owner}" else [])
            assert table == "child_profiles" and params["adult_id"] == f"eq.{account.id}"
            return [{"id": pupil, "grade_level": 4 if change == "pupil_grade_changed" else 3}
                    for pupil in pupils_remaining]

    def storage(request):
        assert request.url.path.endswith("/" + object_path)
        storage_reads.append(request.url.path)
        return httpx.Response(200, content=original if change != "damaged_archive" else b"damaged")

    monkeypatch.setattr(offline_transfer, "service", lambda settings: offline_transfer.SupabaseGateway(
        settings, client=httpx.AsyncClient(transport=httpx.MockTransport(storage)),
    ))
    app = FastAPI()
    app.include_router(offline_transfer.router)
    app.dependency_overrides.update({educator: lambda: account, get_gateway: Gateway, get_settings: lambda: settings})
    with TestClient(app) as client:
        response = client.get(f"/v1/offline/archives/{archive_id}/download")
    assert response.status_code == expected
    if expected == 200:
        assert response.content == original
        assert response.headers["cache-control"] == "no-store"
    else:
        assert response.headers["content-type"] == "application/json"
    if expected == 404:
        assert not storage_reads
