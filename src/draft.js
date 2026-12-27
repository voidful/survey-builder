// The editor intentionally supports a small SurveyJS subset. Keep stable names
// so rearranging the questions never changes the exported answer keys.
export function makeDraft(sample) {
  return {
    title: sample.title, description: sample.description,
    questions: sample.elements.map(q => ({...q, choices: (q.choices || []).join("\n")}))
  };
}

export function move(questions, from, to) {
  if (from < 0 || from >= questions.length || to < 0 || to >= questions.length) return questions;
  const next = [...questions];
  const [q] = next.splice(from, 1);
  next.splice(to, 0, q);
  return next;
}

function invalid(field, message) {
  return Object.assign(new Error(message), {field});
}

export function definition(draft) {
  if (!draft.title.trim()) throw invalid("draft-title", "Give your survey a title.");
  if (!draft.questions.length) throw invalid("add-question", "Add a question.");
  const elements = draft.questions.map((q, i) => {
    const title = q.title.trim();
    if (!title) throw invalid("prompt-" + i, `Write a prompt for question ${i + 1}.`);
    const item = {name: q.name, type: q.type, title, isRequired: q.isRequired};
    if (q.type === "radiogroup" || q.type === "checkbox") {
      const choices = q.choices.split("\n").map(v => v.trim()).filter(Boolean);
      if (choices.length < 2 || choices.length !== new Set(choices).size) {
        throw invalid("choices-" + i, `Question ${i + 1} needs at least two choices with no duplicates.`);
      }
      item.choices = choices;
    }
    return item;
  });
  return {title: draft.title.trim(), description: draft.description.trim(), elements};
}

export function addQuestion(questions) {
  const names = new Set(questions.map(q => q.name));
  let id = 1;
  while (names.has("q" + id)) id++;
  return [...questions, {type: "radiogroup", name: "q" + id, title: "", choices: "A\nB", isRequired: true}];
}
