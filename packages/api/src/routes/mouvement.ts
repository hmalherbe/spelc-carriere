import { Router } from "express";
import multer from "multer";
import { z } from "zod";
import { prisma } from "../db.js";
import { requireAuth, requireRole } from "../auth/middleware.js";
import { asyncHandler } from "../asyncHandler.js";
import { parsePosteRecensementXlsx } from "@spelc/import";
import { computeMouvementPlacement, CODE_PRIORITE_ORDER, type CodePriorite } from "@spelc/domain";

export const mouvementRouter = Router();
mouvementRouter.use(requireAuth);

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });

async function requireMouvementCampagne(
  campagneId: string,
): Promise<{ error: string; status: 404 | 400 } | { campagne: NonNullable<Awaited<ReturnType<typeof prisma.campagne.findUnique>>> }> {
  const campagne = await prisma.campagne.findUnique({ where: { id: campagneId } });
  if (!campagne) return { error: "Campagne introuvable", status: 404 };
  if (campagne.nature !== "MOUVEMENT") return { error: "Cette campagne n'est pas une campagne de mouvement.", status: 400 };
  return { campagne };
}

// ---------------------------------------------------------------------------
// Postes — recensement des services vacants (V) / susceptibles de l'être (SV), voir
// packages/import/src/posteRecensementXlsxParser.ts pour le format accepté.
// ---------------------------------------------------------------------------

mouvementRouter.get(
  "/postes",
  asyncHandler(async (req, res) => {
    const campagneId = typeof req.query.campagneId === "string" ? req.query.campagneId : undefined;
    if (!campagneId) return res.status(400).json({ error: "campagneId requis" });

    const postes = await prisma.poste.findMany({
      where: { campagneId },
      include: { etablissement: true },
      orderBy: [{ etablissement: { nom: "asc" } }, { numeroPoste: "asc" }],
    });
    res.json(postes);
  }),
);

mouvementRouter.post(
  "/postes/import",
  requireRole("ADMIN", "GESTIONNAIRE"),
  upload.single("file"),
  asyncHandler(async (req, res) => {
    const { campagneId } = req.body as { campagneId?: string };
    if (!campagneId) return res.status(400).json({ error: "campagneId requis" });
    if (!req.file) return res.status(400).json({ error: "Fichier requis (champ 'file'), au format Excel (.xlsx)" });

    const check = await requireMouvementCampagne(campagneId);
    if (!("campagne" in check)) return res.status(check.status).json({ error: check.error });

    const { records, warnings } = await parsePosteRecensementXlsx(req.file.buffer);
    if (records.length === 0) {
      return res.status(422).json({ error: "Aucun poste reconnu dans ce fichier.", warnings });
    }

    // Numérotation auto par établissement pour les postes sans "Numéro de poste" dans le fichier
    // (absent de l'annexe officielle — voir le doc comment du parseur) : un compteur par code UAI,
    // repris là où l'établissement a déjà des postes importés dans cette campagne.
    const existingCounts = await prisma.poste.groupBy({
      by: ["etablissementId"],
      where: { campagneId, numeroPoste: { startsWith: "AUTO-" } },
      _count: { _all: true },
    });
    const autoCounters = new Map(existingCounts.map((c) => [c.etablissementId, c._count._all]));

    let imported = 0;
    for (const record of records) {
      await prisma.etablissement.upsert({
        where: { codeUai: record.codeUai },
        update: { nom: record.etablissementNom, commune: record.commune, departement: record.departement },
        create: { codeUai: record.codeUai, nom: record.etablissementNom, commune: record.commune, departement: record.departement },
      });

      let numeroPoste = record.numeroPoste;
      if (!numeroPoste) {
        const next = (autoCounters.get(record.codeUai) ?? 0) + 1;
        autoCounters.set(record.codeUai, next);
        numeroPoste = `AUTO-${next}`;
      }

      await prisma.poste.upsert({
        where: { campagneId_etablissementId_numeroPoste: { campagneId, etablissementId: record.codeUai, numeroPoste } },
        update: {
          disciplineCode: record.disciplineCode,
          disciplineLibelle: record.disciplineLibelle,
          quotite: record.quotite,
          statut: record.statut,
          motif: record.motif,
        },
        create: {
          campagneId,
          etablissementId: record.codeUai,
          numeroPoste,
          disciplineCode: record.disciplineCode,
          disciplineLibelle: record.disciplineLibelle,
          quotite: record.quotite,
          statut: record.statut,
          motif: record.motif,
        },
      });
      imported++;
    }

    res.status(201).json({ imported, warnings });
  }),
);

