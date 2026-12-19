import time
from fastapi.testclient import TestClient
from app import app
import pytest


def account(name):
    client = TestClient(app, headers={"x-nexora": "1"})
    r = client.post(
        "/api/auth",
        json=dict(
            email=name + "@example.test", password="local-tests-only", register=True
        ),
    )
    assert r.status_code == 200, r.text
    return client


@pytest.mark.parametrize("classification", [True, False])
def test_flow(classification):
    client = account("owner" + str(classification))
    other = account("other" + str(classification))
    pid = client.post("/api/projects", json=dict(name="Test")).json()["id"]
    url = "/api/" + pid
    assert other.get(url + "/state").status_code == 404
    assert client.post(
        url + "/members",
        json=dict(
            email="other" + str(classification) + "@example.test", role="lecture"
        ),
    ).is_success
    assert (
        other.post(url + "/files", files={"file": ("data.csv", "x")}).status_code == 403
    )
    raw = "x,group,y\n" + "".join(
        f"{i},{i % 2},{int(i > 49) if classification else i * 2}\n" for i in range(100)
    )
    file = client.post(url + "/files", files={"file": ("data.csv", raw)})
    assert file.is_success, file.text
    config = dict(
        dataset=file.json()["id"],
        target="y",
        metric="F1 macro" if classification else "MAE",
        trials=3,
    )

    def run():
        rr = client.post(url + "/jobs", json=config)
        assert rr.status_code == 202, rr.text
        for _ in range(600):
            job = client.get(url + "/state").json()["jobs"][0]
            if job["state"] in ("failed", "done"):
                break
            time.sleep(0.2)
        assert job["state"] == "done", job["step"]
        return job

    j = run()
    r = j["result"]
    assert len(r["trials"]) == 16 and len(r["schema"]) == 2 and r["run"]
    assert other.post(url + "/deploy/" + j["id"]).status_code == 403
    token = client.post(url + "/deploy/" + j["id"]).json()["token"]
    inputs = dict(inputs=dict(x=92, group=0))
    api = TestClient(app, headers={"Authorization": "Bearer " + token})
    p = api.post(url + "/predict", json=inputs)
    assert p.is_success, p.text
    explained = api.post(
        url + "/predict", json=dict(**inputs, scenario=True, explain=True)
    ).json()
    assert len(explained["effects"]) == 2
    from app import load, ml

    assert (
        load(j["id"], r).predict(ml.pd.DataFrame([inputs["inputs"]])).tolist()[0]
        == p.json()["prediction"]
    )
    assert (
        p.json()["prediction"]
        == client.post(url + "/predict", json=dict(**inputs, scenario=True)).json()[
            "prediction"
        ]
    )
    assert api.post(url + "/predict", json={"inputs": {}}).status_code == 422
    for _ in range(39):
        assert api.post(url + "/predict", json=inputs).is_success
    log = client.get(url + "/monitor").json()
    assert log["total"] == 41 and log["errors"] == 1 and log["drift"][0]["alert"]
    assert client.post(url + "/deploy/stop").is_success
    assert api.post(url + "/predict", json=inputs).status_code == 404
    if classification:
        config.update(parent=j["id"], replay=True)
        again = run()["result"]
        assert again["ranking"] == r["ranking"] and again["split"] == r["split"]
