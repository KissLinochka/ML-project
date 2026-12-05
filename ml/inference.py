import json
from dataclasses import dataclass
from pathlib import Path
from typing import Mapping

from catboost import CatBoostClassifier, CatBoostError


FIELDS = ("Previously_Insured", "Vehicle_Damage", "Age")


class InvalidFeaturesError(ValueError):
    """Данные клиента не соответствуют входной схеме."""


class ModelLoadError(RuntimeError):
    """Артефакт модели не удалось загрузить."""


@dataclass(frozen=True)
class PredictionResult:
    score: float
    prediction: int
    model_version: str


@dataclass(frozen=True)
class Predictor:
    _model: CatBoostClassifier
    _threshold: float
    _version: str

    def predict(self, features: Mapping[str, str | int | float]) -> PredictionResult:
        if set(features) != set(FIELDS):
            raise InvalidFeaturesError("Ожидаются Previously_Insured, Vehicle_Damage и Age.")

        insured = features["Previously_Insured"]
        damage = features["Vehicle_Damage"]
        age = features["Age"]

        if type(insured) not in (int, float) or insured not in (0, 1):
            raise InvalidFeaturesError("Previously_Insured: укажите 0 или 1.")
        if damage not in ("Yes", "No"):
            raise InvalidFeaturesError("Vehicle_Damage: укажите Yes или No.")
        if not (type(age) in (int, float) and 18 <= age <= 100 and age % 1 == 0):
            raise InvalidFeaturesError("Age: укажите целое число от 18 до 100.")

        row = [[int(insured), damage, int(age)]]
        score = float(self._model.predict_proba(row)[0, 1])
        return PredictionResult(score, int(score >= self._threshold), self._version)


def load_predictor(artifact_path: str | Path) -> Predictor:
    directory = Path(artifact_path)
    try:
        metadata = json.loads((directory / "metadata.json").read_text(encoding="utf-8"))
        model = CatBoostClassifier().load_model(str(directory / "model.cbm"))
        threshold = float(metadata["threshold"])
        version = metadata["version"]

        if (
            metadata["features"] != list(FIELDS)
            or model.feature_names_ != list(FIELDS)
            or model.get_cat_feature_indices() != [1]
            or list(model.classes_) != [0, 1]
            or not 0 <= threshold <= 1
            or not isinstance(version, str)
            or not version.strip()
        ):
            raise ValueError("Несовместимый артефакт модели.")

    except (OSError, KeyError, TypeError, ValueError, CatBoostError) as exc:
        raise ModelLoadError("Не удалось загрузить артефакт CatBoost.") from exc

    return Predictor(model, threshold, version)
