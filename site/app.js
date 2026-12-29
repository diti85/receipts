import { VERDICTS, check, toUtf16 } from "./receipts.js";
import { samples, starter } from "./samples.js";

const $ = (id) => document.getElementById(id);
const phone = matchMedia("(max-width: 720px)");
const still = matchMedia("(prefers-reduced-motion: reduce)");

const WORDS = {
  backed: "Backed",
  value_missing: "Value missing",
  misquoted: "Misquoted",
  not_found: "Not found",
  no_quote: "No quote",
};
const ICONS = {
  backed: "M4 13l5 5L20 6",
  value_missing: "M7 8.5a5 5 0 1 1 7 4.6c-1.4.6-2 1.4-2 2.900M12 20.500v.1",
  misquoted: "M5 9h14M5 15h14M16 4L8 20",
  not_found: "M6 6l12 12M18 6L6 18",
  no_quote: "M12 5a7 7 0 1 0 .01 0z",
};
const FLAGS = {
  stitched: "The model joined separate parts with dots.",
  punctuation_differs: "",
  short_quote: "A very short quote proves little.",
  repeated: "",
  year_not_in_quote: "",
};

/** Build an element. Text always goes in as text, never as HTML. */
function el(tag, attributes = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (name.startsWith("on")) node.addEventListener(name.slice(2), value);
    else if (value !== undefined && value !== false) node.setAttribute(name, value);
  }
  node.append(...children.filter((c) => c !== null && c !== undefined));
  return node;
}

function icon(verdict) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("class", "icon");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", ICONS[verdict]);
  svg.append(path);
  return svg;
}

// What is on screen: a sample (0, 1, 2) or the visitor's own document.
const state = { mode: 0, source: "", claims: [], report: null, spans: [], active: null };
const edited = samples.map((s) => structuredClone(s.claims));
const own = structuredClone(starter);
let ownJson = null; // claims pasted as JSON, when that view is used

// ---------------------------------------------------------------------------
// Checking and drawing

function run() {
  state.report = check(state.source, state.claims);
  state.spans = state.report.results.map((r) => toUtf16(state.source, r.spans));
  if (state.active !== null && state.active >= state.claims.length) state.active = null;
  drawReceipt();
  drawDocument();
}

function drawReceipt() {
  const { counts, results } = state.report;
  const now = new Date();
  const two = (n) => String(n).padStart(2, "0");
  const item = (label, count, verdict) =>
    el(
      "div",
      { class: count || !verdict ? "item" : "item none" },
      verdict ? el("span", { class: "mark" }, icon(verdict)) : null,
      label.toUpperCase(),
      el("span", { class: "dots", "aria-hidden": "true" }, ".".repeat(60)),
      String(count),
    );
  $("receipt").replaceChildren(
    el("div", { class: "shop" }, "RECEIPTS"),
    el("div", { class: "center" }, state.mode === "own" ? "Your document" : samples[state.mode].title),
    el(
      "div",
      { class: "split" },
      el("span", {}, `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`),
      el("span", {}, `${two(now.getHours())}:${two(now.getMinutes())}`),
    ),
    el("div", { class: "rule" }),
    ...VERDICTS.map((v) => item(WORDS[v], counts[v], v)),
    el("div", { class: "rule" }),
    item("Claims checked", results.length),
    el(
      "div",
      { class: "split total" },
      el("span", {}, "KEEP"),
      el("span", {}, `${counts.backed} OF ${results.length}`),
    ),
  );
}

function drawDocument() {
  const { source, spans, report } = state;
  const body = $("doc-body");
  if (!source.trim()) {
    body.replaceChildren(el("p", { class: "empty" }, "Your document will show here, with the quoted passages marked."));
    return;
  }
  // Cut the text wherever a passage starts or ends, so overlapping ones work.
  const firstLine = source.includes("\n") ? source.indexOf("\n") : 0;
  const cuts = new Set([0, firstLine, source.length]);
  spans.forEach((list) => list.forEach(([a, b]) => cuts.add(a).add(b)));
  const points = [...cuts].sort((a, b) => a - b);
  const nodes = [];
  for (let i = 0; i + 1 < points.length; i++) {
    const [start, end] = [points[i], points[i + 1]];
    const inside = spans.flatMap((list, k) => (list.some(([a, b]) => a <= start && end <= b) ? [k] : []));
    const text = source.slice(start, end);
    const first = end <= firstLine ? " first" : "";
    if (!inside.length) {
      nodes.push(first ? el("span", { class: first }, text) : text);
      continue;
    }
    const top = inside.includes(state.active) ? state.active : inside[0];
    const mark = el("span", {
      class: `hit ${report.results[top].verdict}${first}`,
      "data-claims": inside.join(" "),
      "data-verdict": report.results[inside[0]].verdict,
      onclick: () => choose(inside.includes(state.active) ? state.active : inside[0], "document"),
    });
    nodes.push(mark);
    // A numbered tag where a passage ends leads back to its claim. It stays on
    // the same line as the last word.
    const ending = spans.flatMap((list, k) => (list.length && list[list.length - 1][1] === end ? [k] : []));
    const lastWord = ending.length ? /\S{0,24}$/.exec(text)[0] : "";
    const tail = el("span", { class: "keep" }, lastWord);
    mark.append(text.slice(0, text.length - lastWord.length));
    if (ending.length) mark.append(tail);
    ending.forEach((k) => {
      tail.append(
        el("button", {
          type: "button",
          class: `ref ${report.results[k].verdict}`,
          "aria-label": `Go to claim ${k + 1}`,
          onclick: (event) => {
            event.stopPropagation();
            choose(k, "document");
          },
        }, String(k + 1)),
      );
    });
  }
  body.replaceChildren(...nodes);
  markActive();
}

