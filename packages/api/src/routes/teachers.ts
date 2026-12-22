import { Router, type Request, type Response } from "express";
import ExcelJS from "exceljs";
import { prisma } from "../db.js";
import { requireAuth, requireRole } from "../auth/middleware.js";
import {
  isEligibleHorsClasse,
  isEligibleClasseExceptionnelle,
  computeEchelonPromotion,
  parseAncienneteText,
  formatPrenom,
  formatEchelonLabel,
  GRADE_MAPPINGS,
  type GrilleCode,
} from "@spelc/domain";
import { loadLiveGrilles, loadCurrentValeurDuPoint } from "../liveGrilles.js";
import { computeBaStatus } from "../baStatus.js";
import { recomputeAndStorePromotionState, resolveDateProchainePromotion } from "../promotionState.js";
import { deriveAncienneteAReporter } from "../ancienneteReportee.js";
import { normalizeName } from "@spelc/import";

export const teachersRouter = Router();

teachersRouter.use(requireAuth);

/**
 * The rectorat's own "report d'ancienneté" figure, as literally stated by its "AN./CL./RE." marker
 * (TeacherSnapshot.typePromotion + dureeRestante), in the SAME raw "AAaMMmJJj" encoding as the
 * manual correction field below it (Teacher.ancienneteAReporter) — not a human-readable rendering —
 * so an admin can copy it as-is into a manual override. Purely informational as displayed: NOT the
 * value actually fed into the date calculation (see ancienneteReportee.ts's deriveAncienneteAReporter,
 * which deliberately only subtracts it from the date for RE./CL., never AN.). Same gating as
 * ccmaModelTemplate.ts's buildReportAncienneteBlock (real cases: Elise MORIN "CL.", Charlotte
 * BOURGEON "RE.", Benjamin BUYSSCHAERT "AN." — see that function's own doc comment), kept here only
 * to surface this raw figure on the Dashboard next to the "Anc. à reporter" MANUAL correction column,
 * which overrides this automatic derivation when set but is otherwise empty for the vast majority of
 * teachers since no override is normally needed.
 */
function rectoratReportAncienneteRaw(typePromotion: string | null, dureeRestante: string | null): string | null {
  if (typePromotion !== "RE" && typePromotion !== "CL" && typePromotion !== "AN") return null;
  if (dureeRestante === "00a00m00j") return null;
  return dureeRestante;
}

export type TeacherListRow = Awaited<ReturnType<typeof computeTeacherList>>[number];

/**
 * List teachers for a campagne, joined with their latest snapshot, computed promotion state,
 * BA status (when applicable), and adhérent-matching status — the data behind both GET / (JSON,
 * for DashboardPage) and GET /export.xlsx (the "Export Excel" button on that same page), so the
 * two can never drift apart on what a teacher's row actually contains.
 */
