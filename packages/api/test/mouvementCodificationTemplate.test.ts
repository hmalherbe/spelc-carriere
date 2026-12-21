import { describe, expect, it } from "vitest";
import { buildMouvementCodificationEmail, type MouvementCodificationContext } from "../src/mailing/mouvementCodificationTemplate.js";

const BASE: MouvementCodificationContext = {
  civilite: null,
  prenom: "Test",
  nom: "DUPONT",
  email: "test.dupont@example.org",
  commission: "CCMA",
  elus: [],
  t1Text: null,
  logoDataUrl: null,
  socialLinks: [],
  codePriorite: "B2",
  ancienneteJours: 3600,
};

describe("buildMouvementCodificationEmail", () => {
  it("renders the subject with the commission", () => {
    const { subject } = buildMouvementCodificationEmail(BASE);
    expect(subject).toBe("Spelc Côte d'Azur - Mouvement CCMA : votre codification");
  });

  it("states the code de priorité and its category label", () => {
    const { html } = buildMouvementCodificationEmail(BASE);
    expect(html).toContain("codifié <strong>B2</strong>");
    expect(html).toContain("demande de mutation");
  });

  it("states a different category for each letter", () => {
    expect(buildMouvementCodificationEmail({ ...BASE, codePriorite: "A1" }).html).toContain("réduction ou suppression de service");
    expect(buildMouvementCodificationEmail({ ...BASE, codePriorite: "C1" }).html).toContain("CAFEP");
    expect(buildMouvementCodificationEmail({ ...BASE, codePriorite: "D1" }).html).toContain("CAER");
    expect(buildMouvementCodificationEmail({ ...BASE, codePriorite: "E1" }).html).toContain("résorption de l&#39;emploi précaire");
  });

  it("converts ancienneté jours to an approximate year count", () => {
    const { html } = buildMouvementCodificationEmail({ ...BASE, ancienneteJours: 3600 });
    expect(html).toContain("10 an(s)");
    expect(html).toContain("3600 jours");
  });

  it("greets as a colleague (no adhérent distinction for this module)", () => {
    expect(buildMouvementCodificationEmail(BASE).html).toContain("collègue");
  });
});
