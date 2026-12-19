"""Create a local Docker secret without placing credentials in shell history."""

import getpass
from pathlib import Path
from urllib.parse import urlsplit, quote


def prepare(uri, password):
    url = urlsplit(uri.replace("[YOUR-PASSWORD]", "placeholder"))
    if (
        url.scheme not in {"postgresql", "postgres"}
        or not url.hostname
        or not url.hostname.endswith((".supabase.com", ".supabase.co"))
        or url.port != 5432
        or not url.username
        or url.path != "/postgres"
        or not password
    ):
        raise ValueError(
            "Utilisez la connexion Session pooler de Supabase sur le port 5432."
        )
    return f"postgresql://{url.username}:{quote(password, safe='')}@{url.hostname}:5432/postgres"


if __name__ == "__main__":
    link = getpass.getpass(
        "URI Session pooler avec le marqueur [YOUR-PASSWORD] : "
    ).strip()
    password = getpass.getpass("Mot de passe PostgreSQL (non encodé) : ")
    try:
        value = prepare(link, password)
    except ValueError:
        raise SystemExit("URI Supabase invalide ou mot de passe manquant.")
    folder = Path(__file__).resolve().parent / ".secrets"
    folder.mkdir(mode=0o700, exist_ok=True)
    folder.chmod(0o700)
    try:
        with (folder / "database-url").open("x", encoding="utf-8") as f:
            f.write(value)
    except FileExistsError:
        raise SystemExit("Le secret existe déjà. Aucune modification.")
    # The host directory stays private. Compose mounts just the file for the non-root container.
    (folder / "database-url").chmod(0o444)
    print("Secret local créé. Testez la connexion avec migrate.py avant de démarrer.")
