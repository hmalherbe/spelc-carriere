import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db.js";
import { requireAuth, requireRole } from "../auth/middleware.js";
import { asyncHandler } from "../asyncHandler.js";
import type { CodePriorite } from "@spelc/domain";
import { loadMailingBranding } from "../mailingBranding.js";
import { sendBrevoEmail, BrevoConfigError } from "../mailing/brevo.js";
import { buildMouvementCodificationEmail } from "../mailing/mouvementCodificationTemplate.js";
import { buildMouvementResultatEmail } from "../mailing/mouvementResultatTemplate.js";
import { loadBrevoConfigFromDb, loadElusByCommission, loadSocialLinks } from "./mailing.js";
import { escapeHtml, htmlToPlainText, type MailingElu, type MailingSocialLink } from "../mailing/template.js";
import { renderMailingPdf } from "../mailing/pdf.js";
import { resolveOrCreateTeacherForCandidature } from "./mouvement.js";

export const mouvementMailingRouter = Router();
mouvementMailingRouter.use(requireAuth);

type Kind = "codification" | "resultat";

interface Recipient {
  candidatureId: string;
  teacherId: string;
  nomUsage: string;
  prenom: string;
  email: string | null;
  codePriorite: CodePriorite;
  ancienneteJours: number;
  postes: { etablissementNom: string; numeroPoste: string; disciplineLibelle: string | null; quotiteHeures: number }[];
  lastStatus: string | null;
}

async function findCampagne(campagneId: string) {
  const campagne = await prisma.campagne.findUnique({ where: { id: campagneId } });
  if (!campagne || campagne.nature !== "MOUVEMENT") return null;
  return campagne;
}

/** Tous les candidats d'une campagne de mouvement, avec leur poste obtenu (le cas échéant, via
 * AffectationMouvement) — rattrape au passage un teacherId manquant (candidature créée avant
 * l'ajout du rattachement Teacher automatique, voir resolveOrCreateTeacherForCandidature). */
async function mouvementRecipients(
  campagneId: string,
  mailingKind: "MOUVEMENT_CODIFICATION" | "MOUVEMENT_RESULTAT",
): Promise<{ campagne: NonNullable<Awaited<ReturnType<typeof findCampagne>>>; rows: Recipient[] } | null> {
  const campagne = await findCampagne(campagneId);
  if (!campagne) return null;

  const candidatures = await prisma.candidatureMouvement.findMany({
    where: { campagneId },
    orderBy: [{ codePriorite: "asc" }, { nomUsage: "asc" }],
  });

  const affectations = await prisma.affectationMouvement.findMany({
    where: { poste: { campagneId } },
    include: { poste: { include: { etablissement: true } } },
  });
  const affectationsByCandidatureId = new Map<string, typeof affectations>();
  for (const a of affectations) {
    const liste = affectationsByCandidatureId.get(a.candidatureId) ?? [];
    liste.push(a);
    affectationsByCandidatureId.set(a.candidatureId, liste);
  }

  const logs = await prisma.mailingLog.findMany({ where: { campagneId, kind: mailingKind } });
  const logByTeacherId = new Map(logs.map((l) => [l.teacherId, l]));

  const rows: Recipient[] = [];
  for (const c of candidatures) {
    const teacherId = c.teacherId ?? (await resolveOrCreateTeacherForCandidature(c.nomUsage, c.prenom));
    if (!c.teacherId) await prisma.candidatureMouvement.update({ where: { id: c.id }, data: { teacherId } });

    const mesAffectations = affectationsByCandidatureId.get(c.id) ?? [];
    rows.push({
      candidatureId: c.id,
      teacherId,
      nomUsage: c.nomUsage,
      prenom: c.prenom,
      email: c.email,
      codePriorite: c.codePriorite as CodePriorite,
      ancienneteJours: c.ancienneteJours,
      postes: mesAffectations.map((a) => ({
        etablissementNom: a.poste.etablissement.nom,
        numeroPoste: a.poste.numeroPoste,
        disciplineLibelle: a.poste.disciplineLibelle,
        quotiteHeures: a.poste.quotiteHeures,
      })),
      lastStatus: logByTeacherId.get(teacherId)?.status ?? null,
    });
  }
  return { campagne, rows };
}

