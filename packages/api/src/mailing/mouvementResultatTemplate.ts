import { buildElusFooter, buildGreeting, buildHeader, buildSocialLinks, escapeHtml, type MailingElu, type MailingSocialLink } from "./template.js";

/** Informe un candidat au mouvement du résultat du PLACEMENT PROPOSÉ (voir
 * computeMouvementPlacement, @spelc/domain) : le poste obtenu par ce calcul, ou l'absence de poste.
 * Rappelle systématiquement qu'il s'agit d'une simulation syndicale, jamais la décision officielle
 * de l'autorité académique — même principe que le reste du module (AffectationMouvement.manuel's
 * doc comment, schema.prisma). */
export interface MouvementResultatContext {
  civilite: string | null;
  prenom: string;
  nom: string;
  email: string | null;
  commission: "CCMA" | "CCMI";
  elus: MailingElu[];
  t1Text: string | null;
  logoDataUrl: string | null;
  socialLinks: MailingSocialLink[];

  /** null si aucun poste ne lui a été attribué par ce calcul. */
  poste: { etablissementNom: string; numeroPoste: string; disciplineLibelle: string | null } | null;
}

function p(html: string): string {
  return `<p>${html}</p>`;
}

export function buildMouvementResultatEmail(ctx: MouvementResultatContext): { subject: string; html: string } {
  const greeting = buildGreeting(ctx.civilite, false, ctx.prenom, ctx.nom);
  const subject = `Spelc Côte d'Azur - Mouvement ${ctx.commission} : résultat du placement proposé`;

  const header = buildHeader(ctx.logoDataUrl, ctx.t1Text);
  const elusFooter = buildElusFooter(ctx.commission, ctx.elus);
  const socialLinks = buildSocialLinks(ctx.socialLinks);

  const resultatParagraph = ctx.poste
    ? p(
        `À l'issue de ce calcul, le poste suivant vous est proposé : <strong>${escapeHtml(ctx.poste.etablissementNom)} — poste ${escapeHtml(ctx.poste.numeroPoste)}</strong>` +
          (ctx.poste.disciplineLibelle ? ` (${escapeHtml(ctx.poste.disciplineLibelle)})` : "") +
          ".",
      )
    : p("À l'issue de ce calcul, aucun poste ne vous a été attribué pour le moment.");

  const body = [
    p(`<strong>Mouvement ${escapeHtml(ctx.commission)} — résultat du placement proposé</strong>`),
    ctx.email ? `<p style="font-size: 0.8rem;">${escapeHtml(ctx.email)}</p>` : "",
    greeting,
    resultatParagraph,
    p(
      "Ce résultat est une <strong>simulation</strong> réalisée par votre syndicat à partir des règles connues du mouvement (vœux, code de priorité, avis des chefs d'établissement) — " +
        "il ne remplace pas la notification officielle de l'autorité académique, qui reste seule décisionnaire.",
    ),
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
