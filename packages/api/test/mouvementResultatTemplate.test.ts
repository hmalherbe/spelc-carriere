import { describe, expect, it } from "vitest";
import { buildMouvementResultatEmail, type MouvementResultatContext } from "../src/mailing/mouvementResultatTemplate.js";

const BASE: MouvementResultatContext = {
  civilite: null,
  prenom: "Test",
  nom: "DUPONT",
  email: "test.dupont@example.org",
  commission: "CCMA",
  elus: [],
  t1Text: null,
  logoDataUrl: null,
  socialLinks: [],
  poste: null,
};

describe("buildMouvementResultatEmail", () => {
  it("renders the subject with the commission", () => {
    const { subject } = buildMouvementResultatEmail(BASE);
    expect(subject).toBe("Spelc Côte d'Azur - Mouvement CCMA : résultat du placement proposé");
  });

  it("announces the poste obtained when one exists", () => {
    const { html } = buildMouvementResultatEmail({
      ...BASE,
      poste: { etablissementNom: "Collège Test Beta", numeroPoste: "4", disciplineLibelle: "Anglais" },
    });
    expect(html).toContain("Collège Test Beta — poste 4");
    expect(html).toContain("(Anglais)");
    expect(html).not.toContain("aucun poste ne vous a été attribué");
  });

  it("announces no poste obtained when none exists", () => {
    const { html } = buildMouvementResultatEmail(BASE);
    expect(html).toContain("aucun poste ne vous a été attribué pour le moment");
  });

  it("always includes the simulation disclaimer", () => {
    expect(buildMouvementResultatEmail(BASE).html).toContain("simulation");
    expect(buildMouvementResultatEmail(BASE).html).toContain("ne remplace pas la notification officielle");
    const avecPoste = buildMouvementResultatEmail({ ...BASE, poste: { etablissementNom: "X", numeroPoste: "1", disciplineLibelle: null } });
    expect(avecPoste.html).toContain("simulation");
  });

  it("omits the discipline parenthesis when none is known", () => {
    const { html } = buildMouvementResultatEmail({ ...BASE, poste: { etablissementNom: "Collège Test Beta", numeroPoste: "4", disciplineLibelle: null } });
    expect(html).toContain("Collège Test Beta — poste 4</strong>.");
  });
});