mouvementMailingRouter.get(
  "/eligible",
  asyncHandler(async (req, res) => {
    const campagneId = typeof req.query.campagneId === "string" ? req.query.campagneId : undefined;
    const kind: Kind = req.query.kind === "resultat" ? "resultat" : "codification";
    if (!campagneId) return res.status(400).json({ error: "campagneId requis" });

    const data = await mouvementRecipients(campagneId, kind === "resultat" ? "MOUVEMENT_RESULTAT" : "MOUVEMENT_CODIFICATION");
    if (!data) return res.status(404).json({ error: "Campagne introuvable ou non Mouvement" });
    res.json(data.rows);
  }),
);

interface SharedMailingContent {
  elus: MailingElu[];
  t1Text: string | null;
  logoDataUrl: string | null;
  socialLinks: MailingSocialLink[];
}

function flattenElus<T>(byCommission: Record<"CCMA" | "CCMI", T[]>, commission: "CCMA" | "CCMI"): T[] {
  return byCommission[commission];
}

async function loadShared(commission: "CCMA" | "CCMI"): Promise<SharedMailingContent> {
  const [branding, elusByCommission, socialLinks] = await Promise.all([loadMailingBranding(), loadElusByCommission(), loadSocialLinks()]);
  return { elus: flattenElus(elusByCommission, commission), t1Text: branding.t1Text, logoDataUrl: branding.logoDataUrl, socialLinks };
}

function buildEmail(
  kind: Kind,
  r: Recipient,
  commission: "CCMA" | "CCMI",
  dateCcma: Date | null,
  shared: SharedMailingContent,
): { subject: string; html: string } {
  return kind === "resultat"
    ? buildMouvementResultatEmail({
        civilite: null,
        prenom: r.prenom,
        nom: r.nomUsage,
        email: r.email,
        commission,
        dateCcma: dateCcma ? dateCcma.toISOString() : null,
        ...shared,
        postes: r.postes,
      })
    : buildMouvementCodificationEmail({
        civilite: null,
        prenom: r.prenom,
        nom: r.nomUsage,
        email: r.email,
        commission,
        ...shared,
        codePriorite: r.codePriorite,
        ancienneteJours: r.ancienneteJours,
      });
}

mouvementMailingRouter.get(
  "/preview",
  asyncHandler(async (req, res) => {
    const campagneId = typeof req.query.campagneId === "string" ? req.query.campagneId : undefined;
    const candidatureId = typeof req.query.candidatureId === "string" ? req.query.candidatureId : undefined;
    const kind: Kind = req.query.kind === "resultat" ? "resultat" : "codification";
    if (!campagneId || !candidatureId) return res.status(400).json({ error: "campagneId et candidatureId requis" });

    const data = await mouvementRecipients(campagneId, kind === "resultat" ? "MOUVEMENT_RESULTAT" : "MOUVEMENT_CODIFICATION");
    if (!data) return res.status(404).json({ error: "Campagne introuvable ou non Mouvement" });
    if (!data.campagne.commission) return res.status(400).json({ error: "Campagne non scopée par commission (CCMA/CCMI)" });
    const r = data.rows.find((x) => x.candidatureId === candidatureId);
    if (!r) return res.status(404).json({ error: "Destinataire introuvable" });

    const shared = await loadShared(data.campagne.commission);
    const { subject, html } = buildEmail(kind, r, data.campagne.commission, data.campagne.dateCcma, shared);
    res.json({ to: r.email, subject, html });
  }),
);

mouvementMailingRouter.get(
  "/log",
  asyncHandler(async (req, res) => {
    const campagneId = typeof req.query.campagneId === "string" ? req.query.campagneId : undefined;
    const kind = req.query.kind === "resultat" ? "MOUVEMENT_RESULTAT" : "MOUVEMENT_CODIFICATION";
    if (!campagneId) return res.status(400).json({ error: "campagneId requis" });
    const logs = await prisma.mailingLog.findMany({
      where: { campagneId, kind },
      orderBy: { sentAt: "desc" },
      include: {
        teacher: { include: { candidaturesMouvement: { where: { campagneId }, take: 1 } } },
        events: { orderBy: { occurredAt: "asc" }, select: { type: true, url: true, occurredAt: true } },
      },
    });
    res.json(
      logs.map((log) => {
        const candidature = log.teacher.candidaturesMouvement[0];
        return {
          id: log.id,
          email: log.email,
          status: log.status,
          error: log.error,
          sentAt: log.sentAt,
          nom: candidature?.nomUsage ?? null,
          prenom: candidature?.prenom ?? null,
          events: log.events,
        };
      }),
    );
  }),
);