const posteSchema = z.object({
  etablissementCodeUai: z.string().min(1),
  etablissementNom: z.string().min(1),
  numeroPoste: z.string().min(1),
  disciplineCode: z.string().nullable().optional(),
  disciplineLibelle: z.string().nullable().optional(),
  quotite: z.number().positive(),
  statut: z.enum(["VACANT", "SUSCEPTIBLE_VACANT"]),
  motif: z.string().nullable().optional(),
  reserveChefEtablissement: z.boolean().optional(),
  profilRequis: z.string().nullable().optional(),
});

mouvementRouter.post(
  "/postes",
  requireRole("ADMIN", "GESTIONNAIRE"),
  asyncHandler(async (req, res) => {
    const parsed = posteSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Corps de requête invalide", details: parsed.error.flatten() });
    const { campagneId } = req.body as { campagneId?: string };
    if (!campagneId) return res.status(400).json({ error: "campagneId requis" });

    const check = await requireMouvementCampagne(campagneId);
    if (!("campagne" in check)) return res.status(check.status).json({ error: check.error });

    const d = parsed.data;
    await prisma.etablissement.upsert({
      where: { codeUai: d.etablissementCodeUai },
      update: { nom: d.etablissementNom },
      create: { codeUai: d.etablissementCodeUai, nom: d.etablissementNom },
    });

    const poste = await prisma.poste.create({
      data: {
        campagneId,
        etablissementId: d.etablissementCodeUai,
        numeroPoste: d.numeroPoste,
        disciplineCode: d.disciplineCode,
        disciplineLibelle: d.disciplineLibelle,
        quotite: d.quotite,
        statut: d.statut,
        motif: d.motif,
        reserveChefEtablissement: d.reserveChefEtablissement ?? false,
        profilRequis: d.profilRequis,
      },
      include: { etablissement: true },
    });
    res.status(201).json(poste);
  }),
);

const posteUpdateSchema = posteSchema.omit({ etablissementCodeUai: true, etablissementNom: true }).partial();

mouvementRouter.patch(
  "/postes/:id",
  requireRole("ADMIN", "GESTIONNAIRE"),
  asyncHandler(async (req, res) => {
    const parsed = posteUpdateSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Corps de requête invalide", details: parsed.error.flatten() });
    const poste = await prisma.poste.update({ where: { id: req.params.id }, data: parsed.data, include: { etablissement: true } });
    res.json(poste);
  }),
);

mouvementRouter.delete(
  "/postes/:id",
  requireRole("ADMIN", "GESTIONNAIRE"),
  asyncHandler(async (req, res) => {
    await prisma.poste.delete({ where: { id: req.params.id } });
    res.status(204).end();
  }),
);

// ---------------------------------------------------------------------------
// Candidatures & vœux — saisie manuelle (le fichier d'export des candidatures/vœux de
// l'application académique "Colibris"/"Mouvement" n'étant pas un format connu/confirmé, à la
// différence de l'annexe "Recensement" des postes — voir le plan de ce module).
// ---------------------------------------------------------------------------

mouvementRouter.get(
  "/candidatures",
  asyncHandler(async (req, res) => {
    const campagneId = typeof req.query.campagneId === "string" ? req.query.campagneId : undefined;
    if (!campagneId) return res.status(400).json({ error: "campagneId requis" });

    const candidatures = await prisma.candidatureMouvement.findMany({
      where: { campagneId },
      include: { voeux: { include: { poste: { include: { etablissement: true } } }, orderBy: { rang: "asc" } } },
      orderBy: [{ codePriorite: "asc" }, { ancienneteJours: "desc" }],
    });
    res.json(candidatures);
  }),
);

const candidatureSchema = z.object({
  nomUsage: z.string().min(1),
  prenom: z.string().min(1),
  codePriorite: z.enum(CODE_PRIORITE_ORDER as unknown as [CodePriorite, ...CodePriorite[]]),
  ancienneteJours: z.number().int().min(0),
  disciplineCode: z.string().nullable().optional(),
  disciplineLibelle: z.string().nullable().optional(),
  estEnseignantPublic: z.boolean().optional(),
});

