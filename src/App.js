import {useEffect, useState} from "react";
import {LandingPage} from "./Landing";
import {SurveyPage} from "./Survey";
import Editor from "./Editor";
import {makeDraft} from "./draft";
import sample from "../examples/pilot.json";

function fromLocation() {
  const query = new URLSearchParams(location.search);
  if (query.has("survey")) return {page: "survey", id: query.get("survey"), preview: query.get("preview") === "1"};
  return {page: query.has("create") ? "editor" : "list"};
}

export default function App() {
  const [route, setRoute] = useState(fromLocation);
  const [draft, setDraft] = useState(() => makeDraft(sample));
  const [selected, select] = useState(route.id || "");
  function go(next) {
    const params = new URLSearchParams();
    if (next.id) {
      params.set("survey", next.id);
      if (next.preview) params.set("preview", "1");
    }
    if (next.page === "editor" || next.page === "draft") params.set("create", "1");
    const url = params.size ? "/?" + params : "/";
    if (url !== location.pathname + location.search) history.pushState(null, "", url);
    setRoute(next);
  }
  useEffect(() => {
    const back = () => setRoute(fromLocation());
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
  }, []);
  useEffect(() => {
    document.getElementById("workspace").focus();
    window.scrollTo(0, 0);
  }, [route]);
  const list = () => go({page: "list"});
  const editor = () => go({page: "editor"});
  return (
    <>
      <header className="mast">
        <span><b aria-hidden="true">✓</b> Survey Builder</span>
        {route.page !== "list" && <button className="btn" onClick={list}>Survey list</button>}
      </header>
      <main id="workspace" tabIndex="-1">
        {route.page === "list" && <LandingPage selected={selected} select={select} editor={editor}
          open={(id, preview) => {select(id); go({page: "survey", id, preview});}}/>}
        {route.page === "editor" && <Editor draft={draft} setDraft={setDraft}
          preview={form => go({page: "draft", form})}/>}
        {route.page === "draft" && <SurveyPage draft={route.form} preview editor={editor}/>}
        {route.page === "survey" && <SurveyPage key={JSON.stringify(route)} id={route.id} preview={route.preview}/>}
      </main>
    </>
  );
}
