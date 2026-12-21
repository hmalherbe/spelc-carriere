/**
 * Mouvement des enseignants du privé — placement proposé d'un candidat sur un poste, à partir de
 * l'ordre de priorité légal (article R.914-77 du code de l'éducation), des vœux déclarés, et du
 * classement du chef d'établissement. Reconstruit à partir de 3 documents réels (2026-12-21) : les
 * circulaires académie de Nice "mouvement des maîtres contractuels" 1er/2nd degré (rentrée 2026), et
 * la grille de codification nationale des priorités (codes A à E). Voir
 * packages/api/prisma/schema.prisma's "Mouvement des enseignants du privé" section pour le modèle
 * de données correspondant.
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

export interface MouvementPoste {
  id: string;
  disciplineCode: string | null;
  /** "réservés pour la nomination d'un chef d'établissement" (texte exact des circulaires) — jamais
   * proposé par l'algorithme à un candidat ordinaire. */
  reserveChefEtablissement: boolean;
}

export interface MouvementCandidature {
  id: string;
  codePriorite: CodePriorite;
  /** En jours — départage final, à code de priorité ET classement égaux (ou absents). */
  ancienneteJours: number;
  /** null = pas de vérification de compatibilité disciplinaire pour ce candidat (ex. candidature
   * hors mouvement disciplinaire classique). */
  disciplineCode: string | null;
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
}

function estCompatible(poste: MouvementPoste, candidature: MouvementCandidature, defavorablePairs: Set<string>): boolean {
  if (poste.reserveChefEtablissement) return false;
  if (poste.disciplineCode && candidature.disciplineCode && poste.disciplineCode !== candidature.disciplineCode) return false;
  if (defavorablePairs.has(`${poste.id}|${candidature.id}`)) return false;
  return true;
}

/**
 * Place chaque candidat sur le meilleur poste encore accessible parmi ses vœux (dans l'ordre
 * déclaré), par "acceptation différée" (algorithme de Gale-Shapley, côté candidat proposant) :
 * chaque candidat non encore placé propose son vœu le mieux classé pas encore essayé ; un poste
 * libre accepte toute proposition compatible ; un poste déjà tenu ne change de titulaire que si le
 * nouveau candidat lui est préférable (voir `preferePourPoste` ci-dessous), auquel cas l'ancien
 * titulaire reprend ses propositions là où il les avait laissées. Termine toujours (chaque
 * proposition avance irréversiblement dans la liste de vœux, finie, du candidat qui la fait).
 *
 * Nécessaire dès qu'un poste peut avoir SA PROPRE préférence entre deux candidats de même code de
 * priorité (via `classement`, voir son doc comment) : un simple tri global unique ne peut plus
 * représenter deux chefs d'établissement préférant chacun un candidat différent pour deux postes
 * différents. Quand aucun classement n'est renseigné nulle part, chaque poste partage la même
 * préférence (code de priorité puis ancienneté) et ce calcul redonne exactement le résultat d'une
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
): MouvementAffectationProposee[] {
  const posteById = new Map(postes.map((p) => [p.id, p]));
  const candidatureById = new Map(candidatures.map((c) => [c.id, c]));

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
  const prochainVoeuIndex = new Map<string, number>();
  const enAttente = new Set(candidatures.map((c) => c.id));

  while (enAttente.size > 0) {
    const candidatureId = enAttente.values().next().value as string;
    enAttente.delete(candidatureId);
    const candidature = candidatureById.get(candidatureId)!;
    const mesVoeux = voeuxParCandidature.get(candidatureId) ?? [];

    let idx = prochainVoeuIndex.get(candidatureId) ?? 0;
    while (idx < mesVoeux.length) {
      const posteId = mesVoeux[idx].posteId;
      idx++;
      const poste = posteById.get(posteId);
      if (!poste || !estCompatible(poste, candidature, defavorablePairs)) continue;

      const detenteurActuel = posteDetenuPar.get(posteId);
      if (!detenteurActuel) {
        posteDetenuPar.set(posteId, candidatureId);
        break;
      }
      if (preferePourPoste(posteId, candidatureId, detenteurActuel)) {
        posteDetenuPar.set(posteId, candidatureId);
        enAttente.add(detenteurActuel); // reprend ses propositions là où il les avait laissées
        break;
      }
      // Rejeté par ce poste — essaie le vœu suivant.
    }
    prochainVoeuIndex.set(candidatureId, idx);
  }

  const resultat: MouvementAffectationProposee[] = [];
  for (const [posteId, candidatureId] of posteDetenuPar) {
    resultat.push({ posteId, candidatureId, rangPriorite: rangPrioriteParCandidature.get(candidatureId)! });
  }
  return resultat;
}
