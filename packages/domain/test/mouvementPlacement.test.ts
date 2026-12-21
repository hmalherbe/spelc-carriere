import { describe, expect, it } from "vitest";
import { computeMouvementPlacement, type MouvementAvis, type MouvementCandidature, type MouvementPoste, type MouvementVoeu } from "../src/calculations/mouvementPlacement.js";

function poste(id: string, overrides: Partial<MouvementPoste> = {}): MouvementPoste {
  return { id, disciplineCode: null, reserveChefEtablissement: false, ...overrides };
}

function candidature(id: string, overrides: Partial<MouvementCandidature> = {}): MouvementCandidature {
  return { id, codePriorite: "B2", ancienneteJours: 0, disciplineCode: null, ...overrides };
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

  it("breaks a tie on the same code de priorité by ancienneté, highest first", () => {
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
    const avis: MouvementAvis[] = [{ posteId: "P1", candidatureId: "C1", avis: "DEFAVORABLE" }];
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
});
