"""Never run integration tests against the user's data directory."""

import os
from tempfile import TemporaryDirectory

storage = TemporaryDirectory(prefix="nexora-tests-")
os.environ["NEXORA_HOME"] = storage.name

# Never inherit an application database, even when a developer runs pytest in production.
os.environ.pop("NEXORA_DATABASE_URL", None)
os.environ.pop("NEXORA_DATABASE_FILE", None)
if url := os.getenv("NEXORA_TEST_DATABASE_URL"):
    from urllib.parse import urlsplit

    if urlsplit(url).hostname not in {"127.0.0.1", "localhost"} or not urlsplit(
        url
    ).path.endswith("test"):
        raise RuntimeError("Use a fresh local test database ending in test")
    os.environ["NEXORA_DATABASE_URL"] = url
