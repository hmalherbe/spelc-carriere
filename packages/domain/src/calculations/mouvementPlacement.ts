/**
 * Mouvement des enseignants du privé — placement proposé d'un candidat sur un ou plusieurs postes, à
 * partir de l'ordre de priorité légal (article R.914-77 du code de l'éducation), des vœux déclarés,
 * du classement du chef d'établissement, et de la quotité horaire. Reconstruit à partir de 3
 * documents réels (2026-12-21) : les circulaires académie de Nice "mouvement des maîtres
 * contractuels" 1er/2nd degré (rentrée 2026), et la grille de codification nationale des priorités
 * (codes A à E). Voir packages/api/prisma/schema.prisma's "Mouvement des enseignants du privé"
 * section pour le modèle de données correspondant.
 *
 * Comme pour l'avancement d'échelon et HC/EXC ailleurs dans l'appli, ceci est une SIMULATION/aide à
 * la décision : le résultat est toujours corrigible à la main (voir AffectationMouvement.manuel),
 * jamais appliqué comme décision finale.
 */

/** Ordre de priorité global — A < B < C < D < E, puis sous-code — exactement la grille de
 * codification nationale fournie (document "Codification Mouvement"). Miroir TypeScript de l'enum
 * Prisma CodePriorite : ne jamais faire diverger les deux listes. */
export const CODE_PRIORITE_ORDER = [
  "A1",
  "A2",
  "A3",
  "A4",
  "A5",
  "B1",
  "B2",
  "B3",
  "B4",
  "C1",
  "C2",
  "C3",
  "D1",
  "D2",
  "D3",
  "E1",
  "E2",
  "E3",
  "E4",
] as const;

export type CodePriorite = (typeof CODE_PRIORITE_ORDER)[number];

/**
 * Quotité horaire de référence (obligation réglementaire de service) déduite de la discipline et du
 * corps — confirmé par l'union (2026-12-21) : 15h pour un agrégé, 18h pour un certifié (valeur par
 * défaut), 20h pour un professeur d'EPS, 36h pour un documentaliste. L'EPS et la documentation
 * l'emportent sur le corps (heures fixes quel que soit le grade) — une simplification assumée : un
 * cas réel qui s'en écarte (ex. agrégé d'EPS) se corrige à la main, cette fonction ne sert qu'à
 * préremplir une valeur par défaut, jamais à la forcer (voir CandidatureMouvement.quotiteReferenceHeures,
 * toujours un champ éditable).
 */
export function inferQuotiteReferenceHeures(disciplineLibelle: string | null, corps: "AGREGE" | "CERTIFIE" | "AUTRE" | null): number {
  const libelle = (disciplineLibelle ?? "").toLowerCase();
  if (libelle.includes("documentation")) return 36;
  if (libelle.includes("physique et sportive") || /\beps\b/.test(libelle)) return 20;
  if (corps === "AGREGE") return 15;
  return 18;
}

export interface MouvementEtablissement {
  id: string;
  latitude: number | null;
  longitude: number | null;
}

export interface MouvementPoste {
  id: string;
  etablissementId: string;
  disciplineCode: string | null;
  /** "réservés pour la nomination d'un chef d'établissement" (texte exact des circulaires) — jamais
   * proposé par l'algorithme à un candidat ordinaire. */
  reserveChefEtablissement: boolean;
  /** Quotité horaire hebdomadaire du poste (en heures) — un poste peut être un service complet
   * (18h, 21h...) ou un complément partiel (6h, 9h...) destiné à se combiner avec d'autres postes
   * pour atteindre la quotité de référence d'un candidat (service partagé entre établissements). */
  quotiteHeures: number;
}

export interface MouvementCandidature {
  id: string;
  codePriorite: CodePriorite;
  /** En jours — départage final, à code de priorité ET classement égaux (ou absents). */
  ancienneteJours: number;
  /** null = pas de vérification de compatibilité disciplinaire pour ce candidat (ex. candidature
   * hors mouvement disciplinaire classique). */
  disciplineCode: string | null;
  /** Obligation réglementaire de service de ce candidat, en heures (voir
   * inferQuotiteReferenceHeures) — le candidat peut obtenir PLUSIEURS postes dont la somme des
   * quotiteHeures ne dépasse jamais cette valeur (jamais un seul poste de force : s'il n'a pas assez
   * de vœux/compléments compatibles, il reste sur une quotité partielle). */
  quotiteReferenceHeures: number;
}

