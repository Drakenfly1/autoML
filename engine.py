"""Tabular training. All learned transformations live inside the folds."""

import hashlib, io, csv
import joblib
import numpy as np
import optuna
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.dummy import DummyClassifier, DummyRegressor
from sklearn.ensemble import (
    RandomForestClassifier,
    RandomForestRegressor,
    GradientBoostingClassifier,
    GradientBoostingRegressor,
)
from sklearn.impute import SimpleImputer
from sklearn.inspection import permutation_importance
from sklearn.linear_model import LogisticRegression, Ridge
from sklearn.metrics import get_scorer, confusion_matrix, r2_score
from sklearn.model_selection import (
    train_test_split,
    cross_val_score,
    StratifiedKFold,
    KFold,
)
from sklearn.neighbors import KNeighborsClassifier, KNeighborsRegressor
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler
from sklearn.tree import DecisionTreeClassifier, DecisionTreeRegressor

optuna.logging.set_verbosity(optuna.logging.WARNING)
SCORES = {
    "F1 macro": "f1_macro",
    "Rappel équilibré": "balanced_accuracy",
    "MAE": "neg_mean_absolute_error",
    "RMSE": "neg_root_mean_squared_error",
}
FAMILIES = ["Référence", "Linéaire", "Arbre", "Forêt", "Boosting", "Voisins"]


def parse(raw):
    text = raw.decode("utf-8-sig")
    try:
        sep = csv.Sniffer().sniff(text[:8192], delimiters=",;\t|").delimiter
    except csv.Error:
        sep = max(",;\t|", key=text.splitlines()[0].count)
    names = next(csv.reader(io.StringIO(text), delimiter=sep))
    if (
        not 2 <= len(names) <= 150
        or len(set(names)) != len(names)
        or any(not n.strip() or len(n) > 120 for n in names)
    ):
        raise ValueError("Il faut 2 à 150 colonnes aux noms uniques et non vides.")
    df = pd.read_csv(io.StringIO(text), sep=sep, nrows=100001)
    if (
        not 20 <= len(df) <= 100000
        or df.size > 3000000
        or not isinstance(df.index, pd.RangeIndex)
    ):
        raise ValueError(
            "Vérifiez le séparateur et la taille (20 à 100 000 lignes, 3 millions de cellules)."
        )
    return df.replace([np.inf, -np.inf], np.nan)


def numeric(s):
    return pd.api.types.is_numeric_dtype(s) and not pd.api.types.is_bool_dtype(s)


def profile(df):
    cols = []
    for name, s in df.items():
        num = numeric(s)
        unique = int(s.nunique())
        col = dict(
            name=name,
            num=num,
            missing=int(s.isna().sum()),
            unique=unique,
            skip=unique < 2
            or (not num and unique > 100)
            or name.lower() in ("id", "uuid")
            or name.lower().endswith("_id"),
        )
        if num and unique:
            col.update(
                low=float(s.min()),
                high=float(s.max()),
                mean=float(s.mean()),
                hist=np.histogram(s.dropna(), bins=12)[0].tolist(),
            )
        elif unique:
            col.update(hist=s.value_counts().head(12).tolist())
        cols.append(col)
    return dict(rows=len(df), duplicates=int(df.duplicated().sum()), columns=cols)


def schema_for(X):
    out = []
    for n, s in X.items():
        if numeric(s):
            out.append(
                dict(
                    name=n,
                    num=True,
                    base=float(s.median()),
                    bounds=np.unique(
                        np.quantile(s.dropna(), [0.2, 0.4, 0.6, 0.8])
                    ).tolist(),
                )
            )
        else:
            out.append(
                dict(
                    name=n,
                    num=False,
                    base=str(s.mode().iloc[0]),
                    values=s.value_counts().index.astype(str).tolist(),
                )
            )
    return out


def bucket(f, v):
    if pd.isna(v):
        return 0
    if f["num"]:
        return 1 + int(np.searchsorted(f["bounds"], float(v)))
    return 1 + (
        f["values"].index(str(v)) if str(v) in f["values"] else len(f["values"])
    )


