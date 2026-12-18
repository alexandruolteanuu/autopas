// ============================================================
// CITIREA PAGINILOR pieseauto.ro — singurul loc care știe cum arată HTML-ul lor.
//
// Se injectează în tabul de lucru și CITEȘTE documentul: nu completează, nu trimite, nu citește cookie-uri.
// Apasă într-un singur loc, `formular()`: deschide formularul „Propune ofertă” ca să-i vadă câmpurile; nu apasă „Adaugă oferta”. Selectorii vin din paginile salvate la 18 decembrie 2026 (docs/pieseauto-ofertare.md);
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

  globalThis.AutopasParser = {
    stare, lista, cerere, formular,
    /** Tot ce trebuie fundalului, dintr-o singură trecere. */
    citeste(doc, adresa, cod) {
      const s = stare(doc, cod);
      return { stare: s, cod, titlu: text(doc.querySelector("title")).slice(0, 120),
        ...(s === "lista" ? lista(doc) : {}), ...(s === "cerere" ? { cerere: cerere(doc, adresa) } : {}) };
    },
  };
})();