mouvementRouter.post(
  "/candidatures",
  requireRole("ADMIN", "GESTIONNAIRE"),
  asyncHandler(async (req, res) => {
    const parsed = candidatureSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Corps de requête invalide", details: parsed.error.flatten() });
    const { campagneId } = req.body as { campagneId?: string };
    if (!campagneId) return res.status(400).json({ error: "campagneId requis" });

    const check = await requireMouvementCampagne(campagneId);
    if (!("campagne" in check)) return res.status(check.status).json({ error: check.error });

    const candidature = await prisma.candidatureMouvement.create({ data: { campagneId, ...parsed.data } });
    res.status(201).json(candidature);
  }),
);

const candidatureUpdateSchema = candidatureSchema.partial();

mouvementRouter.patch(
  "/candidatures/:id",
  requireRole("ADMIN", "GESTIONNAIRE"),
  asyncHandler(async (req, res) => {
    const parsed = candidatureUpdateSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Corps de requête invalide", details: parsed.error.flatten() });
    const candidature = await prisma.candidatureMouvement.update({ where: { id: req.params.id }, data: parsed.data });
    res.json(candidature);
  }),
);

mouvementRouter.delete(
  "/candidatures/:id",
  requireRole("ADMIN", "GESTIONNAIRE"),
  asyncHandler(async (req, res) => {
    await prisma.candidatureMouvement.delete({ where: { id: req.params.id } });
    res.status(204).end();
  }),
);

const voeuxSchema = z.object({ posteIds: z.array(z.string().min(1)).max(20) });

/** Remplace entièrement la liste ordonnée des vœux d'une candidature (rang = position dans le
 * tableau, 1-indexé) — plus simple qu'un CRUD vœu par vœu pour un ordre qui change souvent dans son
 * ensemble (réordonner, en retirer un). */
mouvementRouter.put(
  "/candidatures/:id/voeux",
  requireRole("ADMIN", "GESTIONNAIRE"),
  asyncHandler(async (req, res) => {
    const parsed = voeuxSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Corps de requête invalide", details: parsed.error.flatten() });

    const candidatureId = req.params.id;
    await prisma.$transaction([
      prisma.voeuMouvement.deleteMany({ where: { candidatureId } }),
      prisma.voeuMouvement.createMany({
        data: parsed.data.posteIds.map((posteId, i) => ({ candidatureId, posteId, rang: i + 1 })),
      }),
    ]);

    const voeux = await prisma.voeuMouvement.findMany({
      where: { candidatureId },
      include: { poste: { include: { etablissement: true } } },
      orderBy: { rang: "asc" },
    });
    res.json(voeux);
  }),
);

// ---------------------------------------------------------------------------
// Avis et classement des chefs d'établissement — un avis par (poste, candidature).
// ---------------------------------------------------------------------------

mouvementRouter.get(
  "/avis",
  asyncHandler(async (req, res) => {
    const campagneId = typeof req.query.campagneId === "string" ? req.query.campagneId : undefined;
    if (!campagneId) return res.status(400).json({ error: "campagneId requis" });

    const avis = await prisma.avisChefEtablissement.findMany({
      where: { poste: { campagneId } },
      include: { poste: { include: { etablissement: true } }, candidature: true },
    });
    res.json(avis);
  }),
);

const avisSchema = z.object({
  posteId: z.string().min(1),
  candidatureId: z.string().min(1),
  classement: z.number().int().positive().nullable().optional(),
  avis: z.enum(["FAVORABLE", "DEFAVORABLE"]).nullable().optional(),
  motifRefus: z.string().nullable().optional(),
});

mouvementRouter.put(
  "/avis",
  requireRole("ADMIN", "GESTIONNAIRE"),
  asyncHandler(async (req, res) => {
    const parsed = avisSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Corps de requête invalide", details: parsed.error.flatten() });
    const { posteId, candidatureId, ...rest } = parsed.data;

    const avis = await prisma.avisChefEtablissement.upsert({
      where: { posteId_candidatureId: { posteId, candidatureId } },
      update: rest,
      create: { posteId, candidatureId, ...rest },
    });
    res.json(avis);
  }),
);

