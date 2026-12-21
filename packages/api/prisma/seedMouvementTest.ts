/**
 * Génère un jeu de test complet pour le module "Mouvement des enseignants" : 11 disciplines (dont
 * EPS et documentation, pour varier les quotités de référence 15h/18h/20h/36h), 100 postes numérotés
 * (répartis sur 10 établissements fictifs géolocalisés, quotité horaire variée — services complets
 * et compléments partiels), 100 candidats avec leur codification de priorité (A1 à E4), leurs vœux
 * ordonnés, et un classement croissant (1, 2, 3...) des chefs d'établissement par poste —
 * uniquement pour vérifier le module en sandbox/démo, jamais à lancer en production (voir le
 * garde-fou ci-dessous).
 *
 * Toutes les données sont clairement synthétiques (noms "CANDIDAT-NN", établissements "Établissement
 * test N", code UAI "TESTxxx") — aucune personne ou établissement réel. Rejoue entièrement la même
 * campagne de test à chaque exécution (purge puis recrée), jamais une campagne réelle de l'union.
 *
 * Usage : npm run seed:mouvement-test --workspace=@spelc/api
 */
import { PrismaClient } from "@prisma/client";
import { CODE_PRIORITE_ORDER, inferQuotiteReferenceHeures, type CodePriorite } from "@spelc/domain";

const prisma = new PrismaClient();

const TEST_ANNEE_SCOLAIRE = "TEST-MOUVEMENT";
const NB_DISCIPLINES = 11;
const NB_ETABLISSEMENTS = 10;
const NB_POSTES = 100; // 10 par établissement
const NB_CANDIDATS = 100;

const DISCIPLINES = [
  { code: "0100", libelle: "Lettres classiques" },
  { code: "0200", libelle: "Lettres modernes" },
  { code: "0310", libelle: "Mathématiques" },
  { code: "0410", libelle: "Histoire-Géographie" },
  { code: "0510", libelle: "Anglais" },
  { code: "0520", libelle: "Espagnol" },
  { code: "0600", libelle: "Sciences physiques" },
  { code: "0700", libelle: "Sciences de la vie et de la Terre" },
  { code: "0800", libelle: "Éducation physique et sportive" }, // 20h (EPS, voir inferQuotiteReferenceHeures)
  { code: "0900", libelle: "Économie-gestion" },
  { code: "1400", libelle: "Documentation" }, // 36h (documentaliste, voir inferQuotiteReferenceHeures)
];
if (DISCIPLINES.length !== NB_DISCIPLINES) throw new Error("DISCIPLINES doit avoir exactement NB_DISCIPLINES entrées");

const CORPS = ["CERTIFIE", "CERTIFIE", "CERTIFIE", "AGREGE"] as const; // ~75% certifié, 25% agrégé

/** Quotité horaire de référence d'un service complet pour cette discipline (hors corps agrégé, géré
 * à part par inferQuotiteReferenceHeures) — sert à dimensionner les postes de test eux-mêmes. */
function quotitePleineDiscipline(disciplineLibelle: string): number {
  return inferQuotiteReferenceHeures(disciplineLibelle, "CERTIFIE");
}

/** Quotité partielle réaliste (multiple de 3h, jamais la totalité) — diversifiée plutôt que
 * toujours la moitié, pour un jeu de test qui exerce vraiment la combinaison de plusieurs postes de
 * tailles différentes par l'algorithme de placement (ex. 3h + 15h, ou 6h + 12h, pour 18h). */
function quotitePartielleAleatoire(quotitePleine: number): number {
  const tranches = Math.max(1, Math.floor(quotitePleine / 3) - 1);
  return randomInt(1, tranches) * 3;
}

/** Deux bassins géographiques fictifs (06/83), chacun avec une légère dispersion aléatoire — pour
 * exercer le rapprochement géographique des compléments de service hors vœu (voir
 * computeMouvementPlacement, @spelc/domain) sur un jeu de test réaliste (ni tous au même point, ni
 * tous à distance égale). */
