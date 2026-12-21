/**
 * Mouvement des enseignants du privé — placement proposé d'un candidat sur un poste, à partir de
 * l'ordre de priorité légal (article R.914-77 du code de l'éducation) et des vœux déclarés.
 * Reconstruit à partir de 3 documents réels (2026-12-21) : les circulaires académie de Nice
 * "mouvement des maîtres contractuels" 1er/2nd degré (rentrée 2026), et la grille de codification
 * nationale des priorités (codes A à E). Voir packages/api/prisma/schema.prisma's "Mouvement des
 * enseignants du privé" section pour le modèle de données correspondant.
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
  /** En jours — départage à code de priorité égal. */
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
}

export interface MouvementAffectationProposee {
  posteId: string;
  candidatureId: string;
  /** Rang global de priorité du candidat au moment du calcul (1 = le plus prioritaire) — pour audit
   * et affichage, ne rejoue jamais le tri lui-même. */
  rangPriorite: number;
}

/**
 * Place chaque candidat sur le premier poste encore libre parmi ses vœux (dans l'ordre déclaré),
 * en traitant les candidats dans l'ordre de priorité global (dictature sérielle) — équivalent exact
 * de la présentation "par poste" des circulaires (pour un poste donné, le candidat retenu est
 * toujours celui de meilleure priorité parmi ceux qui le souhaitent encore), puisque l'ordre de
 * priorité ne dépend pas du poste lui-même, contrairement à un appariement où les postes auraient
 * chacun leurs propres préférences.
 *
 * Un poste `reserveChefEtablissement` n'est jamais proposé. Un avis DEFAVORABLE du chef
 * d'établissement pour un (poste, candidat) exclut ce poste pour ce candidat (il passe à son vœu
 * suivant) — reproduit le refus motivé prévu par les circulaires. `classement` du chef
 * d'établissement n'intervient PAS ici (voir AvisChefEtablissement.classement dans schema.prisma) :
 * une dérogation réelle de la CCMA/CCMI à l'ordre de priorité se corrige à la main sur le résultat
 * (AffectationMouvement.manuel), jamais en ajoutant un critère de tri supplémentaire ici.
 */
export function computeMouvementPlacement(
  postes: MouvementPoste[],
  candidatures: MouvementCandidature[],
  voeux: MouvementVoeu[],
  avis: MouvementAvis[],
): MouvementAffectationProposee[] {
  const posteById = new Map(postes.map((p) => [p.id, p]));

  const defavorablePairs = new Set(avis.filter((a) => a.avis === "DEFAVORABLE").map((a) => `${a.posteId}|${a.candidatureId}`));

  const voeuxParCandidature = new Map<string, MouvementVoeu[]>();
  for (const v of voeux) {
    const liste = voeuxParCandidature.get(v.candidatureId) ?? [];
    liste.push(v);
    voeuxParCandidature.set(v.candidatureId, liste);
  }
  for (const liste of voeuxParCandidature.values()) liste.sort((a, b) => a.rang - b.rang);

  const candidaturesTriees = [...candidatures].sort((a, b) => {
    const ordreA = CODE_PRIORITE_ORDER.indexOf(a.codePriorite);
    const ordreB = CODE_PRIORITE_ORDER.indexOf(b.codePriorite);
    if (ordreA !== ordreB) return ordreA - ordreB;
    return b.ancienneteJours - a.ancienneteJours;
  });

  const postesOccupes = new Set<string>();
  const resultat: MouvementAffectationProposee[] = [];

  candidaturesTriees.forEach((candidature, index) => {
    const mesVoeux = voeuxParCandidature.get(candidature.id) ?? [];
    for (const voeu of mesVoeux) {
      const poste = posteById.get(voeu.posteId);
      if (!poste) continue;
      if (postesOccupes.has(poste.id)) continue;
      if (poste.reserveChefEtablissement) continue;
      if (poste.disciplineCode && candidature.disciplineCode && poste.disciplineCode !== candidature.disciplineCode) continue;
      if (defavorablePairs.has(`${poste.id}|${candidature.id}`)) continue;

      postesOccupes.add(poste.id);
      resultat.push({ posteId: poste.id, candidatureId: candidature.id, rangPriorite: index + 1 });
      return;
    }
  });

  return resultat;
}
