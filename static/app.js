const $ = (id) => document.getElementById(id);
const csrf = () => document.cookie.match(/csrftoken=([^;]+)/)?.[1] || "";
let chatId = null;
let busy = false;

async function api(url, options = {}) {
  const res = await fetch(url, { ...options, headers: { "X-CSRFToken": csrf() } });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.detail || "Kuch galat ho gaya.");
  return data;
}

function showMessage(msg) {
  const box = document.createElement("div");
  box.className = "msg " + msg.role;
  if (msg.role === "model" && window.marked && window.DOMPurify) {
    // Sanitize zaroori hai, warna AI ke jawab se script chal sakti hai (XSS)
    box.innerHTML = DOMPurify.sanitize(marked.parse(msg.content), { FORBID_TAGS: ["img", "style", "form"] });
  } else {
    box.textContent = msg.content + (msg.file_name ? `\n📎 ${msg.file_name}` : "");
  }
  $("messages").append(box);
  box.scrollIntoView({ block: "end" });
}

async function loadChats() {
  const chats = await api("/api/conversations/");
  $("chats").replaceChildren(...chats.map((chat) => {
    const li = document.createElement("li");
    if (chat.id === chatId) li.className = "active";
    const open = document.createElement("button");
    open.className = "plain title";
    open.textContent = chat.title;
    open.onclick = () => run(() => openChat(chat.id));
    const del = document.createElement("button");
    del.className = "plain";
    del.textContent = "✕";
    del.setAttribute("aria-label", "Delete chat");
    del.onclick = () => run(async () => {
      if (!confirm("Ye chat delete karein?")) return;
      await api(`/api/conversations/${chat.id}/`, { method: "DELETE" });
      if (chat.id === chatId) { chatId = null; $("messages").replaceChildren(); }
      await loadChats();
    });
    li.append(open, del);
    return li;
  }));
}

async function openChat(id) {
  const messages = await api(`/api/conversations/${id}/messages/`);
  chatId = id;
  $("messages").replaceChildren();
  messages.forEach(showMessage);
  await loadChats();
}

// Ek time par ek hi kaam, taaki jawab galat chat me na aaye
async function run(task) {
  if (busy) return;
  busy = true;
  $("send").disabled = true;
  try { await task(); }
  catch (error) { $("status").textContent = error.message; }
  finally { busy = false; $("send").disabled = false; }
}

$("composer").onsubmit = (event) => {
  event.preventDefault();
  const text = $("text").value.trim();
  const file = $("file").files[0];
  if (!text && !file) return;
  run(async () => {
    $("status").textContent = "Soch raha hoon...";
    if (!chatId) chatId = (await api("/api/conversations/", { method: "POST" })).id;
    const form = new FormData();
    form.append("content", text);
    if (file) form.append("file", file);
    const data = await api(`/api/conversations/${chatId}/messages/`, { method: "POST", body: form });
    showMessage(data.question);
    showMessage(data.answer);
    $("text").value = "";
    $("file").value = "";
    $("status").textContent = "";
    await loadChats();
  });
};

$("file").onchange = () => { $("status").textContent = $("file").files[0] ? "📎 " + $("file").files[0].name : ""; };
$("new-chat").onclick = () => run(async () => {
  chatId = null;
  $("messages").replaceChildren();
  $("status").textContent = "";
  await loadChats();
});
$("text").onkeydown = (event) => {
  if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    $("composer").requestSubmit();
  }
};
run(loadChats);
