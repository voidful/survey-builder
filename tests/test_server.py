import json
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase, mock
from uuid import uuid4

from server import make_app


class Surveys(TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        self.forms, self.result = root / "surveys", root / "result"
        self.forms.mkdir()
        self.file = self.forms / "台灣 A+B.json"
        sample = Path(__file__).resolve().parents[1] / "examples/pilot.json"
        self.form = json.loads(sample.read_text(encoding="utf-8"))
        self.file.write_text(json.dumps(self.form))
        self.app = make_app(root / "build", self.forms, self.result)
        self.client = self.app.test_client()
        self.body = {"survey_id": self.file.stem, "submission_id": str(uuid4()),
                     "content": self.form, "user_response": {"choice": "A"}}

    def post(self, **changes):
        return self.client.post("/result", json={**self.body, **changes})

    def test_empty_catalog_and_dynamic_list(self):
        self.file.unlink()
        self.assertEqual(self.client.get("/get_survey_list").json, [])
        self.file.write_text(json.dumps(self.form))
        (self.forms / "other.json.backup").write_text("{}")
        self.assertEqual(self.client.get("/get_survey_list").json,
                         [{"value": self.file.stem, "label": self.file.stem}])
        self.assertEqual(self.client.get("/get_survey", query_string={"id": self.file.stem}).json, self.form)

    def test_invalid_and_missing_definition(self):
        self.assertEqual(self.client.get("/get_survey?id=unknown").status_code, 404)
        self.file.write_text("not JSON")
        self.assertEqual(self.client.get("/get_survey", query_string={"id": self.file.stem}).status_code, 422)
        self.assertEqual(self.post().status_code, 422)
        self.assertFalse(self.result.exists())

    def test_separate_directories_and_invalid_question_shape(self):
        with self.assertRaises(ValueError):
            make_app("build", self.forms, self.forms)
        self.file.write_text('{"elements":[null]}')
        self.assertEqual(self.client.get("/get_survey", query_string={"id": self.file.stem}).status_code, 422)

    def test_bad_required_choice_or_incomplete_payload(self):
        for answers in (None, [], {}, {"choice": ""}, {"choice": "Z"}, {"choice": ["A"]}):
            with self.subTest(answers=answers):
                self.assertEqual(self.post(user_response=answers).status_code, 400)
        self.assertEqual(self.post(submission_id="not-a-receipt").status_code, 400)
        self.assertEqual(self.client.post("/result", data="bad").status_code, 415)
        self.assertFalse(self.result.exists())

    def test_conflicting_edit_before_submission(self):
        self.file.write_text(json.dumps(dict(self.form, title="Revised")))
        self.assertEqual(self.post().status_code, 409)
        self.assertFalse(self.result.exists())

    def test_one_acknowledged_response_and_retry_even_after_a_change(self):
        first = self.post()
        self.assertEqual(first.status_code, 201)
        self.assertTrue(first.json["saved"])
        self.assertEqual(first.json["submission_id"], self.body["submission_id"])
        self.file.write_text(json.dumps(dict(self.form, title="Changed")))
        second = self.post()
        self.assertEqual(second.status_code, 200)
        self.assertTrue(second.json["duplicate"])
        self.assertEqual(self.post(user_response={"choice": "B"}).status_code, 409)
        saved, = self.result.glob("*.json")
        data = json.loads(saved.read_text(encoding="utf-8"))
        self.assertEqual({k: data[k] for k in self.body}, self.body)

    def test_independent_respondents_can_give_identical_answers(self):
        self.assertEqual(self.post().status_code, 201)
        self.assertEqual(self.post(submission_id=str(uuid4())).status_code, 201)
        self.assertEqual(len(list(self.result.glob("*.json"))), 2)

    def test_concurrent_retries_publish_only_one_complete_file(self):
        def attempt(_):
            with self.app.test_client() as client:
                return client.post("/result", json=self.body).status_code
        with ThreadPoolExecutor(8) as pool:
            statuses = list(pool.map(attempt, range(24)))
        self.assertEqual(sorted(statuses), [200] * 23 + [201])
        file, = self.result.iterdir()
        self.assertEqual(json.loads(file.read_text(encoding="utf-8"))["user_response"], {"choice": "A"})

    def test_failed_write_has_no_receipt_and_can_retry(self):
        for operation in ("os.link", "os.fsync"):
            with mock.patch("server." + operation, side_effect=OSError("storage full")):
                self.assertEqual(self.post().status_code, 503)
                self.assertEqual(list(self.result.iterdir()), [])
        self.assertEqual(self.post().status_code, 201)

    def test_legacy_payload_must_match_one_survey(self):
        data = {k: self.body[k] for k in ("content", "user_response")}
        self.assertEqual(self.client.post("/result", json=data).data, b"Finish")
        (self.forms / "copy.json").write_text(json.dumps(self.form))
        self.assertEqual(self.client.post("/result", json=data).status_code, 409)

    def test_multiple_pages_and_literal_false(self):
        form = {"pages": [
            {"elements": [{"name": "q1", "type": "boolean", "isRequired": True}]},
            {"elements": [{"type": "panel", "elements": [
                {"name": "q2", "type": "checkbox", "isRequired": True, "choices": [{"value": 0}, 1]}]}]},
            {"visibleIf": "{q1}=true", "elements": [{"type": "text", "name": "q3", "isRequired": True}]}
        ]}
        self.file.write_text(json.dumps(form))
        self.assertEqual(self.post(content=form, user_response={"q1": False}).status_code, 400)
        self.assertEqual(self.post(content=form, user_response={"q1": False, "q2": [0]}).status_code, 201)
