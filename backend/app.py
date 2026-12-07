"""FastAPI application using the shared input schema and local ML module."""

import json
import logging
import os
from contextlib import asynccontextmanager
from dataclasses import dataclass
from pathlib import Path
from typing import Callable, Literal

from fastapi import FastAPI, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from jsonschema import Draft202012Validator
from ml.inference import InvalidFeaturesError, ModelLoadError, Predictor, load_predictor
from pydantic import BaseModel, ConfigDict, Field


LOGGER = logging.getLogger(__name__)
SCHEMA_PATH = Path(__file__).resolve().parents[1] / "shared" / "client-input.schema.json"


@dataclass(frozen=True)
class Settings:
    artifact_path: str | None
    cors_origins: tuple[str, ...]

    @classmethod
    def from_env(cls) -> "Settings":
        return cls(
            artifact_path=os.getenv("MODEL_ARTIFACT_PATH") or None,
            cors_origins=tuple(
                origin.strip()
                for origin in os.getenv("CORS_ORIGINS", "").split(",")
                if origin.strip()
            ),
        )


class PredictionResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    score: float = Field(ge=0, le=1, allow_inf_nan=False)
    prediction: Literal[0, 1]
    model_version: str = Field(min_length=1)


def error_response(status: int, code: str, message: str, fields: list[dict[str, str]] | None = None) -> JSONResponse:
    return JSONResponse(
        status_code=status,
        content={"error": {"code": code, "message": message, "fields": fields or []}},
    )


def input_errors(validator: Draft202012Validator, payload: object) -> list[dict[str, str]]:
    """Turn shared-schema violations into safe, field-oriented messages."""
    errors: list[dict[str, str]] = []
    properties = validator.schema["properties"]

    for violation in validator.iter_errors(payload):
        if violation.validator == "required" and isinstance(violation.instance, dict):
            for name in violation.validator_value:
                if name not in violation.instance:
                    errors.append({"field": name, "message": "Обязательное поле"})
            continue

        if violation.validator == "additionalProperties" and isinstance(violation.instance, dict):
            for name in violation.instance.keys() - properties.keys():
                errors.append({"field": name, "message": "Лишнее поле"})
            continue

        field = str(violation.path[0]) if violation.path else ""
        if violation.validator == "type":
            message = "Неверный тип значения"
        elif violation.validator == "enum":
            message = "Недопустимое значение"
        elif violation.validator in ("minimum", "maximum"):
            message = "Значение вне допустимого диапазона"
        else:
            message = "Проверьте значение"
        errors.append({"field": field, "message": message})

    return sorted(errors, key=lambda item: (item["field"], item["message"]))


def _reject_json_constant(value: str) -> None:
    raise ValueError(f"Unsupported JSON constant: {value}")


def create_app(
    settings: Settings | None = None,
    predictor_loader: Callable[[str], Predictor] = load_predictor,
) -> FastAPI:
    settings = settings or Settings.from_env()
    schema = json.loads(SCHEMA_PATH.read_text(encoding="utf-8"))
    Draft202012Validator.check_schema(schema)
    validator = Draft202012Validator(schema)

    @asynccontextmanager
    async def lifespan(application: FastAPI):
        application.state.predictor = None
        if settings.artifact_path is None:
            LOGGER.warning("MODEL_ARTIFACT_PATH is not configured")
        else:
            try:
                application.state.predictor = predictor_loader(settings.artifact_path)
            except ModelLoadError:
                LOGGER.exception("Model artifact could not be loaded")
        yield
        application.state.predictor = None

    application = FastAPI(lifespan=lifespan)
    if settings.cors_origins:
        application.add_middleware(
            CORSMiddleware,
            allow_origins=list(settings.cors_origins),
            allow_methods=["POST"],
            allow_headers=["Content-Type"],
        )

    @application.get("/health/ready")
    async def ready(request: Request):
        if request.app.state.predictor is None:
            return JSONResponse(status_code=503, content={"status": "unavailable"})
        return {"status": "ready"}

    @application.post("/api/predict", response_model=PredictionResponse)
    async def predict(request: Request):
        media_type = request.headers.get("content-type", "").split(";", 1)[0].strip().lower()
        if media_type != "application/json":
            return error_response(422, "invalid_input", "Отправьте данные в формате JSON")

        try:
            payload = json.loads(await request.body(), parse_constant=_reject_json_constant)
        except (UnicodeDecodeError, ValueError):
            return error_response(422, "invalid_input", "Проверьте формат JSON")

        fields = input_errors(validator, payload)
        if fields:
            return error_response(422, "invalid_input", "Проверьте введённые данные", fields)

        predictor = request.app.state.predictor
        if predictor is None:
            return error_response(503, "model_unavailable", "Прогноз временно недоступен")

        try:
            result = await run_in_threadpool(predictor.predict, payload)
            return PredictionResponse(
                score=round(result.score, 2),
                prediction=result.prediction,
                model_version=result.model_version,
            )
        except InvalidFeaturesError:
            return error_response(422, "invalid_input", "Проверьте введённые данные")
        except Exception as exc:
            LOGGER.error("Prediction failed: %s", type(exc).__name__)
            return error_response(500, "internal_error", "Не удалось выполнить прогноз")

    return application


app = create_app()
