"""Authenticate and reserve capacity before parsing multipart uploads."""

import asyncio
from collections.abc import AsyncIterator
from typing import Annotated

from fastapi import Depends, HTTPException, Request
from python_multipart.exceptions import MultipartParseError
from starlette.datastructures import UploadFile
from starlette.formparsers import MultiPartException, MultiPartParser
from starlette.requests import ClientDisconnect

from .models import CurrentUser


UPLOAD_REQUEST_BODY = {
    "requestBody": {
        "required": True,
        "content": {
            "multipart/form-data": {
                "schema": {
                    "type": "object",
                    "required": ["file"],
                    "properties": {"file": {"type": "string", "format": "binary"}},
                },
            },
        },
    },
}


class UploadTooLarge(MultiPartException):
    pass


def protected_upload(authorize, *, max_bytes: int, concurrent: int, detail: str):
    slots = asyncio.Semaphore(concurrent)

    async def read_upload(
        request: Request,
        _user: Annotated[CurrentUser, Depends(authorize)],
    ) -> AsyncIterator[UploadFile]:
        if request.headers.get("content-type", "").split(";", 1)[0].strip().lower() != "multipart/form-data":
            raise HTTPException(415, "Upload a multipart form containing one file.")
        content_length = request.headers.get("content-length")
        if content_length is not None:
            try:
                length = int(content_length)
            except ValueError as error:
                raise HTTPException(400, "Invalid upload length.") from error
            if length < 0:
                raise HTTPException(400, "Invalid upload length.")
            if length > max_bytes:
                raise HTTPException(413, detail)

        async def bounded_stream():
            remaining = max_bytes
            try:
                async for chunk in request.stream():
                    remaining -= len(chunk)
                    if remaining < 0:
                        raise UploadTooLarge(detail)
                    yield chunk
            except ClientDisconnect as error:
                raise MultiPartException("Upload interrupted.") from error

        if slots.locked():
            raise HTTPException(429, "Other uploads are in progress. Try again shortly.", headers={"Retry-After": "5"})
        async with slots:
            # Limits apply while the stream is being read and until the handler finishes.
            parser = MultiPartParser(request.headers, bounded_stream(), max_files=1, max_fields=0)
            form = None
            try:
                form = await parser.parse()
            except UploadTooLarge as error:
                raise HTTPException(413, detail) from error
            except (MultiPartException, MultipartParseError) as error:
                raise HTTPException(400, "The upload could not be read.") from error
            finally:
                if form is None:
                    # Starlette closes these for its own parser errors. Also cover cancellation
                    # and errors from the underlying multipart library.
                    for opened_file in parser._files_to_close_on_error:
                        opened_file.close()
            try:
                file = form.get("file")
                if not isinstance(file, UploadFile):
                    raise HTTPException(422, "Choose a file to upload.")
                yield file
            finally:
                await form.close()

    return read_upload
