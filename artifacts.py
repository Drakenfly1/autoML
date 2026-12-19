"""Bounded object downloads and authenticated model bundles."""

import hashlib
import hmac
import json
import re
import time
import os
from urllib.parse import urlsplit

import requests
import sklearn
from fastapi import HTTPException

MAX_MODEL = 100_000_000
MAX_CSV = 20_000_000
# Only object endpoints, never arbitrary network destinations.
HOST = re.compile(
    r"(?:[a-z0-9.-]+\.)?s3(?:[.-][a-z0-9-]+)?\.amazonaws\.com"
    r"|(?:[a-z0-9.-]+\.)?storage\.googleapis\.com"
    r"|[a-z0-9]+\.blob\.core\.windows\.net"
    r"|raw\.githubusercontent\.com"
)


def fetch(url, limit):
    try:
        parsed = urlsplit(url)
        if (
            parsed.scheme != "https"
            or not HOST.fullmatch(parsed.netloc.lower())
            or parsed.fragment
            or not parsed.path
            or "\\" in url
            or any(ord(c) < 33 for c in url)
        ):
            raise ValueError
    except ValueError:
        raise HTTPException(
            422, "URL HTTPS directe requise (S3, GCS, Azure Blob ou GitHub Raw)."
        ) from None
    start = time.monotonic()
    try:
        # Do not send .netrc credentials, cookies or follow redirects.
        with requests.Session() as session:
            session.trust_env = False
            session.proxies.update(requests.utils.get_environ_proxies(url))
            session.verify = os.getenv("REQUESTS_CA_BUNDLE") or (
                "/etc/ssl/certs/ca-certificates.crt"
                if os.path.isfile("/etc/ssl/certs/ca-certificates.crt")
                else True
            )
            with session.get(
                url,
                stream=True,
                timeout=(5, 15),
                allow_redirects=False,
                headers={"Accept-Encoding": "identity"},
            ) as response:
                if response.status_code != 200:
                    raise HTTPException(
                        502,
                        f"Stockage distant HTTP {response.status_code}. Vérifiez le lien direct et son expiration.",
                    )
                if response.headers.get("Content-Encoding", "identity") != "identity":
                    raise HTTPException(422, "Objet compressé non pris en charge.")
                raw = bytearray()
                for chunk in response.iter_content(65536):
                    if time.monotonic() - start > 90:
                        raise HTTPException(504, "Téléchargement trop long.")
                    if len(raw) + len(chunk) > limit:
                        raise HTTPException(413, f"Limite de {limit // 1000000} Mo")
                    raw.extend(chunk)
                return bytes(raw)
    except requests.RequestException:
        raise HTTPException(
            502,
            "Téléchargement impossible. Vérifiez le réseau et le certificat du stockage.",
        ) from None


def pack(key, config, result, binary):
    if hashlib.sha256(binary).hexdigest() != result["digest"]:
        raise HTTPException(409, "Le modèle local a changé.")
    header = json.dumps(
        dict(version=1, sklearn=sklearn.__version__, config=config, result=result)
    ).encode()
    payload = header + b"\n" + binary
    if len(payload) + 32 > MAX_MODEL:
        raise HTTPException(413, "Paquet supérieur à 100 Mo.")
    return hmac.digest(key, payload, "sha256") + payload


def unpack(key, raw):
    tag, payload = raw[:32], raw[32:]
    if not hmac.compare_digest(tag, hmac.digest(key, payload, "sha256")):
        raise HTTPException(
            422,
            "Signature invalide. Utilisez un paquet .nexora exporté par cette installation.",
        )
    header, binary = payload.split(b"\n", 1)
    meta = json.loads(header)
    if meta["version"] != 1 or meta["sklearn"] != sklearn.__version__:
        raise HTTPException(409, "Version du pipeline incompatible.")
    if hashlib.sha256(binary).hexdigest() != meta["result"]["digest"]:
        raise HTTPException(422, "Empreinte du pipeline invalide.")
    return meta["config"], meta["result"], binary