function coordonneesFictives(departement: string): { latitude: number; longitude: number } {
  const centre = departement === "06" ? { latitude: 43.7, longitude: 7.26 } : { latitude: 43.12, longitude: 5.93 };
  return { latitude: centre.latitude + (Math.random() - 0.5) * 0.3, longitude: centre.longitude + (Math.random() - 0.5) * 0.3 };
}

function randomInt(min: number, max: number): number {
  return min + Math.floor(Math.random() * (max - min + 1));
}

function pick<T>(arr: readonly T[]): T {
  return arr[randomInt(0, arr.length - 1)];
}

/** Garde-fou : ce script est destructeur sur la campagne de test qu'il gère lui-même (purge puis
 * recrée), jamais sur une campagne réelle — mais ne doit jamais tourner contre la base de
 * production par erreur (ex. DATABASE_URL copié-collé depuis le mauvais terminal). */
function assertNotProductionLike() {
  const url = process.env.DATABASE_URL ?? "";
  if (/\bprod\b/i.test(url)) {
    throw new Error(`DATABASE_URL contient "prod" — ce script de données de TEST ne doit jamais tourner contre une base de production : ${url}`);
  }
}

async function main() {
  assertNotProductionLike();

  console.log(`Campagne de test "${TEST_ANNEE_SCOLAIRE}"...`);
  let campagne = await prisma.campagne.findFirst({ where: { anneeScolaire: TEST_ANNEE_SCOLAIRE, nature: "MOUVEMENT" } });
  if (campagne) {
    console.log("Campagne de test déjà présente — purge de ses données avant régénération...");
    await prisma.affectationMouvement.deleteMany({ where: { poste: { campagneId: campagne.id } } });
    await prisma.avisChefEtablissement.deleteMany({ where: { poste: { campagneId: campagne.id } } });
    await prisma.voeuMouvement.deleteMany({ where: { candidature: { campagneId: campagne.id } } });
    await prisma.candidatureMouvement.deleteMany({ where: { campagneId: campagne.id } });
    await prisma.poste.deleteMany({ where: { campagneId: campagne.id } });
  } else {
    campagne = await prisma.campagne.create({
      data: {
        anneeScolaire: TEST_ANNEE_SCOLAIRE,
        periodeDebut: new Date("2026-09-01"),
        periodeFin: new Date("2027-08-31"),
        dateCcma: new Date("2027-06-01"),
        type: "MOUVEMENT",
        commission: "CCMA",
        nature: "MOUVEMENT",
      },
    });
  }

  console.log(`${NB_ETABLISSEMENTS} établissements de test (avec coordonnées fictives)...`);
  const etablissements = [];
  for (let e = 1; e <= NB_ETABLISSEMENTS; e++) {
    const codeUai = `TEST${String(e).padStart(3, "0")}`;
    const departement = e % 2 === 0 ? "06" : "83";
    // Etablissement est un registre global (pas purgé avec la campagne de test ci-dessus) : met à
    // jour les coordonnées même sur un établissement déjà présent d'un run précédent, pour que ce
    // script reste idempotent (sinon un établissement créé avant l'ajout des coordonnées GPS
    // resterait éternellement sans latitude/longitude).
    const donnees = { nom: `Établissement test ${e}`, commune: "Ville-Test", departement, ...coordonneesFictives(departement) };
    const etab = await prisma.etablissement.upsert({ where: { codeUai }, update: donnees, create: { codeUai, ...donnees } });
    etablissements.push(etab);
  }

  console.log(`${NB_POSTES} postes (10 par établissement), quotité horaire variée (complets et compléments partiels)...`);
  const postes = [];
  let posteIndex = 0;
  for (const etab of etablissements) {
    for (let n = 1; n <= NB_POSTES / NB_ETABLISSEMENTS; n++) {
      posteIndex++;
      const discipline = DISCIPLINES[posteIndex % DISCIPLINES.length];
      const quotitePleine = quotitePleineDiscipline(discipline.libelle);
      // 1 poste sur 3 : un complément partiel (quotité variée, multiple de 3h, voir
      // quotitePartielleAleatoire) plutôt qu'un service complet — pour exercer la combinaison de
      // plusieurs postes de tailles différentes par l'algorithme de placement.
      const partiel = posteIndex % 3 === 0;
      const poste = await prisma.poste.create({
        data: {
          campagneId: campagne.id,
          etablissementId: etab.codeUai,
          numeroPoste: String(n),
          disciplineCode: discipline.code,
          disciplineLibelle: discipline.libelle,
          quotiteHeures: partiel ? quotitePartielleAleatoire(quotitePleine) : quotitePleine,
          statut: partiel ? "SUSCEPTIBLE_VACANT" : "VACANT",
          motif: partiel ? "Demande de mutation" : "Création de poste",
        },
      });
      postes.push(poste);
    }
  }

  console.log(`${NB_CANDIDATS} candidats, répartis sur les ${CODE_PRIORITE_ORDER.length} codes de priorité...`);
  const candidatures = [];
  for (let c = 1; c <= NB_CANDIDATS; c++) {
    const codePriorite: CodePriorite = CODE_PRIORITE_ORDER[c % CODE_PRIORITE_ORDER.length];
    const discipline = DISCIPLINES[c % DISCIPLINES.length];
    const corps = pick(CORPS);
    const candidature = await prisma.candidatureMouvement.create({
      data: {
        campagneId: campagne.id,
        nomUsage: `CANDIDAT-${String(c).padStart(3, "0")}`,
        prenom: `Test${c}`,
        codePriorite,
        ancienneteJours: randomInt(0, 10000),
        disciplineCode: discipline.code,
        disciplineLibelle: discipline.libelle,
        quotiteReferenceHeures: inferQuotiteReferenceHeures(discipline.libelle, corps),
        email: `candidat${String(c).padStart(3, "0")}@example.org`,
      },
    });
    candidatures.push({ candidature, disciplineCode: discipline.code });
  }

  console.log("Vœux ordonnés (3 à 8 par candidat, en priorité sur des postes de la même discipline)...");
  // posteId -> liste des (candidatureId, rang du vœu) l'ayant souhaité, dans l'ordre d'arrivée —
  // sert de base à l'avis des chefs d'établissement ci-dessous.
  const candidatsParPoste = new Map<string, { candidatureId: string; rangVoeu: number }[]>();

  for (const { candidature, disciplineCode } of candidatures) {
    const postesMemeDiscipline = postes.filter((p) => p.disciplineCode === disciplineCode);
    const nbVoeux = randomInt(3, 8);
    const voeuxPostes = new Set<string>();
    // Au moins la moitié des vœux dans sa propre discipline (réaliste), le reste au hasard parmi
    // tous les postes (pour aussi exercer l'exclusion par discipline de l'algorithme de placement).
    while (voeuxPostes.size < nbVoeux) {
      const source = voeuxPostes.size < Math.ceil(nbVoeux / 2) && postesMemeDiscipline.length > 0 ? postesMemeDiscipline : postes;
      voeuxPostes.add(pick(source).id);
    }
    let rang = 0;
    for (const posteId of voeuxPostes) {
      rang++;
      await prisma.voeuMouvement.create({ data: { candidatureId: candidature.id, posteId, rang } });
      const liste = candidatsParPoste.get(posteId) ?? [];
      liste.push({ candidatureId: candidature.id, rangVoeu: rang });
      candidatsParPoste.set(posteId, liste);
    }
  }

  console.log("Avis des chefs d'établissement — classement croissant (1, 2, 3...) par poste...");
  let avisCrees = 0;
  for (const [posteId, liste] of candidatsParPoste) {
    liste.sort((a, b) => a.rangVoeu - b.rangVoeu);
    let classement = 0;
    for (const { candidatureId } of liste) {
      classement++;
      await prisma.avisChefEtablissement.create({ data: { posteId, candidatureId, classement } });
      avisCrees++;
    }
  }

  console.log("Terminé :");
  console.log(`  - campagne : ${campagne.id} (année scolaire "${TEST_ANNEE_SCOLAIRE}", commission CCMA, nature MOUVEMENT)`);
  console.log(`  - ${etablissements.length} établissements, ${postes.length} postes, ${candidatures.length} candidats`);
  console.log(`  - ${avisCrees} avis de chef d'établissement (classement croissant par poste)`);
  console.log("Ouvrez l'application, sélectionnez l'année scolaire \"TEST-MOUVEMENT\" et la commission CCMA pour la consulter.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
