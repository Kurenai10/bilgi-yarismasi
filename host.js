import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, signInWithEmailAndPassword, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getDatabase, ref, set, push, remove, update, onValue, get, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";
import { firebaseConfig, DURATIONS } from "./config.js";

const app = initializeApp(firebaseConfig), auth = getAuth(app), db = getDatabase(app);
const $ = id => document.getElementById(id);
const L = ["A","B","C","D"], POINTS = { kolay: 10, orta: 20, zor: 30 };
let questions = [], game = { status: "idle" }, players = {}, answers = {}, unsubAns = null;
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;" }[c]));

$("dur").value = DURATIONS.orta;
$("lvl").onchange = () => $("dur").value = DURATIONS[$("lvl").value];

$("loginBtn").onclick = () => signInWithEmailAndPassword(auth, $("email").value.trim(), $("pass").value)
  .catch(e => alert("Giriş başarısız: " + e.message));
$("logout").onclick = () => signOut(auth);

onAuthStateChanged(auth, u => {
  const ok = u && !u.isAnonymous;
  if (u && !ok) { alert("Bu hesap sunucu değil."); signOut(auth); }
  $("login").classList.toggle("hidden", !!ok); $("panel").classList.toggle("hidden", !ok);
  if (!ok) return;
  onValue(ref(db, "questions"), s => {
    questions = Object.entries(s.val() || {}).map(([id, q]) => ({ id, ...q })).sort((a, b) => a.order - b.order);
    renderQuestions(); renderGame();
  });
  onValue(ref(db, "players"), s => { players = s.val() || {}; renderPlayers(); renderGame(); });
  onValue(ref(db, "game"), s => {
    game = s.val() || { status: "idle" };
    if (unsubAns) unsubAns();
    unsubAns = game.status === "idle" ? null : onValue(ref(db, `answers/${game.index}`), a => { answers = a.val() || {}; renderPlayers(); renderGame(); });
    if (game.status === "idle") answers = {};
    renderGame(); renderPlayers();
  });
});

$("addBtn").onclick = async () => {
  const options = [0,1,2,3].map(i => $("o" + i).value.trim());
  const text = $("qText").value.trim(), duration = +$("dur").value;
  if (!text || options.some(o => !o)) return alert("Soru ve dört şıkkın hepsini doldurun.");
  if (!(duration >= 5)) return alert("Süre en az 5 saniye olmalı.");
  await push(ref(db, "questions"), { text, options, correct: +$("corr").value, level: $("lvl").value, duration,
    order: questions.length ? questions[questions.length - 1].order + 1 : 0 });
  ["qText","o0","o1","o2","o3"].forEach(i => $(i).value = "");
};

function renderQuestions() {
  $("qCount").textContent = questions.length;
  $("qList").innerHTML = questions.map((q, i) => `<tr><td>${i + 1}.</td><td>${esc(q.text)}<br><span class="muted">${q.options.map((o, j) =>
    (j === q.correct ? "✅" : "") + L[j] + ") " + esc(o)).join(" · ")}</span></td><td>${q.level}<br>${q.duration} sn</td>
    <td><button class="sec" data-up="${i}">↑</button> <button class="red" data-del="${q.id}">Sil</button></td></tr>`).join("");
  $("qList").querySelectorAll("[data-del]").forEach(b => b.onclick = () => confirm("Bu soru silinsin mi?") && remove(ref(db, "questions/" + b.dataset.del)));
  $("qList").querySelectorAll("[data-up]").forEach(b => b.onclick = () => {
    const i = +b.dataset.up; if (i === 0) return;
    const a = questions[i], c = questions[i - 1];
    update(ref(db, "questions"), { [a.id + "/order"]: c.order, [c.id + "/order"]: a.order });
  });
}

function renderPlayers() {
  $("players").innerHTML = Object.entries(players).map(([id, p]) => {
    const a = answers[id];
    const st = game.status === "idle" ? "hazır ✅" : !a ? "—" : game.status === "reveal" ? L[a.choice] + (a.choice === game.correct ? " ✅" : " ❌") : "cevapladı";
    return `<tr><td>${esc(p.name)}</td><td>${p.score || 0}</td><td>${st}</td><td><button class="sec" data-kick="${id}">Çıkar</button></td></tr>`;
  }).join("") || `<tr><td colspan="4" class="muted">Henüz kimse katılmadı.</td></tr>`;
  $("players").querySelectorAll("[data-kick]").forEach(b => b.onclick = () => remove(ref(db, "players/" + b.dataset.kick)));
}

function renderGame() {
  const n = Object.keys(players).length, st = game.status;
  const labels = { idle: `Bekleniyor: ${n} yarışmacı hazır, ${questions.length} soru var.`, question: `Soru ${game.index + 1}/${game.total} yayında`,
    reveal: `Soru ${game.index + 1}/${game.total}: cevap gösterildi`, finished: "Yarışma bitti 🏁" };
  $("status").textContent = labels[st];
  $("live").textContent = st === "question" || st === "reveal" ? "Yayındaki soru: " + game.question.text : "";
  $("startBtn").disabled = st !== "idle" || !n || !questions.length;
  $("revealBtn").disabled = st !== "question";
  $("nextBtn").disabled = st !== "reveal";
  $("nextBtn").textContent = st === "reveal" && game.index + 1 >= game.total ? "Yarışmayı bitir 🏁" : "Sonraki soru ▶";
}

// Yarışmacıya yalnızca şu an sorulan sorunun metni, şıkları ve süresi gönderilir; doğru cevap gönderilmez.
function publish(index) {
  const q = questions[index];
  return set(ref(db, "game"), { status: "question", index, total: questions.length, qid: q.id,
    question: { text: q.text, options: q.options, level: q.level, duration: q.duration, startedAt: serverTimestamp() } });
}

$("startBtn").onclick = () => publish(0);
$("revealBtn").onclick = async () => {
  const q = questions.find(x => x.id === game.qid);
  const ans = (await get(ref(db, `answers/${game.index}`))).val() || {};
  const upd = { "game/status": "reveal", "game/correct": q.correct };
  for (const [id, a] of Object.entries(ans)) if (a.choice === q.correct && players[id])
    upd[`players/${id}/score`] = (players[id].score || 0) + (POINTS[q.level] || 10);
  await update(ref(db), upd);
};
$("nextBtn").onclick = () => game.index + 1 >= game.total ? update(ref(db, "game"), { status: "finished" }) : publish(game.index + 1);
$("resetBtn").onclick = async () => {
  if (!confirm("Oyun sıfırlansın mı? Cevaplar silinir. (Tamam = puanları da sıfırla)")) return;
  const upd = { game: { status: "idle" }, answers: null };
  for (const id of Object.keys(players)) upd[`players/${id}/score`] = 0;
  await update(ref(db), upd);
};
