"""Thin server entrypoint preserving `uvicorn server:app` and `python server.py`."""

from __future__ import annotations

import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from api.app import app, frontend_dist  # noqa: E402, F401

if __name__ == "__main__":
    import uvicorn

    uvicorn.run("server:app", host="0.0.0.0", port=int(os.getenv("PORT", 8000)))