export async function computeTeacherList(campagneId?: string) {
  const snapshots = await prisma.teacherSnapshot.findMany({
    where: campagneId ? { campagneId } : undefined,
    include: {
      teacher: {
        include: {
          computedStates: campagneId ? { where: { campagneId } } : true,
          matchCandidate: { include: { adherent: true } },
        },
      },
      // Seul moyen de repérer une fiche créée par la "Saisie manuelle" (routes/saisiesManuelles.ts) :
      // aucun marqueur dédié sur TeacherSnapshot/Teacher, juste le fileName de son RectoratImport
      // synthétique — voir `isManual` ci-dessous.
      import: { select: { fileName: true } },
    },
    orderBy: [{ nomUsage: "asc" }, { prenom: "asc" }],
  });

  const [liveGrilles, liveValeurDuPoint] = await Promise.all([loadLiveGrilles(), loadCurrentValeurDuPoint()]);

  // One or many campagnes depending on whether campagneId was given — a Map keyed by campagneId
  // keeps reliquatPromu lookups correct either way (see schema.prisma's ReliquatPromotion).
  const campagneIds = [...new Set(snapshots.map((s) => s.campagneId))];
  const reliquats = await prisma.reliquatPromotion.findMany({
    where: { campagneId: { in: campagneIds } },
    select: { campagneId: true, teacherId: true },
  });
  const reliquatByCampagne = new Map<string, Set<string>>();
  for (const r of reliquats) {
    if (!reliquatByCampagne.has(r.campagneId)) reliquatByCampagne.set(r.campagneId, new Set());
    reliquatByCampagne.get(r.campagneId)!.add(r.teacherId);
  }

  // Même règle de résolution d'adresse que le mailing (routes/mailing.ts's eligibleRecipients) :
  // adhérent confirmé -> son adresse personnelle (jamais l'académique en repli) ; sinon -> l'export
  // académique par nom/prénom. Exposée ici (TeacherListItem.email) pour l'export Excel "Enseignants
  // promouvables" (confirmé par l'union, 2026-12-22) — jamais affichée sur le tableau de bord lui-même.
  const academicEmails = await prisma.academicEmail.findMany();
  const academicEmailByName = new Map<string, string>();
  for (const a of academicEmails) {
    const key = `${normalizeName(a.nom)}|${normalizeName(a.prenom)}`;
    if (!academicEmailByName.has(key)) academicEmailByName.set(key, a.email);
  }

  const result = snapshots.map((snap) => {
    const state = snap.teacher.computedStates[0];
    const reliquatPromu = reliquatByCampagne.get(snap.campagneId)?.has(snap.teacherId) ?? false;

    // BA candidacy/status/arrival — extracted to baStatus.ts (long rationale kept there) so
    // routes/stats.ts can aggregate over the exact same rule without re-deriving it.
    const { baEchelonDepart, baEligible, baStatus, arrivedThisEchelon } = computeBaStatus({ ...snap, reliquatPromu });

    const gradeMapping = GRADE_MAPPINGS.find((g) => g.grade === snap.grade);

    // null = not applicable (wrong grade or missing ancienneté data), not "not eligible".
    const horsClasseEligible =
      gradeMapping?.accesHorsClasse && snap.ancienneteEchelon != null
        ? isEligibleHorsClasse(snap.echelonActuel, snap.ancienneteEchelon)
        : null;

    const classeExceptionnelleEligible = gradeMapping?.accesClasseExceptionnelle
      ? isEligibleClasseExceptionnelle(snap.echelonActuel, gradeMapping.grille === "HC_AGR" ? "agrege" : "autre")
      : null;

    let echelonActuelAffiche = snap.echelonActuel;
    let computedStateAffiche = state
      ? {
          grilleCode: state.grilleCode,
          echelonSuivant: state.echelonSuivant,
          indiceActuel: state.indiceActuel,
          futurIndice: state.futurIndice,
          gainSalaireBrut: state.gainSalaireBrut,
          gainSalaireNet: state.gainSalaireNet,
          dateProchainePromotion: state.dateProchainePromotion,
        }
      : null;

    if (baEchelonDepart !== null && !arrivedThisEchelon && gradeMapping && snap.dateAccesEchelon) {
      try {
        const promotion = computeEchelonPromotion({
          grille: gradeMapping.grille as GrilleCode,
          echelonDepart: String(baEchelonDepart),
          dateDernierChangementEchelon: snap.dateAccesEchelon.toISOString().slice(0, 10),
          ancienneteADeduire: parseAncienneteText(snap.teacher.ancienneteADeduire),
          ancienneteAReporter: snap.teacher.ancienneteAReporter
            ? parseAncienneteText(snap.teacher.ancienneteAReporter)
            : deriveAncienneteAReporter(snap.typePromotion, snap.dureeRestante),
          grilles: liveGrilles,
          valeurDuPoint: liveValeurDuPoint,
        });
        // Zero-padded to match the convention every raw echelonActuel value already uses ("06",
        // "07"...) — an unpadded "6" here would silently fork the dashboard's Échelon dropdown and
        // filters into two entries for the same échelon, one per underlying string.
        echelonActuelAffiche = String(baEchelonDepart).padStart(2, "0");
        computedStateAffiche = {
          grilleCode: promotion.grille,
          echelonSuivant: String(promotion.echelonSuivant),
          indiceActuel: promotion.indiceActuel,
          futurIndice: promotion.futurIndice,
          gainSalaireBrut: promotion.gainSalaireBrut,
          gainSalaireNet: promotion.gainSalaireNet,
          // Pour tout autre track (AN/CL/RE), le marqueur du rectorat gagne toujours directement
          // quand il existe — mais un candidat BA non confirmé a besoin de la règle "+1 an"
          // propre à la BA (voir resolveDateProchainePromotion, promotionState.ts) : sans elle, un
          // "non_promu" affichait ici la date accélérée hypothétique au lieu de sa vraie date (1
          // an trop tôt) — bug trouvé en testant une saisie manuelle "non promu(e) à la BA", mais
          // qui touchait tout autant une fiche rectorat réelle non confirmée.
          dateProchainePromotion: resolveDateProchainePromotion(
            baStatus,
            snap.dateProchainePromotionRectorat,
            promotion.dateProchainePromotion ? new Date(promotion.dateProchainePromotion) : null,
          ),
        };
      } catch {
        // Échelon introuvable dans la grille (donnée aberrante) — on garde l'affichage d'origine
        // plutôt que de faire échouer toute la liste pour une fiche.
      }
    }

    // Même statut "adhérent réel" que routes/mailing.ts (AUTO_CONFIRMED/CONFIRMED uniquement — un
    // rapprochement encore PENDING_REVIEW ou REJECTED n'a pas d'adresse personnelle fiable à offrir).
    const candidate = snap.teacher.matchCandidate;
    const isAdherentReel = candidate != null && (candidate.status === "AUTO_CONFIRMED" || candidate.status === "CONFIRMED");
    const email = isAdherentReel
      ? candidate!.adherent.mailPersonnel
      : (academicEmailByName.get(`${normalizeName(snap.nomUsage)}|${normalizeName(snap.prenom)}`) ?? null);

    return {
      teacherId: snap.teacherId,
      nom: snap.nomUsage,
      prenom: snap.prenom,
      // Position this record held within its own rectorat file (see schema.prisma's rowIndex) —
      // meaningful only within a single grade (each grade is its own separate file), which is why
      // the "fichier" sort in DashboardPage.tsx groups by grade first, then by this field.
      fileOrder: snap.rowIndex,
      grade: snap.grade,
      // "06"/"83" for a CCMI campagne, null for CCMA — see TeacherSnapshot.departement's own doc
      // comment. Drives the département filter on DashboardPage.tsx.
      departement: snap.departement,
      echelonActuel: echelonActuelAffiche,
      dateAccesEchelon: snap.dateAccesEchelon,
      ancienneteEchelon: snap.ancienneteEchelon,
      avisEvaluation: snap.avisEvaluation,
      computedState: computedStateAffiche,
      email,
      matching: snap.teacher.matchCandidate
        ? {
            status: snap.teacher.matchCandidate.status,
            adherentNom: snap.teacher.matchCandidate.adherent.nom,
            adherentPrenom: snap.teacher.matchCandidate.adherent.prenom,
          }
        // isAdherentCorrige (Teacher.isAdherentCorrige's own doc comment) n'a jamais pu changer
        // l'adresse d'envoi ni le vrai rapprochement — mais une fiche sans aucun MatchCandidate
        // (toute "Saisie manuelle", voir isManual plus bas) n'a structurellement aucun autre moyen
        // d'être affichée "Adhérent" ici ; routes/mailing.ts applique déjà le même override pour
        // le courrier (`isAdherent = teacher.isAdherentCorrige ?? isAdherentReel`), cette colonne
        // ne faisait que l'ignorer.
        : { status: "NON_ADHERENT" as const, isAdherentCorrige: snap.teacher.isAdherentCorrige ?? undefined },
      // The rendez-vous de carrière échelon the BA rule actually describes (6 or 8) — same value
      // as `echelonActuel` above once corrected for an unconfirmed candidate, surfaced explicitly
      // here for the "Éligibilité BA" column.
      baEchelonDepart: baEchelonDepart ?? null,
      // "promu" / "non_promu" = BA candidate, per the rectorat's own "Pro" marker alone (including
      // agrégés — their BA is decided directly at académie level, no national ministry step) ; null
      // = not a BA candidate this cycle (no "BA" marker). baEligible below never gates this — see
      // baStatus.ts's own doc comment for why.
      baStatus,
      baEligible,
      horsClasseEligible,
      classeExceptionnelleEligible,
      // Manual corrections (see Teacher.ancienneteADeduire/ancienneteAReporter's doc comments) —
      // exposed so DashboardPage can show which teachers carry one and let an admin edit it.
      ancienneteADeduire: snap.teacher.ancienneteADeduire,
      ancienneteADeduireNote: snap.teacher.ancienneteADeduireNote,
      ancienneteAReporter: snap.teacher.ancienneteAReporter,
      ancienneteAReporterNote: snap.teacher.ancienneteAReporterNote,
      // Figure brute du rectorat (voir rectoratReportAncienneteRaw) — affichée à titre informatif à
      // côté de la correction manuelle ci-dessus, jamais utilisée comme valeur de repli.
      ancienneteAReporterRectorat: rectoratReportAncienneteRaw(snap.typePromotion, snap.dureeRestante),
      // Voir le commentaire sur `import` ci-dessus — pilote le badge "Saisie manuelle" affiché par
      // DashboardPage.tsx et le filtre de SaisiesManuellesPage.tsx (routes/saisiesManuelles.ts).
      isManual: snap.import.fileName === "Saisie manuelle",
    };
  });

  return result;
}

