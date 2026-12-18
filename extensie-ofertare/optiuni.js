const el = (id) => document.getElementById(id);
chrome.storage.local.get(["site", "token"]).then((s) => {
  el("site").value = s.site || "https://autopas-dezmembrari.ro";
  el("token").placeholder = s.token ? "salvat — completați doar ca să-l schimbați" : "pa_…";
});
el("salveaza").onclick = async () => {
  const site = el("site").value.trim().replace(/\/+$/, ""), token = el("token").value.trim();
  const permise = chrome.runtime.getManifest().host_permissions.map((x) => x.replace(/\/\*$/, ""));
  // Tokenul nu pleacă spre altă adresă decât cea pentru care extensia are voie.
  if (!permise.includes(site) || site.includes("pieseauto.ro")) { el("raspuns").textContent = "Adresa trebuie să fie https://autopas-dezmembrari.ro"; return; }
  if (token && !/^pa_[0-9a-f]{64}$/.test(token)) { el("raspuns").textContent = "Tokenul nu e copiat întreg (începe cu pa_)."; return; }
  await chrome.storage.local.set({ site, ...(token ? { token } : {}) });
  el("raspuns").textContent = "Se verifică…";
  const r = await chrome.runtime.sendMessage({ ce: "proba" });
  el("raspuns").textContent = r?.ok ? `✓ Legată de site ca „${r.nume}”. Deschideți extensia și apăsați Pornește.` : `Nu merge: ${r?.eroare ?? "fără răspuns"}`;
  if (r?.ok) el("token").value = "";
};
