"""Bound AI request bodies."""
from starlette.responses import JSONResponse


class AiBodyLimit:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        path = scope.get('path', '')
        if path in {'/v1/ai/reading', '/v1/ai/student-reading'}:
            return await self.app(scope, receive, send)
        if scope['type'] != 'http' or scope.get('method') != 'POST' or not path.startswith('/v1/ai/'):
            return await self.app(scope, receive, send)
        if path in {"/v1/ai/object-vision", "/v1/ai/student-object-vision"}:
            limit, detail = 355_000, "Choose a smaller photo crop."
        else:
            limit = 6_000_000
            detail = 'AI upload exceeds the allowed size.'
        messages, total = [], 0
        while True:
            message = await receive()
            if message['type'] == 'http.disconnect':
                return
            total += len(message.get('body', b''))
            if total > limit:
                return await JSONResponse({'detail': detail}, status_code=413)(scope, receive, send)
            messages.append(message)
            if not message.get('more_body', False):
                break
        async def replay():
            return messages.pop(0) if messages else await receive()
        await self.app(scope, replay, send)
