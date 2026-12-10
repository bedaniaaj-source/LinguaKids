from unittest import IsolatedAsyncioTestCase

import httpx
from fastapi import HTTPException

from services.api.app.config import Settings
from services.api.app.gateway import SupabaseGateway
from services.api.app.models import AccountRole
from services.api.app.security import administrator, educator


class AccountProfileTest(IsolatedAsyncioTestCase):
    async def test_verified_parent_profile_does_not_acquire_school_privileges(self):
        profile_id = "89bbd4d8-37b8-4102-8fed-0465455d1a19"
        profile_row = {
            "id": profile_id,
            "email": "parent@example.test",
            "name": "Test Parent",
            "role": "parent",
            "status": "active",
            "grade_levels": [],
            "account_kind": "family",
            "registered_grade": None,
            "retired_at": None,
        }

        def profile_response(request):
            self.assertEqual(request.url.path, "/rest/v1/profiles")
            self.assertEqual(request.url.params["id"], f"eq.{profile_id}")
            return httpx.Response(200, json=[profile_row])

        settings = Settings(supabase_url="https://example.test")
        async with httpx.AsyncClient(transport=httpx.MockTransport(profile_response)) as client:
            profile = await SupabaseGateway(settings, client=client).profile(profile_id)

        self.assertIsNotNone(profile)
        self.assertEqual(profile.role, AccountRole.parent)
        self.assertEqual(profile.account_kind, "family")
        for require_role in (educator, administrator):
            with self.assertRaises(HTTPException) as denied:
                await require_role(profile)
            self.assertEqual(denied.exception.status_code, 403)
