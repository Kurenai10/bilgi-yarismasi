import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, signInWithEmailAndPassword, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getDatabase, ref, set, push, remove, update, onValue, get, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";
import { firebaseConfig, DURATIONS } from "./config.js";

const app = initializeApp(firebaseConfig), auth = getAuth(app), db = getDatabase(app);
const $ = id => document.getElementById(id);
const L = ["A","B","C","D"], POINTS = { kolay: 10, orta: 20, zor: 30 };
let lists = { questions: [], practiceBank: [] }, game = { status: "idle" }, players = {}, answers = {}, unsubAns = null;
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;" }[c]));

// Onay: tarayıcı penceresi yerine düğmeye ikinci kez basma
function sure(btn, action) {
  if (btn.dataset.armed) { delete btn.dataset.armed; btn.textContent = btn.dataset.label; return action(); }
  btn.dataset.label = btn.textContent; btn.dataset.armed = 1; btn.textContent = "Emin misin? Tekrar bas";
  setTimeout(() => { if (btn.dataset.armed) { delete btn.dataset.armed; btn.textContent = btn.dataset.label; } }, 3000);
}
$("dur").value = DURATIONS.orta;
$("lvl").onchange = () => $("dur").value = DURATIONS[$("lvl").value];
$("loginBtn").onclick = () => signInWithEmailAndPassword(auth, $("email").value.trim(), $("pass").value).catch(e => alert("Giriş başarısız: " + e.message));
$("logout").onclick = () => signOut(auth);

onAuthStateChanged(auth, u => {
  const ok = u && !u.isAnonymous;
  $("login").classList.toggle("hidden", !!ok); $("panel").classList.toggle("hidden", !ok);
  if (!ok) return;
  for (const key of ["questions", "practiceBank"]) onValue(ref(db, key), s => {
    lists[key] = Object.entries(s.val() || {}).map(([id, q]) => ({ id, ...q })).sort((a, b) => a.order - b.order);
    renderList(key); renderGame();
    if (key === "practiceBank") publishPractice();
  }, e => alert("Veri okunamadı. Bu hesap sunucu hesabı olmayabilir. " + e.message));
  onValue(ref(db, "players"), s => { players = s.val() || {}; renderPlayers(); renderGame(); });
  onValue(ref(db, "game"), s => {
    game = s.val() || { status: "idle" };
    if (unsubAns) unsubAns();
    unsubAns = game.status === "idle" ? null : onValue(ref(db, `answers/${game.index}`), a => { answers = a.val() || {}; renderPlayers(); });
    if (game.status === "idle") answers = {};
    renderGame(); renderPlayers();
  });
});

let editing = null;   // { key, id } düzenlenen soru
function fillForm(key, q) {
  editing = { key, id: q.id };
  $("target").value = key; $("target").disabled = true;
  $("qText").value = q.text; q.options.forEach((o, i) => $("o" + i).value = o);
  $("corr").value = q.correct; $("lvl").value = q.level; $("dur").value = q.duration;
  $("addBtn").textContent = "Değişikliği kaydet"; $("cancelEdit").classList.remove("hidden");
  $("qText").scrollIntoView({ behavior: "smooth", block: "center" });
}
function clearForm() {
  editing = null; $("target").disabled = false;
  ["qText","o0","o1","o2","o3"].forEach(i => $(i).value = "");
  $("addBtn").textContent = "Soruyu kaydet"; $("cancelEdit").classList.add("hidden");
}
$("cancelEdit").onclick = clearForm;
$("addBtn").onclick = async () => {
  const options = [0,1,2,3].map(i => $("o" + i).value.trim()), text = $("qText").value.trim(), duration = +$("dur").value, key = $("target").value;
  if (!text || options.some(o => !o)) return alert("Soru ve dört şıkkın hepsini doldurun.");
  if (!(duration >= 5)) return alert("Süre en az 5 saniye olmalı.");
  const data = { text, options, correct: +$("corr").value, level: $("lvl").value, duration };
  if (editing) await update(ref(db, `${editing.key}/${editing.id}`), data);
  else { const l = lists[key]; await push(ref(db, key), { ...data, order: l.length ? l[l.length - 1].order + 1 : 0 }); }
  clearForm();
};

// Deneme soruları: metin/şıklar sıra numarasıyla, doğru cevaplar ayrı ve gizli bir yerde yayınlanır.
async function publishPractice() {
  const l = lists.practiceBank;
  await update(ref(db), {
    practiceQuestions: Object.fromEntries(l.map(q => [q.id, { text: q.text, options: q.options, level: q.level, duration: q.duration, en: q.en || null, pt: q.pt || null }])),
    practiceAnswers: Object.fromEntries(l.map(q => [q.id, q.correct])),
    "practiceMeta/count": l.length, "practiceMeta/ids": l.map(q => q.id)
  }).catch(e => console.warn(e));
}

