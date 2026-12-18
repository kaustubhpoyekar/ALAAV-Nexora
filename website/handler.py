"""Serve ALAAV's allowlisted static files and public runtime configuration."""
import base64
import json
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parent / "static"
FILES = {
    "/": ("index.html", "text/html; charset=utf-8"),
    "/index.html": ("index.html", "text/html; charset=utf-8"),
    "/style.css": ("style.css", "text/css; charset=utf-8"),
    "/app.js": ("app.js", "text/javascript; charset=utf-8"),
    "/vendor/leaflet/leaflet.js": ("vendor/leaflet/leaflet.js", "text/javascript; charset=utf-8"),
    "/vendor/leaflet/leaflet.css": ("vendor/leaflet/leaflet.css", "text/css; charset=utf-8"),
    "/vendor/leaflet/LICENSE.txt": ("vendor/leaflet/LICENSE.txt", "text/plain; charset=utf-8"),
    "/assets/winter-dog.jpg": ("assets/winter-dog.jpg", "image/jpeg"),
}
for filename in ("layers.png", "layers-2x.png", "marker-icon.png", "marker-icon-2x.png", "marker-shadow.png"):
    path = "vendor/leaflet/images/" + filename
    FILES["/" + path] = (path, "image/png")


def response(status, body, mime="text/plain; charset=utf-8", binary=False, cache="no-store"):
    return {
        "statusCode": status,
        "headers": {
            "Content-Type": mime,
            "Cache-Control": cache,
            "X-Content-Type-Options": "nosniff",
            "Referrer-Policy": "strict-origin-when-cross-origin",
            "X-Frame-Options": "DENY",
            "Permissions-Policy": "geolocation=(self), camera=(), microphone=()",
            "Content-Security-Policy": (
                "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
                "img-src 'self' https: data: blob:; connect-src 'self' https:; "
                "object-src 'none'; base-uri 'self'; frame-ancestors 'none'"
            ),
        },
        "body": base64.b64encode(body).decode("ascii") if binary else body,
        "isBase64Encoded": binary,
    }


def handler(event, context):
    method = event.get("requestContext", {}).get("http", {}).get("method")
    if method != "GET":
        return response(405, "Method not allowed.")
    path = event.get("rawPath", "/")
    if path == "/config.js":
        config = {
            "apiBase": os.environ["API_BASE"],
            "cognitoDomain": os.environ["AUTH_DOMAIN"],
            "clientId": os.environ["CLIENT_ID"],
            "redirectUri": os.environ["WEBSITE_URL"],
        }
        return response(200, "window.ALAAV_CONFIG = " + json.dumps(config) + ";",
                        "text/javascript; charset=utf-8")
    if path == "/favicon.ico":
        return response(204, "")
    if path not in FILES:
        return response(404, "Not found.")
    filename, mime = FILES[path]
    resource = ROOT / filename
    if mime.startswith("image/"):
        return response(200, resource.read_bytes(), mime, binary=True, cache="public, max-age=3600")
    return response(200, resource.read_text(encoding="utf-8"), mime)
