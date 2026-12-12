"""Same-origin cloud web app, with public configuration supplied at runtime."""
import os
import re
import httpx
from pathlib import Path
from fastapi import HTTPException
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from starlette.datastructures import Headers
from services.api.app.main import app
from services.api.app.config import get_settings
from scripts.build_react import public_config
from deploy.password_recovery import recovery_available, router as password_recovery_router


PUBLIC_ROOT = Path("/app/public")
APK_NAME = "LinguaKids-Android.apk"
REVALIDATE_FILES = {"index.html", "offline.html", "manifest.webmanifest", "release.json",
                    "linguakids-library-sw.js", "offline-library.json"}
HASHED_ASSET = re.compile(r"assets/[^/]+-[A-Za-z0-9_-]{8}\.(?:js|mjs|css|wasm|woff2)")
CAMERA_WASM = re.compile(r"assets/vision_wasm_[^/]+\.wasm")
GZIP_ENCODING = re.compile(r"(?:^|,)\s*gzip\s*(?:;\s*q\s*=\s*([01](?:\.\d{0,3})?))?\s*(?=,|$)", re.I)


class LinguaKidsStaticFiles(StaticFiles):
    async def get_response(self, path, scope):
        path = path.replace(os.sep, "/")
        compressed = CAMERA_WASM.fullmatch(path) and Path(self.directory, path + ".gz").is_file()
        headers = Headers(scope=scope)
        accepted_gzip = GZIP_ENCODING.search(headers.get("accept-encoding", "")) if compressed else None
        use_gzip = accepted_gzip and "range" not in headers and (not accepted_gzip[1] or 0 < float(accepted_gzip[1]) <= 1)
        response = await super().get_response(path + ".gz" if use_gzip else path, scope)
        if compressed:
            response.headers.add_vary_header("Accept-Encoding")
        if use_gzip and response.status_code == 200:
            response.headers["Content-Encoding"] = "gzip"
            response.headers["Content-Type"] = "application/wasm"
        if path == "." or path in REVALIDATE_FILES:
            response.headers["Cache-Control"] = "no-cache"
        elif response.status_code in (200, 304) and HASHED_ASSET.fullmatch(path):
            response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
        return response


@app.get('/config.json', include_in_schema=False)
def config():
    public_environment = dict(os.environ)
    if public_environment.get('PUBLIC_SUPABASE_URL'):
        public_environment['SUPABASE_URL'] = public_environment['PUBLIC_SUPABASE_URL']
    values = public_config(public_environment, hosted=True)
    values["CLOUD_VISION_AVAILABLE"] = get_settings().cloud_vision_available
    values["SERVER_PASSWORD_RECOVERY"] = recovery_available()
    return JSONResponse(values, headers={"Cache-Control": "no-store"})


@app.get('/ready', include_in_schema=False)
async def ready():
    try:
        async with httpx.AsyncClient(timeout=5) as client:
            response = await client.get('http://127.0.0.1:8001/health')
            response.raise_for_status()
            state = response.json()
        components = {'api': True, 'translation': bool(state.get('ready'))}
        if os.environ.get('TTS_MODEL_ROOT'):
            components['offline_speech'] = bool(state.get('tts_ready'))
        return JSONResponse(components, status_code=200 if all(components.values()) else 503)
    except (httpx.HTTPError, ValueError):
        return JSONResponse({'api': True, 'inference': False}, status_code=503)


@app.api_route(f"/downloads/{APK_NAME}", methods=["GET", "HEAD"], include_in_schema=False)
def android_download():
    package = PUBLIC_ROOT / "downloads" / APK_NAME
    if not package.is_file():
        raise HTTPException(status_code=404, detail="Android download is unavailable.")
    return FileResponse(package, media_type="application/vnd.android.package-archive", filename=APK_NAME)


@app.get("/auth/callback", include_in_schema=False)
@app.get("/auth/confirm", include_in_schema=False)
@app.get("/auth/recover", include_in_schema=False)
@app.get("/confirm-email", include_in_schema=False)
def auth_callback():
    return FileResponse(PUBLIC_ROOT / "index.html", headers={
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
        "X-Robots-Tag": "noindex",
    })


app.include_router(password_recovery_router)
app.mount("/", LinguaKidsStaticFiles(directory=PUBLIC_ROOT, html=True), name="web")