/** The matched passage with a little of the text around it, for phones. */
function excerpt(k) {
  const spans = [...state.spans[k]].sort((a, b) => a[0] - b[0]);
  if (!spans.length) return null;
  const { source } = state;
  const start = spans[0][0];
  const end = spans[spans.length - 1][1];
  const before = source.slice(Math.max(0, start - 60), start).split("\n").pop();
  const after = source.slice(end, end + 60).split("\n")[0];
  const p = el("p");
  p.append(start - 60 > 0 && before.length === 60 ? "\u2026" + before.replace(/^\S*\s/, "") : before);
  spans.forEach(([a, b], i) => {
    if (i) p.append(source.slice(spans[i - 1][1], a));
    p.append(el("mark", { class: `hit ${state.report.results[k].verdict}` }, source.slice(a, b)));
  });
  p.append(after.length === 60 ? after.replace(/\s\S*$/, "") + "\u2026" : after);
  return el("div", { class: "excerpt" }, el("span", { class: "small" }, "In the document"), p);
}

function diffView(result) {
  const p = el("p", { class: "diff" });
  const push = (tag, text) => {
    const words = text.trimEnd();
    p.append(el(tag, {}, words), text.slice(words.length));
  };
  for (const run of result.diff) {
    if (run.op === "equal") {
      p.append(run.quote);
      if (!/\s$/.test(run.quote) && run !== result.diff[result.diff.length - 1]) p.append(" ");
    } else {
      if (run.quote) push("del", run.source ? run.quote.trimEnd() : run.quote);
      if (run.source) push("ins", run.source.trimEnd() + " ");
    }
  }
  return p;
}

function details(k) {
  const result = state.report.results[k];
  const nodes = [];
  const changed = result.diff.some((d) => d.op !== "equal");
  if (changed) {
    const both = result.diff.some((d) => d.quote && d.op !== "equal");
    const adds = result.diff.some((d) => d.source && d.op !== "equal");
    const legend = [both && "struck out: the model's words", adds && "underlined: what the source says"];
    nodes.push(
      el("span", { class: "small" }, `What changed (${legend.filter(Boolean).join(", ")})`),
      diffView(result),
    );
  }
  const shown = excerpt(k);
  if (shown) nodes.push(shown);
  if (result.values.length && ["backed", "value_missing"].includes(result.verdict)) {
    nodes.push(
      el(
        "ul",
        { class: "values" },
        ...result.values.map((v) => {
          const label =
            v.type === "text"
              ? `"${v.value}"`
              : `${v.type[0].toUpperCase()}${v.type.slice(1)} ${typeof v.value === "number" ? v.value.toLocaleString("en-US") : v.value}`;
          return el(
            "li",
            { class: v.found ? "yes" : "no" },
            icon(v.found ? "backed" : "not_found"),
            `${label} is ${v.found ? "" : "not "}in the quote`,
          );
        }),
      ),
    );
  }
  nodes.push(el("p", { class: "reason" }, result.reason));
  const notes = result.flags.map((f) => FLAGS[f]).filter(Boolean);
  if (notes.length) nodes.push(el("p", { class: "flags" }, notes.join(" ")));
  return nodes;
}

const verdictLine = (k) => {
  const { verdict } = state.report.results[k];
  return [
    icon(verdict),
    WORDS[verdict],
    el("span", { class: "number" }, `Claim ${k + 1}`),
  ];
};

