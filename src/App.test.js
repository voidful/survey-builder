import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import {definition, makeDraft, move, addQuestion} from "./draft.js";
import {newId, save} from "./api.js";

const pilot = JSON.parse(readFileSync("examples/pilot.json"));

test("the first draft reproduces the downloadable example", () => {
  assert.deepEqual(definition(makeDraft(pilot)), pilot);
});

test("ordering preserves response keys and new keys stay unique", () => {
  const first = makeDraft(pilot);
  const items = addQuestion(addQuestion(first.questions));
  const reordered = move(items, 2, 0);
  assert.deepEqual(reordered.map(q => q.name), ["q2", "choice", "q1"]);
  assert.deepEqual(items.map(q => q.name), ["choice", "q1", "q2"]);
  assert.equal(move(items, 0, -1), items);
  const again = addQuestion(reordered.slice(0, 2));
  assert.equal(new Set(again.map(q => q.name)).size, 3);
});

test("empty and duplicate choices are caught, text prompts omit choices", () => {
  const draft = makeDraft(pilot);
  draft.questions[0].choices = "A\n B\nA ";
  assert.throws(() => definition(draft), /duplicates/);
  draft.questions[0].choices = "A\n \n";
  assert.throws(() => definition(draft), /at least two/);
  draft.questions[0].type = "comment";
  assert.equal(definition(draft).elements[0].choices, undefined);
  draft.questions[0].title = "";
  assert.throws(() => definition(draft), /question 1/);
  draft.title = " ";
  assert.throws(() => definition(draft), /survey a title/);
});

test("only a matching affirmative receipt confirms persistence", async () => {
  const payload = {survey_id: "試填", content: pilot, submission_id: newId(), user_response: {choice: "A"}};
  assert.match(payload.submission_id, /^[0-9a-f-]{36}$/);
  for (const ack of [null, {}, {saved: false}, {saved: true, submission_id: newId()}]) {
    await assert.rejects(save(payload, async () => ack), /receipt/);
  }
  const calls = [];
  const responder = async (url, options) => {
    assert.equal(url, "/result");
    calls.push(options.body);
    if (calls.length === 1) throw new Error("disconnected");
    return {saved: true, duplicate: true, submission_id: JSON.parse(options.body).submission_id};
  };
  await assert.rejects(save(payload, responder), /disconnected/);
  assert.equal((await save(payload, responder)).duplicate, true);
  assert.deepEqual(calls, [JSON.stringify(payload), JSON.stringify(payload)]);
});

test("draft errors point to the first invalid field after a reorder", () => {
  const draft = makeDraft(pilot);
  const invalid = field => assert.throws(() => definition(draft), {field});
  draft.questions = addQuestion(draft.questions);
  invalid("prompt-1");
  draft.questions = move(draft.questions, 1, 0);
  invalid("prompt-0");
  draft.questions[0].title = "Pick one";
  draft.questions[0].choices = "same\n same ";
  invalid("choices-0");
  draft.title = " ";
  invalid("draft-title");
  draft.title = "Pilot";
  draft.questions = [];
  invalid("add-question");
});
