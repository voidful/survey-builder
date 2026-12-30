# Survey Builder for human evaluation

Create a small questionnaire, rehearse it without recording answers, then serve one or more SurveyJS JSON files from a local Flask server.

建立問卷後，先用 **Preview draft** 試填。預覽不送出答案。確認內容後下載 JSON，放到伺服器的 `surveys/`，在首頁按 **Refresh**。用 **Open survey** 填答時，看到 **Response saved** 和收件編號才算保存。

[Examples](examples) · [Dependencies](requirements.txt) · [Tests](tests) · [Source](src)

## Start locally

Use Python 3.10+ and Node.js 22. From the repository root on macOS or Linux:

```sh
python3 -m venv .venv
source .venv/bin/activate
python3 -m pip install -r requirements.txt
npm ci --ignore-scripts
npm start
```

Open [127.0.0.1:8000](http://127.0.0.1:8000/). With Yarn Classic you can instead use `yarn install --frozen-lockfile --ignore-scripts` followed by `bash run.sh`. The script builds and launches the server. For a prebuilt frontend, `python3 server.py --port 8000` skips the build.

## Try one before sharing

1. **Create a survey** opens the [one-question example](examples/pilot.json). Edit the prompts. Add a second question or switch to checkboxes, short text or a comment. Drag by the handle or use **Move up** and **Move down**. The answer keys stay with their questions.
2. **Preview draft** opens the participant interface. Try finishing with a required answer missing, then select an answer and **Finish preview**. Inspect the practice response and use **Back to editor**. The draft is held in memory. Reloading or closing the page discards it.
3. **Download JSON** exports the definition only. Choose a new name such as `pilot.json`, put it under `surveys/` and refresh the list. The browser never writes directly to the server's survey directory. You can also supply a trusted [SurveyJS definition](https://surveyjs.io/form-library/documentation/get-started-react) with multiple pages.
4. **Preview** rehearses an existing definition without posting an answer. **Open survey** and **Random Pick a Survey** open live forms. Share the live URL, for example `/?survey=pilot`, only on a server you intend others to use. A preview link includes `&preview=1`.

To try the included example without editing it, run `cp -n examples/pilot.json surveys/pilot.json` in a second terminal and refresh. A live test writes a real file. Use a separate test directory if you want to keep practice data isolated.

```sh
python3 server.py --survey-dir examples --result-dir result/pilot-run --port 8001
```

## What gets saved

The browser sends results to the same server only on live submission. **Response saved** requires a matching receipt from `POST /result`. If saving is unconfirmed, stay on the page and select **Retry submission**. The same payload and submission ID are reused, even if the first receipt was lost. Reopening and completing a new form creates a new ID. Nothing here identifies a person or limits them to one submission.

One UTF-8 file per receipt is stored at `result/<submission_id>.json`. It contains `survey_id` (the filename without `.json`), `submission_id`, UTC `saved_at`, the server's `content` snapshot and `user_response` keyed by question name. For the sample, a response could be `{"choice":"Tie"}`. Keep results and definitions outside `build/`. Use a local filesystem that supports hard links. The server publishes a fully written temporary file without replacing existing responses.

| Request | Outcome |
| --- | --- |
| `GET /get_survey_list` | Sorted JSON filenames as label/value pairs. Empty folder gives an empty list. |
| `GET /get_survey?id=pilot` | Definition, 404 if absent or 422 if unreadable. URL-encode IDs. |
| `POST /result` | JSON object with `survey_id`, UUID `submission_id`, `content` and `user_response`. Returns 201 on the first save or 200 on identical retry, with `saved`, `submission_id` and `duplicate`. |
| Invalid answer / changed form / conflicting retry | 400 for rejected answers, 409 for a changed definition or reused ID with different data. Reopen a changed form. |
| Storage failure | 503. Check available space and permissions before retrying. |

Legacy `{content, user_response}` requests still receive `Finish` when the definition matches exactly one survey. Without a stable ID, that format cannot deduplicate retries.

## Scope

- The server defaults to loopback on port 8000. The command accepts `--host`, `--port`, `--static-dir`, `--survey-dir` and `--result-dir`. It provides no participant authentication, consent workflow or encryption at rest. Use trusted forms and an appropriate private deployment for participant data.
- The built-in editor covers simple static questions. SurveyJS handles conditional logic and complex validation in the browser. The backend checks the current definition, a response object, basic required fields and static choices. It does not reimplement SurveyJS expressions or custom validators. The maximum request size is 8 MiB.
- No analytics or answer logging is added by the app. Survey definitions can reference external resources. Review them before hosting a form. The included sample uses no remote assets.

## Checks

```sh
npm test
python3 -m unittest discover -s tests -v
npm run build
```

The tests use synthetic responses in temporary directories. They include simultaneous retries, a failed write, a changed questionnaire, matching receipts and preservation of answer keys across reordering.