const sendSchema = z.object({
  campagneId: z.string().min(1),
  kind: z.enum(["codification", "resultat"]),
  candidatureIds: z.array(z.string()).optional(),
});

mouvementMailingRouter.post(
  "/send",
  requireRole("ADMIN", "GESTIONNAIRE"),
  asyncHandler(async (req, res) => {
    const parsed = sendSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Corps de requête invalide", details: parsed.error.flatten() });
    const { campagneId, kind, candidatureIds } = parsed.data;
    const mailingKind = kind === "resultat" ? "MOUVEMENT_RESULTAT" : "MOUVEMENT_CODIFICATION";

    const data = await mouvementRecipients(campagneId, mailingKind);
    if (!data) return res.status(404).json({ error: "Campagne introuvable ou non Mouvement" });
    if (!data.campagne.commission) return res.status(400).json({ error: "Campagne non scopée par commission (CCMA/CCMI)" });
    const commission = data.campagne.commission;

    let brevoConfig;
    let testMode: boolean;
    let testEmail: string | null;
    let testMaxSends: number | null;
    try {
      ({ config: brevoConfig, testMode, testEmail, testMaxSends } = await loadBrevoConfigFromDb());
    } catch (e) {
      if (e instanceof BrevoConfigError) return res.status(400).json({ error: e.message });
      throw e;
    }
    if (testMode && !testEmail) {
      return res.status(400).json({ error: "Mode test activé mais aucune adresse de test n'est configurée dans Paramètres." });
    }

    let targets = candidatureIds ? data.rows.filter((r) => candidatureIds.includes(r.candidatureId)) : data.rows.filter((r) => r.lastStatus !== "SENT");
    if (testMode && testMaxSends != null) targets = targets.slice(0, testMaxSends);

    const shared = await loadShared(commission);
    const results: { candidatureId: string; nomUsage: string; prenom: string; email: string | null; status: "SENT" | "FAILED"; error?: string }[] = [];

    for (const r of targets) {
      const effectiveEmail = testMode ? testEmail : r.email;
      if (!effectiveEmail) {
        results.push({ candidatureId: r.candidatureId, nomUsage: r.nomUsage, prenom: r.prenom, email: null, status: "FAILED", error: "Aucune adresse e-mail saisie pour ce candidat" });
        await prisma.mailingLog.upsert({
          where: { campagneId_teacherId_kind: { campagneId, teacherId: r.teacherId, kind: mailingKind } },
          create: { campagneId, teacherId: r.teacherId, email: "", status: "FAILED", kind: mailingKind, error: "Aucune adresse e-mail saisie", sentById: req.auth!.userId },
          update: { status: "FAILED", error: "Aucune adresse e-mail saisie", sentById: req.auth!.userId, sentAt: new Date() },
        });
        continue;
      }

      const { subject, html } = buildEmail(kind, r, commission, data.campagne.dateCcma, shared);
      const effectiveSubject = testMode ? `[TEST — destinataire réel : ${r.nomUsage} ${r.prenom} <${r.email ?? "aucune adresse"}>] ${subject}` : subject;

      try {
        const { messageId } = await sendBrevoEmail(brevoConfig, {
          to: { email: effectiveEmail, name: testMode ? `${r.prenom} ${r.nomUsage} (test)` : `${r.prenom} ${r.nomUsage}` },
          subject: effectiveSubject,
          html,
        });
        if (!testMode) {
          await prisma.mailingLog.upsert({
            where: { campagneId_teacherId_kind: { campagneId, teacherId: r.teacherId, kind: mailingKind } },
            create: { campagneId, teacherId: r.teacherId, email: effectiveEmail, status: "SENT", kind: mailingKind, brevoMessageId: messageId, sentById: req.auth!.userId },
            update: { status: "SENT", error: null, brevoMessageId: messageId, sentById: req.auth!.userId, sentAt: new Date() },
          });
        }
        results.push({ candidatureId: r.candidatureId, nomUsage: r.nomUsage, prenom: r.prenom, email: effectiveEmail, status: "SENT" });
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        if (!testMode) {
          await prisma.mailingLog.upsert({
            where: { campagneId_teacherId_kind: { campagneId, teacherId: r.teacherId, kind: mailingKind } },
            create: { campagneId, teacherId: r.teacherId, email: effectiveEmail, status: "FAILED", kind: mailingKind, error: message, sentById: req.auth!.userId },
            update: { status: "FAILED", error: message, sentById: req.auth!.userId, sentAt: new Date() },
          });
        }
        results.push({ candidatureId: r.candidatureId, nomUsage: r.nomUsage, prenom: r.prenom, email: effectiveEmail, status: "FAILED", error: message });
      }
    }

    res.json({ sent: results.filter((r) => r.status === "SENT").length, failed: results.filter((r) => r.status === "FAILED").length, results, testMode });
  }),
);