function drawCards() {
  const cards = state.claims.map((claim, k) => {
    const card = el("article", {
      class: `card ${state.report.results[k].verdict}`,
      "data-claim": k,
      onmouseenter: () => preview(k),
      onmouseleave: () => preview(null),
      onfocusin: () => {
        if (state.active !== k) choose(k, "focus");
      },
      onclick: (event) => {
        if (!event.target.closest("textarea")) choose(k, "card");
      },
    });
    const id = `quote-${k}`;
    let quote;
    if (state.mode === "own") {
      quote = claim.quote ? el("p", { class: "quote" }, claim.quote) : null;
    } else {
      quote = el("textarea", {
        class: "quote",
        id,
        rows: 1,
        spellcheck: "false",
        placeholder: "The model gave no quote. Type one to check it.",
        oninput: (event) => {
          claim.quote = event.target.value;
          run();
          refresh(k);
          fit(event.target);
        },
      });
      quote.value = claim.quote ?? "";
    }
    card.append(
      el("div", { class: "verdict" }),
      el("button", { type: "button", class: "said" }, claim.claim || "(no claim text)"),
      ...(quote ? [el(state.mode === "own" ? "span" : "label", { class: "small", for: state.mode === "own" ? undefined : id }, "Quoted by the model"), quote] : []),
      el("div", { class: "details", "aria-live": state.mode === "own" ? undefined : "polite" }),
    );
    return card;
  });
  $("cards").replaceChildren(
    ...(cards.length ? cards : [el("p", { class: "empty" }, "Add a claim above to check it.")]),
  );
  state.claims.forEach((_, k) => refresh(k));
  document.querySelectorAll("textarea.quote").forEach(fit);
  markActive();
}

/** Redraw one card around its text box, so typing keeps its place. */
function refresh(k) {
  const card = $("cards").children[k];
  card.className = `card ${state.report.results[k].verdict}${state.active === k ? " active" : ""}`;
  card.querySelector(".verdict").replaceChildren(...verdictLine(k));
  card.querySelector(".details").replaceChildren(...details(k));
}

function fit(box) {
  box.style.height = "auto";
  box.style.height = `${box.scrollHeight + 2}px`;
}

// ---------------------------------------------------------------------------
// Pointing at claims and passages

let hovered = null;

function preview(k) {
  hovered = k;
  markActive();
}

function markActive() {
  const on = hovered ?? state.active;
  document.querySelectorAll("#doc-body .hit").forEach((hit) => {
    const is = on !== null && hit.dataset.claims.split(" ").includes(String(on));
    if (hit.classList.contains("active") !== is) hit.classList.toggle("active", is);
    hit.classList.remove(...VERDICTS);
    hit.classList.add(is ? state.report.results[on].verdict : hit.dataset.verdict);
  });
  document.querySelectorAll(".card").forEach((card) => {
    card.classList.toggle("active", Number(card.dataset.claim) === state.active);
  });
}

function choose(k, from) {
  state.active = k;
  if (from === "document") hovered = null;
  markActive();
  writeHash();
  const behavior = still.matches || from === "link" ? "auto" : "smooth";
  if (from === "document" || from === "link") {
    const block = from === "link" ? "nearest" : phone.matches ? "start" : "center";
    $("cards").children[k]?.scrollIntoView({ block, behavior });
  }
  if (from !== "document" && !phone.matches) {
    // Move only the document's own scroll box, not the page.
    const body = $("doc-body");
    const hit = [...body.querySelectorAll(".hit")].find((h) => h.dataset.claims.split(" ").includes(String(k)));
    if (hit) {
      const offset = hit.getBoundingClientRect().top - body.getBoundingClientRect().top;
      body.scrollTo({ top: body.scrollTop + offset - body.clientHeight / 3, behavior });
    }
  }
}

// ---------------------------------------------------------------------------
// Samples, your own document, and links

function drawTabs() {
  const tab = (label, mode) =>
    el("button", { type: "button", "aria-pressed": String(state.mode === mode), onclick: () => open(mode) }, label);
  $("tabs").replaceChildren(...samples.map((s, i) => tab(s.name, i)), tab("Use your own", "own"));
}

function open(mode, claim = null) {
  state.mode = mode;
  state.active = null;
  hovered = null;
  $("own").hidden = mode !== "own";
  $("claims-hint").hidden = mode === "own";
  $("doc-title").textContent = mode === "own" ? "Found in the document" : "The document";
  $("claims-title").textContent = mode === "own" ? "Results" : "What the model said";
  if (mode === "own") {
    drawRows();
    recheckOwn();
  } else {
    state.source = samples[mode].source;
    state.claims = edited[mode];
    run();
    drawCards();
  }
  drawTabs();
  $("doc-body").scrollTop = 0;
  if (claim !== null && claim < state.claims.length) choose(claim, "link");
  else writeHash();
}

function writeHash() {
  let hash = state.mode === "own" ? "#mode=own" : `#sample=${state.mode + 1}`;
  if (state.active !== null) hash += `&claim=${state.active + 1}`;
  if (location.hash !== hash) history.replaceState(null, "", hash);
}

