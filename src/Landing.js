import {useEffect, useState} from "react";
import {requestJSON} from "./api";

export function LandingPage({selected, select, open, editor}) {
  const [forms, setForms] = useState(null);
  const [message, setMessage] = useState("");
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let active = true;
    setForms(null);
    setMessage("");
    requestJSON("/get_survey_list").then(list => {
      if (!Array.isArray(list)) throw new Error("Invalid list");
      const sorted = [...list].sort((a, b) => a.label.localeCompare(b.label, undefined, {numeric: true}));
      if (active) setForms(sorted);
    }).catch(() => {
      if (active) setMessage("Unable to load surveys. Check the server, then refresh.");
    });
    return () => { active = false; };
  }, [reload]);
  const current = forms?.some(item => item.value === selected) ? selected : forms?.[0]?.value;
  return <>
    <p className="kicker">HUMAN EVALUATION</p>
    <h1>Start a survey</h1>
    <div className="landing">
      <section className="panel mint">
        <h2>Design and try</h2>
        <p>Edit a one-question example and preview it as a participant. Practice answers stay in this tab.</p>
        <button className="btn main" onClick={editor}>Create a survey</button>
      </section>
      <section className="panel">
        <div className="line">
          <h2>Available surveys</h2>
          <button className="btn quiet" onClick={() => setReload(n => n + 1)}>Refresh</button>
        </div>
        {message ? <p role="alert">{message}</p> : !forms ? <p role="status">Loading surveys…</p> :
          !forms.length ? <p>No surveys yet. Create a survey, download its JSON, put it in the server’s surveys folder and refresh.</p> :
          <>
            <label className="field">Survey
              <select id="survey" value={current} onChange={e => select(e.target.value)}>
                {forms.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
              </select>
            </label>
            <div className="buttons">
              <button className="btn" onClick={() => open(current, true)}>Preview</button>
              <button className="btn main" onClick={() => open(current, false)}>Open survey</button>
            </div>
            <button className="btn quiet" onClick={() => open(forms[Math.floor(Math.random() * forms.length)].value, false)}>
              Random Pick a Survey
            </button>
            <p className="small">Preview never submits answers. Open or random lets you submit a real response.</p>
          </>}
      </section>
    </div>
  </>;
}
