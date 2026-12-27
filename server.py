"""Serve SurveyJS definitions and record acknowledged, retryable responses."""
import argparse
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import tempfile
from uuid import UUID, uuid4

from flask import Flask, jsonify, request, send_from_directory
from werkzeug.exceptions import HTTPException


class Problem(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


def catalog(root):
    return {p.stem: p for p in sorted(root.glob("*.json"))
            if not p.name.startswith(".") and p.is_file() and not p.is_symlink()}


def load_survey(path):
    if path is None:
        raise Problem("Survey not found.", 404)
    try:
        data = json.loads(path.read_text(encoding="utf-8-sig"))
    except (OSError, ValueError) as exc:
        raise Problem("Cannot read this survey. Check the JSON definition.", 422) from exc
    if not isinstance(data, dict) or not any(
            isinstance(data.get(k), list) and data[k] for k in ("elements", "pages", "questions")):
        raise Problem("This definition has no questions or pages.", 422)

    def check_structure(group):
        for field in ("elements", "pages", "questions"):
            children = group.get(field, [])
            if not isinstance(children, list) or not all(isinstance(item, dict) for item in children):
                raise Problem("Survey questions and pages must be JSON objects.", 422)
            for child in children:
                check_structure(child)

    check_structure(data)
    return data


def same_json(left, right):
    def canonical(value):
        return json.dumps(value, sort_keys=True, ensure_ascii=False, allow_nan=False)
    return canonical(left) == canonical(right)


def fields(node, conditional=False):
    """Walk static questions. SurveyJS evaluates expressions and dynamic panels."""
    conditional = conditional or any(node.get(k) for k in ("visibleIf", "enableIf", "requiredIf"))
    if node.get("visible") is False or node.get("readOnly") or node.get("enable") is False:
        return
    if node.get("type") and node["type"] != "panel":
        if not conditional and node.get("name"):
            yield node
        return
    for group in ("pages", "elements", "questions"):
        for child in node.get(group, []):
            if isinstance(child, dict):
                yield from fields(child, conditional)


def validate_answers(form, answers):
    if not isinstance(answers, dict):
        raise Problem("Expected user_response to be an object.")
    for field in fields(form):
        name = field.get("valueName") or field["name"]
        value = answers.get(name)
        kind = field.get("type")
        if kind not in {"radiogroup", "checkbox", "dropdown", "comment", "text", "boolean"}:
            continue
        empty = value is None or value == [] or (isinstance(value, str) and not value.strip())
        if empty:
            if field.get("isRequired"):
                raise Problem(f"Please answer the required question {name}.")
            continue
        if kind == "comment" and not isinstance(value, str):
            raise Problem(f"Expected text for {name}.")
        if kind == "text" and isinstance(value, (dict, list)):
            raise Problem(f"Expected a single value for {name}.")
        if kind == "checkbox" and not isinstance(value, list):
            raise Problem(f"Expected a list for {name}.")
        if kind in {"radiogroup", "dropdown", "checkbox"} and field.get("choices"):
            if any(field.get(k) for k in ("showOtherItem", "hasOther", "showNoneItem",
                                         "showRefuseItem", "showDontKnowItem", "choicesFromQuestion")):
                continue
            allowed = [entry.get("value") if isinstance(entry, dict) else entry
                       for entry in field["choices"]]
            values = value if kind == "checkbox" else [value]
            if not all(any(same_json(v, item) for item in allowed) for v in values):
                raise Problem(f"Option unavailable for {name}.")


def receipt_id(value):
    try:
        parsed = UUID(value) if isinstance(value, str) else None
    except ValueError:
        parsed = None
    if not parsed or str(parsed) != value:
        raise Problem("Expected submission_id to be a UUID.")
    return str(parsed)


def check_replay(path, submitted):
    previous = json.loads(path.read_text(encoding="utf-8"))
    if not all(same_json(previous.get(key), value) for key, value in submitted.items()):
        raise Problem("This submission ID has already been used for different answers.", 409)


def store(directory, record):
    """Link a complete file into place. A concurrent retry never overwrites it."""
    directory.mkdir(parents=True, exist_ok=True)
    target = directory / (record["submission_id"] + ".json")
    with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=directory,
                                     prefix=".pending-", delete=False) as file:
        temp = Path(file.name)
        try:
            json.dump({**record, "saved_at": datetime.now(timezone.utc).isoformat()},
                      file, ensure_ascii=False, allow_nan=False)
            file.flush()
            os.fsync(file.fileno())
            file.close()
            try:
                os.link(temp, target)
            except FileExistsError:
                check_replay(target, record)
                return False
            return True
        finally:
            temp.unlink(missing_ok=True)