def drift(schema, logs):
    result = []
    if len(logs) < 40:
        return result
    for i, f in enumerate(schema):
        ref = np.array(f["ref"])
        scores = []
        for part in (logs[:20], logs[20:40]):
            obs = np.bincount([r[i] for r in part], minlength=len(ref))
            p = (ref + 0.5) / (sum(ref) + len(ref) * 0.5)
            q = (obs + 0.5) / (20 + len(ref) * 0.5)
            scores.append(round(float(sum((p - q) * np.log(p / q))), 4))
        result.append(dict(name=f["name"], scores=scores, alert=min(scores) > 0.25))
    return sorted(result, key=lambda x: -min(x["scores"]))


def candidate(idx, t, classification, seed):
    def integer(key, a, b):
        return t.suggest_int(key, a, b)

    def real(key, a, b):
        return t.suggest_float(key, a, b, log=True)

    if idx == 0:
        return (
            DummyClassifier(strategy="most_frequent")
            if classification
            else DummyRegressor(strategy="median")
        )
    if idx == 1:
        return (
            LogisticRegression(alpha=real("alpha", 0.005, 100), max_iter=1500)
            if classification
            else Ridge(alpha=real("alpha", 0.001, 100))
        )
    if idx == 2:
        return (DecisionTreeClassifier if classification else DecisionTreeRegressor)(
            max_depth=integer("depth", 2, 16), random_state=seed
        )
    if idx == 3:
        return (RandomForestClassifier if classification else RandomForestRegressor)(
            n_estimators=integer("trees", 20, 90),
            min_samples_leaf=integer("leaf", 1, 8),
            random_state=seed,
        )
    if idx == 4:
        return (
            GradientBoostingClassifier if classification else GradientBoostingRegressor
        )(
            learning_rate=real("rate", 0.02, 0.4),
            n_estimators=integer("trees", 20, 80),
            random_state=seed,
        )
    return (KNeighborsClassifier if classification else KNeighborsRegressor)(
        n_neighbors=integer("k", 2, 8),
        weights=t.suggest_categorical("weights", ["uniform", "distance"]),
    )


def train(df, c, path, report, replay=None):
    target = c["target"]
    seed = c["seed"]
    metric = c["metric"]
    clf = metric in ("F1 macro", "Rappel équilibré")
    scoring = SCORES[metric]
    data = df.dropna(subset=[target]).drop_duplicates()
    y = data[target].astype(str) if clf else pd.to_numeric(data[target])
    if len(y) < 20 or y.nunique() < 2:
        raise ValueError(
            "Il faut au moins 20 lignes distinctes avec cible et deux valeurs cibles."
        )
    if clf and (y.nunique() > 50 or y.value_counts().min() < 7):
        raise ValueError(
            "Maximum 50 classes et minimum 7 exemples par classe. Vérifiez le choix classification ou régression."
        )
    X = data.drop(columns=[target, *c["exclude"]]).copy()
    if X.empty:
        raise ValueError("Choisissez au moins une variable explicative.")
    nums = [n for n in X if numeric(X[n])]
    cats = [n for n in X if n not in nums]
    for n in cats:
        X[n] = X[n].map(lambda v: np.nan if pd.isna(v) else str(v)).astype(object)
    X, T, y, z = train_test_split(
        X, y, test_size=0.2, random_state=seed, stratify=y if clf else None
    )
    if (
        any(X[n].nunique() == 0 for n in X)
        or any(X[n].nunique() > 100 for n in cats)
        or (sum(X[n].nunique() for n in cats) + len(nums)) * len(X) > 12000000
    ):
        raise ValueError(
            "Excluez les variables vides ou trop riches en catégories (100 maximum par variable)."
        )
    if clf and y.value_counts().min() < c["folds"]:
        raise ValueError("Trop peu de lignes par classe pour ce nombre de plis.")
    pre = ColumnTransformer(
        [
            (
                "num",
                make_pipeline(
                    SimpleImputer(strategy="median", add_indicator=True),
                    StandardScaler(),
                ),
                nums,
            ),
            (
                "cat",
                make_pipeline(
                    SimpleImputer(strategy="most_frequent"),
                    OneHotEncoder(handle_unknown="ignore", sparse_output=False),
                ),
                cats,
            ),
        ],
        verbose_feature_names_out=False,
    )
    cv = (StratifiedKFold if clf else KFold)(
        n_splits=c["folds"], shuffle=True, random_state=seed
    )
    penalty = c.get("penalty", 0)
    trials = []
    for i, family in enumerate(FAMILIES):

        def evaluate(t):
            report(family, len(trials))
            pipe = make_pipeline(pre, candidate(i, t, clf, seed))
            scores = cross_val_score(
                pipe, X, y, cv=cv, scoring=scoring, error_score="raise"
            )
            trials.append(
                dict(
                    family=family,
                    params=t.params,
                    score=abs(float(scores.mean())),
                    adjusted=float(scores.mean() - penalty * scores.std()),
                    std=float(scores.std()),
                    folds=np.abs(scores).tolist(),
                )
            )
            return trials[-1]["adjusted"]

        if replay:
            for row in replay:
                if row["family"] == family:
                    evaluate(optuna.trial.FixedTrial(row["params"]))
        else:
            study = optuna.create_study(
                direction="maximize",
                sampler=optuna.samplers.TPESampler(seed=seed, n_startup_trials=2),
            )
            study.optimize(evaluate, n_trials=c["trials"] if i else 1)
    rank = sorted(trials, key=lambda r: r["adjusted"], reverse=True)
    winner = next(r for r in rank if r["family"] != "Référence")
    report("Explications", len(trials))
    pipe = make_pipeline(
        pre,
        candidate(
            FAMILIES.index(winner["family"]),
            optuna.trial.FixedTrial(winner["params"]),
            clf,
            seed,
        ),
    )
    pipe.fit(X, y)
    score = abs(float(get_scorer(scoring)(pipe, T, z)))
    pred = pipe.predict(T)
    details = (
        dict(
            labels=pipe.classes_.tolist(),
            matrix=confusion_matrix(z, pred, labels=pipe.classes_).tolist(),
        )
        if clf
        else dict(r2=float(r2_score(z, pred)))
    )
    imp = permutation_importance(
        pipe,
        T,
        z,
        scoring=scoring,
        n_repeats=3,
        random_state=seed,
        max_samples=min(len(T), 500),
    )
    schema = schema_for(X)
    for f, value in zip(schema, imp.importances_mean):
        f["importance"] = float(value)
        f["ref"] = np.bincount(
            [bucket(f, v) for v in X[f["name"]]],
            minlength=len(f["bounds"] if f["num"] else f["values"]) + 2,
        ).tolist()
    joblib.dump(pipe, path)
    return dict(
        winner=winner,
        eligible=rank[0] == winner,
        score=score,
        details=details,
        schema=schema,
        trials=trials,
        ranking=rank,
        train=len(y),
        test=len(z),
        split=hashlib.sha256(T.index.to_numpy().tobytes()).hexdigest(),
        digest=hashlib.sha256(path.read_bytes()).hexdigest(),
    )


