const $ = (id) => document.getElementById(id);
const el = (tag, props = {}) => Object.assign(document.createElement(tag), props);
const ICONS = {
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14M20 20l-4-4", panel: "M4 5h16v14H4zM9 5v14",
  edit: "M11 5H5v14h14v-6M17 3l4 4-9 9H8v-4z", grid: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z",
  plus: "M12 5v14M5 12h14", mic: "M9 6a3 3 0 0 1 6 0v5a3 3 0 0 1-6 0zM5 11a7 7 0 0 0 14 0M12 18v3",
  wave: "M5 10v4M9 7v10M13 4v16M17 8v8M21 11v2", up: "M12 19V5M6 11l6-6 6 6", stop: "M7 7h10v10H7z",
  x: "M6 6l12 12M18 6 6 18", down: "M6 9l6 6 6-6", user: "M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8M4 21a8 8 0 0 1 16 0",
  check: "M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6zM8 12l3 3 5-6", gear: "M4 7h10M18 7h2M4 17h2M10 17h10M14 5v4M7 15v4", code: "M8 7l-5 5 5 5M16 7l5 5-5 5",
  screen: "M3 4h18v12H3zM8 20h8", out: "M10 4H5v16h5M15 8l4 4-4 4M19 12H9",
  like: "M7 11v9H4v-9zM7 11l4-8c2 0 3 1 2 4l-1 3h7l-2 10H7", dislike: "M7 13V4H4v9zM7 13l4 8c2 0 3-1 2-4l-1-3h7L17 4H7",
  redo: "M20 11a8 8 0 1 0-2 6M20 4v7h-7", copy: "M9 9h11v11H9zM5 15H4V4h11v1", sound: "M4 9v6h4l5 4V5L8 9zM17 8a6 6 0 0 1 0 8",
};
const icon = (name) => `<svg viewBox="0 0 24 24"><path d="${ICONS[name]}"/></svg>`;
document.querySelectorAll("[data-icon]").forEach((node) => node.insertAdjacentHTML("afterbegin", icon(node.dataset.icon)));

const csrf = () => document.querySelector("[name=csrfmiddlewaretoken]").value;
async function api(url, options = {}) {
  const res = await fetch(url, { ...options, headers: { "X-CSRFToken": csrf() } });
  if (res.status === 204) return null;
  if (res.ok && res.headers.get("content-type")?.includes("ndjson")) return res;
  if (res.redirected) location.reload(); // session khatam
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.detail || "Something went wrong. Please try again.");
  return data;
}
const run = (task) => Promise.resolve().then(task).catch((e) => { $("status").textContent = e.message; });

let chatId = null, chats = [], controller = null, talking = false, listening = false;

// Markdown ko saaf HTML banao (live jawab me bhi)
function render(node, content) {
  node.innerHTML = DOMPurify.sanitize(marked.parse(content, { breaks: true }), { FORBID_TAGS: ["img", "style", "form"] });
  node.querySelectorAll("table").forEach((table) => {
    const wrap = el("div", { className: "table" });
    table.replaceWith(wrap);
    wrap.append(table);
  });
}