teachersRouter.get("/", async (req, res) => {
  const campagneId = typeof req.query.campagneId === "string" ? req.query.campagneId : undefined;
  res.json(await computeTeacherList(campagneId));
});

const MATCHING_LABEL: Record<string, string> = {
  AUTO_CONFIRMED: "Adhérent (auto)",
  CONFIRMED: "Adhérent (confirmé)",
  PENDING_REVIEW: "À vérifier",
  REJECTED: "Non lié",
  NON_ADHERENT: "Non adhérent",
};

/** Même libellé que DashboardPage.tsx's matchingLabel() — voir le commentaire sur `matching` dans
 * computeTeacherList pour pourquoi isAdherentCorrige doit gagner ici. */
function matchingLabel(t: Pick<TeacherListRow, "matching">): string {
  if (t.matching.status === "NON_ADHERENT" && t.matching.isAdherentCorrige) return "Adhérent (forcé)";
  return MATCHING_LABEL[t.matching.status];
}

function formatDateFr(d: Date | string | null): string {
  if (!d) return "";
  const date = typeof d === "string" ? new Date(d) : d;
  return date.toLocaleDateString("fr-FR");
}

/** Mirrors DashboardPage.tsx's own baCell() exactly — same gating on baStatus (not baEligible,
 * see that function's doc comment) and the same "(départ éch. X)" suffix when still at the BA's
 * own starting échelon — so the exported "Éligibilité BA" column reads identically to the screen. */