// ---------------------------------------------------------------------------
// Placement proposé — voir computeMouvementPlacement (@spelc/domain). Simulation/aide à la
// décision, jamais une exécution automatique : toute ligne `manuel: true` est préservée d'un
// recalcul (voir AffectationMouvement.manuel's doc comment dans schema.prisma).
// ---------------------------------------------------------------------------

mouvementRouter.post(
  "/placement/compute",
  requireRole("ADMIN", "GESTIONNAIRE"),
  asyncHandler(async (req, res) => {
    const campagneId = typeof req.query.campagneId === "string" ? req.query.campagneId : undefined;
    if (!campagneId) return res.status(400).json({ error: "campagneId requis" });

    const check = await requireMouvementCampagne(campagneId);
    if (!("campagne" in check)) return res.status(check.status).json({ error: check.error });

    const [postes, candidatures, voeux, avis] = await Promise.all([
      prisma.poste.findMany({ where: { campagneId } }),
      prisma.candidatureMouvement.findMany({ where: { campagneId } }),
      prisma.voeuMouvement.findMany({ where: { candidature: { campagneId } } }),
      prisma.avisChefEtablissement.findMany({ where: { poste: { campagneId } } }),
    ]);

    const resultat = computeMouvementPlacement(
      postes.map((p) => ({ id: p.id, disciplineCode: p.disciplineCode, reserveChefEtablissement: p.reserveChefEtablissement })),
      candidatures.map((c) => ({
        id: c.id,
        codePriorite: c.codePriorite as CodePriorite,
        ancienneteJours: c.ancienneteJours,
        disciplineCode: c.disciplineCode,
      })),
      voeux.map((v) => ({ candidatureId: v.candidatureId, rang: v.rang, posteId: v.posteId })),
      avis.map((a) => ({ posteId: a.posteId, candidatureId: a.candidatureId, avis: a.avis, classement: a.classement })),
    );

    // Ne touche jamais une ligne corrigée à la main (manuel: true) — seules les lignes calculées
    // (manuel: false) sont effacées puis régénérées à chaque appel. `skipDuplicates` : le calcul
    // peut proposer à nouveau exactement le (poste, candidat) d'une ligne manuelle déjà en place
    // (ex. la correction confirme le résultat de l'algorithme) — la contrainte unique
    // (posteId, candidatureId) rejetterait sinon tout le recalcul avec une erreur 500, alors que la
    // ligne manuelle existante doit simplement être conservée telle quelle.
    await prisma.$transaction([
      prisma.affectationMouvement.deleteMany({ where: { manuel: false, poste: { campagneId } } }),
      prisma.affectationMouvement.createMany({
        data: resultat.map((r) => ({ posteId: r.posteId, candidatureId: r.candidatureId, rangPriorite: r.rangPriorite })),
        skipDuplicates: true,
      }),
    ]);

    res.json({ placed: resultat.length, postesNonPourvus: postes.length - resultat.length });
  }),
);

mouvementRouter.get(
  "/placement",
  asyncHandler(async (req, res) => {
    const campagneId = typeof req.query.campagneId === "string" ? req.query.campagneId : undefined;
    if (!campagneId) return res.status(400).json({ error: "campagneId requis" });

    const affectations = await prisma.affectationMouvement.findMany({
      where: { poste: { campagneId } },
      include: { poste: { include: { etablissement: true } }, candidature: true },
      orderBy: { rangPriorite: "asc" },
    });
    res.json(affectations);
  }),
);

const affectationUpdateSchema = z.object({
  statut: z.enum(["PROPOSE_ALGO", "RETENU_CCMA", "ACCEPTE", "REFUSE", "NOTIFIE"]).optional(),
});

mouvementRouter.patch(
  "/placement/:id",
  requireRole("ADMIN", "GESTIONNAIRE"),
  asyncHandler(async (req, res) => {
    const parsed = affectationUpdateSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Corps de requête invalide", details: parsed.error.flatten() });
    // Toute correction manuelle depuis cet écran marque la ligne `manuel: true` — survit au
    // prochain recalcul plutôt que d'être effacée comme une ligne purement calculée.
    const affectation = await prisma.affectationMouvement.update({
      where: { id: req.params.id },
      data: { ...parsed.data, manuel: true },
      include: { poste: { include: { etablissement: true } }, candidature: true },
    });
    res.json(affectation);
  }),
);