function showMessage(msg) {
  const box = el("div", { className: "msg " + msg.role });
  const body = el("div", { className: "body" });
  if (msg.role === "model") render(body, msg.content);
  else body.textContent = msg.content + (msg.file_name ? `\n📎 ${msg.file_name}` : "");
  const time = el("time", { textContent: new Date(msg.created_at || Date.now()).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" }) });
  box.append(body);
  if (msg.role === "model" && msg.id) box.append(actions(msg, time)); else box.append(time);
  $("messages").append(box);
  box.scrollIntoView({ block: "end" });
  return box;
}

function actions(msg, time) {
  const bar = el("div", { className: "actions" });
  const add = (name, label, fn) => {
    const b = el("button", { className: "icon " + name, title: label, innerHTML: icon(name) });
    b.setAttribute("aria-label", label);
    b.onclick = () => run(() => fn(b));
    bar.append(b);
    return b;
  };
  const rate = async (value) => {
    const next = msg.feedback === value ? 0 : value;
    await api(`/api/messages/${msg.id}/`, { method: "PATCH", body: new URLSearchParams({ value: next }) });
    msg.feedback = next;
    like.classList.toggle("on", next === 1);
    dislike.classList.toggle("on", next === -1);
  };
  const like = add("like", "Good response", () => rate(1));
  const dislike = add("dislike", "Bad response", () => rate(-1));
  like.classList.toggle("on", msg.feedback === 1);
  dislike.classList.toggle("on", msg.feedback === -1);
  add("redo", "Regenerate", () => send(true));
  add("copy", "Copy", async () => {
    await navigator.clipboard.writeText(msg.content);
    $("status").textContent = "Copied";
    setTimeout(() => { $("status").textContent = ""; }, 1500);
  });
  add("sound", "Read aloud", () => (speechSynthesis.speaking ? speechSynthesis.cancel() : speak(msg.content)));
  add("check", "Double-check with another model", async (button) => {
    button.disabled = true;
    $("status").textContent = "Double-checking…";
    try {
      const data = await api(`/api/messages/${msg.id}/check/`, { method: "POST", body: new URLSearchParams({ model: choice.model }) });
      bar.parentElement.querySelector(".review")?.remove();
      bar.after(el("div", { className: "review", textContent: `${data.model}: ${data.text}` }));
      $("status").textContent = "";
    } finally {
      button.disabled = false;
    }
  });
  bar.append(time);
  return bar;
}

function speak(content) {
  if (!window.speechSynthesis) return;
  speechSynthesis.cancel();
  const clean = content.replace(/```[\s\S]*?```/g, " The code is on screen. ").replace(/[*#`_>|]/g, "");
  const parts = clean.match(/[^.!?।\n]+[.!?।]?/g)?.filter((p) => p.trim()) || [clean];
  const lang = /[\u0900-\u097F]/.test(clean) ? ($("lang").value === "mr-IN" ? "mr-IN" : "hi-IN") : "en-IN";
  if (talking) setState("speaking", "Speaking… tap the circle to interrupt");
  parts.forEach((part, i) => {
    const u = new SpeechSynthesisUtterance(part);
    u.lang = lang;
    if (i === parts.length - 1) u.onend = () => { if (talking) listen(); };
    speechSynthesis.speak(u);
  });
}

async function loadChats() {
  chats = await api("/api/conversations/");
  drawChats();
}
function drawChats() {
  const query = $("search").value.toLowerCase();
  $("chats").replaceChildren(...chats.filter((c) => c.title.toLowerCase().includes(query)).map((chat) => {
    const li = el("li", { className: chat.id === chatId ? "active" : "" });
    const open = el("button", { className: "item", textContent: chat.title, title: chat.title });
    open.onclick = () => run(() => openChat(chat.id));
    const del = el("button", { className: "icon", innerHTML: icon("x") });
    del.setAttribute("aria-label", "Delete chat");
    del.onclick = () => run(async () => {
      if (controller || !confirm("Delete this chat?")) return;
      await api(`/api/conversations/${chat.id}/`, { method: "DELETE" });
      if (chat.id === chatId) newChat();
      await loadChats();
    });
    li.append(open, del);
    return li;
  }));
}
async function openChat(id) {
  if (controller) return;
  const messages = await api(`/api/conversations/${id}/messages/`);
  chatId = id;
  $("messages").replaceChildren();
  $("status").textContent = "";
  messages.forEach(showMessage);
  document.querySelector("aside").classList.remove("open");
  drawChats();
}
function newChat() {
  if (controller) return;
  chatId = null;
  $("messages").replaceChildren();
  $("status").textContent = "";
  document.querySelector("aside").classList.remove("open");
  drawChats();
  $("text").focus();
}

function sync() {
  const ready = Boolean($("text").value.trim() || $("file").files.length);
  const busy = Boolean(controller);
  $("send").hidden = !busy && !ready && Boolean(Recognition);
  $("talk").hidden = busy || ready || !Recognition;
  $("send").innerHTML = icon(busy ? "stop" : "up");
  $("send").setAttribute("aria-label", busy ? "Stop" : "Send");
  $("file-chip").hidden = !$("file").files.length;
  $("file-chip").textContent = `📎 ${$("file").files[0]?.name} ✕`;
  $("text").style.height = "auto";
  $("text").style.height = Math.min($("text").scrollHeight, 160) + "px";
}

async function send(regenerate = false) {
  if (controller) return;
  const text = $("text").value.trim(), file = $("file").files[0];
  if (!regenerate && !text && !file) return;
  controller = new AbortController();
  speechSynthesis?.cancel();
  $("status").textContent = "";
  let mine = null, old = null;
  const dots = el("div", { className: "msg model typing", innerHTML: "<i></i><i></i><i></i>" });
  try {
    if (!chatId) chatId = (await api("/api/conversations/", { method: "POST" })).id;
    const form = new FormData();
    form.append("model", choice.model);
    form.append("level", choice.level);
    if (regenerate) {
      form.append("regenerate", "1");
      old = $("messages").lastElementChild;
      old.hidden = true;
    } else {
      form.append("content", text);
      if (file) form.append("file", file);
      mine = showMessage({ role: "user", content: text, file_name: file?.name });
      $("text").value = "";
      $("file").value = "";
    }
    $("messages").append(dots);
    dots.scrollIntoView();
    sync();
    if (talking) setState("thinking", "Thinking…");
    const res = await fetch(`/api/conversations/${chatId}/messages/`, {
      method: "POST", body: form, headers: { "X-CSRFToken": csrf() }, signal: controller.signal,
    });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).detail || "Something went wrong.");
    const data = await readStream(res, dots);
    old?.remove();
    dots.remove();
    const box = showMessage(data.answer);
    if (data.used) {
      const note = data.used === form.get("model") ? "" : " (selected model unavailable)";
      box.querySelector(".actions").append(el("small", { textContent: (MODELS[data.used] || data.used) + note }));
    }
    if (talking) speak(data.answer.content);
    await loadChats();
  } catch (error) {
    // kuch save nahi hua, to screen ko pehle jaisa karo
    mine?.remove();
    if (old) old.hidden = false;
    if (!regenerate) {
      $("text").value = text;
      if (file) { const list = new DataTransfer(); list.items.add(file); $("file").files = list.files; }
    }
    if (talking) endVoice();
    $("status").textContent = error.name === "AbortError" ? "Stopped." : error.message;
  } finally {
    dots.remove();
    controller = null;
    sync();
  }
}

async function readStream(res, box) {
  const reader = res.body.getReader(), decoder = new TextDecoder();
  let buffer = "", text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop();
    for (const data of lines.filter(Boolean).map((l) => JSON.parse(l))) {
      if (data.error) throw new Error(data.error);
      if (data.answer) return data;
      text += data.text;
      box.classList.remove("typing");
      render(box, text);
      box.scrollIntoView({ block: "end" });
    }
  }
  throw new Error("The answer was interrupted. Please try again.");
}

// Model aur thinking menu
const MODELS = JSON.parse($("models").textContent);
const LEVELS = { minimal: "Instant", low: "Light", medium: "Balanced", high: "Deep" };
const choice = { model: localStorage.getItem("model"), level: localStorage.getItem("level") };
if (!MODELS[choice.model]) choice.model = Object.keys(MODELS)[0];
if (!LEVELS[choice.level]) choice.level = "minimal";
function drawPicker() {
  $("picker").innerHTML = `${MODELS[choice.model]} · ${LEVELS[choice.level]} ${icon("down")}`;
  const group = (title, key, list) => [el("small", { textContent: title }), ...Object.entries(list).map(([value, label]) => {
    const b = el("button", { type: "button", className: "item" + (choice[key] === value ? " active" : ""), textContent: label });
    b.onclick = () => { choice[key] = value; localStorage.setItem(key, value); drawPicker(); };
    return b;
  })];
  $("picker-menu").replaceChildren(...group("Model", "model", MODELS), ...group("Thinking", "level", LEVELS));
}

// Menus aur panels
function popup(button, menu) {
  $(button).onclick = (e) => {
    e.stopPropagation();
    const open = $(menu).hidden;
    closeMenus();
    $(menu).hidden = !open;
  };
}
const closeMenus = () => document.querySelectorAll(".menu").forEach((m) => { m.hidden = true; });
popup("account", "account-menu");
popup("picker", "picker-menu");
$("picker-menu").onclick = (e) => e.stopPropagation(); // chunne par menu khula rahe
document.addEventListener("click", (e) => { if (!e.target.closest("#picker-menu")) closeMenus(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeMenus(); });
// iOS jaisa tap animation
document.addEventListener("click", (e) => {
  const b = e.target.closest(".icon, .pill, .item");
  b?.animate([{ scale: 1 }, { scale: 0.85 }, { scale: 1.12 }, { scale: 0.97 }, { scale: 1 }], { duration: 450, easing: "ease-out" });
}, true);

function when(value) {
  return value ? new Date(value).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "Unknown";
}
async function loadSessions() {
  const list = await api("/api/sessions/");
  $("session-list").replaceChildren(...list.map((s) => el("li", { textContent: [
    (["Edg", "Chrome", "Firefox", "Safari"].find((n) => s.device.includes(n)) || "Browser").replace("Edg", "Edge")
      + " on " + (["Android", "iPhone", "Windows", "Mac", "Linux"].find((n) => s.device.includes(n)) || "device")
      + (s.current ? " (this device)" : ""),
    "Signed in: " + when(s.since), "Last opened: " + when(s.seen),
    "Time zone: " + (s.zone || "Unknown"), "IP address: " + (s.ip || "Unknown"),
  ].join("\n") })));
}
async function loadLibrary() {
  const files = await api("/api/library/");
  $("file-list").replaceChildren(...(files.length ? files.map((f) => {
    const b = el("button", { className: "item", textContent: "📎 " + f.file_name });
    b.onclick = () => { $("library").close(); run(() => openChat(f.conversation_id)); };
    const li = el("li"); li.append(b); return li;
  }) : [el("li", { textContent: "Files you attach will appear here." })]));
}
document.querySelectorAll("[data-panel]").forEach((b) => {
  b.onclick = () => { $(b.dataset.panel).showModal(); if (b.dataset.panel === "sessions") run(loadSessions); };
});
$("library-btn").onclick = () => { $("library").showModal(); run(loadLibrary); };
$("end-others").onclick = () => run(async () => { await api("/api/sessions/", { method: "DELETE" }); await loadSessions(); });

// Settings
$("theme").value = localStorage.getItem("theme") || "dark";
$("theme").onchange = () => {
  const t = $("theme").value;
  localStorage.setItem("theme", t);
  document.documentElement.dataset.theme = t !== "system" ? t : matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
};
$("lang").value = localStorage.getItem("lang") || "en-IN";
$("lang").onchange = () => localStorage.setItem("lang", $("lang").value);
$("enter").checked = localStorage.getItem("enter") !== "off";
$("enter").onchange = () => localStorage.setItem("enter", $("enter").checked ? "on" : "off");

// Sidebar, composer
const app = document.querySelector(".app"), side = document.querySelector("aside");
const mobile = () => innerWidth <= 700;
$("collapse").onclick = () => (mobile() ? side.classList.remove("open") : app.classList.add("closed"));
$("open-side").onclick = () => (mobile() ? side.classList.add("open") : app.classList.remove("closed"));
$("search-btn").onclick = () => {
  $("search").hidden = !$("search").hidden;
  $("search").value = "";
  drawChats();
  $("search").focus();
};
$("search").oninput = drawChats;
$("new-chat").onclick = newChat;
$("composer").onsubmit = (e) => { e.preventDefault(); run(() => send()); };
$("send").onclick = (e) => { if (controller) { e.preventDefault(); controller.abort(); } };
$("composer").onclick = (e) => { if (e.target === $("composer")) $("text").focus(); };
$("text").oninput = sync;
$("file").onchange = sync;
$("file-chip").onclick = () => { $("file").value = ""; sync(); };
$("text").onkeydown = (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing && $("enter").checked) { e.preventDefault(); run(() => send()); }
};
document.querySelectorAll("#chips button").forEach((c) => {
  c.onclick = () => { $("text").value = c.textContent + ": "; sync(); $("text").focus(); };
});

// Voice
const rec = Recognition ? new Recognition() : null;
function setState(name, label) { $("orb").className = "orb " + name; $("state").textContent = label; }
function listen() { if (rec && !listening && !controller) rec.start(); }
function endVoice() { talking = false; $("voice").hidden = true; rec?.abort(); speechSynthesis?.cancel(); }
if (!rec) $("mic").hidden = true;
else {
  rec.onstart = () => { listening = true; $("mic").classList.add("on"); if (talking) setState("listening", "Listening…"); };
  rec.onprocessing = () => { $("status").textContent = "Converting speech to text…"; if (talking) setState("thinking", "Thinking…"); };
  rec.onresult = (e) => {
    const said = e.results[0][0].transcript;
    $("status").textContent = "";
    $("text").value = talking ? said : ($("text").value + " " + said).trim();
    sync();
    if (talking) run(() => send());
  };
  rec.onerror = (e) => {
    endVoice();
    $("status").textContent = e.error === "not-allowed" ? "Allow microphone access in your browser." : `Voice input failed: ${e.error}`;
  };
  rec.onend = () => {
    listening = false;
    $("mic").classList.remove("on");
    if ($("status").textContent.startsWith("Converting")) $("status").textContent = "";
    if (talking && !controller && !speechSynthesis.speaking) setTimeout(() => talking && listen(), 300);
  };
  $("mic").onclick = () => (listening ? rec.stop() : listen());
  $("talk").onclick = () => { talking = true; $("voice").hidden = false; setState("listening", "Listening…"); listen(); };
  $("end").onclick = endVoice;
  $("orb").onclick = () => { speechSynthesis?.cancel(); listen(); };
}

const hour = new Date().getHours();
$("greeting").textContent = `${hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening"}, ${$("greeting").dataset.name}!`;
for (let i = 0; i < 50; i++) {
  const star = el("i");
  star.style.cssText = `left:${Math.random() * 100}%;top:${Math.random() * 100}%;animation-delay:${Math.random() * 4}s`;
  $("stars").append(star);
}
drawPicker();
sync();
api("/api/sessions/", { method: "POST", body: new URLSearchParams({ zone: Intl.DateTimeFormat().resolvedOptions().timeZone }) }).catch(() => {});
run(loadChats);
