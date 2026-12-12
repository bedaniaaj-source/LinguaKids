import asyncio
import base64
import io
from contextlib import AsyncExitStack
from unittest.mock import AsyncMock
from uuid import uuid4

import httpx
import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient
from PIL import Image

from services.api.app import cloud_vision
from services.api.app.config import Settings, get_settings
from services.api.app.models import CurrentUser
from services.api.app.security import current_user


def test_camera_admission_limits_rate_and_concurrency(monkeypatch):
    now = 100.0
    monkeypatch.setattr(cloud_vision, "time", type("Clock", (), {"monotonic": lambda: now}))
    capacity = cloud_vision.CameraCapacity()

    async def check():
        async with AsyncExitStack() as work:
            for index in range(cloud_vision.SIMULTANEOUS_SCANS):
                await work.enter_async_context(capacity.reserve(("adult", index)))
            with pytest.raises(HTTPException) as busy:
                async with capacity.reserve(("pupil", 0)):
                    pytest.fail("The online camera should wait for a free slot")
            assert busy.value.status_code == 429
        assert capacity.active == 0

        for _ in range(cloud_vision.SCANS_PER_USER):
            async with capacity.reserve(("pupil", 0)):
                pass
        with pytest.raises(HTTPException) as limited:
            async with capacity.reserve(("pupil", 0)):
                pytest.fail("The pupil should wait for the next window")
        assert limited.value.headers["Retry-After"] == str(cloud_vision.SCAN_WINDOW_SECONDS)

        for index in range(cloud_vision.SCANS_PER_SERVICE - len(capacity.recent)):
            async with capacity.reserve(("pupil", index + 1)):
                pass
        with pytest.raises(HTTPException) as full:
            async with capacity.reserve(("adult", "another")):
                pytest.fail("The service-wide budget should apply to every account")
        assert full.value.status_code == 429

        nonlocal now
        now += cloud_vision.SCAN_WINDOW_SECONDS
        async with capacity.reserve(("pupil", 0)):
            assert len(capacity.recent) == 1

    asyncio.run(check())


def test_camera_uses_verified_identity_across_pupil_sessions(monkeypatch):
    account = CurrentUser(id=uuid4(), name="Test adult", email="adult@example.com",
                          role="parent", status="active")
    pupil_id = uuid4()
    state = AsyncMock(return_value={"child": {"id": str(pupil_id)}})
    monkeypatch.setattr(cloud_vision, "student_learning_state", state)
    capacity = cloud_vision.CameraCapacity()
    monkeypatch.setattr(cloud_vision, "camera_capacity", capacity)
    monkeypatch.setattr(cloud_vision, "SCANS_PER_USER", 1)
    output = io.BytesIO()
    Image.new("RGB", (32, 32), "yellow").save(output, format="JPEG")
    crop = base64.b64encode(output.getvalue()).decode()
    provider_requests = []

    def provider(request):
        provider_requests.append(request.url.host)
        return httpx.Response(200, json={
            "choices": [{"message": {"content": '{"english":"pencil","filipino":"lapis"}'}}],
        })

    async_client = httpx.AsyncClient
    monkeypatch.setattr(cloud_vision.httpx, "AsyncClient", lambda **kwargs: async_client(
        transport=httpx.MockTransport(provider), **kwargs,
    ))
    settings = Settings(cloud_vision_workers_free=True,
                        cloudflare_vision_account_id="a" * 32, cloudflare_vision_token="fixture")
    app = FastAPI()
    app.include_router(cloud_vision.router)
    app.dependency_overrides.update({current_user: lambda: account, get_settings: lambda: settings})
    with TestClient(app) as client:
        adult = client.post("/v1/ai/object-vision", json={"crop": crop})
        assert adult.json() == {"object": {"en": "pencil", "fil": "lapis"}}
        first = client.post("/v1/ai/student-object-vision", json={"crop": crop, "student_token": "a" * 64})
        assert first.status_code == 200
        second = client.post("/v1/ai/student-object-vision", json={"crop": crop, "student_token": "b" * 64})
        assert second.status_code == 429
        assert int(second.headers["Retry-After"]) > 0
    assert provider_requests == ["api.cloudflare.com", "api.cloudflare.com"]
    assert capacity.counts == {("adult", account.id): 1, ("pupil", pupil_id): 1}
    assert [call.args[0] for call in state.await_args_list] == ["a" * 64, "b" * 64]