export interface MouvementVoeu {
  candidatureId: string;
  /** 1 à 20 — l'ordre déclaré par le candidat, respecté avant tout autre critère pour SES propres
   * vœux (un candidat n'est jamais placé sur un vœu qu'il préfère moins qu'un autre encore libre). */
  rang: number;
  posteId: string;
}

export type AvisValue = "FAVORABLE" | "DEFAVORABLE";

export interface MouvementAvis {
  posteId: string;
  candidatureId: string;
  avis: AvisValue | null;
  /** Numéro de préférence croissant du chef d'établissement pour CE poste (1 = préféré) — propre à
   * la paire (poste, candidat), jamais une propriété globale du candidat : un même candidat peut
   * être classé différemment par deux chefs d'établissement différents pour deux de ses vœux.
   * Départage à code de priorité égal, AVANT l'ancienneté (confirmé par l'union, 2026-12-21) — ne
   * fait jamais gagner un candidat de code de priorité inférieur : la hiérarchie légale A1-E4 reste
   * absolue, seul l'ordre interne à un même code de priorité en tient compte. */
  classement: number | null;
}

export interface MouvementAffectationProposee {
  posteId: string;
  candidatureId: string;
  /** Rang global de priorité du candidat (code de priorité, puis ancienneté), calculé une seule
   * fois pour tous — pour audit et affichage uniquement, ne détermine pas seul qui obtient quel
   * poste dès qu'un classement de chef d'établissement départage différemment d'un poste à l'autre
   * (voir le doc comment de computeMouvementPlacement). */
  rangPriorite: number;
  /** true si ce poste N'était PAS dans les vœux déclarés du candidat — un complément de service
   * (service partagé) proposé par l'algorithme pour compléter sa quotité de référence, au plus près
   * géographiquement de son (ou ses) autre(s) poste(s) déjà obtenu(s). Toujours false si le candidat
   * a explicitement demandé ce poste. */
  horsVoeu: boolean;
}

function estCompatible(poste: MouvementPoste, candidature: MouvementCandidature, defavorablePairs: Set<string>): boolean {
  if (poste.reserveChefEtablissement) return false;
  if (poste.disciplineCode && candidature.disciplineCode && poste.disciplineCode !== candidature.disciplineCode) return false;
  if (defavorablePairs.has(`${poste.id}|${candidature.id}`)) return false;
  return true;
}

/** Distance à vol d'oiseau en km (formule de Haversine). Infinity si l'une des deux coordonnées (ou
 * les deux) est inconnue — un établissement sans coordonnées reste éligible en complément, il n'est
 * simplement jamais préféré géographiquement à un autre dont la distance est connue. */
