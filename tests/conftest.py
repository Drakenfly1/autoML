"""Never run integration tests against the user's data directory."""
import os
from tempfile import TemporaryDirectory

storage = TemporaryDirectory(prefix="nexora-tests-")
os.environ["NEXORA_HOME"] = storage.name
