export async function requestJSON(url, options = {}) {
  const response = await fetch(url, {...options, cache: "no-store", signal: AbortSignal.timeout(20000)});
  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error("Unexpected response. Check the server and retry.");
  }
  if (!response.ok) throw new Error(data.error || "Request failed. Please retry.");
  return data;
}

export function newId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = 64 | (bytes[6] & 15);
  bytes[8] = 128 | (bytes[8] & 63);
  return Array.from(bytes, (x, i) => ([4, 6, 8, 10].includes(i) ? "-" : "") +
    x.toString(16).padStart(2, "0")).join("");
}

export async function save(payload, send = requestJSON) {
  const ack = await send("/result", {
    method: "POST",
    headers: {"Content-Type": "application/json"},
    body: JSON.stringify(payload)
  });
  if (ack?.saved !== true || ack.submission_id !== payload.submission_id) {
    throw new Error("No matching receipt. Retry to confirm the same response.");
  }
  return ack;
}