function baLabel(t: TeacherListRow): string {
  if (t.baStatus === null) return "—";
  const atDepart = t.baEchelonDepart != null && Number(t.echelonActuel) === t.baEchelonDepart;
  const dep = atDepart ? ` (départ éch. ${t.baEchelonDepart})` : "";
  if (t.baStatus === "promu") return `Promu BA${dep}`;
  return `Éligible à la BA - non promu${dep}`;
}

/**
 * Excel export of "Enseignants promouvables" (DashboardPage.tsx) — every column shown there, for
 * the campagne's full teacher list (not scoped to whatever filters/sort are active on screen at
 * the time, same "export everything for this campagne" stance as
 * /adherents/eligibles-non-presents.xlsx).
 */
teachersRouter.get("/export.xlsx", async (req, res) => {
  const campagneId = typeof req.query.campagneId === "string" ? req.query.campagneId : undefined;
  if (!campagneId) return res.status(400).json({ error: "campagneId requis" });

  const teachers = await computeTeacherList(campagneId);
  const hasDepartement = teachers.some((t) => t.departement != null);

  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Enseignants promouvables");
  const headers = [
    "Nom",
    "Prénom",
    "Grade",
    ...(hasDepartement ? ["Département"] : []),
    "Échelon actuel",
    "Échelon suivant",
    "Date échelon actuel",
    "Ancienneté échelon (années)",
    "Anc. à déduire",
    "Anc. à reporter",
    "Prochaine promotion",
    "Gain net",
    "Adhérent",
    "E-mail",
    "Éligibilité BA",
  ];
  sheet.addRow(headers).font = { bold: true };

  for (const t of teachers) {
    sheet.addRow([
      t.nom,
      formatPrenom(t.prenom),
      t.grade,
      ...(hasDepartement ? [t.departement ?? ""] : []),
      formatEchelonLabel(t.echelonActuel),
      t.computedState ? formatEchelonLabel(t.computedState.echelonSuivant) : "",
      formatDateFr(t.dateAccesEchelon),
      t.ancienneteEchelon ?? "",
      t.ancienneteADeduire ?? "",
      t.ancienneteAReporter ?? "",
      formatDateFr(t.computedState?.dateProchainePromotion ?? null),
      t.computedState ? t.computedState.gainSalaireNet : "",
      matchingLabel(t),
      t.email ?? "",
      baLabel(t),
    ]);
  }

  sheet.columns.forEach((col) => {
    let max = 10;
    for (const v of col.values ?? []) {
      if (v == null) continue;
      max = Math.max(max, String(v).length);
    }
    col.width = Math.min(max + 2, 40);
  });

  const buffer = await workbook.xlsx.writeBuffer();
  res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  res.setHeader("Content-Disposition", `attachment; filename="enseignants_promouvables.xlsx"`);
  // Same cross-@types/node Buffer/ArrayBuffer mismatch worked around identically in
  // routes/adherents.ts and packages/import/src/adherentXlsxParser.ts.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  res.send(Buffer.from(buffer as any));
});

