// ============================================================
// CITIREA PAGINILOR pieseauto.ro — singurul loc care știe cum arată HTML-ul lor.
//
// Se injectează în tabul de lucru. Nu citește cookie-uri și nu ocolește nicio verificare.
//   citeste()    doar citește
//   formular()   deschide „Propune ofertă” ca să-i vadă câmpurile; nu completează, nu trimite
//   completeaza()  completează oferta aleasă de om în panou și recitește câmpurile; NU trimite
//   apasa()      apasă „Adaugă oferta”. Se cheamă numai după ce site-ul a dat voie (fundal.js) Selectorii vin din paginile salvate la 18 decembrie 2026 (docs/pieseauto-ofertare.md);
// testul: scripts/verifica-extensie.mjs.
// ============================================================
(() => {
  const text = (el) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
  const primul = (s, re) => (s.match(re)?.[1] ?? "").trim() || null;
  const ADRESA = /^https:\/\/www\.pieseauto\.ro\/cereri-piese-auto\/[^?#]*-(\d{5,12})\.html/;
  const idDin = (u) => Number(primul(u ?? "", ADRESA)) || null;

  /** Ce fel de pagină e. Orice nu recunoaștem e „necunoscut”, niciodată presupus bun. */
  function stare(doc, cod = 0) {
    const titlu = text(doc.querySelector("title")).toLowerCase();
    const corp = text(doc.body).slice(0, 4000).toLowerCase();
    const aNostra = !!doc.querySelector(".cr-listing-group, .cr-listing-items-wrap, h1 .cr-title");
    if (!aNostra && (doc.querySelector('iframe[src*="captcha"], iframe[src*="challenges.cloudflare"], .g-recaptcha, .h-captcha, .cf-turnstile, #challenge-form')
        || /just a moment|un moment|verific[aă]m (browser|dac[aă])|attention required|access denied|^sorry/.test(titlu)
        || /verific[aă]m browser|nu sunte[tț]i robot|nu e[sș]ti robot|are you (a )?human|unusual traffic/.test(corp)))
      return "verificare";
    if (cod === 403 || cod === 429) return "blocat";
    if (cod === 404 || cod === 410) return "negasita";
    if (cod >= 400) return "eroare_http";
    // Contul logat are mereu linkul de ieșire; parola apare doar pe pagina de autentificare.
    if (!doc.querySelector('a[href*="action=logout"]')) return doc.querySelector('input[type="password"]') || aNostra ? "delogat" : "necunoscut";
    if (doc.querySelector("h1 .cr-title")) return "cerere";
    if (doc.querySelector(".cr-listing-group")) return "lista";
    if (doc.querySelector(".cr-listing-items-wrap") && corp.includes("nu sunt rezultate")) return "lista_goala";
    return "necunoscut";
  }

  const anDin = (s) => Number(primul(s, /\b((?:19[5-9]|20[0-4])\d)\b/)) || null;

  /** Lista: un rând = o cerere (o piesă). Cererile aceluiași grup au același `grup_id`. */
  function lista(doc) {
    const cereri = [];
    for (const g of doc.querySelectorAll(".cr-listing-group")) {
      const masina = text(g.querySelector(".cr-listing-group__car"));
      const data = text(g.querySelector(".cr-listing-group__date"));
      for (const c of g.querySelectorAll(".cr-item[data-cerere-id]")) {
        const a = c.querySelector("a[href]"), url = primul(a?.href ?? "", /^([^?#]+)/), id = Number(c.dataset.cerereId);
        if (!id || idDin(url) !== id) continue;              // rând pe care nu-l înțelegem: nu ghicim
        cereri.push({ id, url, grup_id: c.dataset.groupId || String(id), titlu: text(c.querySelector(".cr-item-title")),
          masina_text: masina, an: anDin(masina.split(",")[0]) ?? anDin(masina), data_lista: data,
          nr_oferte: Number(primul(text(c.querySelector(".cr-item-nroffers")), /\((\d+)/)) || 0 });
      }
    }
    return { cereri, randuri: doc.querySelectorAll(".cr-listing-group").length };
  }

  /** Pagina unei cereri. Nimic despre cumpărător (nici codul lui din linkuri). */
  function cerere(doc, adresa) {
    const id = idDin(adresa);
    const titlu = text(doc.querySelector("h1 .cr-title"));
    if (!id || !titlu) return null;
    const car = doc.querySelector("h1 .cr-car");
    const masina = text(car).replace(/^pentru\s+/i, "").replace(/\s+,/g, ",");
    const numeMasina = text(car?.querySelector("a")) || masina.split(",")[0].trim();
    // Marca vine din firul de navigare („Cereri piese Ford”), ca „Land Rover” să nu devină „Land”.
    const fir = [...doc.querySelectorAll(".pa-breadcrumb li a")].find((a) => /\/cereri-piese-auto\/[a-z0-9-]+\/$/.test(a.href.split("?")[0]));
    const marca = text(fir).replace(/^Cereri piese\s+/i, "") || null;
    const model = marca && numeMasina.toLowerCase().startsWith(marca.toLowerCase() + " ") ? numeMasina.slice(marca.length + 1).trim() : null;
    const altele = text(doc.querySelector(".cr-others"));
    const misc = [...doc.querySelectorAll(".cr-misc li")].map(text).filter(Boolean);
    const tip = misc.find((t) => /^caut\b/i.test(t)) ?? null;
    const loc = misc.filter((t) => t !== tip).at(-1) ?? "";
    const oras = loc.split(",")[0].trim() || null;
    return {
      id, titlu, masina_text: masina, marca, model,
      an: Number(primul(masina, /\ban\s+(\d{4})\b/i)) || null,
      motorizare: primul(masina, /,\s*motor\s+(.+?)(?=,\s*varianta\s|$)/i),
      caroserie: primul(masina, /,\s*varianta\s+(.+)$/i),
      vin: primul(altele, /serie\s+[sșş]asiu:\s*([A-Za-z0-9]{5,20})/i)?.toUpperCase() ?? null,
      descriere: text(doc.querySelector(".cr-description")) || null,
      tip_dorit: tip, oras, judet: primul(loc, /jude[tțţ]ul\s+(.+)$/i) ?? (/^bucure[sșş]ti/i.test(loc) ? "București" : null),
      categorie_pieseauto: text(doc.querySelector(".cr-head__left-bottom .bottom-item > a")) || null,
      nr_oferte: doc.querySelectorAll(".cr-messages .msg-item-wrap.make_offer.msg-level-0").length,
      activa: !!doc.querySelector(".cr-status.is-active"),
    };
  }

  const astept = (ms) => new Promise((r) => setTimeout(r, ms));
  async function apare(ce, ms = 12_000) { for (const sf = Date.now() + ms; Date.now() < sf; await astept(300)) { const x = ce(); if (x) return x; } return null; }
  const seVede = (el) => !!el && el.getClientRects().length > 0;
  /** HTML-ul unei bucăți, fără valorile ascunse lungi (chei de sesiune), telefoane și adrese de e-mail. */
  function curata(el) {
    const c = el.cloneNode(true);
    for (const i of c.querySelectorAll('input[type="hidden"]')) if ((i.getAttribute("value") ?? "").length > 20) i.setAttribute("value", "…");
    return c.outerHTML.replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "…@…").replace(/(?:\+?40|\b0)7\d{2}[\s.-]?\d{3}[\s.-]?\d{3}\b/g, "07…").slice(0, 200_000);
  }
  /** Deschide formularul de ofertă și fereastra „Oferează cu un anunț”, le citește și atât. Nimic nu se trimite. */
  async function formular(doc) {
    const buton = doc.querySelector('.cr-status-actions .btn[data-form_type="make_offer"]');
    if (!buton) return { formular: null, alegere: null };
    const loc = doc.getElementById(buton.dataset.form_container_id);
    buton.click();
    if (!loc || !(await apare(() => loc.querySelector("input:not([type=hidden]), textarea, select")))) return { formular: null, alegere: null };
    await astept(1000);
    const rez = { formular: curata(loc), alegere: null };
    const anunt = [...loc.querySelectorAll("a, button, span, div")].filter((e) => seVede(e) && /^ofer(t)?eaz[aă] cu (un )?anun[tțţ]/i.test(text(e))).at(-1);
    const deTrimis = anunt?.closest('button[type="submit"], button:not([type]), input[type="submit"]');
    if (!anunt || deTrimis) return rez;
    const inainte = new Set([...doc.querySelectorAll("body *")].filter(seVede));
    anunt.click();
    await astept(5000);
    const noi = [...doc.querySelectorAll("body *")].filter((e) => seVede(e) && !inainte.has(e));
    const varf = noi.filter((e) => !noi.includes(e.parentElement)).sort((a, b) => b.outerHTML.length - a.outerHTML.length)[0];
    if (varf) rez.alegere = curata(varf);
    return rez;
  }

  // ---------- Oferta ----------
  const simplu = (s) => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const FORM = "form.cr-msg-form.make_offer";
  const erori = (loc) => [...loc.querySelectorAll('.form-err, [class*="js-err"]')].map(text).filter(Boolean).join("; ");
  function pune(el, v) { el.focus(); el.value = v; for (const e of ["input", "change", "blur"]) el.dispatchEvent(new Event(e, { bubbles: true })); }
  const campuri = (f) => ({ desc: f.querySelector(".js-input-desc")?.value.trim(), pret: f.querySelector(".js-input-price")?.value, moneda: f.querySelector(".js-input-currency")?.value,
    um: f.querySelector(".js-input-um")?.value, fel: f.querySelector('[name="new_sh"]:checked')?.value, disponibil: f.querySelector('[name="availability"]:checked')?.value });
  /** `null` = formularul e exact oferta cerută; altfel ce nu se potrivește. Se verifică de două ori: după completare și la apăsare. */
  function gresit(doc, o) {
    const toate = doc.querySelectorAll(FORM), f = toate[0], b = f?.querySelector(".js-submit-btn");
    if (toate.length !== 1 || !b) return "formularul nu e cel știut";
    if (Number(b.dataset.cerere_id) !== o.cerere_id || b.dataset.form_type !== "make_offer") return "formularul e al altei cereri";
    if (f.querySelectorAll(".js-group-item").length !== 1) return "oferta are mai multe piese decât trebuie";
    const c = campuri(f);
    if (!c.desc) return "titlul piesei e gol";
    if (Number(c.pret) !== o.pret || c.moneda !== "41") return `prețul din formular e ${c.pret || "gol"}, nu ${o.pret} lei`;
    if (c.um !== String(o.um) || c.fel !== "2" || c.disponibil !== "1") return "unitatea, „second hand” sau „în stoc” nu s-au bifat";
    return null;
  }
  /** Alege anunțul nostru în fereastra „Ofertează cu un anunț”: după ID; fără ID, doar un singur anunț cu exact același titlu. */
  async function alegeAnuntul(doc, f, o) {
    const deschide = f.querySelector("button.imu_choose_prod");
    if (!deschide || deschide.type === "submit") return false;
    deschide.click();
    const fer = await apare(() => [...doc.querySelectorAll(".pa-lightbox-wrap")].find((x) => seVede(x) && x.querySelector(".js-imu-prod-input")), 8000);
    if (!fer) return false;
    const inchide = () => fer.querySelector(".js-close")?.click();
    await astept(2500);                                              // prima căutare o fac ei singuri
    const camp = fer.querySelector(".js-imu-prod-input"), cauta = fer.querySelector(".js-imu-prod-submit");
    if (!camp || !cauta) { inchide(); return false; }
    for (const x of fer.querySelectorAll(".js-item")) x.setAttribute("data-autopas-vechi", "1");
    pune(camp, o.anunt ?? o.titlu); cauta.click();
    const ale = () => [...fer.querySelectorAll(".js-item:not([data-autopas-vechi])")].filter((x) => o.anunt ? x.dataset.project_id === o.anunt : simplu(x.dataset.title) === simplu(o.titlu));
    await apare(() => ale().length, 10_000);
    const gasite = ale(), buton = gasite.length === 1 ? gasite[0].querySelector(".js-use-for-offer") : null;
    if (!buton || buton.type === "submit") { inchide(); return false; }
    buton.click();
    await apare(() => f.querySelector(".js-input-desc")?.value || !seVede(fer), 10_000);
    await astept(2500);                                              // pozele anunțului
    if (seVede(fer)) inchide();
    return true;
  }
  async function completeaza(doc, o) {
    const nu = (motiv) => ({ ok: false, motiv });
    const c = cerere(doc, doc.location.href);
    if (c?.id !== o.cerere_id) return nu("pagina nu e a cererii");
    if (!c.activa) return nu("cererea nu mai e activă pe pieseauto.ro");
    const buton = doc.querySelector('.cr-status-actions .btn[data-form_type="make_offer"]');
    if (!buton) return nu("cererea nu mai primește oferte de la noi");
    buton.click();
    const f = await apare(() => doc.querySelector(FORM));
    if (!f) return nu("formularul de ofertă nu s-a deschis");
    await astept(1000);
    // Banii: azi o ofertă costă 0 credite. Orice alt cost sau o pagină care nu-l mai spune = nu trimitem.
    const cost = [...(f.closest(".cr-msg-form-wrap") ?? f).querySelectorAll("script")].map((s) => primul(s.textContent, /MSG_CREDITS_COST\s*=\s*'?(\d+)/)).filter((x) => x !== null).at(-1);
    if (cost !== "0") return nu(cost ? `oferta ar costa ${cost} credite` : "nu se vede dacă oferta costă credite");
    const anunt = await alegeAnuntul(doc, f, o);
    const g = (s) => f.querySelector(s);
    if (!g(".js-input-desc") || !g(".js-input-price") || !g(".js-input-currency") || !g(".js-input-um") || !g('[name="new_sh"][value="2"]') || !g('[name="availability"][value="1"]')) return nu("lipsesc câmpuri din formular");
    if (simplu(g(".js-input-desc").value) !== simplu(o.titlu)) pune(g(".js-input-desc"), o.titlu);
    pune(g(".js-input-price"), String(o.pret)); pune(g(".js-input-currency"), "41"); pune(g(".js-input-um"), String(o.um));
    if (g(".js-input-comment")) pune(g(".js-input-comment"), o.nota);
    g('[name="new_sh"][value="2"]').click(); g('[name="availability"][value="1"]').click();
    await astept(1000);
    const motiv = gresit(doc, o);
    return motiv ? nu(motiv) : { ok: true, anunt };
  }
  /** Apasă o singură dată. `esuata` numai dacă formularul lor a rămas pe loc și a arătat o eroare. */
  async function apasa(doc, o) {
    const motiv = gresit(doc, o);
    if (motiv) return { rezultat: "esuata", mesaj: motiv };
    const f = doc.querySelector(FORM), b = f.querySelector(".js-submit-btn");
    if (b.hasAttribute("data-autopas-apasat")) return { rezultat: "de_verificat", mesaj: "butonul fusese deja apăsat" };
    b.setAttribute("data-autopas-apasat", "1");
    b.click();
    await apare(() => !f.isConnected || !seVede(f) || erori(f), 20_000);
    await astept(1500);
    const e = f.isConnected && seVede(f) ? erori(f) : "";
    const loc = doc.querySelector(".cr-msg-form-wrap");
    return { rezultat: e ? "esuata" : "apasat", mesaj: e ? `pieseauto.ro: ${e}` : null, pagina: loc ? curata(loc).slice(0, 60_000) : null };
  }
  /** După reîncărcare: oferta noastră se vede pe pagina cererii? */
  const seVedeOferta = (doc, o) => [...doc.querySelectorAll(".cr-messages .msg-item-wrap.make_offer")].some((m) => simplu(text(m)).includes(simplu(o.titlu)) && text(m).replace(/[.\s]/g, "").includes(String(o.pret)));

  globalThis.AutopasParser = {
    stare, lista, cerere, formular, completeaza, apasa, seVedeOferta,
    /** Tot ce trebuie fundalului, dintr-o singură trecere. */
    citeste(doc, adresa, cod) {
      const s = stare(doc, cod);
      return { stare: s, cod, titlu: text(doc.querySelector("title")).slice(0, 120),
        ...(s === "lista" ? lista(doc) : {}), ...(s === "cerere" ? { cerere: cerere(doc, adresa) } : {}) };
    },
  };
})();
