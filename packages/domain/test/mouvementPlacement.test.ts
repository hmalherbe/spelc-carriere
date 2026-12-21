import { describe, expect, it } from "vitest";
import { computeMouvementPlacement, type MouvementAvis, type MouvementCandidature, type MouvementPoste, type MouvementVoeu } from "../src/calculations/mouvementPlacement.js";

function poste(id: string, overrides: Partial<MouvementPoste> = {}): MouvementPoste {
  return { id, disciplineCode: null, reserveChefEtablissement: false, ...overrides };
}

function candidature(id: string, overrides: Partial<MouvementCandidature> = {}): MouvementCandidature {
  return { id, codePriorite: "B2", ancienneteJours: 0, disciplineCode: null, ...overrides };
}

function avisPair(posteId: string, candidatureId: string, overrides: Partial<MouvementAvis> = {}): MouvementAvis {
  return { posteId, candidatureId, avis: null, classement: null, ...overrides };
}

describe("computeMouvementPlacement", () => {
  it("places the single candidate who wants the single poste", () => {
    const result = computeMouvementPlacement([poste("P1")], [candidature("C1")], [{ candidatureId: "C1", rang: 1, posteId: "P1" }], []);
    expect(result).toEqual([{ posteId: "P1", candidatureId: "C1", rangPriorite: 1 }]);
  });

  it("gives the poste to the candidate with the better (lower) code de priorité, regardless of ancienneté", () => {
    const result = computeMouvementPlacement(
      [poste("P1")],
      [candidature("C_A2", { codePriorite: "A2", ancienneteJours: 10 }), candidature("C_B1", { codePriorite: "B1", ancienneteJours: 9000 })],
      [
        { candidatureId: "C_A2", rang: 1, posteId: "P1" },
        { candidatureId: "C_B1", rang: 1, posteId: "P1" },
      ],
      [],
    );
    expect(result).toEqual([{ posteId: "P1", candidatureId: "C_A2", rangPriorite: 1 }]);
  });

  it("breaks a tie on the same code de priorité by ancienneté, highest first, when no classement is given", () => {
    const result = computeMouvementPlacement(
      [poste("P1")],
      [candidature("C_jeune", { codePriorite: "B2", ancienneteJours: 100 }), candidature("C_ancien", { codePriorite: "B2", ancienneteJours: 5000 })],
      [
        { candidatureId: "C_jeune", rang: 1, posteId: "P1" },
        { candidatureId: "C_ancien", rang: 1, posteId: "P1" },
      ],
      [],
    );
    expect(result).toEqual([{ posteId: "P1", candidatureId: "C_ancien", rangPriorite: 1 }]);
  });

  it("falls back to a candidate's next vœu once their first choice is already taken by a higher-priority candidate", () => {
    const voeux: MouvementVoeu[] = [
      { candidatureId: "C_A1", rang: 1, posteId: "P1" },
      { candidatureId: "C_B1", rang: 1, posteId: "P1" },
      { candidatureId: "C_B1", rang: 2, posteId: "P2" },
    ];
    const result = computeMouvementPlacement(
      [poste("P1"), poste("P2")],
      [candidature("C_A1", { codePriorite: "A1" }), candidature("C_B1", { codePriorite: "B1" })],
      voeux,
      [],
    );
    expect(result).toContainEqual({ posteId: "P1", candidatureId: "C_A1", rangPriorite: 1 });
    expect(result).toContainEqual({ posteId: "P2", candidatureId: "C_B1", rangPriorite: 2 });
  });

  it("never proposes a poste marked réservé pour la nomination d'un chef d'établissement", () => {
    const result = computeMouvementPlacement(
      [poste("P1", { reserveChefEtablissement: true })],
      [candidature("C1")],
      [{ candidatureId: "C1", rang: 1, posteId: "P1" }],
      [],
    );
    expect(result).toEqual([]);
  });

  it("excludes a (poste, candidat) pair the chef d'établissement gave a DEFAVORABLE avis to, letting the candidate fall through to their next vœu", () => {
    const avis: MouvementAvis[] = [avisPair("P1", "C1", { avis: "DEFAVORABLE" })];
    const result = computeMouvementPlacement(
      [poste("P1"), poste("P2")],
      [candidature("C1")],
      [
        { candidatureId: "C1", rang: 1, posteId: "P1" },
        { candidatureId: "C1", rang: 2, posteId: "P2" },
      ],
      avis,
    );
    expect(result).toEqual([{ posteId: "P2", candidatureId: "C1", rangPriorite: 1 }]);
  });

  it("never matches a candidate to a poste of a different discipline when both are known", () => {
    const result = computeMouvementPlacement(
      [poste("P1", { disciplineCode: "0100" })],
      [candidature("C1", { disciplineCode: "0200" })],
      [{ candidatureId: "C1", rang: 1, posteId: "P1" }],
      [],
    );
    expect(result).toEqual([]);
  });

  it("leaves a poste unfilled when every candidate who wished for it is excluded (not an error)", () => {
    const result = computeMouvementPlacement(
      [poste("P1", { reserveChefEtablissement: true })],
      [candidature("C1"), candidature("C2")],
      [
        { candidatureId: "C1", rang: 1, posteId: "P1" },
        { candidatureId: "C2", rang: 1, posteId: "P1" },
      ],
      [],
    );
    expect(result).toEqual([]);
  });

  describe("classement du chef d'établissement", () => {
    it("départage avant l'ancienneté, à code de priorité égal", () => {
      // C_jeune a moins d'ancienneté que C_ancien, mais le chef d'établissement le classe en
      // premier pour ce poste (classement 1 < 2) — doit l'emporter malgré l'ancienneté inférieure.
      const avis: MouvementAvis[] = [avisPair("P1", "C_jeune", { classement: 1 }), avisPair("P1", "C_ancien", { classement: 2 })];
      const result = computeMouvementPlacement(
        [poste("P1")],
        [candidature("C_jeune", { codePriorite: "B2", ancienneteJours: 100 }), candidature("C_ancien", { codePriorite: "B2", ancienneteJours: 5000 })],
        [
          { candidatureId: "C_jeune", rang: 1, posteId: "P1" },
          { candidatureId: "C_ancien", rang: 1, posteId: "P1" },
        ],
        avis,
      );
      expect(result).toEqual([{ posteId: "P1", candidatureId: "C_jeune", rangPriorite: 2 }]);
    });

    it("ne fait jamais gagner un candidat de code de priorité inférieur, même très bien classé par le chef", () => {
      const avis: MouvementAvis[] = [avisPair("P1", "C_B1", { classement: 1 })];
      const result = computeMouvementPlacement(
        [poste("P1")],
        [candidature("C_A2", { codePriorite: "A2" }), candidature("C_B1", { codePriorite: "B1" })],
        [
          { candidatureId: "C_A2", rang: 1, posteId: "P1" },
          { candidatureId: "C_B1", rang: 1, posteId: "P1" },
        ],
        avis,
      );
      expect(result).toEqual([{ posteId: "P1", candidatureId: "C_A2", rangPriorite: 1 }]);
    });

    it("un classement renseigné l'emporte sur son absence (même code de priorité)", () => {
      const avis: MouvementAvis[] = [avisPair("P1", "C_classe", { classement: 5 })];
      const result = computeMouvementPlacement(
        [poste("P1")],
        [candidature("C_classe", { ancienneteJours: 10 }), candidature("C_sans_classement", { ancienneteJours: 9000 })],
        [
          { candidatureId: "C_classe", rang: 1, posteId: "P1" },
          { candidatureId: "C_sans_classement", rang: 1, posteId: "P1" },
        ],
        avis,
      );
      // rangPriorite reflète le rang global par ancienneté (indépendant du classement, voir son doc
      // comment) : C_sans_classement a bien plus d'ancienneté, donc un meilleur rangPriorite — mais
      // c'est C_classe qui obtient le poste, le classement l'ayant emporté.
      expect(result).toEqual([{ posteId: "P1", candidatureId: "C_classe", rangPriorite: 2 }]);
    });

    it("une dérogation sur un poste peut déplacer en cascade un candidat déjà provisoirement retenu ailleurs (aucun tri global ne peut remplacer ce calcul)", () => {
      // C_X (le plus ancien) prend d'abord P1 (son 1er vœu). Le chef de P1 préfère pourtant C_Y
      // (classement 1 contre 2) malgré son ancienneté inférieure : C_Y évince C_X de P1. C_X se
      // reporte alors sur son 2e vœu, P2, où son ancienneté (300 j) l'emporte sur celle de C_Z
      // (100 j, sans classement exprimé sur P2) — qui se retrouve donc non placé. Sans tenir compte
      // du classement de P1, un simple tri global aurait laissé C_X sur P1 et jamais déclenché ce
      // report en cascade sur P2.
      const avis: MouvementAvis[] = [avisPair("P1", "C_Y", { classement: 1 }), avisPair("P1", "C_X", { classement: 2 })];
      const result = computeMouvementPlacement(
        [poste("P1"), poste("P2")],
        [
          candidature("C_X", { ancienneteJours: 300 }),
          candidature("C_Y", { ancienneteJours: 200 }),
          candidature("C_Z", { ancienneteJours: 100 }),
        ],
        [
          { candidatureId: "C_X", rang: 1, posteId: "P1" },
          { candidatureId: "C_X", rang: 2, posteId: "P2" },
          { candidatureId: "C_Y", rang: 1, posteId: "P1" },
          { candidatureId: "C_Z", rang: 1, posteId: "P2" },
        ],
        avis,
      );
      expect(result).toContainEqual(expect.objectContaining({ posteId: "P1", candidatureId: "C_Y" }));
      expect(result).toContainEqual(expect.objectContaining({ posteId: "P2", candidatureId: "C_X" }));
      expect(result).toHaveLength(2); // C_Z n'est finalement pas placé
    });
  });
});