def make_app(static_dir="build", survey_dir="surveys", result_dir="result"):
    static = Path(static_dir or "build").resolve()
    surveys = Path(survey_dir).resolve()
    results = Path(result_dir).resolve()
    if static in (results, surveys) or static in results.parents or static in surveys.parents:
        raise ValueError("Keep surveys and results outside the static directory.")
    if surveys == results or surveys in results.parents or results in surveys.parents:
        raise ValueError("Keep survey definitions and response files separate.")
    app = Flask(__name__, static_folder=None)
    app.config["MAX_CONTENT_LENGTH"] = 8 * 1024 * 1024

    @app.get("/")
    def index():
        return send_from_directory(static, "index.html")

    @app.get("/<path:path>")
    def assets(path):
        return send_from_directory(static, path)

    @app.get("/get_survey_list")
    def survey_list():
        return jsonify([{"value": name, "label": name} for name in catalog(surveys)])

    @app.get("/get_survey")
    def get_survey():
        return jsonify(load_survey(catalog(surveys).get(request.args.get("id"))))

    @app.post("/result")
    def submit():
        data = request.get_json()
        if not isinstance(data, dict) or not isinstance(data.get("content"), dict):
            raise Problem("Expected the survey definition and answers.")
        try:
            json.dumps(data, allow_nan=False, ensure_ascii=False).encode()
        except ValueError as exc:
            raise Problem("Response contains invalid JSON values.") from exc
        forms = catalog(surveys)
        legacy = "survey_id" not in data and "submission_id" not in data
        if legacy:
            # Accept the old payload only if it identifies one unchanged survey.
            matches = []
            for name, path in forms.items():
                try:
                    if same_json(load_survey(path), data["content"]):
                        matches.append(name)
                except Problem:
                    continue
            if len(matches) != 1:
                raise Problem("Cannot identify this survey. Reopen it from the list.", 409)
            survey_id, key = matches[0], str(uuid4())
        else:
            survey_id = data.get("survey_id")
            if not isinstance(survey_id, str):
                raise Problem("Missing survey ID.")
            key = receipt_id(data.get("submission_id"))
        record = dict(survey_id=survey_id, submission_id=key, user_response=data.get("user_response"),
                      content=data["content"])
        target = results / (key + ".json")
        if target.exists():
            # A lost acknowledgement must also be recoverable after an edit.
            check_replay(target, record)
            created = False
        else:
            current = load_survey(forms.get(survey_id))
            if not same_json(current, record["content"]):
                raise Problem("This survey has changed. Reopen it before submitting.", 409)
            validate_answers(current, record["user_response"])
            record["content"] = current
            created = store(results, record)
        if legacy:
            return "Finish"
        return jsonify(saved=True, submission_id=key, duplicate=not created), 201 if created else 200

    @app.errorhandler(Problem)
    def problem(error):
        return jsonify(error=str(error)), error.status

    @app.errorhandler(HTTPException)
    def http_error(error):
        return jsonify(error=error.description), error.code

    @app.errorhandler(OSError)
    def storage_error(_):
        return jsonify(error="Storage unavailable. Keep this page open and retry."), 503

    @app.after_request
    def avoid_stale_forms(response):
        if request.path in ("/", "/index.html", "/get_survey_list", "/get_survey", "/result"):
            response.headers["Cache-Control"] = "no-store"
        return response

    return app


def main(args=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--static-dir", default="build")
    parser.add_argument("--survey-dir", default="surveys")
    parser.add_argument("--result-dir", default="result")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8000)
    options = parser.parse_args(args)
    if not (Path(options.static_dir) / "index.html").is_file():
        parser.error("No frontend build. Run npm run build or yarn build first.")
    app = make_app(options.static_dir, options.survey_dir, options.result_dir)
    from gevent.pywsgi import WSGIServer
    print(f"Listening on http://{options.host}:{options.port}", flush=True)
    WSGIServer((options.host, options.port), app).serve_forever()


if __name__ == "__main__":
    main()
