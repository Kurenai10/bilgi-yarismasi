import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, signInAnonymously, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getDatabase, ref, set, get, remove, onValue, off, query, orderByChild, limitToLast, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";
import { firebaseConfig } from "./config.js";

const app = initializeApp(firebaseConfig), auth = getAuth(app), db = getDatabase(app);
const $ = id => document.getElementById(id), L = ["A","B","C","D"];
const SECTIONS = ["home","name","wait","play","out","win"];
const show = id => SECTIONS.forEach(s => $(s).classList.toggle("hidden", s !== id));
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;" }[c]));
let uid = null, mode = null, offset = 0, tick = null, savedName = localStorage.getItem("bbName") || "";
onValue(ref(db, ".info/serverTimeOffset"), s => offset = s.val() || 0);
const now = () => Date.now() + offset;
const boom = () => { document.body.classList.remove("shake"); void document.body.offsetWidth; document.body.classList.add("shake"); };

/* ---------- ortak soru ekranı ---------- */
let q = null, chosen = null, locked = false, onPick = null;
function drawQuestion(question, label, score, pick) {
  q = question; chosen = null; locked = false; onPick = pick;
  $("qno").textContent = label; $("lvl").textContent = (q.level || "").toUpperCase(); $("lvl").className = "pill " + (q.level || "");
  $("score").textContent = score; $("qtext").textContent = q.text; $("msg").textContent = "";
  $("opts").innerHTML = "";
  q.options.forEach((o, i) => { const b = document.createElement("button"); b.className = "opt"; b.innerHTML = `<b>${L[i]}</b>`; b.append(o);
    b.onclick = () => { if (locked || left() <= 0) return; chosen = i; locked = true; paint(); onPick(i); }; $("opts").append(b); });
  clearInterval(tick); tick = setInterval(timer, 150); timer(); show("play");
}
function paint(correct) {
  [...$("opts").children].forEach((b, i) => { b.disabled = locked;
    b.classList.toggle("sel", chosen === i); b.classList.toggle("ok", correct === i); b.classList.toggle("bad", correct !== undefined && chosen === i && correct !== i); });
}
const left = () => q ? Math.max(0, q.startedAt + q.duration * 1000 - now()) : 0;
let onTimeout = null;
function timer() {
  if (!q) return; const ms = left(), s = Math.ceil(ms / 1000);
  $("secs").textContent = s; $("secs").classList.toggle("low", s <= 5); $("bomb").classList.toggle("tick", s <= 5 && ms > 0);
  $("rope").style.width = (ms / (q.duration * 1000) * 100) + "%";
  if (ms <= 0) { clearInterval(tick); if (!locked) { locked = true; paint(); onTimeout && onTimeout(); } }
}
function stopQuestion() { clearInterval(tick); q = null; }

/* ---------- giriş ---------- */
onAuthStateChanged(auth, u => {
  if (!u) return signInAnonymously(auth).catch(e => alert("Bağlantı hatası: " + e.message));
  uid = u.uid; startBoard();
});
document.querySelectorAll("[data-home]").forEach(b => b.onclick = goHome);
function goHome() { stopQuestion(); stopLive(); mode = null; show("home"); }
$("nameIn").value = savedName;
$("goLive").onclick = () => askName("live");
$("goSolo").onclick = () => askName("solo");
function askName(m) { mode = m; $("nameTitle").textContent = m === "live" ? "🎙️ Canlı yarışmaya katıl" : "🎯 Bireysel deneme"; show("name"); $("nameIn").focus(); }
$("nameOk").onclick = () => {
  const n = $("nameIn").value.trim(); if (!n || !uid) return alert("Lütfen adını yaz.");
  savedName = n; localStorage.setItem("bbName", n); document.querySelectorAll(".me").forEach(e => e.textContent = n);
  mode === "live" ? joinLive(n) : startSolo();
};

/* ---------- puan tablosu ---------- */
let tab = "solo", boardUnsub = null;
document.querySelectorAll("[data-tab]").forEach(b => b.onclick = () => { tab = b.dataset.tab;
  document.querySelectorAll("[data-tab]").forEach(x => x.classList.toggle("on", x === b)); startBoard(); });
function startBoard() {
  if (!uid) return; if (boardUnsub) boardUnsub();
  const r = tab === "solo" ? query(ref(db, "practiceBoard"), orderByChild("score"), limitToLast(20)) : ref(db, "players");
  boardUnsub = onValue(r, s => {
    const rows = Object.values(s.val() || {}).sort((a, b) => (b.score || 0) - (a.score || 0) || (a.eliminated ? 1 : 0) - (b.eliminated ? 1 : 0));
    $("board").innerHTML = rows.length ? `<tr><th>#</th><th>Oyuncu</th><th style="text-align:right">${tab === "solo" ? "Doğru" : "Puan"}</th></tr>` + rows.map((p, i) =>
      `<tr class="r${i + 1}"><td class="rank">${["🥇","🥈","🥉"][i] || i + 1}</td><td class="${p.eliminated ? "out" : ""}">${esc(p.name)}${p.eliminated ? " 💥" : ""}</td><td class="pts">${p.score || 0}</td></tr>`).join("")
      : `<tr><td class="muted center">${tab === "solo" ? "Henüz rekor yok. İlk sen ol!" : "Şu an canlı yarışmada kimse yok."}</td></tr>`;
  }, () => $("board").innerHTML = `<tr><td class="muted">Tablo yüklenemedi.</td></tr>`);
}

