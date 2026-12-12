"""Exchange an emailed password recovery code without sharing browser storage."""

import base64
from hashlib import sha256
import hmac
import os
import re
import secrets
import time
from urllib.parse import urlsplit

import httpx
from fastapi import APIRouter, HTTPException
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from services.api.app.config import get_settings, supabase_headers


router = APIRouter(prefix="/api/password-recovery", include_in_schema=False)
LINK_MAX_AGE = 3600
STATE_PATTERN = re.compile(r"(\d{10})\.([A-Za-z0-9_-]{43})\.([A-Za-z0-9_-]{43})\.([A-Za-z0-9_-]{43})")
RESPONSE_HEADERS = {"Cache-Control": "no-store", "Referrer-Policy": "no-referrer"}
RECOVERY_ERROR = "This reset link cannot be used. Request a new password reset email."
EMAIL_ERROR = "Email delivery is currently unavailable. Contact your administrator for help."


class RecoveryRequest(BaseModel):
    email: str = Field(min_length=3, max_length=254)


class RecoveryCallback(BaseModel):
    code: str = Field(min_length=1, max_length=128)
    state: str = Field(max_length=145)


def _base64url(value: bytes) -> str:
    return base64.urlsafe_b64encode(value).decode("ascii").rstrip("=")


def _digest(secret: bytes, purpose: str, value: str) -> str:
    message = f"linguakids/password-recovery/v1/{purpose}/{value}".encode()
    return _base64url(hmac.digest(secret, message, "sha256"))


def _origin() -> str:
    domain = os.environ.get("RAILWAY_PUBLIC_DOMAIN", "").strip()
    url = urlsplit(os.environ.get("AUTH_REDIRECT_URL", "").strip() or f"https://{domain}")
    if url.scheme != "https" or not url.hostname or url.username or url.password:
        return ""
    return f"https://{url.netloc}"


def recovery_available() -> bool:
    settings = get_settings()
    return bool(_origin() and settings.inference_shared_secret and settings.supabase_url
                and settings.supabase_publishable_key)


def _settings():
    if not recovery_available():
        raise HTTPException(503, EMAIL_ERROR)
    settings = get_settings()
    return settings.inference_shared_secret.encode(), settings.supabase_url.rstrip("/"), supabase_headers(
        settings.supabase_publishable_key,
    )


@router.post("/request")
async def request_password_recovery(payload: RecoveryRequest):
    secret, supabase, headers = _settings()
    email = payload.email.strip().lower()
    if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", email):
        raise HTTPException(400, "Enter a valid email address.")
    email_tag = _digest(secret, "email", email)
    context = f"{int(time.time())}.{secrets.token_urlsafe(32)}.{email_tag}"
    state = f"{context}.{_digest(secret, 'state', context)}"
    verifier = _digest(secret, "verifier", state)
    challenge = _base64url(sha256(verifier.encode()).digest())
    target = f"{_origin()}/auth/confirm?auth=recovery#reset_state={state}"
    try:
        async with httpx.AsyncClient(timeout=12) as client:
            result = await client.post(f"{supabase}/auth/v1/recover", headers=headers,
                                       params={"redirect_to": target}, json={
                                           "email": email, "code_challenge": challenge, "code_challenge_method": "s256",
                                       })
    except httpx.RequestError as error:
        raise HTTPException(503, EMAIL_ERROR) from error
    if result.status_code == 429:
        raise HTTPException(429, "Too many email requests. Wait a few minutes before trying again.")
    if not result.is_success:
        raise HTTPException(503, EMAIL_ERROR)
    return JSONResponse({"accepted": True}, headers=RESPONSE_HEADERS)


@router.post("/complete")
async def complete_password_recovery(payload: RecoveryCallback):
    secret, supabase, headers = _settings()
    match = STATE_PATTERN.fullmatch(payload.state)
    if not match or not re.fullmatch(r"[A-Za-z0-9_-]+", payload.code):
        raise HTTPException(400, RECOVERY_ERROR)
    sent_at, _, email_tag, signature = match.groups()
    age = int(time.time()) - int(sent_at)
    context = payload.state.rsplit(".", 1)[0]
    if not 0 <= age <= LINK_MAX_AGE or not secrets.compare_digest(signature, _digest(secret, "state", context)):
        raise HTTPException(400, RECOVERY_ERROR)
    try:
        verifier = _digest(secret, "verifier", payload.state)
        async with httpx.AsyncClient(timeout=12) as client:
            result = await client.post(f"{supabase}/auth/v1/token", headers=headers,
                                       params={"grant_type": "pkce"}, json={
                                           "auth_code": payload.code, "code_verifier": verifier,
                                       })
        session = result.json() if result.is_success else {}
    except (httpx.RequestError, ValueError) as error:
        raise HTTPException(503, EMAIL_ERROR) from error
    email = (session.get("user") or {}).get("email")
    access_token, refresh_token = session.get("access_token"), session.get("refresh_token")
    if not isinstance(email, str) or not access_token or not refresh_token:
        raise HTTPException(400, RECOVERY_ERROR)
    if not secrets.compare_digest(email_tag, _digest(secret, "email", email.strip().lower())):
        raise HTTPException(400, RECOVERY_ERROR)
    return JSONResponse({"access_token": access_token, "refresh_token": refresh_token}, headers=RESPONSE_HEADERS)
