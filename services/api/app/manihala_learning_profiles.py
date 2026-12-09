"""Open school-roster pupils through the existing scoped learning session."""

from typing import Annotated
import unicodedata
from uuid import UUID

import httpx
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from .config import Settings, get_settings
from .gateway import SupabaseGateway
from .models import CurrentUser
from .security import educator


router = APIRouter(prefix='/v1/manihala/pupils', tags=['students'])


class ProfileSelection(BaseModel):
    legacy_child_id: UUID | None = None
    create_new: bool = False


def name_key(name: str) -> tuple[str, ...]:
    normalized = unicodedata.normalize('NFKC', name).casefold()
    pieces = ''.join(char if char.isalnum() else ' ' for char in normalized).split()
    return tuple(part for index, part in enumerate(pieces) if len(part) > 1 or index in (0, len(pieces) - 1))


@router.post('/{pupil_id}/learning-profile')
async def prepare_learning_profile(
    pupil_id: UUID,
    user: Annotated[CurrentUser, Depends(educator)],
    settings: Annotated[Settings, Depends(get_settings)],
    selection: ProfileSelection | None = None,
) -> dict:
    selection = selection or ProfileSelection()
    if selection.create_new and selection.legacy_child_id:
        raise HTTPException(422, 'Choose one profile action.')

    try:
        if not settings.supabase_secret_key:
            raise HTTPException(503, 'Learning profiles are temporarily unavailable.')
        async with httpx.AsyncClient(timeout=15) as client:
            writer = SupabaseGateway(settings, client=client)

            async def resolve(*, create=False, legacy=None):
                return await writer._request('POST', 'rpc/resolve_manihala_pupil_profile', json={
                    'p_adviser_id': str(user.id), 'p_pupil_id': str(pupil_id),
                    'p_create': create, 'p_legacy_child_id': str(legacy) if legacy else None,
                })

            result = await resolve(create=selection.create_new, legacy=selection.legacy_child_id)
            if result.get('child_id'):
                return result
            candidates = result['candidates']
            if candidates:
                key = name_key(result['nickname'])
                candidates.sort(key=lambda row: name_key(row['nickname']) != key)
                return {'candidates': candidates}
            return await resolve(create=True)
    except httpx.HTTPStatusError as error:
        if error.response.status_code == 409:
            raise HTTPException(409, 'This pupil or saved profile already has a link or is archived. Reopen the pupil to review.') from error
        if error.response.status_code == 403:
            raise HTTPException(403, 'Only the assigned adviser can open this school roster.') from error
        raise HTTPException(503, 'The learning profile could not be opened right now. Try again.') from error
    except httpx.HTTPError as error:
        raise HTTPException(503, 'The learning profile could not be opened right now. Try again.') from error