function readHash() {
  const params = new URLSearchParams(location.hash.slice(1));
  const claim = Number.parseInt(params.get("claim"), 10);
  const sample = Number.parseInt(params.get("sample"), 10);
  const mode = params.get("mode") === "own" ? "own" : samples[sample - 1] ? sample - 1 : 0;
  open(mode, claim >= 1 ? claim - 1 : null);
}

function ownClaims() {
  return own.claims
    .filter((c) => c.claim.trim() || c.quote.trim())
    .map((c) => {
      const values = [];
      if (c.number.trim()) values.push({ type: "number", value: c.number.trim() });
      if (c.date.trim()) values.push({ type: "date", value: c.date.trim() });
      return { claim: c.claim, quote: c.quote, ...(values.length && { values }) };
    });
}

function recheckOwn() {
  state.source = own.source;
  state.claims = ownJson ?? ownClaims();
  run();
  drawCards();
}

function drawRows() {
  $("own-source").value = own.source;
  $("rows").replaceChildren(
    ...own.claims.map((claim, i) => {
      const input = (key, label, attributes = {}, tag = "input") => {
        const box = el(tag, {
          ...attributes,
          oninput: (event) => {
            claim[key] = event.target.value;
            recheckOwn();
          },
        });
        box.value = claim[key];
        return el("label", { class: tag === "textarea" || key === "claim" ? "wide" : undefined }, el("span", {}, label), box);
      };
      return el(
        "div",
        { class: "row", role: "group", "aria-label": `Claim ${i + 1}` },
        el(
          "div",
          { class: "row-head" },
          el("b", {}, `Claim ${i + 1}`),
          el("button", {
            type: "button",
            class: "button plain",
            "aria-label": `Remove claim ${i + 1}`,
            onclick: () => {
              own.claims.splice(i, 1);
              drawRows();
              recheckOwn();
            },
          }, "Remove"),
        ),
        input("claim", "Claim", { placeholder: "What the model says" }),
        input("quote", "Quote", { rows: 2, spellcheck: "false", placeholder: "The exact words it gives as proof" }, "textarea"),
        input("number", "Number in the claim (optional)", { placeholder: "2400000" }),
        input("date", "Date in the claim (optional)", { placeholder: "2026-03-12" }),
      );
    }),
  );
}

$("own-source").addEventListener("input", (event) => {
  own.source = event.target.value;
  recheckOwn();
});
$("add").addEventListener("click", () => {
  own.claims.push({ claim: "", quote: "", number: "", date: "" });
  drawRows();
  recheckOwn();
  $("rows").lastElementChild.querySelector("input").focus();
});
$("clear").addEventListener("click", () => {
  own.source = "";
  own.claims = [{ claim: "", quote: "", number: "", date: "" }];
  drawRows();
  recheckOwn();
  $("own-source").focus();
});

function readJson() {
  const text = $("json").value.trim();
  try {
    let claims = text ? JSON.parse(text) : [];
    if (claims && !Array.isArray(claims)) claims = claims.claims;
    if (!Array.isArray(claims)) throw new Error("a list of claims is needed");
    if (claims.some((c) => !c || typeof c !== "object")) throw new Error('each claim looks like {"claim": "...", "quote": "..."}');
    ownJson = claims.map((c) => ({
      ...c,
      claim: typeof c.claim === "string" ? c.claim : "",
      quote: typeof c.quote === "string" ? c.quote : "",
      values: (Array.isArray(c.values) ? c.values : []).filter((v) => v && typeof v.type === "string" && v.type),
    }));
    $("json-error").textContent = "";
    recheckOwn();
  } catch (error) {
    $("json-error").textContent = `This is not valid yet: ${error.message}`;
  }
}

function showJson(on) {
  $("as-json").setAttribute("aria-pressed", String(on));
  $("as-form").setAttribute("aria-pressed", String(!on));
  $("own-json").hidden = !on;
  $("own-form").hidden = on;
  if (on) {
    $("json").value = JSON.stringify(ownClaims(), null, 2);
    readJson();
  } else {
    ownJson = null;
    recheckOwn();
  }
}
$("as-json").addEventListener("click", () => showJson(true));
$("as-form").addEventListener("click", () => showJson(false));
$("json").addEventListener("input", readJson);

$("doc-toggle").addEventListener("click", () => {
  const on = $("document").classList.toggle("open");
  $("doc-toggle").textContent = on ? "Hide" : "Show";
  $("doc-toggle").setAttribute("aria-expanded", String(on));
});

$("copy").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText($("install").textContent);
    $("copy").textContent = "Copied";
  } catch {
    getSelection().selectAllChildren($("install"));
    $("copy").textContent = "Selected";
  }
  setTimeout(() => ($("copy").textContent = "Copy"), 1600);
});

addEventListener("hashchange", readHash);
addEventListener("resize", () => document.querySelectorAll("textarea.quote").forEach(fit));
document.fonts?.ready.then(() => document.querySelectorAll("textarea.quote").forEach(fit));
readHash();
