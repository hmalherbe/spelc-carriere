import { buildElusFooter, buildGreeting, buildHeader, buildSocialLinks, escapeHtml, formatDateFr, type MailingElu, type MailingSocialLink } from "./template.js";

/**
 * Communique à un candidat au mouvement le résultat officiel à l'issue de la dernière CCMA/CCMI du
 * mouvement — le poste qui lui est attribué, ou l'absence de poste — confirmé par l'union
 * (2026-12-21) : par la date où ce mailing est envoyé, le placement a déjà été vérifié/corrigé par
 * les élus syndicaux pour refléter la décision réelle de la commission (voir
 * AffectationMouvement.manuel, schema.prisma — toute dérogation de la CCMA à l'ordre de priorité se
 * corrige ligne par ligne avant cet envoi). Annoncé factuellement, sans réserve de simulation — même
 * ton que le mailing "résultat" HC/EXC (hcExcResultatTemplate.ts's buildDecisionBlock).
 */
export interface MouvementResultatContext {
  civilite: string | null;
  prenom: string;
  nom: string;
  email: string | null;
  commission: "CCMA" | "CCMI";
  /** Date de la CCMA/CCMI du mouvement (Campagne.dateCcma) — ISO. */
  dateCcma: string | null;
  elus: MailingElu[];
  t1Text: string | null;
  logoDataUrl: string | null;
  socialLinks: MailingSocialLink[];

  /** null si aucun poste ne lui est attribué. */
  poste: { etablissementNom: string; numeroPoste: string; disciplineLibelle: string | null } | null;
}

function p(html: string): string {
  return `<p>${html}</p>`;
}

export function buildMouvementResultatEmail(ctx: MouvementResultatContext): { subject: string; html: string } {
  const greeting = buildGreeting(ctx.civilite, false, ctx.prenom, ctx.nom);
  const dateCcmaFr = formatDateFr(ctx.dateCcma);
  const subject = `Spelc Côte d'Azur - ${ctx.commission}${dateCcmaFr ? ` du ${dateCcmaFr}` : ""} : résultat du mouvement`;

  const header = buildHeader(ctx.logoDataUrl, ctx.t1Text);
  const elusFooter = buildElusFooter(ctx.commission, ctx.elus);
  const socialLinks = buildSocialLinks(ctx.socialLinks);

  const resultatParagraph = ctx.poste
    ? p(
        `Le poste suivant vous est attribué : <strong>${escapeHtml(ctx.poste.etablissementNom)} — poste ${escapeHtml(ctx.poste.numeroPoste)}</strong>` +
          (ctx.poste.disciplineLibelle ? ` (${escapeHtml(ctx.poste.disciplineLibelle)})` : "") +
          ".",
      )
    : p("Aucun poste ne vous a été attribué à l'issue de cette commission.");

  const body = [
    p(`<strong>${escapeHtml(ctx.commission)}${dateCcmaFr ? ` du ${dateCcmaFr}` : ""} — résultat du mouvement</strong>`),
    ctx.email ? `<p style="font-size: 0.8rem;">${escapeHtml(ctx.email)}</p>` : "",
    greeting,
    p(`Votre situation a été examinée lors de la ${escapeHtml(ctx.commission)}${dateCcmaFr ? ` du ${dateCcmaFr}` : ""} du mouvement des enseignants du privé.`),
    resultatParagraph,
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
