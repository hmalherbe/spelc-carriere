import { Router } from "express";
import multer from "multer";
import { z } from "zod";
import { prisma } from "../db.js";
import { requireAuth, requireRole } from "../auth/middleware.js";
import { asyncHandler } from "../asyncHandler.js";
import { parsePosteRecensementXlsx, normalizeName } from "@spelc/import";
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
          quotiteHeures: record.quotiteHeures,
          statut: record.statut,
          motif: record.motif,
        },
        create: {
          campagneId,
          etablissementId: record.codeUai,
          numeroPoste,
          disciplineCode: record.disciplineCode,
          disciplineLibelle: record.disciplineLibelle,
          quotiteHeures: record.quotiteHeures,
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
  quotiteHeures: z.number().positive(),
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
        quotiteHeures: d.quotiteHeures,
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
// Établissements — registre léger, alimenté au fil des imports de postes (upsert par codeUai).
// Latitude/longitude sont saisies à la main ici (aucun géocodage automatique disponible — voir le
// plan de ce module) et utilisées par computeMouvementPlacement pour rapprocher géographiquement
// les compléments de service hors vœu.
// ---------------------------------------------------------------------------

mouvementRouter.get(
  "/etablissements",
  asyncHandler(async (req, res) => {
    const campagneId = typeof req.query.campagneId === "string" ? req.query.campagneId : undefined;
    const etablissements = await prisma.etablissement.findMany({
      where: campagneId ? { postes: { some: { campagneId } } } : undefined,
      orderBy: { nom: "asc" },
    });
    res.json(etablissements);
  }),
);

const etablissementUpdateSchema = z.object({
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
});

mouvementRouter.patch(
  "/etablissements/:codeUai",
  requireRole("ADMIN", "GESTIONNAIRE"),
  asyncHandler(async (req, res) => {
    const parsed = etablissementUpdateSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Corps de requête invalide", details: parsed.error.flatten() });
    const etablissement = await prisma.etablissement.update({ where: { codeUai: req.params.codeUai }, data: parsed.data });
    res.json(etablissement);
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
  quotiteReferenceHeures: z.number().int().positive(),
  estEnseignantPublic: z.boolean().optional(),
  email: z.string().email().nullable().optional(),
});

/** Associe cette candidature à un Teacher stable — nécessaire pour envoyer un mailing (MailingLog
 * exige un teacherId, voir schema.prisma) — en réutilisant un Teacher déjà créé pour le même nom
 * normalisé (une autre candidature de mouvement, ou un import échelon/HC-EXC), sinon un nouveau
 * Teacher vide. Même principe que l'import HC/EXC (routes/imports.ts) : identité stable par nom
 * normalisé, pas de rapprochement adhérent pour ce module (voir le plan de ce module). Exporté pour
 * être réutilisé par mouvementMailing.ts (rattrapage paresseux des candidatures créées avant
 * l'ajout de ce champ). */
export async function resolveOrCreateTeacherForCandidature(nomUsage: string, prenom: string): Promise<string> {
  const nomNorm = normalizeName(nomUsage);
  const prenomNorm = normalizeName(prenom);
  const candidatesAvecTeacher = await prisma.candidatureMouvement.findMany({
    where: { teacherId: { not: null } },
    select: { teacherId: true, nomUsage: true, prenom: true },
  });
  const match = candidatesAvecTeacher.find((c) => normalizeName(c.nomUsage) === nomNorm && normalizeName(c.prenom) === prenomNorm);
  if (match) return match.teacherId!;
  const teacher = await prisma.teacher.create({ data: {} });
  return teacher.id;
}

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

    const teacherId = await resolveOrCreateTeacherForCandidature(parsed.data.nomUsage, parsed.data.prenom);
    const candidature = await prisma.candidatureMouvement.create({ data: { campagneId, teacherId, ...parsed.data } });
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

    const [postes, candidatures, voeux, avis, etablissements] = await Promise.all([
      prisma.poste.findMany({ where: { campagneId } }),
      prisma.candidatureMouvement.findMany({ where: { campagneId } }),
      prisma.voeuMouvement.findMany({ where: { candidature: { campagneId } } }),
      prisma.avisChefEtablissement.findMany({ where: { poste: { campagneId } } }),
      prisma.etablissement.findMany({ where: { postes: { some: { campagneId } } } }),
    ]);

    // Un poste déjà pourvu à la main (ex. placement manuel depuis l'écran Placement proposé, voir
    // PATCH /placement/:id) ne doit JAMAIS recevoir une seconde ligne proposée par le calcul : la
    // ligne manuelle n'est pas effacée (manuel: true, voir deleteMany ci-dessous), mais sans ce
    // filtre le résultat du calcul pour ce même poste — un (posteId, candidatureId) différent de la
    // ligne manuelle — passerait quand même le `skipDuplicates` (la contrainte unique porte sur la
    // PAIRE, pas sur le posteId seul) et créerait une 2e ligne concurrente pour le même poste. Les
    // heures de ces postes manuels sont aussi déduites de la quotité de référence transmise à
    // l'algorithme (ci-dessous), pour ne jamais lui faire recombler une quotité déjà pourvue à la
    // main sur un AUTRE poste du même candidat.
    const correctionsManuelles = await prisma.affectationMouvement.findMany({
      where: { manuel: true, poste: { campagneId } },
      include: { poste: true },
    });
    const postesAvecCorrectionManuelle = new Set(correctionsManuelles.map((a) => a.posteId));
    const heuresManuellesParCandidat = new Map<string, number>();
    for (const a of correctionsManuelles) {
      heuresManuellesParCandidat.set(a.candidatureId, (heuresManuellesParCandidat.get(a.candidatureId) ?? 0) + a.poste.quotiteHeures);
    }

    const resultat = computeMouvementPlacement(
      postes.map((p) => ({
        id: p.id,
        etablissementId: p.etablissementId,
        disciplineCode: p.disciplineCode,
        reserveChefEtablissement: p.reserveChefEtablissement,
        quotiteHeures: p.quotiteHeures,
      })),
      candidatures.map((c) => ({
        id: c.id,
        codePriorite: c.codePriorite as CodePriorite,
        ancienneteJours: c.ancienneteJours,
        disciplineCode: c.disciplineCode,
        quotiteReferenceHeures: Math.max(0, c.quotiteReferenceHeures - (heuresManuellesParCandidat.get(c.id) ?? 0)),
      })),
      voeux.map((v) => ({ candidatureId: v.candidatureId, rang: v.rang, posteId: v.posteId })),
      avis.map((a) => ({ posteId: a.posteId, candidatureId: a.candidatureId, avis: a.avis, classement: a.classement })),
      etablissements.map((e) => ({ id: e.codeUai, latitude: e.latitude, longitude: e.longitude })),
    );
    const resultatAInserer = resultat.filter((r) => !postesAvecCorrectionManuelle.has(r.posteId));

    // Ne touche jamais une ligne corrigée à la main (manuel: true) — seules les lignes calculées
    // (manuel: false) sont effacées puis régénérées à chaque appel. `skipDuplicates` : le calcul
    // peut proposer à nouveau exactement le (poste, candidat) d'une ligne manuelle déjà en place
    // (ex. la correction confirme le résultat de l'algorithme) — la contrainte unique
    // (posteId, candidatureId) rejetterait sinon tout le recalcul avec une erreur 500, alors que la
    // ligne manuelle existante doit simplement être conservée telle quelle.
    await prisma.$transaction([
      prisma.affectationMouvement.deleteMany({ where: { manuel: false, poste: { campagneId } } }),
      prisma.affectationMouvement.createMany({
        data: resultatAInserer.map((r) => ({ posteId: r.posteId, candidatureId: r.candidatureId, rangPriorite: r.rangPriorite, horsVoeu: r.horsVoeu })),
        skipDuplicates: true,
      }),
    ]);

    res.json({ placed: resultatAInserer.length + postesAvecCorrectionManuelle.size, postesNonPourvus: postes.length - resultatAInserer.length - postesAvecCorrectionManuelle.size });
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
  // Placement manuel : remplace le candidat retenu pour ce poste (voir MouvementPlacementPage.tsx,
  // la liste déroulante "Candidat"), par exemple quand l'union veut proposer quelqu'un d'autre que
  // le calcul. Validé ci-dessous : même campagne, et jamais au-delà de la quotité de référence du
  // candidat (il peut en revanche détenir plusieurs postes, y compris dans des établissements
  // différents — service partagé, confirmé par l'union, 2026-12-21).
  candidatureId: z.string().min(1).optional(),
});

