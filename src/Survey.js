import {useEffect, useRef, useState} from "react";
import {Model} from "survey-core";
import {Survey} from "survey-react-ui";
import {newId, requestJSON, save} from "./api";

function Runner({id, form, preview}) {
  const [submission, setSubmission] = useState(null);
  const [error, setError] = useState("");
  const [receipt, setReceipt] = useState(null);
  const inFlight = useRef(false);
  const started = useRef(false);
  const heading = useRef(null);

  async function send(payload) {
    if (inFlight.current) return;
    inFlight.current = true;
    setError("");
    try {
      setReceipt(await save(payload));
    } catch (e) {
      setError(e.message || "Unable to reach the server.");
    } finally {
      inFlight.current = false;
    }
  }

  const [survey] = useState(() => {
    const model = new Model(structuredClone(form));
    model.completeText = preview ? "Finish preview" : "Submit response";
    model.showCompletedPage = false;
    // SurveyJS handles form validation. Only our acknowledged receipt can
    // replace the form with a success message. A retry reuses the same data.
    model.onCompleting.add((sender, options) => {
      options.allow = false;
      if (started.current) return;
      const payload = {survey_id: id, submission_id: newId(), content: form,
        user_response: structuredClone(sender.data)};
      started.current = true;
      setSubmission(payload);
      if (!preview) send(payload);
    });
    return model;
  });

  useEffect(() => {
    heading.current?.focus();
  }, [submission, error, receipt]);

  if (!submission) return <div className="runner"><Survey model={survey}/></div>;
  if (preview) return <section className="panel mint" id="preview-finished">
    <h2 ref={heading} tabIndex="-1">Preview complete</h2>
    <p>No response was submitted or saved. These practice answers are visible only here.</p>
    <pre>{JSON.stringify(submission.user_response, null, 2)}</pre>
  </section>;
  if (receipt) return <section className="panel mint" id="receipt">
    <h2 ref={heading} tabIndex="-1">Response saved</h2>
    <p>Receipt <code>{receipt.submission_id}</code></p>
  </section>;
  if (error) return <section className="panel" role="alert">
    <h2 ref={heading} tabIndex="-1">Save not confirmed</h2>
    <p>{error}</p>
    <p>Keep this tab open. Retrying sends the same answers and receipt ID.</p>
    <button className="btn main" onClick={() => send(submission)}>Retry submission</button>
  </section>;
  return <p role="status" ref={heading} tabIndex="-1">Saving your response…</p>;
}

export function SurveyPage({draft, id, preview, editor}) {
  const [form, setForm] = useState(draft);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (draft) return;
    let active = true;
    setError("");
    requestJSON("/get_survey?" + new URLSearchParams({id})).then(data => {
      if (active) setForm(data);
    }).catch(e => {
      if (active) setError(e.message || "Cannot open this survey.");
    });
    return () => { active = false; };
  }, [id, draft, attempt]);
  return <>
    <p className="kicker">{preview ? "PREVIEW · NO SUBMISSION" : "LIVE SURVEY · " + id}</p>
    <h1>{preview ? "Practice run" : "Human evaluation"}</h1>
    <p className="mode">{preview ? "Your answers will not be sent." :
      "Submit response sends your answers to this server. Wait for a receipt before leaving."}</p>
    {error ? <section className="panel" role="alert"><p>{error}</p>
      <button className="btn" onClick={() => setAttempt(n => n + 1)}>Retry</button></section> :
      form ? <Runner id={id} form={form} preview={preview}/> : <p role="status">Loading survey…</p>}
    {editor && <button className="btn" onClick={editor}>Back to editor</button>}
  </>;
}
