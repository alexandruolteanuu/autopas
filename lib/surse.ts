// SURSELE COMENZILOR — de unde vine comanda (`orders.sursa`, migrările 64 și 67).
// Lista din bază (constrângerea `orders_sursa_valori` și `creeaza_comanda_rapida`) trebuie
// să aibă aceleași valori; una nouă se adaugă întâi printr-o migrare.

/** Cele care se pot alege la Comandă rapidă. */
export const SURSE_RAPIDE = [
  { id: "olx", t: "OLX" }, { id: "pieseauto", t: "pieseauto.ro" }, { id: "dezro", t: "dez.ro" },
  { id: "telefon", t: "Telefon" }, { id: "facebook", t: "Facebook" }, { id: "altele", t: "Altele" },
] as const;
export type SursaRapida = (typeof SURSE_RAPIDE)[number]["id"];

export const numeSursa = (s: string) => SURSE_RAPIDE.find((x) => x.id === s)?.t ?? (s === "selfawb" ? "selfAWB" : s);
