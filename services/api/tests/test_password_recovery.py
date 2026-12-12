import json
from hashlib import sha256
from unittest import TestCase
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

from fastapi import FastAPI
from fastapi.testclient import TestClient
import httpx

from deploy import password_recovery
from services.api.app.ai_body_limit import ApiBodyLimit, RECOVERY_BODY_LIMIT
from services.api.app.config import Settings


class PasswordRecoveryTests(TestCase):
    def setUp(self):
        self.settings = Settings(supabase_url="https://fixture.supabase.co", supabase_publishable_key="sb_publishable_fixture",
                                 inference_shared_secret="fixture-signing-secret")
        self.mail = None
        self.exchanges = 0
        self.session_email = "learner@gmail.com"

        def supabase(request):
            self.assertEqual(request.headers["apikey"], "sb_publishable_fixture")
            body = json.loads(request.content)
            if request.url.path == "/auth/v1/recover":
                self.assertEqual(body["code_challenge_method"], "s256")
                self.mail = (request.url.params["redirect_to"], body)
                return httpx.Response(200, json={})
            self.assertEqual(request.url.path, "/auth/v1/token")
            self.assertEqual(request.url.params["grant_type"], "pkce")
            self.exchanges += 1
            if self.exchanges > 1 or body["auth_code"] != "recovery-code":
                return httpx.Response(400, json={})
            challenge = password_recovery._base64url(sha256(body["code_verifier"].encode()).digest())
            self.assertEqual(challenge, self.mail[1]["code_challenge"])
            return httpx.Response(200, json={"user": {"email": self.session_email},
                                            "access_token": "access-fixture", "refresh_token": "refresh-fixture"})

        app = FastAPI()
        app.add_middleware(ApiBodyLimit)
        app.include_router(password_recovery.router)
        self.client = TestClient(app)
        async_client = httpx.AsyncClient
        self.addCleanup(patch.stopall)
        patch.object(password_recovery, "get_settings", return_value=self.settings).start()
        patch.dict("os.environ", {"RAILWAY_PUBLIC_DOMAIN": "school.up.railway.app", "AUTH_REDIRECT_URL": ""}).start()
        patch.object(password_recovery.httpx, "AsyncClient", side_effect=lambda **kwargs: async_client(
            transport=httpx.MockTransport(supabase), **kwargs,
        )).start()

    def request_state(self):
        response = self.client.post("/api/password-recovery/request", json={"email": "Learner@gmail.com"})
        self.assertEqual(response.json(), {"accepted": True})
        url = urlsplit(self.mail[0])
        self.assertEqual((url.scheme, url.netloc, url.path), ("https", "school.up.railway.app", "/auth/recover"))
        self.assertEqual(url.query, "auth=recovery")
        self.assertNotIn("learner@gmail.com", self.mail[0])
        return parse_qs(url.fragment)["reset_state"][0]

    def complete(self, state):
        return self.client.post("/api/password-recovery/complete", json={"code": "recovery-code", "state": state})

    def test_exchanges_the_email_code_without_a_cookie_and_only_once(self):
        state = self.request_state()
        response = self.complete(state)
        self.assertEqual(response.headers["cache-control"], "no-store")
        self.assertEqual(response.json(), {"access_token": "access-fixture", "refresh_token": "refresh-fixture"})
        self.assertEqual(self.complete(state).status_code, 400)

    def test_rejects_tampered_or_expired_state_before_contacting_provider(self):
        state = self.request_state()
        self.assertEqual(self.complete(state[:-1] + ("A" if state[-1] != "A" else "B")).status_code, 400)
        with patch.object(password_recovery.time, "time", return_value=int(state.split(".")[0]) + 3601):
            self.assertEqual(self.complete(state).status_code, 400)
        self.assertEqual(self.exchanges, 0)

    def test_does_not_return_tokens_for_a_different_account(self):
        self.session_email = "different@gmail.com"
        response = self.complete(self.request_state())
        self.assertEqual(response.status_code, 400)
        self.assertNotIn("access-fixture", response.text)

    def test_both_recovery_routes_reject_an_over_budget_request_before_provider_calls(self):
        for endpoint in ("request", "complete"):
            for chunked in (False, True):
                with self.subTest(endpoint=endpoint, chunked=chunked):
                    size = RECOVERY_BODY_LIMIT // 2
                    parts = (b'{"email":"' + b'a' * size, b'a' * size + b'"}')
                    response = self.client.post(
                        "/api/password-recovery/" + endpoint,
                        headers={"Content-Type": "application/json"},
                        content=iter(parts) if chunked else b"".join(parts),
                    )
                    self.assertEqual(response.status_code, 413)
        self.assertIsNone(self.mail)
        self.assertEqual(self.exchanges, 0)