function haversineKm(a: MouvementEtablissement | undefined, b: MouvementEtablissement | undefined): number {
  if (!a || !b || a.latitude == null || a.longitude == null || b.latitude == null || b.longitude == null) return Infinity;
  const rayonTerreKm = 6371;
  const dLat = ((b.latitude - a.latitude) * Math.PI) / 180;
  const dLon = ((b.longitude - a.longitude) * Math.PI) / 180;
  const lat1 = (a.latitude * Math.PI) / 180;
  const lat2 = (b.latitude * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * rayonTerreKm * Math.asin(Math.sqrt(h));
}

/**
 * Place chaque candidat sur le(s) meilleur(s) poste(s) encore accessible(s), par "acceptation
 * différée" généralisée (Gale-Shapley, côté candidat proposant), avec une CAPACITÉ côté candidat :
 * un candidat propose d'abord ses vœux déclarés dans l'ordre, en s'arrêtant sur chacun tant que la
 * somme des quotiteHeures qu'il détient déjà ne dépasse pas sa quotiteReferenceHeures (jamais
 * franchie) ; une fois tous ses vœux épuisés, s'il lui manque encore des heures, il complète avec le
 * poste compatible restant qui comble le MIEUX sa quotité (le plus petit écart restant une fois pris
 * — pour limiter les quotités incomplètes, confirmé par l'union, 2026-12-21), la proximité
 * géographique (distance à vol d'oiseau, voir haversineKm) de son ou ses poste(s) déjà obtenu(s) ne
 * départageant qu'à écart égal — un "service partagé" que le candidat n'avait pas demandé en vœu
 * (voir MouvementAffectationProposee.horsVoeu). Un poste libre accepte toute
 * proposition compatible qui tient dans la capacité restante du candidat ; un poste déjà tenu ne
 * change de titulaire que si le nouveau candidat lui est préférable (voir `preferePourPoste`
 * ci-dessous), auquel cas l'ancien titulaire reprend ses propositions là où il les avait laissées
 * (ses heures perdues peuvent le faire repasser en recherche de complément). Termine toujours :
 * chaque (candidat, poste) n'est jamais retenté une seconde fois après un refus ou une taille
 * incompatible, et l'ensemble candidat×poste est fini.
 *
 * Nécessaire dès qu'un poste peut avoir SA PROPRE préférence entre deux candidats de même code de
 * priorité (via `classement`, voir son doc comment) : un simple tri global unique ne peut plus
 * représenter deux chefs d'établissement préférant chacun un candidat différent pour deux postes
 * différents. Quand aucun classement n'est renseigné nulle part et que chaque poste couvre à lui
 * seul la quotité de référence d'un candidat, ce calcul redonne exactement le résultat d'une
 * dictature sérielle simple — c'est une pure généralisation, pas un changement de règle par défaut.
 *
 * Préférence d'un poste entre deux candidats qui le souhaitent : code de priorité légal (A1-E4,
 * JAMAIS franchi par un classement — voir le doc comment de MouvementAvis.classement), puis le
 * classement du chef d'établissement pour CE poste s'il est renseigné pour l'un des deux au moins
 * (un classement renseigné l'emporte sur son absence), puis l'ancienneté décroissante.
 *
 * Un poste `reserveChefEtablissement` n'est jamais proposé. Un avis DEFAVORABLE du chef
 * d'établissement pour un (poste, candidat) exclut ce poste pour ce candidat (il passe à son vœu
 * suivant) — reproduit le refus motivé prévu par les circulaires.
 */
export function computeMouvementPlacement(
  postes: MouvementPoste[],
  candidatures: MouvementCandidature[],
  voeux: MouvementVoeu[],
  avis: MouvementAvis[],
  etablissements: MouvementEtablissement[] = [],
): MouvementAffectationProposee[] {
  const posteById = new Map(postes.map((p) => [p.id, p]));
  const candidatureById = new Map(candidatures.map((c) => [c.id, c]));
  const etablissementById = new Map(etablissements.map((e) => [e.id, e]));

  const defavorablePairs = new Set(avis.filter((a) => a.avis === "DEFAVORABLE").map((a) => `${a.posteId}|${a.candidatureId}`));
  const classementByPair = new Map(avis.filter((a) => a.classement != null).map((a) => [`${a.posteId}|${a.candidatureId}`, a.classement!]));

  const voeuxParCandidature = new Map<string, MouvementVoeu[]>();
  for (const v of voeux) {
    const liste = voeuxParCandidature.get(v.candidatureId) ?? [];
    liste.push(v);
    voeuxParCandidature.set(v.candidatureId, liste);
  }
  for (const liste of voeuxParCandidature.values()) liste.sort((a, b) => a.rang - b.rang);

  // rangPriorite : calculé une seule fois, indépendamment du classement — pour audit/affichage
  // seulement (voir son doc comment), jamais relu par l'algorithme lui-même.
  const candidaturesTriees = [...candidatures].sort((a, b) => {
    const ordreA = CODE_PRIORITE_ORDER.indexOf(a.codePriorite);
    const ordreB = CODE_PRIORITE_ORDER.indexOf(b.codePriorite);
    if (ordreA !== ordreB) return ordreA - ordreB;
    return b.ancienneteJours - a.ancienneteJours;
  });
  const rangPrioriteParCandidature = new Map(candidaturesTriees.map((c, i) => [c.id, i + 1]));

  /** true si le poste `posteId` préfère `candidatId` à `autreCandidatId`. */
  function preferePourPoste(posteId: string, candidatId: string, autreCandidatId: string): boolean {
    const c = candidatureById.get(candidatId)!;
    const autre = candidatureById.get(autreCandidatId)!;
    const ordreC = CODE_PRIORITE_ORDER.indexOf(c.codePriorite);
    const ordreAutre = CODE_PRIORITE_ORDER.indexOf(autre.codePriorite);
    if (ordreC !== ordreAutre) return ordreC < ordreAutre;

    const classC = classementByPair.get(`${posteId}|${candidatId}`);
    const classAutre = classementByPair.get(`${posteId}|${autreCandidatId}`);
    if (classC != null || classAutre != null) {
      if (classC == null) return false; // autre a un classement exprimé, pas c : autre préféré
      if (classAutre == null) return true;
      if (classC !== classAutre) return classC < classAutre;
    }

    return c.ancienneteJours > autre.ancienneteJours;
  }

  const posteDetenuPar = new Map<string, string>(); // posteId -> candidatureId tenant provisoirement le poste
  const horsVoeuByPair = new Map<string, boolean>(); // "posteId|candidatureId" -> complément hors vœu ?
  const heuresDetenues = new Map<string, number>(); // candidatureId -> somme des quotiteHeures détenues
  const postesDetenus = new Map<string, Set<string>>(); // candidatureId -> postes actuellement détenus
  const voeuIndex = new Map<string, number>(); // candidatureId -> curseur de reprise dans ses vœux
  const dejaTente = new Map<string, Set<string>>(); // candidatureId -> postes jamais retentés (refusés ou de taille incompatible)
  const enAttente = new Set(candidatures.map((c) => c.id));

  function heldSet(candidatureId: string): Set<string> {
    let s = postesDetenus.get(candidatureId);
    if (!s) {
      s = new Set();
      postesDetenus.set(candidatureId, s);
    }
    return s;
  }
  function triedSet(candidatureId: string): Set<string> {
    let s = dejaTente.get(candidatureId);
    if (!s) {
      s = new Set();
      dejaTente.set(candidatureId, s);
    }
    return s;
  }
  function heldHours(candidatureId: string): number {
    return heuresDetenues.get(candidatureId) ?? 0;
  }

  /** Distance minimale (km) entre `poste` et n'importe lequel des postes déjà détenus dans `held` —
   * 0 si `held` est vide (aucun point d'ancrage, donc aucune préférence géographique à ce stade). */
  function distanceAuPlusProcheDetenu(poste: MouvementPoste, held: Set<string>): number {
    if (held.size === 0) return 0;
    let min = Infinity;
    for (const posteDetenuId of held) {
      const posteDetenu = posteById.get(posteDetenuId);
      if (!posteDetenu) continue;
      const d = haversineKm(etablissementById.get(poste.etablissementId), etablissementById.get(posteDetenu.etablissementId));
      if (d < min) min = d;
    }
    return min;
  }

  /** Parmi tous les postes compatibles non encore tentés par ce candidat (hors de ses propres
   * vœux, tous épuisés à ce stade) ET qui tiennent dans sa capacité restante, celui qui la comble le
   * MIEUX (le plus petit écart restant une fois pris) l'emporte — pour minimiser les quotités
   * incomplètes, confirmé par l'union (2026-12-21) comme prioritaire sur la proximité géographique,
   * qui ne départage plus qu'à écart égal (puis l'id de poste, pour un résultat déterministe quand
   * aucune coordonnée n'est connue). Un poste trop grand pour la capacité restante n'est jamais
   * sélectionné ici — il reste disponible (jamais marqué tenté) pour un tour ultérieur si cette
   * capacité augmente (le candidat perd un poste ailleurs), plutôt que définitivement écarté. */
  function prochainComplementHorsVoeu(candidature: MouvementCandidature, tried: Set<string>, held: Set<string>, capaciteRestante: number): string | null {
    let meilleur: MouvementPoste | null = null;
    let meilleurEcart = Infinity;
    let meilleureDistance = Infinity;
    for (const poste of postes) {
      if (tried.has(poste.id) || held.has(poste.id)) continue;
      if (!estCompatible(poste, candidature, defavorablePairs)) continue;
      if (poste.quotiteHeures > capaciteRestante) continue;
      const ecart = capaciteRestante - poste.quotiteHeures;
      const d = distanceAuPlusProcheDetenu(poste, held);
      if (ecart < meilleurEcart || (ecart === meilleurEcart && (d < meilleureDistance || (d === meilleureDistance && (!meilleur || poste.id < meilleur.id))))) {
        meilleur = poste;
        meilleurEcart = ecart;
        meilleureDistance = d;
      }
    }
    return meilleur ? meilleur.id : null;
  }

  while (enAttente.size > 0) {
    const candidatureId = enAttente.values().next().value as string;
    enAttente.delete(candidatureId);
    const candidature = candidatureById.get(candidatureId)!;

    const capaciteRestante = candidature.quotiteReferenceHeures - heldHours(candidatureId);
    if (capaciteRestante <= 0) continue; // quota déjà atteint

    const mesVoeux = voeuxParCandidature.get(candidatureId) ?? [];
    const tried = triedSet(candidatureId);
    const held = heldSet(candidatureId);
    let idx = voeuIndex.get(candidatureId) ?? 0;
    let aProgresse = false;

    for (;;) {
      let posteIdATester: string | null = null;
      let horsVoeu = false;

      while (idx < mesVoeux.length) {
        const posteId = mesVoeux[idx].posteId;
        idx++;
        if (tried.has(posteId) || held.has(posteId)) continue;
        posteIdATester = posteId;
        break;
      }
      if (posteIdATester == null) {
        posteIdATester = prochainComplementHorsVoeu(candidature, tried, held, capaciteRestante);
        horsVoeu = posteIdATester != null;
      }
      if (posteIdATester == null) break; // plus rien à tenter pour ce candidat

      const poste = posteById.get(posteIdATester);
      tried.add(posteIdATester);
      if (!poste || !estCompatible(poste, candidature, defavorablePairs)) continue;
      if (poste.quotiteHeures > capaciteRestante) continue; // ne dépasse jamais la quotité de référence

      const detenteurActuel = posteDetenuPar.get(posteIdATester);
      if (!detenteurActuel) {
        posteDetenuPar.set(posteIdATester, candidatureId);
        horsVoeuByPair.set(`${posteIdATester}|${candidatureId}`, horsVoeu);
        held.add(posteIdATester);
        heuresDetenues.set(candidatureId, heldHours(candidatureId) + poste.quotiteHeures);
        aProgresse = true;
        break;
      }
      if (preferePourPoste(posteIdATester, candidatureId, detenteurActuel)) {
        posteDetenuPar.set(posteIdATester, candidatureId);
        horsVoeuByPair.set(`${posteIdATester}|${candidatureId}`, horsVoeu);
        held.add(posteIdATester);
        heuresDetenues.set(candidatureId, heldHours(candidatureId) + poste.quotiteHeures);
        aProgresse = true;

        const ancienHeld = heldSet(detenteurActuel);
        ancienHeld.delete(posteIdATester);
        heuresDetenues.set(detenteurActuel, heldHours(detenteurActuel) - poste.quotiteHeures);
        enAttente.add(detenteurActuel); // reprend ses propositions là où il les avait laissées
        break;
      }
      // Rejeté par ce poste — déjà marqué tenté, essaie l'item suivant dans ce même tour.
    }

    voeuIndex.set(candidatureId, idx);
    if (aProgresse && candidature.quotiteReferenceHeures - heldHours(candidatureId) > 0) {
      enAttente.add(candidatureId); // encore de la capacité à combler
    }
  }

  const resultat: MouvementAffectationProposee[] = [];
  for (const [posteId, candidatureId] of posteDetenuPar) {
    resultat.push({
      posteId,
      candidatureId,
      rangPriorite: rangPrioriteParCandidature.get(candidatureId)!,
      horsVoeu: horsVoeuByPair.get(`${posteId}|${candidatureId}`) ?? false,
    });
  }
  return resultat;
}
