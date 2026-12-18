const el = (id) => document.getElementById(id);
const MODURI = { observare: "observare (doar citește)", un_click: "ofertare cu un click", automat: "automat" };
async function deseneaza() {
  const s = await chrome.storage.local.get();
  el("punct").className = `punct ${s.culoare ?? ""}`;
  el("stare").textContent = s.pornit ? "Pornită" : "Oprită";
  el("mesaj").textContent = s.token ? s.mesaj ?? "" : "Puneți tokenul în Opțiuni.";
  el("mod").textContent = MODURI[s.mod] ?? "—";
  el("ultima").textContent = s.ultima ? new Date(s.ultima).toLocaleTimeString("ro-RO", { hour: "2-digit", minute: "2-digit" }) : "—";
  el("buton").textContent = s.pornit ? "Oprește" : "Pornește";
  el("buton").disabled = !s.token;
  el("buton").onclick = () => chrome.runtime.sendMessage({ ce: s.pornit ? "opreste" : "porneste" });
}
el("optiuni").onclick = () => chrome.runtime.openOptionsPage();
chrome.storage.onChanged.addListener(deseneaza);
deseneaza();
