"""Bound JSON reads before FastAPI parses public recovery and AI requests."""
import asyncio
from collections import deque

from starlette.datastructures import Headers
from starlette.responses import JSONResponse


RECOVERY_BODY_LIMIT = 8 * 1024
RECOVERY_READ_TIMEOUT = 8
RECOVERY_PATHS = {"/api/password-recovery/request", "/api/password-recovery/complete"}
CAMERA_PATHS = {"/v1/ai/object-vision", "/v1/ai/student-object-vision"}
RETIRED_PATHS = {"/v1/ai/reading", "/v1/ai/student-reading"}


class BodyTooLarge(Exception):
    pass


class ApiBodyLimit:
    def __init__(self, app):
        self.app = app
        self.recovery_readers = asyncio.Semaphore(16)

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or scope.get("method") != "POST":
            return await self.app(scope, receive, send)
        path = scope.get("path", "").rstrip("/")
        recovery = path in RECOVERY_PATHS
        if recovery:
            limit, detail = RECOVERY_BODY_LIMIT, "Password reset request is too large."
        elif path in CAMERA_PATHS:
            limit, detail = 355_000, "Choose a smaller photo crop."
        elif path.startswith("/v1/ai/") and path not in RETIRED_PATHS:
            limit, detail = 6_000_000, "AI upload exceeds the allowed size."
        else:
            return await self.app(scope, receive, send)

        if recovery and self.recovery_readers.locked():
            response = JSONResponse({"detail": "Password reset is busy. Try again shortly."},
                                    status_code=429, headers={"Retry-After": str(RECOVERY_READ_TIMEOUT)})
            return await response(scope, receive, send)
        try:
            if recovery:
                async with self.recovery_readers, asyncio.timeout(RECOVERY_READ_TIMEOUT):
                    messages = await self.read_body(scope, receive, limit)
            else:
                messages = await self.read_body(scope, receive, limit)
        except BodyTooLarge:
            return await JSONResponse({"detail": detail}, status_code=413)(scope, receive, send)
        except TimeoutError:
            response = JSONResponse({"detail": "Password reset request timed out. Try again."}, status_code=408)
            return await response(scope, receive, send)
        if messages is None:
            return

        async def replay():
            return messages.popleft() if messages else await receive()

        return await self.app(scope, replay, send)

    @staticmethod
    async def read_body(scope, receive, limit):
        length = Headers(scope=scope).get("content-length", "").lstrip("0")
        if length.isascii() and length.isdecimal():
            if len(length) > len(str(limit)) or int(length) > limit:
                raise BodyTooLarge
        messages, total = deque(), 0
        while True:
            message = await receive()
            if message["type"] == "http.disconnect":
                return None
            total += len(message.get("body", b""))
            if total > limit:
                raise BodyTooLarge
            messages.append(message)
            if not message.get("more_body", False):
                return messages