const exportSchema = z.object({
  campagneId: z.string().min(1),
  kind: z.enum(["codification", "resultat"]),
  candidatureIds: z.array(z.string()).min(1),
});

async function buildMouvementLetters(
  body: unknown,
): Promise<{ status: number; error: string } | { campagne: { anneeScolaire: string; commission: "CCMA" | "CCMI" | null }; letters: { to: string; subject: string; html: string }[] }> {
  const parsed = exportSchema.safeParse(body);
  if (!parsed.success) return { status: 400, error: "Corps de requête invalide" };
  const { campagneId, kind, candidatureIds } = parsed.data;
  const mailingKind = kind === "resultat" ? "MOUVEMENT_RESULTAT" : "MOUVEMENT_CODIFICATION";

  const data = await mouvementRecipients(campagneId, mailingKind);
  if (!data) return { status: 404, error: "Campagne introuvable ou non Mouvement" };
  if (!data.campagne.commission) return { status: 400, error: "Campagne non scopée par commission (CCMA/CCMI)" };
  const commission = data.campagne.commission;

  const targets = data.rows.filter((r) => candidatureIds.includes(r.candidatureId));
  if (targets.length === 0) return { status: 400, error: "Aucun destinataire sélectionné." };

  const shared = await loadShared(commission);
  const letters = targets.map((r) => {
    const { subject, html } = buildEmail(kind, r, commission, data.campagne.dateCcma, shared);
    return { to: r.email ?? "aucune adresse connue", subject, html };
  });
  return { campagne: data.campagne, letters };
}

function buildMouvementExportFileName(campagne: { commission: "CCMA" | "CCMI" | null }, kind: Kind, ext: "pdf" | "txt"): string {
  const today = new Date().toISOString().slice(0, 10);
  const commission = campagne.commission ?? "CCMA";
  return `${today}_Mouvement_${kind}_${commission}.${ext}`;
}

mouvementMailingRouter.post(
  "/pdf",
  requireRole("ADMIN", "GESTIONNAIRE"),
  asyncHandler(async (req, res) => {
    const result = await buildMouvementLetters(req.body);
    if ("error" in result) return res.status(result.status).json({ error: result.error });
    const { campagne, letters } = result;

    const pages = letters.map(
      ({ to, subject, html }) => `<section style="page-break-after: always;">
        <p style="font-size: 0.75rem; color: #666666; border-bottom: 1px solid #cccccc; padding-bottom: 8px; margin-bottom: 16px;">
          À : ${escapeHtml(to)} — Sujet : ${escapeHtml(subject)}
        </p>
        ${html}
      </section>`,
    );

    const pdf = await renderMailingPdf(pages);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${buildMouvementExportFileName(campagne, req.body.kind, "pdf")}"`);
    res.send(pdf);
  }),
);

mouvementMailingRouter.post(
  "/text",
  requireRole("ADMIN", "GESTIONNAIRE"),
  asyncHandler(async (req, res) => {
    const result = await buildMouvementLetters(req.body);
    if ("error" in result) return res.status(result.status).json({ error: result.error });
    const { campagne, letters } = result;

    const separator = `\n\n${"=".repeat(70)}\n\n`;
    const text = letters.map(({ to, subject, html }) => `À : ${to} — Sujet : ${subject}\n\n${htmlToPlainText(html)}`).join(separator) + "\n";

    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${buildMouvementExportFileName(campagne, req.body.kind, "txt")}"`);
    res.send(text);
  }),
);
