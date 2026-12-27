"""Vercel serverless entrypoint exposing the FastAPI ASGI application."""

import sys
from pathlib import Path

# Ensure `backend/` is importable regardless of Vercel's invocation cwd.
_BACKEND_DIR = str(Path(__file__).resolve().parent.parent)
if _BACKEND_DIR not in sys.path:
    sys.path.insert(0, _BACKEND_DIR)

from app.main import app  # noqa: E402

__all__ = ["app"]