teachersRouter.get("/:id", async (req, res) => {
  const teacher = await prisma.teacher.findUnique({
    where: { id: req.params.id },
    include: {
      snapshots: { orderBy: { dateAccesEchelon: "desc" } },
      computedStates: true,
      matchCandidate: { include: { adherent: true } },
    },
  });
  if (!teacher) return res.status(404).json({ error: "Enseignant introuvable" });
  res.json(teacher);
});

/**
 * Recomputes ComputedPromotionState for every campagne `teacherId` has a snapshot in, using the
 * given (possibly just-updated) manual corrections — shared by the "ancienneté à déduire" and
 * "ancienneté à reporter" PUT endpoints below so editing one always recomputes with BOTH
 * corrections' current values, never accidentally dropping the other while it's mid-edit.
 */
async function recomputeAllSnapshotsForTeacher(
  teacherId: string,
  corrections: { ancienneteADeduire: string | null; ancienneteAReporter: string | null },
): Promise<string[]> {
  const snapshots = await prisma.teacherSnapshot.findMany({ where: { teacherId } });
  const [liveGrilles, liveValeurDuPoint, reliquats] = await Promise.all([
    loadLiveGrilles(),
    loadCurrentValeurDuPoint(),
    prisma.reliquatPromotion.findMany({ where: { teacherId }, select: { campagneId: true } }),
  ]);
  const reliquatCampagneIds = new Set(reliquats.map((r) => r.campagneId));
  const warnings: string[] = [];
  for (const snap of snapshots) {
    const { warning } = await recomputeAndStorePromotionState({
      teacherId,
      campagneId: snap.campagneId,
      grade: snap.grade,
      echelonActuel: snap.echelonActuel,
      dateAccesEchelon: snap.dateAccesEchelon,
      typePromotion: snap.typePromotion,
      dureeRestante: snap.dureeRestante,
      ancienneteADeduireRaw: corrections.ancienneteADeduire,
      ancienneteAReporterManualRaw: corrections.ancienneteAReporter,
      proTypePromotion: snap.proTypePromotion,
      proConfirmee: snap.proConfirmee,
      dateProchainePromotionRectorat: snap.dateProchainePromotionRectorat,
      ancienneteEchelon: snap.ancienneteEchelon,
      reliquatPromu: reliquatCampagneIds.has(snap.campagneId),
      liveGrilles,
      liveValeurDuPoint,
    });
    if (warning) warnings.push(warning);
  }
  return warnings;
}

