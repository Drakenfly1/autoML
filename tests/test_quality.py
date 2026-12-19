import numpy as np
import pytest
import joblib
from app import ml, app
from fastapi.testclient import TestClient


@pytest.mark.parametrize("raw", [b"a,a\n1,2", b"", b"x,y\n1,2", b"\xff"])
def test_invalid(raw):
    with pytest.raises((UnicodeError, ValueError, StopIteration, IndexError)):
        ml.parse(raw)


def test_unseen_category_and_missing(tmp_path):
    # Restrict one category to the held-out split. Its encoding must not be learned.
    frame = ml.pd.DataFrame(
        dict(x=range(60), group=["blue", "green"] * 30, y=np.arange(60) * 3)
    )
    train, test = ml.train_test_split(frame, test_size=0.2, random_state=42)
    frame.loc[test.index, "group"] = "held-out"
    frame.loc[train.index[:3], "x"] = np.nan
    path = tmp_path / "test.model"
    r = ml.train(
        frame,
        dict(
            target="y", seed=42, metric="RMSE", trials=3, folds=3, exclude=[], penalty=1
        ),
        path,
        lambda *args: None,
    )
    model = joblib.load(path)
    encoder = model[0].named_transformers_["cat"][-1]
    assert "held-out" not in encoder.categories_[0]
    assert "y" not in model.feature_names_in_
    assert np.isfinite(model.predict(frame.loc[test.index, ["x", "group"]])).all()
    assert r["winner"]["adjusted"] == pytest.approx(
        -r["winner"]["score"] - r["winner"]["std"]
    )


def test_require_session_and_header():
    c = TestClient(app)
    assert c.get("/api/me").status_code == 401
    assert c.post("/api/projects", json={"name": "x"}).status_code == 403
