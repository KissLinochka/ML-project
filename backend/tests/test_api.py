import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from backend.app import Settings, create_app
from ml.inference import InvalidFeaturesError, ModelLoadError, PredictionResult


ROOT = Path(__file__).resolve().parents[2]
DEMO = json.loads((ROOT / "shared" / "demo-client.json").read_text(encoding="utf-8"))
ARTIFACT = ROOT / "models" / "catboost_3_fields_v1"


class StubPredictor:
    def __init__(self):
        self.calls = []

    def predict(self, features):
        self.calls.append(features)
        return PredictionResult(0.7469023163926916, 1, "v1")


def test_prediction_contract_with_stub():
    stub = StubPredictor()
    app = create_app(Settings("unused", ()), lambda _: stub)
    with TestClient(app) as client:
        assert client.get("/health/ready").json() == {"status": "ready"}
        response = client.post("/api/predict", json=DEMO)

    assert response.status_code == 200
    assert response.json() == {
        "score": 0.75,
        "prediction": 1,
        "model_version": "v1",
    }
    assert stub.calls == [DEMO]


def test_rounding_does_not_change_model_prediction():
    class NearThresholdPredictor:
        def predict(self, _):
            return PredictionResult(0.664, 1, "v1")

    app = create_app(Settings("unused", ()), lambda _: NearThresholdPredictor())
    with TestClient(app) as client:
        response = client.post("/api/predict", json=DEMO)

    assert response.json()["score"] == 0.66
    assert response.json()["prediction"] == 1


@pytest.mark.parametrize(
    "payload, field",
    [
        ({"Previously_Insured": 0, "Vehicle_Damage": "Yes"}, "Age"),
        ({**DEMO, "extra": 1}, "extra"),
        ({**DEMO, "Age": "42"}, "Age"),
        ({**DEMO, "Age": True}, "Age"),
        ({**DEMO, "Age": None}, "Age"),
        ({**DEMO, "Age": 101}, "Age"),
        ({**DEMO, "Vehicle_Damage": "Maybe"}, "Vehicle_Damage"),
        ({**DEMO, "Previously_Insured": True}, "Previously_Insured"),
    ],
)
def test_invalid_input_never_reaches_model(payload, field):
    stub = StubPredictor()
    app = create_app(Settings("unused", ()), lambda _: stub)
    with TestClient(app) as client:
        response = client.post("/api/predict", json=payload)

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "invalid_input"
    assert any(item["field"] == field for item in response.json()["error"]["fields"])
    assert stub.calls == []


def test_malformed_json_uses_contract_error():
    app = create_app(Settings("unused", ()), lambda _: StubPredictor())
    with TestClient(app) as client:
        response = client.post(
            "/api/predict", content="{bad", headers={"Content-Type": "application/json"}
        )
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "invalid_input"


def test_model_input_error_uses_contract_error():
    class RejectingPredictor:
        def predict(self, _):
            raise InvalidFeaturesError("do not expose internal message")

    app = create_app(Settings("unused", ()), lambda _: RejectingPredictor())
    with TestClient(app) as client:
        response = client.post("/api/predict", json=DEMO)
    assert response.status_code == 422
    assert response.json()["error"] == {
        "code": "invalid_input",
        "message": "Проверьте введённые данные",
        "fields": [],
    }


def test_unavailable_model_is_not_ready():
    def unavailable(_):
        raise ModelLoadError("missing artifact")

    app = create_app(Settings("missing", ()), unavailable)
    with TestClient(app) as client:
        ready = client.get("/health/ready")
        response = client.post("/api/predict", json=DEMO)
    assert ready.status_code == 503
    assert response.status_code == 503
    assert response.json()["error"]["code"] == "model_unavailable"


def test_missing_artifact_configuration_is_not_ready():
    app = create_app(Settings(None, ()))
    with TestClient(app) as client:
        assert client.get("/health/ready").status_code == 503
        response = client.post("/api/predict", json=DEMO)
    assert response.status_code == 503
    assert response.json()["error"]["code"] == "model_unavailable"


def test_unexpected_error_is_safe(caplog):
    class BrokenPredictor:
        def predict(self, _):
            raise RuntimeError("private implementation detail")

    app = create_app(Settings("unused", ()), lambda _: BrokenPredictor())
    with TestClient(app) as client:
        response = client.post("/api/predict", json=DEMO)
    assert response.status_code == 500
    assert response.json()["error"] == {
        "code": "internal_error",
        "message": "Не удалось выполнить прогноз",
        "fields": [],
    }
    assert "private implementation detail" not in caplog.text
    assert "Previously_Insured" not in caplog.text


def test_cors_origin_is_configurable():
    app = create_app(Settings("unused", ("https://demo.example",)), lambda _: StubPredictor())
    with TestClient(app) as client:
        response = client.options(
            "/api/predict",
            headers={
                "Origin": "https://demo.example",
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "Content-Type",
            },
        )
    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == "https://demo.example"


def test_real_model_matches_control_example():
    app = create_app(Settings(str(ARTIFACT), ()))
    with TestClient(app) as client:
        assert client.get("/health/ready").status_code == 200
        response = client.post("/api/predict", json=DEMO)
    assert response.status_code == 200
    assert response.json()["score"] == 0.75
    assert response.json()["prediction"] == 1
    assert response.json()["model_version"] == "v1"