function parseAncienneteBody(req: Request, res: Response, fieldName: string): string | null | undefined {
  const raw = (req.body as Record<string, unknown>)[fieldName];
  const trimmed = typeof raw === "string" ? raw.trim() : null;
  try {
    if (trimmed) parseAncienneteText(trimmed);
  } catch {
    res.status(400).json({ error: `Format attendu "AAaMMmJJj" (ex. "01a06m00j"), reçu ${JSON.stringify(trimmed)}` });
    return undefined;
  }
  return trimmed || null;
}

/**
 * Sets or clears a teacher's "ancienneté à déduire" correction (see Teacher.ancienneteADeduire's
 * doc comment) — a manual admin correction for career interruptions (disponibilité, congé longue
 * durée...) that the rectorat file's own "date d'accès à l'échelon" doesn't reflect. Recomputes
 * ComputedPromotionState immediately for every campagne this teacher has a snapshot in, so the
 * correction is visible right away rather than only after the next rectorat reimport.
 */
teachersRouter.put("/:id/anciennete-a-deduire", requireRole("ADMIN", "GESTIONNAIRE"), async (req, res) => {
  const raw = parseAncienneteBody(req, res, "ancienneteADeduire");
  if (raw === undefined) return; // response already sent by parseAncienneteBody

  const { ancienneteADeduireNote } = req.body as { ancienneteADeduireNote?: string | null };
  const teacher = await prisma.teacher.findUnique({ where: { id: req.params.id } });
  if (!teacher) return res.status(404).json({ error: "Enseignant introuvable" });

  await prisma.teacher.update({
    where: { id: req.params.id },
    data: { ancienneteADeduire: raw, ancienneteADeduireNote: ancienneteADeduireNote?.trim() || null },
  });

  const warnings = await recomputeAllSnapshotsForTeacher(teacher.id, {
    ancienneteADeduire: raw,
    ancienneteAReporter: teacher.ancienneteAReporter,
  });

  res.json({ ancienneteADeduire: raw, ancienneteADeduireNote: ancienneteADeduireNote?.trim() || null, warnings });
});

/**
 * Sets or clears a teacher's "ancienneté à reporter" correction (see Teacher.ancienneteAReporter's
 * doc comment) — a manual admin override for the credited duration normally derived automatically
 * from the rectorat's own RE./CL. marker, for the rare case that derivation misses or gets it wrong.
 * Same immediate-recompute behavior as the "ancienneté à déduire" endpoint above.
 */
teachersRouter.put("/:id/anciennete-a-reporter", requireRole("ADMIN", "GESTIONNAIRE"), async (req, res) => {
  const raw = parseAncienneteBody(req, res, "ancienneteAReporter");
  if (raw === undefined) return; // response already sent by parseAncienneteBody

  const { ancienneteAReporterNote } = req.body as { ancienneteAReporterNote?: string | null };
  const teacher = await prisma.teacher.findUnique({ where: { id: req.params.id } });
  if (!teacher) return res.status(404).json({ error: "Enseignant introuvable" });

  await prisma.teacher.update({
    where: { id: req.params.id },
    data: { ancienneteAReporter: raw, ancienneteAReporterNote: ancienneteAReporterNote?.trim() || null },
  });

  const warnings = await recomputeAllSnapshotsForTeacher(teacher.id, {
    ancienneteADeduire: teacher.ancienneteADeduire,
    ancienneteAReporter: raw,
  });

  res.json({ ancienneteAReporter: raw, ancienneteAReporterNote: ancienneteAReporterNote?.trim() || null, warnings });
});
