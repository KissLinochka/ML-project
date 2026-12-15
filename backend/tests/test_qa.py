
import pytest
from fastapi.testclient import TestClient
from backend.app import Settings, create_app
from ml.inference import PredictionResult


class StubPredictor:
    def predict(self, features):
        return PredictionResult(0.75, 1, "v1")


class InvalidScorePredictor:
    def predict(self, features):
        return PredictionResult(1.5, 1, "v1")


DEMO = {
    "Previously_Insured": 1,
    "Vehicle_Damage": "Yes",
    "Age": 38
}


def make_client(predictor=None, origins=()):
    predictor = predictor or StubPredictor()
    app = create_app(Settings("unused", origins), lambda _: predictor)
    return TestClient(app)


@pytest.mark.parametrize("content_type", [None, "text/plain"])
def test_missing_or_wrong_content_type(content_type):
    headers = {}
    if content_type is not None:
        headers["Content-Type"] = content_type

    with make_client() as client:
        response = client.post(
            "/api/predict",
            content='{"Age":38}',
            headers=headers
        )

    assert response.status_code == 422


@pytest.mark.parametrize("raw_json", [
    '{"Previously_Insured": NaN}',
    '{"Age": Infinity}',
])
def test_nonstandard_json_numbers(raw_json):
    with make_client() as client:
        response = client.post(
            "/api/predict",
            content=raw_json,
            headers={"Content-Type": "application/json"}
        )

    assert response.status_code == 422


@pytest.mark.parametrize("raw_json", ["[]", "null"])
def test_json_root_must_be_object(raw_json):
    with make_client() as client:
        response = client.post(
            "/api/predict",
            content=raw_json,
            headers={"Content-Type": "application/json"}
        )

    assert response.status_code == 422


def test_all_required_fields_missing():
    with make_client() as client:
        response = client.post("/api/predict", json={})

    assert response.status_code == 422
    assert {item["field"] for item in response.json()["error"]["fields"]} == {
        "Age", "Vehicle_Damage", "Previously_Insured"
    }


def test_previously_insured_minus_one():
    payload = {**DEMO, "Previously_Insured": -1}

    with make_client() as client:
        response = client.post("/api/predict", json=payload)

    assert response.status_code == 422


def test_vehicle_damage_lowercase():
    payload = {**DEMO, "Vehicle_Damage": "yes"}

    with make_client() as client:
        response = client.post("/api/predict", json=payload)

    assert response.status_code == 422


def test_fractional_age_18_5():
    payload = {**DEMO, "Age": 18.5}

    with make_client() as client:
        response = client.post("/api/predict", json=payload)

    assert response.status_code == 422


def test_disallowed_cors_origin():
    with make_client(origins=("https://allowed.example",)) as client:
        response = client.options(
            "/api/predict",
            headers={
                "Origin": "https://forbidden.example",
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "Content-Type"
            }
        )

    assert response.status_code == 400
    assert response.headers.get("access-control-allow-origin") != \
        "https://forbidden.example"


def test_model_score_outside_range_is_rejected():
    with make_client(InvalidScorePredictor()) as client:
        response = client.post("/api/predict", json=DEMO)

    assert response.status_code == 500
    assert response.json()["error"]["code"] == "internal_error"
