import { describe, expect, it } from "vitest";
import { buildMouvementResultatEmail, type MouvementResultatContext } from "../src/mailing/mouvementResultatTemplate.js";

const BASE: MouvementResultatContext = {
  civilite: null,
  prenom: "Test",
  nom: "DUPONT",
  email: "test.dupont@example.org",
  commission: "CCMA",
  dateCcma: "2026-12-15",
  elus: [],
  t1Text: null,
  logoDataUrl: null,
  socialLinks: [],
  postes: [],
};

describe("buildMouvementResultatEmail", () => {
  it("renders the subject with the commission and the CCMA date", () => {
    const { subject } = buildMouvementResultatEmail(BASE);
    expect(subject).toBe("Spelc Côte d'Azur - CCMA du 15 décembre 2026 : résultat du mouvement");
  });

  it("omits the date from the subject when the campagne has none", () => {
    const { subject } = buildMouvementResultatEmail({ ...BASE, dateCcma: null });
    expect(subject).toBe("Spelc Côte d'Azur - CCMA : résultat du mouvement");
  });

  it("announces the poste obtained when one exists", () => {
    const { html } = buildMouvementResultatEmail({
      ...BASE,
      postes: [{ etablissementNom: "Collège Test Beta", numeroPoste: "4", disciplineLibelle: "Anglais", quotiteHeures: 18 }],
    });
    expect(html).toContain("Collège Test Beta — poste 4");
    expect(html).toContain("(Anglais)");
    expect(html).toContain("18h");
    expect(html).not.toContain("Aucun poste ne vous a été attribué");
  });

  it("annonce un service partagé (plusieurs postes) avec le total d'heures", () => {
    const { html } = buildMouvementResultatEmail({
      ...BASE,
      postes: [
        { etablissementNom: "Collège Test Alpha", numeroPoste: "1", disciplineLibelle: "Anglais", quotiteHeures: 9 },
        { etablissementNom: "Collège Test Beta", numeroPoste: "4", disciplineLibelle: "Anglais", quotiteHeures: 9 },
      ],
    });
    expect(html).toContain("service partagé");
    expect(html).toContain("18h au total");
    expect(html).toContain("Collège Test Alpha — poste 1");
    expect(html).toContain("Collège Test Beta — poste 4");
  });

  it("announces no poste obtained when none exists", () => {
    const { html } = buildMouvementResultatEmail(BASE);
    expect(html).toContain("Aucun poste ne vous a été attribué à l'issue de cette commission.");
  });

  it("presents the result as official, with no simulation disclaimer", () => {
    const { html } = buildMouvementResultatEmail(BASE);
    expect(html).not.toContain("simulation");
    expect(html).not.toContain("ne remplace pas la notification officielle");
    expect(html).toContain("Votre situation a été examinée lors de la CCMA du 15 décembre 2026 du mouvement des enseignants du privé.");
  });

  it("omits the discipline parenthesis when none is known", () => {
    const { html } = buildMouvementResultatEmail({
      ...BASE,
      postes: [{ etablissementNom: "Collège Test Beta", numeroPoste: "4", disciplineLibelle: null, quotiteHeures: 18 }],
    });
    expect(html).toContain("Collège Test Beta — poste 4</strong> — 18h.");
  });
});
