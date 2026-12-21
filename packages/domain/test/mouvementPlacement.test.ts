import { describe, expect, it } from "vitest";
import {
  computeMouvementPlacement,
  inferQuotiteReferenceHeures,
  type MouvementAvis,
  type MouvementCandidature,
  type MouvementEtablissement,
  type MouvementPoste,
  type MouvementVoeu,
} from "../src/calculations/mouvementPlacement.js";

function poste(id: string, overrides: Partial<MouvementPoste> = {}): MouvementPoste {
  return { id, etablissementId: `E-${id}`, disciplineCode: null, reserveChefEtablissement: false, quotiteHeures: 18, ...overrides };
}

function candidature(id: string, overrides: Partial<MouvementCandidature> = {}): MouvementCandidature {
  return { id, codePriorite: "B2", ancienneteJours: 0, disciplineCode: null, quotiteReferenceHeures: 18, ...overrides };
}

function avisPair(posteId: string, candidatureId: string, overrides: Partial<MouvementAvis> = {}): MouvementAvis {
  return { posteId, candidatureId, avis: null, classement: null, ...overrides };
}

describe("computeMouvementPlacement", () => {
  it("places the single candidate who wants the single poste", () => {
    const result = computeMouvementPlacement([poste("P1")], [candidature("C1")], [{ candidatureId: "C1", rang: 1, posteId: "P1" }], []);
    expect(result).toEqual([{ posteId: "P1", candidatureId: "C1", rangPriorite: 1, horsVoeu: false }]);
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
    expect(result).toEqual([{ posteId: "P1", candidatureId: "C_A2", rangPriorite: 1, horsVoeu: false }]);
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
    expect(result).toEqual([{ posteId: "P1", candidatureId: "C_ancien", rangPriorite: 1, horsVoeu: false }]);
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
    expect(result).toContainEqual({ posteId: "P1", candidatureId: "C_A1", rangPriorite: 1, horsVoeu: false });
    expect(result).toContainEqual({ posteId: "P2", candidatureId: "C_B1", rangPriorite: 2, horsVoeu: false });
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
    expect(result).toEqual([{ posteId: "P2", candidatureId: "C1", rangPriorite: 1, horsVoeu: false }]);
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
      expect(result).toEqual([{ posteId: "P1", candidatureId: "C_jeune", rangPriorite: 2, horsVoeu: false }]);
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
      expect(result).toEqual([{ posteId: "P1", candidatureId: "C_A2", rangPriorite: 1, horsVoeu: false }]);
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
      expect(result).toEqual([{ posteId: "P1", candidatureId: "C_classe", rangPriorite: 2, horsVoeu: false }]);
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

  describe("quotité horaire répartie sur plusieurs postes (service partagé)", () => {
    it("combine deux vœux de 9h pour atteindre une quotité de référence de 18h", () => {
      const result = computeMouvementPlacement(
        [poste("P1", { quotiteHeures: 9 }), poste("P2", { quotiteHeures: 9 })],
        [candidature("C1", { quotiteReferenceHeures: 18 })],
        [
          { candidatureId: "C1", rang: 1, posteId: "P1" },
          { candidatureId: "C1", rang: 2, posteId: "P2" },
        ],
        [],
      );
      expect(result).toHaveLength(2);
      expect(result).toContainEqual({ posteId: "P1", candidatureId: "C1", rangPriorite: 1, horsVoeu: false });
      expect(result).toContainEqual({ posteId: "P2", candidatureId: "C1", rangPriorite: 1, horsVoeu: false });
    });

    it("ne dépasse jamais la quotité de référence : passe un vœu trop grand pour tenter le suivant qui tient dans la capacité restante", () => {
      const result = computeMouvementPlacement(
        [poste("P1", { quotiteHeures: 12 }), poste("P2", { quotiteHeures: 12 }), poste("P3", { quotiteHeures: 6 })],
        [candidature("C1", { quotiteReferenceHeures: 18 })],
        [
          { candidatureId: "C1", rang: 1, posteId: "P1" }, // 12h, pris
          { candidatureId: "C1", rang: 2, posteId: "P2" }, // 12h, dépasserait 18h (12+12=24) -> ignoré
          { candidatureId: "C1", rang: 3, posteId: "P3" }, // 6h, 12+6=18 -> pris
        ],
        [],
      );
      expect(result).toHaveLength(2);
      expect(result.map((r) => r.posteId).sort()).toEqual(["P1", "P3"]);
      expect(result.every((r) => r.candidatureId === "C1")).toBe(true);
    });

    it("reste sur une quotité partielle si ses vœux ne suffisent pas à l'atteindre (jamais forcé sur un poste non demandé si le complément hors vœu est, lui, incompatible)", () => {
      const result = computeMouvementPlacement(
        [poste("P1", { quotiteHeures: 9, disciplineCode: "0100" }), poste("P2", { quotiteHeures: 18, disciplineCode: "0200" })],
        [candidature("C1", { quotiteReferenceHeures: 18, disciplineCode: "0100" })],
        [{ candidatureId: "C1", rang: 1, posteId: "P1" }],
        [],
      );
      // P2 est une autre discipline : jamais proposé en complément, même hors vœu.
      expect(result).toEqual([{ posteId: "P1", candidatureId: "C1", rangPriorite: 1, horsVoeu: false }]);
    });
  });

  describe("complément de service hors vœu (proximité géographique)", () => {
    const etabProche: MouvementEtablissement = { id: "E-proche", latitude: 43.7, longitude: 7.25 }; // Nice
    const etabLoin: MouvementEtablissement = { id: "E-loin", latitude: 48.85, longitude: 2.35 }; // Paris
    const etabPrincipal: MouvementEtablissement = { id: "E-principal", latitude: 43.71, longitude: 7.26 }; // à côté de Nice

    it("complète la quotité avec le poste compatible le plus proche géographiquement du poste déjà obtenu, pas demandé en vœu", () => {
      const result = computeMouvementPlacement(
        [
          poste("P-principal", { etablissementId: "E-principal", quotiteHeures: 9 }),
          poste("P-proche", { etablissementId: "E-proche", quotiteHeures: 9 }),
          poste("P-loin", { etablissementId: "E-loin", quotiteHeures: 9 }),
        ],
        [candidature("C1", { quotiteReferenceHeures: 18 })],
        [{ candidatureId: "C1", rang: 1, posteId: "P-principal" }], // un seul vœu, insuffisant à lui seul
        [],
        [etabProche, etabLoin, etabPrincipal],
      );
      expect(result).toContainEqual({ posteId: "P-principal", candidatureId: "C1", rangPriorite: 1, horsVoeu: false });
      expect(result).toContainEqual({ posteId: "P-proche", candidatureId: "C1", rangPriorite: 1, horsVoeu: true });
      expect(result).toHaveLength(2); // P-loin, plus éloigné, n'est pas retenu
    });

    it("un établissement sans coordonnées reste éligible en complément (jamais exclu faute de distance connue)", () => {
      const etabSansCoord: MouvementEtablissement = { id: "E-sans-coord", latitude: null, longitude: null };
      const result = computeMouvementPlacement(
        [poste("P-principal", { etablissementId: "E-principal", quotiteHeures: 9 }), poste("P-sans-coord", { etablissementId: "E-sans-coord", quotiteHeures: 9 })],
        [candidature("C1", { quotiteReferenceHeures: 18 })],
        [{ candidatureId: "C1", rang: 1, posteId: "P-principal" }],
        [],
        [etabPrincipal, etabSansCoord],
      );
      expect(result).toContainEqual({ posteId: "P-sans-coord", candidatureId: "C1", rangPriorite: 1, horsVoeu: true });
    });

    it("jamais de complément hors vœu pour un candidat dont la priorité légale n'obtient aucun poste par ailleurs (le complément respecte la même préférence de poste)", () => {
      const avis: MouvementAvis[] = [avisPair("P-proche", "C_B1", { classement: 1 })];
      const result = computeMouvementPlacement(
        [poste("P-proche", { etablissementId: "E-proche", quotiteHeures: 9 })],
        [candidature("C_A1", { codePriorite: "A1", quotiteReferenceHeures: 18 }), candidature("C_B1", { codePriorite: "B1", quotiteReferenceHeures: 18 })],
        [],
        avis,
        [etabProche],
      );
      // Les deux candidats cherchent un complément hors vœu sur le même unique poste compatible :
      // la priorité légale A1 < B1 l'emporte, jamais le classement du chef (propre à B1 sur ce
      // poste) ne peut faire gagner B1.
      expect(result).toEqual([{ posteId: "P-proche", candidatureId: "C_A1", rangPriorite: 1, horsVoeu: true }]);
    });

    it("comble le MIEUX la quotité restante avant de regarder la proximité (moins de quotités incomplètes, confirmé par l'union, 2026-12-21)", () => {
      // Il reste 10h à combler. Un poste de 4h, plus PROCHE, laisserait un reliquat de 6h ; un
      // poste de 10h, plus LOIN, comble exactement — ce dernier doit l'emporter malgré la distance.
      const result = computeMouvementPlacement(
        [
          poste("P-principal", { etablissementId: "E-principal", quotiteHeures: 8 }),
          poste("P-proche-insuffisant", { etablissementId: "E-proche", quotiteHeures: 4 }),
          poste("P-loin-exact", { etablissementId: "E-loin", quotiteHeures: 10 }),
        ],
        [candidature("C1", { quotiteReferenceHeures: 18 })],
        [{ candidatureId: "C1", rang: 1, posteId: "P-principal" }],
        [],
        [etabProche, etabLoin, etabPrincipal],
      );
      expect(result).toContainEqual({ posteId: "P-loin-exact", candidatureId: "C1", rangPriorite: 1, horsVoeu: true });
      expect(result).not.toContainEqual(expect.objectContaining({ posteId: "P-proche-insuffisant" }));
      expect(result).toHaveLength(2);
    });

    it("un poste trop grand pour la capacité restante redevient disponible si le candidat perd ensuite le poste qui limitait cette capacité (jamais définitivement écarté)", () => {
      // C1 (B1, 18h) prend d'abord P-principal (9h, son seul vœu) : il lui reste 9h, insuffisant
      // pour P-grand (18h), jamais même tenté à ce stade. C2 (A1, 9h — priorité supérieure) évince
      // ensuite C1 de P-principal : C1 retrouve alors 18h de capacité et peut reprendre P-grand,
      // qu'un calcul figé au premier essai aurait laissé définitivement écarté.
      const result = computeMouvementPlacement(
        [poste("P-principal", { etablissementId: "E-principal", quotiteHeures: 9 }), poste("P-grand", { etablissementId: "E-loin", quotiteHeures: 18 })],
        [candidature("C1", { codePriorite: "B1", quotiteReferenceHeures: 18 }), candidature("C2", { codePriorite: "A1", quotiteReferenceHeures: 9 })],
        [
          { candidatureId: "C1", rang: 1, posteId: "P-principal" },
          { candidatureId: "C2", rang: 1, posteId: "P-principal" },
        ],
        [],
        [etabProche, etabLoin, etabPrincipal],
      );
      expect(result).toContainEqual({ posteId: "P-principal", candidatureId: "C2", rangPriorite: 1, horsVoeu: false });
      expect(result).toContainEqual({ posteId: "P-grand", candidatureId: "C1", rangPriorite: 2, horsVoeu: true });
      expect(result).toHaveLength(2);
    });
  });
});

describe("inferQuotiteReferenceHeures", () => {
  it("déduit 36h pour la documentation, quel que soit le corps", () => {
    expect(inferQuotiteReferenceHeures("Documentation", "CERTIFIE")).toBe(36);
    expect(inferQuotiteReferenceHeures("Documentation", "AGREGE")).toBe(36);
  });

  it("déduit 20h pour l'EPS, quel que soit le corps", () => {
    expect(inferQuotiteReferenceHeures("Éducation physique et sportive", "CERTIFIE")).toBe(20);
    expect(inferQuotiteReferenceHeures("Éducation physique et sportive", "AGREGE")).toBe(20);
  });

  it("déduit 15h pour un agrégé hors EPS/documentation", () => {
    expect(inferQuotiteReferenceHeures("Mathématiques", "AGREGE")).toBe(15);
  });

  it("déduit 18h par défaut (certifié, ou corps inconnu)", () => {
    expect(inferQuotiteReferenceHeures("Mathématiques", "CERTIFIE")).toBe(18);
    expect(inferQuotiteReferenceHeures("Mathématiques", "AUTRE")).toBe(18);
    expect(inferQuotiteReferenceHeures(null, null)).toBe(18);
  });
});
