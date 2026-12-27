"""Vercel serverless entrypoint exposing the FastAPI ASGI application."""

from app.main import app

__all__ = ["app"]
