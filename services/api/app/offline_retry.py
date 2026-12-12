"""Resume a private saved backup after a teacher resolves reading evidence."""
import tempfile
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, UploadFile

from . import offline_transfer as transfer
from .config import Settings, get_settings
from .models import CurrentUser
from .security import educator, get_gateway

router = APIRouter(prefix='/v1/offline', tags=['offline'])


@router.post('/archives/{archive_id}/retry')
async def retry_archive(
    archive_id: UUID,
    user: Annotated[CurrentUser, Depends(educator)],
    gateway=Depends(get_gateway),
    settings: Settings = Depends(get_settings),
):
    if transfer.transfer_lock.locked():
        raise HTTPException(429, 'Another backup is being checked. Try again shortly.')
    archive = await transfer.saved_archive(archive_id, user, gateway)
    with tempfile.SpooledTemporaryFile(max_size=8 * 1024 * 1024, mode='w+b') as saved:
        size = await transfer.load_saved_backup(archive, user, settings, saved)
        # Import revalidates the classroom and can restore pupils missing from the online roster.
        return await transfer.import_backup(
            user, UploadFile(file=saved, filename='private-backup.zip', size=size),
            gateway, settings,
        )
