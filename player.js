import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, signInAnonymously, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getDatabase, ref, set, onValue, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";
import { firebaseConfig } from "./config.js";

const app = initializeApp(firebaseConfig), auth = getAuth(app), db = getDatabase(app);
const $ = id => document.getElementById(id);
const show = id => ["join","wait","play","end"].forEach(s => $(s).classList.toggle("hidden", s !== id));
const L = ["A","B","C","D"];
let uid = null, joined = false, game = null, myAnswer = null, offset = 0, tick = null;

onValue(ref(db, ".info/serverTimeOffset"), s => offset = s.val() || 0);
const now = () => Date.now() + offset;

onAuthStateChanged(auth, u => {
  if (!u) return;
  uid = u.uid;
  onValue(ref(db, `players/${uid}`), s => {
    const p = s.val();
    joined = !!p;
    if (p) { $("me").textContent = p.name; ["score1","score2","score3"].forEach(i => $(i).textContent = p.score || 0); }
    render();
  });
  onValue(ref(db, "game"), s => { game = s.val() || { status: "idle" }; render(); });
});
signInAnonymously(auth).catch(e => alert("Bağlantı hatası: " + e.message));

$("joinBtn").onclick = async () => {
  const name = $("name").value.trim();
  if (!name || !uid) return alert("Lütfen adınızı yazın.");
  try { await set(ref(db, `players/${uid}`), { name, score: 0, joinedAt: serverTimestamp() }); }
  catch (e) { alert("Katılamadınız: " + e.message); }
};

let shownIndex = -1;
function render() {
  if (!joined) return show("join");
  if (!game || game.status === "idle") return show("wait");
  if (game.status === "finished") return show("end");
  show("play");
  const q = game.question;
  if (shownIndex !== game.index) {          // yeni soru geldi
    shownIndex = game.index; myAnswer = null; $("msg").textContent = "";
    $("qno").textContent = `Soru ${game.index + 1} / ${game.total}`;
    $("lvl").textContent = q.level ? q.level.toUpperCase() : "";
    $("qtext").textContent = q.text;
    $("opts").innerHTML = "";
    q.options.forEach((o, i) => {
      const b = document.createElement("button");
      b.className = "opt"; b.innerHTML = `<b>${L[i]}</b>`; b.append(o);
      b.onclick = () => answer(i); $("opts").append(b);
    });
    clearInterval(tick); tick = setInterval(updateTimer, 200);
  }
  const btns = [...$("opts").children];
  btns.forEach((b, i) => {
    b.classList.toggle("sel", myAnswer === i);
    b.classList.toggle("ok", game.status === "reveal" && game.correct === i);
    b.classList.toggle("bad", game.status === "reveal" && myAnswer === i && game.correct !== i);
  });
  if (game.status === "reveal") {
    clearInterval(tick); btns.forEach(b => b.disabled = true);
    $("msg").textContent = myAnswer === null ? "⌛ Cevap vermediniz" : myAnswer === game.correct ? "✅ Doğru!" : "❌ Yanlış";
  }
  updateTimer();
}

function left() { const q = game.question; return Math.max(0, q.startedAt + q.duration * 1000 - now()); }
function updateTimer() {
  if (!game || game.status !== "question") return;
  const ms = left(), sec = Math.ceil(ms / 1000);
  $("timer").textContent = sec; $("timer").classList.toggle("low", sec <= 5);
  $("barFill").style.width = (ms / (game.question.duration * 1000) * 100) + "%";
  const over = ms <= 0;
  [...$("opts").children].forEach(b => b.disabled = over || myAnswer !== null);
  if (over && myAnswer === null) $("msg").textContent = "💥 Süre doldu!";
}

async function answer(i) {
  if (myAnswer !== null || game.status !== "question" || left() <= 0) return;
  myAnswer = i; render();
  $("msg").textContent = "Cevabınız alındı, sunucu açıklayacak…";
  try { await set(ref(db, `answers/${game.index}/${uid}`), { choice: i, at: serverTimestamp() }); }
  catch (e) { $("msg").textContent = "Cevap gönderilemedi (süre dolmuş olabilir)."; }
}