def register(root, uid, path, result, config):
    import mlflow, mlflow.sklearn, sklearn

    mlflow.set_tracking_uri("sqlite:///" + str(root / "tracking.db"))
    name = "nexora-" + uid
    exp = mlflow.create_experiment(
        name, artifact_location=(root / "artifacts" / uid).as_uri()
    )
    with mlflow.start_run(experiment_id=exp) as run:
        mlflow.log_params(config)
        mlflow.log_metric("test", result["score"])
        mlflow.log_dict(result, "report.json")
        info = mlflow.sklearn.log_model(
            joblib.load(path),
            skops_trusted_types=[
                "numpy.dtype",
                "sklearn.neighbors._kd_tree.KDTree",
                "sklearn.metrics._dist_metrics.EuclideanDistance64",
                "sklearn.tree._tree.Tree",
            ],
            name="pipeline",
            registered_model_name=name,
            pip_requirements=[
                "scikit-learn==" + sklearn.__version__,
                "pandas==" + pd.__version__,
                "numpy==" + np.__version__,
            ],
        )
        return dict(run=run.info.run_id, uri=info.model_uri, registry=name)


def local_effects(pipe, schema, line, pred):
    """One-variable replacement, using the training medians and modes."""
    alternatives = pd.DataFrame([{**line, f["name"]: f["base"]} for f in schema])
    if hasattr(pipe, "predict_proba"):
        idx = list(pipe.classes_).index(pred)
        observed = pipe.predict_proba(pd.DataFrame([line]))[0, idx]
        changed = pipe.predict_proba(alternatives)[:, idx]
    else:
        observed = pred
        changed = pipe.predict(alternatives)
    return sorted(
        [
            dict(name=f["name"], delta=float(observed - value))
            for f, value in zip(schema, changed)
        ],
        key=lambda item: -abs(item["delta"]),
    )