function renderList(key) {
  const l = lists[key], el = $(key === "questions" ? "qList" : "pList");
  $(key === "questions" ? "qCount" : "pCount").textContent = l.length;
  el.innerHTML = l.map((q, i) => `<tr><td>${i + 1}.</td><td>${esc(q.text)}<br><span class="muted">${q.options.map((o, j) =>
    (j === q.correct ? "✅" : "") + L[j] + ") " + esc(o)).join(" · ")}</span></td><td><span class="pill ${q.level}">${q.level}</span><br>${q.duration} sn</td>
    <td><button class="sec small" data-up="${i}">↑</button> <button class="sec small" data-edit="${i}">Düzenle</button> <button class="red small" data-del="${q.id}">Sil</button></td></tr>`).join("") || `<tr><td class="muted">Henüz soru yok.</td></tr>`;
  el.querySelectorAll("[data-del]").forEach(b => b.onclick = () => sure(b, () => remove(ref(db, `${key}/${b.dataset.del}`))));
  el.querySelectorAll("[data-edit]").forEach(b => b.onclick = () => fillForm(key, l[+b.dataset.edit]));
  el.querySelectorAll("[data-up]").forEach(b => b.onclick = () => { const i = +b.dataset.up; if (!i) return;
    const a = l[i], c = l[i - 1]; update(ref(db, key), { [a.id + "/order"]: c.order, [c.id + "/order"]: a.order }); });
}

function renderPlayers() {
  const entries = Object.entries(players).sort((a, b) => (a[1].eliminated ? 1 : 0) - (b[1].eliminated ? 1 : 0) || (b[1].score || 0) - (a[1].score || 0));
  $("players").innerHTML = entries.map(([id, p]) => {
    const a = answers[id];
    const st = p.eliminated ? "💥 elendi" : game.status === "idle" ? "hazır ✅" : game.status === "finished" ? "🏆 sona kaldı" : !a ? "—" :
      game.status === "reveal" ? L[a.choice] + (a.choice === game.correct ? " ✅" : " ❌") : "cevapladı";
    return `<tr><td class="${p.eliminated ? "out" : ""}">${esc(p.name)}</td><td class="pts">${p.score || 0}</td><td>${st}</td><td><button class="sec small" data-kick="${id}">Çıkar</button></td></tr>`;
  }).join("") || `<tr><td colspan="4" class="muted">Henüz kimse katılmadı.</td></tr>`;
  $("players").querySelectorAll("[data-kick]").forEach(b => b.onclick = () => remove(ref(db, "players/" + b.dataset.kick)));
}

function renderGame() {
  const all = Object.values(players), alive = all.filter(p => !p.eliminated).length, st = game.status, qs = lists.questions;
  const labels = { idle: `Bekleniyor: ${all.length} yarışmacı hazır, ${qs.length} soru var.`, question: `Soru ${game.index + 1}/${game.total} yayında · ${alive} kişi oyunda`,
    reveal: `Soru ${game.index + 1}/${game.total}: cevap gösterildi · ${alive} kişi kaldı`, finished: `Yarışma bitti 🏁 · sona kalan: ${alive}` };
  $("status").textContent = labels[st];
  $("live").textContent = st === "question" || st === "reveal" ? "Yayındaki soru: " + game.question.text : "";
  $("startBtn").disabled = st !== "idle" || !all.length || !qs.length;
  $("revealBtn").disabled = st !== "question";
  $("nextBtn").disabled = st !== "reveal";
  $("nextBtn").textContent = st === "reveal" && (game.index + 1 >= game.total || !alive) ? "Bitir 🏁" : "Sonraki ▶";
}

function publish(index) {
  const q = lists.questions[index];
  return set(ref(db, "game"), { status: "question", index, total: lists.questions.length, qid: q.id,
    question: { text: q.text, options: q.options, level: q.level, duration: q.duration, en: q.en || null, pt: q.pt || null, startedAt: serverTimestamp() } });
}
$("startBtn").onclick = () => publish(0);
$("revealBtn").onclick = async () => {
  const q = lists.questions.find(x => x.id === game.qid);
  const ans = (await get(ref(db, `answers/${game.index}`))).val() || {};
  const upd = { "game/status": "reveal", "game/correct": q.correct };
  for (const [id, p] of Object.entries(players)) {
    if (p.eliminated) continue;
    if (ans[id] && ans[id].choice === q.correct) upd[`players/${id}/score`] = (p.score || 0) + (POINTS[q.level] || 10);
    else upd[`players/${id}/eliminated`] = true;   // yanlış cevap ya da süre bitti
  }
  await update(ref(db), upd);
};
$("nextBtn").onclick = () => {
  const alive = Object.values(players).filter(p => !p.eliminated).length;
  game.index + 1 >= game.total || !alive ? update(ref(db, "game"), { status: "finished" }) : publish(game.index + 1);
};
$("resetBtn").onclick = () => sure($("resetBtn"), async () => {
  const upd = { game: { status: "idle" }, answers: null };
  for (const id of Object.keys(players)) { upd[`players/${id}/score`] = 0; upd[`players/${id}/eliminated`] = null; }
  await update(ref(db), upd);
});
$("clearBoard").onclick = () => sure($("clearBoard"), () => remove(ref(db, "practiceBoard")));