mouvementRouter.patch(
  "/placement/:id",
  requireRole("ADMIN", "GESTIONNAIRE"),
  asyncHandler(async (req, res) => {
    const parsed = affectationUpdateSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Corps de requête invalide", details: parsed.error.flatten() });

    const existante = await prisma.affectationMouvement.findUnique({ where: { id: req.params.id }, include: { poste: true } });
    if (!existante) return res.status(404).json({ error: "Affectation introuvable" });

    if (parsed.data.candidatureId && parsed.data.candidatureId !== existante.candidatureId) {
      const candidat = await prisma.candidatureMouvement.findUnique({ where: { id: parsed.data.candidatureId } });
      if (!candidat) return res.status(404).json({ error: "Candidat introuvable" });
      if (candidat.campagneId !== existante.poste.campagneId) {
        return res.status(400).json({ error: "Ce candidat n'appartient pas à la même campagne que ce poste." });
      }
      // Un candidat ne doit jamais se voir attribuer plus d'heures que sa quotité de référence
      // (confirmé par l'union, 2026-12-21) — même invariant que l'algorithme de placement, vérifié
      // ici pour une correction manuelle.
      const autresPostesMemeCandidat = await prisma.affectationMouvement.findMany({
        where: { candidatureId: parsed.data.candidatureId, posteId: { not: existante.posteId } },
        include: { poste: true },
      });
      const heuresDejaDetenues = autresPostesMemeCandidat.reduce((somme, a) => somme + a.poste.quotiteHeures, 0);
      if (heuresDejaDetenues + existante.poste.quotiteHeures > candidat.quotiteReferenceHeures) {
        return res.status(400).json({
          error: `${candidat.nomUsage} ${candidat.prenom} détiendrait alors ${heuresDejaDetenues + existante.poste.quotiteHeures}h, au-delà de sa quotité de référence (${candidat.quotiteReferenceHeures}h) — retirez d'abord une autre proposition.`,
        });
      }
    }

    // Toute correction manuelle depuis cet écran marque la ligne `manuel: true` — survit au
    // prochain recalcul plutôt que d'être effacée comme une ligne purement calculée. Un candidat
    // choisi à la main n'est par définition jamais un "complément hors vœu" algorithmique.
    const changeCandidat = parsed.data.candidatureId && parsed.data.candidatureId !== existante.candidatureId;
    const affectation = await prisma.affectationMouvement.update({
      where: { id: req.params.id },
      data: { ...parsed.data, manuel: true, ...(changeCandidat ? { horsVoeu: false } : {}) },
      include: { poste: { include: { etablissement: true } }, candidature: true },
    });
    res.json(affectation);
  }),
);