/* ---------- canlı yarışma ---------- */
let liveRefs = [], game = null, me = null, shownIndex = -1;
function stopLive() { liveRefs.forEach(r => off(r)); liveRefs = []; shownIndex = -1; }
async function joinLive(name) {
  const pr = ref(db, `players/${uid}`);
  if (!(await get(pr)).exists()) {
    try { await set(pr, { name, score: 0, joinedAt: serverTimestamp() }); }
    catch { return alert("Şu an katılamazsın: yarışma başlamış olabilir. Bir sonraki turu bekle."); }
  }
  stopLive(); const gr = ref(db, "game"); liveRefs = [pr, gr];
  onValue(pr, s => { me = s.val(); if (!me) { goHome(); alert("Yarışmadan çıkarıldın."); return; } renderLive(); });
  onValue(gr, s => { game = s.val() || { status: "idle" }; renderLive(); });
}
function renderLive() {
  if (mode !== "live" || !me || !game) return;
  if (me.eliminated) { stopQuestion(); if (!$("out").classList.contains("hidden")) return;
    $("outWhy").textContent = "Bomba patladı. Bu yarışmada devam edemezsin."; $("outScore").textContent = me.score || 0; $("again").classList.add("hidden"); boom(); return show("out"); }
  if (game.status === "idle") { stopQuestion(); return show("wait"); }
  if (game.status === "finished") { stopQuestion(); $("winTitle").textContent = "SONA KALDIN! 🎉"; $("winText").textContent = `Toplam puanın: ${me.score || 0}`; $("again2").classList.add("hidden"); return show("win"); }
  if (shownIndex !== game.index) {
    shownIndex = game.index;
    onTimeout = () => { $("msg").textContent = "⌛ Süre doldu! Sunucu açıklayınca elenirsin."; };
    drawQuestion(game.question, `Soru ${game.index + 1}/${game.total}`, me.score || 0, async i => {
      $("msg").textContent = "Cevabın alındı… Sunucu açıklayacak 🤞";
      try { await set(ref(db, `answers/${game.index}/${uid}`), { choice: i, at: serverTimestamp() }); }
      catch { $("msg").textContent = "Cevap gönderilemedi (süre dolmuş olabilir)."; }
    });
  }
  $("score").textContent = me.score || 0;
  if (game.status === "reveal") { stopQuestion(); locked = true; paint(game.correct);
    $("msg").textContent = chosen === game.correct ? "✅ Doğru! Bir sonraki soruya geçiyorsun." : "💥 BOOM!"; }
}

/* ---------- bireysel deneme ---------- */
// Kurallar sunucuda (Firebase) denetlenir: bir anda yalnızca sıradaki soru okunabilir,
// doğru cevap gönderilmez; yanlış cevap veya süre bitimi sonrası ilerleme kabul edilmez.
const pRef = () => ref(db, `practice/${uid}`);
async function startSolo() {
  const count = (await get(ref(db, "practiceMeta/count"))).val() || 0;
  if (!count) return alert("Henüz deneme sorusu eklenmemiş.");
  try {
    await remove(ref(db, `practiceTries/${uid}`)).catch(() => {});
    await set(pRef(), { name: savedName, index: 0, score: 0, alive: true, startedAt: serverTimestamp() });
  } catch (e) { return alert("Deneme başlatılamadı: " + e.message); }
  soloStep(count);
}
async function soloStep(count) {
  const p = (await get(pRef())).val();
  if (p.index >= count) return soloEnd(p, count, true);
  const qd = (await get(ref(db, `practiceQuestions/${p.index}`))).val();
  onTimeout = () => soloOut(p, count, "⌛ Süre doldu!");
  drawQuestion({ ...qd, startedAt: p.startedAt }, `Soru ${p.index + 1}/${count}`, p.score, async i => {
    try { await set(ref(db, `practiceTries/${uid}/${p.index}`), { choice: i, at: serverTimestamp() }); }
    catch { return soloOut(p, count, "⌛ Süre doldu!"); }
    try {
      await set(pRef(), { name: p.name, index: p.index + 1, score: p.score + 1, alive: true, startedAt: serverTimestamp() });
      paint(i); $("msg").textContent = "✅ Doğru!"; stopQuestion(); setTimeout(() => soloStep(count), 1100);
    } catch { soloOut(p, count, "❌ Yanlış cevap!"); }
  });
}
async function soloOut(p, count, why) {
  stopQuestion(); $("msg").textContent = why; boom();
  await set(pRef(), { ...p, alive: false }).catch(() => {});
  await saveRecord(p.score);
  setTimeout(() => { $("outWhy").textContent = why; $("outScore").textContent = p.score; $("again").classList.remove("hidden"); show("out"); }, 900);
}
async function soloEnd(p, count) {
  await saveRecord(p.score);
  $("winTitle").textContent = "TÜM SORULAR BİTTİ! 🎉"; $("winText").textContent = `${count} sorunun hepsini bildin!`; $("again2").classList.remove("hidden"); show("win");
}
async function saveRecord(score) {
  if (score <= 0) return;
  const br = ref(db, `practiceBoard/${uid}`), old = (await get(br)).val();
  if (!old || score > old.score) await set(br, { name: savedName, score, at: serverTimestamp() }).catch(() => {});
}
$("again").onclick = $("again2").onclick = () => startSolo();
