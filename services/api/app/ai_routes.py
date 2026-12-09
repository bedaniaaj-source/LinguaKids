"""Authenticated AI workflows. Heavy inference/training stays outside this API."""
import hashlib
import json
from typing import Annotated, Literal
from uuid import UUID

import httpx
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, ConfigDict

from .config import Settings, get_settings
from .models import CurrentUser
from .speech_audio import speech_audio
from .security import current_user, administrator, get_gateway, student_learning_state

router = APIRouter(prefix='/v1/ai', tags=['ai'])


class TrainingRequest(BaseModel):
    model_config = ConfigDict(extra='forbid')
    dataset_record_id: UUID
    epochs: int = Field(default=3, ge=1, le=20)
    batch_size: int = Field(default=2, ge=1, le=16)


@router.get('/history')
async def history(user: Annotated[CurrentUser, Depends(current_user)],
                  gateway=Depends(get_gateway)):
    return await gateway._request('GET', 'ai_translation_history', params={
        'created_by': f'eq.{user.id}', 'order': 'created_at.desc', 'limit': '50',
        'select': 'id,source_text,translation,source_language,target_language,model_version,created_at'})


@router.get('/jobs')
async def jobs(user: Annotated[CurrentUser, Depends(administrator)], gateway=Depends(get_gateway)):
    return await gateway._request('GET', 'ai_training_jobs', params={
        'select': 'id,status,created_at,started_at,completed_at,progress,metrics,error,artifact,configuration',
        'order': 'created_at.desc', 'limit': '50'})


@router.post('/jobs', status_code=202)
async def queue_job(payload: TrainingRequest, user: Annotated[CurrentUser, Depends(administrator)],
                    gateway=Depends(get_gateway)):
    rows = await gateway._request('GET', 'workspace_records', params={
        'id': f'eq.{payload.dataset_record_id}', 'kind': 'eq.dataset', 'status': 'eq.published'})
    if not rows:
        raise HTTPException(422, 'Select a reviewed dataset approved for training.')
    data = rows[0]['data']
    pairs = data.get('pairs', [])
    source_url = data.get('source_url') or data.get('source')
    if not isinstance(source_url, str) or not source_url.strip() or not data.get('license'):
        raise HTTPException(422, 'Add the dataset source and license in AI Tools → Datasets.')
    if not isinstance(pairs, list) or len(pairs) > 50000:
        raise HTTPException(422, 'Use a dataset with a list of at most 50,000 input pairs.')
    targets = {}
    frozen = []
    for row, pair in enumerate(pairs, start=1):
        en = pair.get('en', pair.get('english')) if isinstance(pair, dict) else None
        fil = pair.get('fil', pair.get('filipino')) if isinstance(pair, dict) else None
        en = en.strip() if isinstance(en, str) else ''
        fil = fil.strip() if isinstance(fil, str) else ''
        if not en or not fil or max(len(en), len(fil)) > 2000:
            raise HTTPException(422, f'Dataset pair {row} needs English and Filipino text of 1–2,000 characters each.')
        source, target = (' '.join(text.casefold().split()) for text in (en, fil))
        if source in targets:
            previous_target, previous_row = targets[source]
            if previous_target != target:
                raise HTTPException(
                    422,
                    f'Dataset pairs {previous_row} and {row} have different Filipino translations for '
                    f'“{en[:120]}”. Review both in AI Tools → Datasets, then try again.',
                )
            continue
        targets[source] = target, row
        frozen.append({'english': en, 'filipino': fil})
    if not 20 <= len(frozen) <= 50000:
        raise HTTPException(422, f'Training needs 20–50,000 unique reviewed pairs. This dataset has {len(frozen):,}.')
    checksum = hashlib.sha256(json.dumps(frozen, ensure_ascii=False, sort_keys=True).encode()).hexdigest()
    return (await gateway._request('POST', 'ai_training_jobs', headers={'Prefer': 'return=representation'}, json={
        'created_by': str(user.id), 'dataset_record_id': str(payload.dataset_record_id),
        'dataset_snapshot': {'pairs': frozen, 'source': source_url, 'license': data['license'], 'checksum': checksum,
            'metadata': {key: data[key] for key in ('attribution', 'license_url', 'modifications', 'review_notes', 'classroom_approved', 'source_archive_sha256', 'dataset_version', 'purpose') if key in data}},
        'configuration': {'epochs': payload.epochs, 'batch_size': payload.batch_size}, 'status': 'queued'}))[0]


@router.post('/reading', include_in_schema=False)
@router.post('/student-reading', include_in_schema=False)
async def reading_checker_retired():
    raise HTTPException(410, 'The reading checker has been retired. Use Listen to hear the passage.')


class SpeakRequest(BaseModel):
    model_config = ConfigDict(extra='forbid')
    text: str = Field(min_length=1, max_length=300)
    language: Literal['en', 'fil']
    natural: bool = False


class StudentSpeakRequest(SpeakRequest):
    student_token: str = Field(min_length=64, max_length=64)


@router.post('/student-speak')
async def student_speak(payload: StudentSpeakRequest, settings=Depends(get_settings)):
    await student_learning_state(payload.student_token, settings)
    return await speak(SpeakRequest(text=payload.text, language=payload.language, natural=payload.natural), None, settings)


@router.post('/speak')
async def speak(payload: SpeakRequest, user: Annotated[CurrentUser, Depends(current_user)],
                settings=Depends(get_settings)):
    """Proxy TTS requests to inference service with authentication."""
    if not payload.natural and not settings.inference_shared_secret:
        raise HTTPException(503, 'Text-to-speech service is not configured.')
    try:
        data, media_type, source = await speech_audio(payload.text, payload.language, settings, natural=payload.natural)
        from fastapi.responses import Response
        return Response(content=data, media_type=media_type, headers={
            'X-Speech-Source': source, 'Cache-Control': 'private, no-store',
        })
    except httpx.RequestError as error:
        raise HTTPException(503, 'Text-to-speech service is temporarily unavailable.') from error
    except httpx.HTTPStatusError as error:
        if error.response.status_code == 422:
            raise HTTPException(422, error.response.json().get('detail', 'Check the text before listening.')) from error
        if error.response.status_code == 429:
            raise HTTPException(429, 'The speech service is busy. Wait a moment and try Listen again.',
                                headers={'Retry-After': '3'}) from error
        if error.response.status_code in {503, 504}:
            raise HTTPException(503, 'The speech service is busy. Wait a moment and try Listen again.') from error
        raise HTTPException(502, 'Text-to-speech service rejected the request.') from error
