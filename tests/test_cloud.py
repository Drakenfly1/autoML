import pytest
from fastapi import HTTPException
import artifacts


@pytest.mark.parametrize(
    "url",
    [
        "http://storage.googleapis.com/object",
        "https://127.0.0.1/object",
        "https://bucket.s3.amazonaws.com.example.org/path",
        "https://storage.googleapis.com@other.example/file",
        "https://storage.googleapis.com:8443/file",
    ],
)
def test_storage_hosts(url):
    with pytest.raises(HTTPException) as e:
        artifacts.fetch(url, 10)
    assert e.value.status_code == 422


@pytest.mark.parametrize("status,expected", [(200, 413), (302, 502), (403, 502)])
def test_limits_and_redirects(monkeypatch, status, expected):
    class Response:
        status_code = status
        headers = {}

        def __enter__(self):
            return self

        def __exit__(self, *exc):
            pass

        def iter_content(self, size):
            yield b"123456"

    def get(self, url, **opts):
        assert not opts["allow_redirects"] and opts["stream"]
        return Response()

    monkeypatch.setattr(artifacts.requests.Session, "get", get)
    with pytest.raises(HTTPException) as e:
        artifacts.fetch(
            "https://bucket.s3.eu-west-1.amazonaws.com/file?signature=private", 5
        )
    assert e.value.status_code == expected and "private" not in e.value.detail
