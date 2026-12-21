import { buildElusFooter, buildGreeting, buildHeader, buildSocialLinks, escapeHtml, type MailingElu, type MailingSocialLink } from "./template.js";
import type { CodePriorite } from "@spelc/domain";

/** Informe un candidat au mouvement de sa codification de priorité (grille nationale A1 à E4,
 * voir packages/domain/src/calculations/mouvementPlacement.ts) et de l'ancienneté retenue pour le
 * départage — les deux éléments qui déterminent son rang dans le calcul du placement proposé. */
export interface MouvementCodificationContext {
  civilite: string | null;
  prenom: string;
  nom: string;
  email: string | null;
  commission: "CCMA" | "CCMI";
  elus: MailingElu[];
  t1Text: string | null;
  logoDataUrl: string | null;
  socialLinks: MailingSocialLink[];

  codePriorite: CodePriorite;
  ancienneteJours: number;
}

const CATEGORIE_LABEL: Record<string, string> = {
  A: "réduction ou suppression de service",
  B: "demande de mutation",
  C: "lauréat(e) du CAFEP (ou bénéficiaire de l'obligation d'emploi) ayant validé son année",
  D: "lauréat(e) du CAER ayant validé son année de stage",
  E: "bénéficiaire d'une mesure de résorption de l'emploi précaire ayant validé son année",
};

function categorieLabel(code: CodePriorite): string {
  return CATEGORIE_LABEL[code[0]] ?? "catégorie non précisée";
}

function p(html: string): string {
  return `<p>${html}</p>`;
}

export function buildMouvementCodificationEmail(ctx: MouvementCodificationContext): { subject: string; html: string } {
  const greeting = buildGreeting(ctx.civilite, false, ctx.prenom, ctx.nom);
  const subject = `Spelc Côte d'Azur - Mouvement ${ctx.commission} : votre codification`;

  const header = buildHeader(ctx.logoDataUrl, ctx.t1Text);
  const elusFooter = buildElusFooter(ctx.commission, ctx.elus);
  const socialLinks = buildSocialLinks(ctx.socialLinks);

  const anneesText = Math.floor(ctx.ancienneteJours / 360);
  const body = [
    p(`<strong>Mouvement ${escapeHtml(ctx.commission)} — votre codification</strong>`),
    ctx.email ? `<p style="font-size: 0.8rem;">${escapeHtml(ctx.email)}</p>` : "",
    greeting,
    p(
      `Dans le cadre du mouvement des enseignants du privé, votre dossier a été codifié <strong>${escapeHtml(ctx.codePriorite)}</strong> (${escapeHtml(categorieLabel(ctx.codePriorite))}).`,
    ),
    p(
      `Cette codification détermine votre ordre de priorité légal pour l'examen de votre candidature (article R.914-77 du code de l'éducation) : les candidats sont examinés par code de priorité (A avant B, B avant C...), puis, à code égal, par ancienneté.`,
    ),
    p(`L'ancienneté retenue pour vous départager à code de priorité égal est d'environ <strong>${anneesText} an(s)</strong> (${ctx.ancienneteJours} jours).`),
    p("Le Spelc Côte d'Azur reste à votre disposition pour toute question sur votre dossier de mouvement."),
  ]
    .filter((block) => block !== "")
    .join("\n");

  const html = `
    ${header}
    ${body}
    ${elusFooter}
    ${socialLinks}
  `.trim();

  return { subject, html };
}
