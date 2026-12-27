import {useLayoutEffect, useRef, useState} from "react";
import {addQuestion, definition, move} from "./draft";

export default function Editor({draft, setDraft, preview}) {
  const [issue, setIssue] = useState(null);
  const pendingFocus = useRef(null);
  const [exported, setExported] = useState("");
  const dragging = useRef(null);
  const questions = draft.questions;
  // Wait until React has mounted the new input or moved the keyed question.
  useLayoutEffect(() => {
    if (!pendingFocus.current) return;
    document.getElementById(pendingFocus.current)?.focus();
    pendingFocus.current = null;
  }, [questions, issue]);

  function field(id) {
    return issue?.field === id
      ? {id, "aria-invalid": true, "aria-describedby": "draft-error"}
      : {id};
  }
  function errorFor(id) {
    if (!issue || issue.field !== id) return null;
    return <p id="draft-error" className="error" role="alert">{issue.message}</p>;
  }
  function update(changes) {
    setDraft({...draft, ...changes});
    setIssue(null);
    setExported("");
  }
  function edit(index, changes) {
    update({questions: questions.map((q, i) => index === i ? {...q, ...changes} : q)});
  }
  function reorder(from, to) {
    if (from === to) return;
    pendingFocus.current = "prompt-" + to;
    update({questions: move(questions, from, to)});
  }
  function remove(i) {
    pendingFocus.current = "prompt-" + Math.min(i, questions.length - 2);
    update({questions: questions.filter((_, pos) => i !== pos)});
  }
  function add() {
    pendingFocus.current = "prompt-" + questions.length;
    update({questions: addQuestion(questions)});
  }
  function apply(action) {
    try {
      const form = definition(draft);
      if (action === "preview") return preview(form);
      const json = JSON.stringify(form, null, 2);
      setExported(json);
      if (action === "download") {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob([json + "\n"], {type: "application/json"}));
        a.download = "survey.json";
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      }
    } catch (e) {
      pendingFocus.current = e.field;
      setIssue({field: e.field, message: e.message});
    }
  }
  return <>
    <p className="kicker">DRAFT · LOCAL ONLY</p>
    <h1>Create a survey</h1>
    <p>Edit the sample below. Drag a question by its handle or use Move up and Move down. Download your draft before leaving this tab.</p>
    <section className="panel">
      <label className="field">Survey title
        <input {...field("draft-title")} value={draft.title} onChange={e => update({title: e.target.value})}/>
      </label>
      {errorFor("draft-title")}
      <label className="field">Instructions
        <textarea rows="3" value={draft.description} onChange={e => update({description: e.target.value})}/>
      </label>
    </section>
    {questions.map((q, i) =>
      <section key={q.name} className="panel"
        onDragOver={e => {if (dragging.current !== null) e.preventDefault();}}
        onDrop={e => {
          e.preventDefault();
          if (dragging.current !== null) reorder(dragging.current, i);
          dragging.current = null;
        }}>
        <div className="line">
          <h2>
            <span className="handle" aria-hidden="true" draggable="true"
              onDragStart={e => {dragging.current = i; e.dataTransfer.setData("text/plain", String(i));}}
              onDragEnd={() => {dragging.current = null;}}>⠿</span>
            Question {i + 1}
          </h2>
          <code>{q.name}</code>
        </div>
        <label className="field">Prompt {i + 1}
          <input {...field("prompt-" + i)} value={q.title} onChange={e => edit(i, {title: e.target.value})}/>
        </label>
        {errorFor("prompt-" + i)}
        <label className="field">Answer type {i + 1}
          <select id={"kind-" + i} value={q.type} onChange={e => edit(i, {type: e.target.value})}>
            <option value="radiogroup">Choose one</option>
            <option value="checkbox">Choose several</option>
            <option value="text">Short answer</option>
            <option value="comment">Long answer</option>
          </select>
        </label>
        {["radiogroup", "checkbox"].includes(q.type) &&
          <label className="field">Choices {i + 1} · one per line
            <textarea {...field("choices-" + i)} rows="3" value={q.choices} onChange={e => edit(i, {choices: e.target.value})}/>
          </label>}
        {errorFor("choices-" + i)}
        <label className="check"><input type="checkbox" id={"required-" + i} checked={q.isRequired}
          onChange={e => edit(i, {isRequired: e.target.checked})}/> Required</label>
        <div className="buttons">
          <button className="btn" disabled={!i} aria-label={`Move question ${i + 1} up`}
            onClick={() => reorder(i, i - 1)}>Move up</button>
          <button className="btn" disabled={i === questions.length - 1} aria-label={`Move question ${i + 1} down`}
            onClick={() => reorder(i, i + 1)}>Move down</button>
          <button className="btn quiet" disabled={questions.length === 1} aria-label={`Remove question ${i + 1}`}
            onClick={() => remove(i)}>Remove</button>
        </div>
      </section>)}
    <button className="btn" id="add-question" onClick={add}>Add question</button>
    {errorFor("add-question")}
    <section className="panel mint">
      <h2>Try before sharing</h2>
      <p>Preview and JSON export do not send anything. To collect responses, put a uniquely named JSON file in the server’s <code>surveys/</code> folder and refresh the list.</p>
      {errorFor(undefined)}
      <div className="buttons">
        <button className="btn main" onClick={() => apply("preview")}>Preview draft</button>
        <button className="btn" onClick={() => apply("show")}>Show JSON</button>
        <button className="btn" onClick={() => apply("download")}>Download JSON</button>
      </div>
      {exported && <label className="field">Survey JSON<textarea readOnly rows="10" value={exported}/></label>}
    </section>
  </>;
}
