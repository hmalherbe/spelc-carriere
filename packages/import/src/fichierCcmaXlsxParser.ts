import ExcelJS from "exceljs";
import type { CodePriorite } from "@spelc/domain";

/**
 * Parses le fichier officiel du mouvement 2nd degré, tel que traité pour une CCMA de l'académie de
 * Nice (confirmé par l'union, 2026-12-22, fichier réel fourni — onglet "Fichier pour CCMA"
 * uniquement, les autres onglets du classeur étant des copies de travail intermédiaires). Format
 * "croisé" : une ligne = un (poste, candidat), le poste et ses informations étant répétés sur
 * chacune des lignes des candidats qui le souhaitent (et apparaissant seul, sans candidat, pour un
 * poste recensé mais non demandé). Les en-têtes réels sont sur la ligne 6 (les lignes 1-5 sont une
 * légende de mise en forme du classeur, ignorée ici — seules les valeurs textuelles comptent).
 *
 * Colonnes utilisées (noms exacts du fichier réel, pas d'alias — contrairement aux autres parseurs
 * de ce module, ce format EST confirmé) : "Code UAI", "Établissement", "Numéro de service"
 * (identifiant de poste, unique dans toute l'académie — pas seulement par établissement),
 * "Discipline Service Principal", "Quotité Service Principal" (en heures), "V/SV" (V = vacant, S =
 * susceptible d'être vacant, NV = non vacant — un poste NV n'est jamais importé, voir
 * MOTIF_POSTE_NON_VACANT), "Motif de la vacance", "Candidat au mouvement" ("NOM Prénom", divisé du
 * mieux possible — voir splitCandidatName), "Grade du candidat" (texte libre riche — CERTIF. CN,
 * AGREGE, P. EPS CN, PLP CN, M.D., BOE... — jamais interprété ici, voir inferQuotiteReferenceHeures,
 * @spelc/domain, côté appelant), "AGS du Candidat" (Ancienneté Générale de Service, une DURÉE au
 * format AAMMJJ — ex. "030901" = 3 ans, 9 mois, 1 jour — et non une date : confirmé en validant
 * l'hypothèse sur les 1229 lignes candidat du fichier réel, 2026-12-22, où le format date JJMMAA
 * échouait sur 39% d'entre elles (mois/jours à 00, invalides en date mais triviaux en durée), alors
 * que la durée AAMMJJ réussit sur 100% d'entre elles avec une distribution réaliste, 0,3 à 37,4 ans —
 * convertie en jours ici même, voir parseAgsDuree), "N°Voeux Candidat" (identifiant interne du candidat + rang du vœu sur les
 * 3 derniers chiffres, ex. 347000004 = candidat 347, vœu n°4 — le préfixe sert UNIQUEMENT à
 * regrouper les lignes d'un même candidat au sein de CE fichier, une homonymie réelle étant possible
 * et confirmée sur ce jeu de données ; jamais comparé entre deux imports), "Priorité Emploi" (4
 * valeurs réelles : RECH SERV, MUTATION, CONC EXTER, CONC INTER — mappées vers nos codes A1/B1/C1/D1
 * par défaut, voir PRIORITE_EMPLOI_VERS_CODE, aucune catégorie E ni sous-code fin n'étant
 * identifiable depuis ce fichier), "Courriel". NUMEN, adresse postale et téléphone, également
 * présents dans le fichier, ne sont volontairement PAS repris (confirmé par l'union, 2026-12-22 :
 * l'application ne stocke aujourd'hui aucune de ces données ailleurs, et elles ne servent ni au
 * calcul ni au mailing).
 */

export type FichierCcmaStatutPoste = "VACANT" | "SUSCEPTIBLE_VACANT";

export interface FichierCcmaRecord {
  rowNumber: number;
  codeUai: string;
  etablissementNom: string;
  numeroPoste: string;
  disciplineLibelle: string | null;
  quotiteHeures: number;
  statutPoste: FichierCcmaStatutPoste;
  motifVacance: string | null;
  /** null si ce poste est recensé sans qu'aucun candidat ne l'ait demandé sur cette ligne. */
  candidat: {
    /** Identifiant interne tel qu'encodé dans "N°Voeux Candidat" — voir le doc comment du module. */
    candidatIdFichier: string;
    nomUsage: string;
    prenom: string;
    grade: string | null;
    /** Ancienneté en jours, déduite de la durée AGS (format AAMMJJ — voir le doc comment du
     * module) — null si illisible (voir warnings). */
    ancienneteJours: number | null;
    rang: number;
    prioriteEmploiBrut: string;
    codePriorite: CodePriorite | null;
    email: string | null;
  } | null;
}

export interface FichierCcmaParseResult {
  records: FichierCcmaRecord[];
  /** Une ligne ignorée ou partiellement reconnue (poste non vacant, AGS illisible, priorité emploi
   * non reconnue, nom mal formé...), par position dans le fichier (ligne réelle du classeur, à
   * partir de la ligne d'en-tête 6). */
  warnings: { rowNumber: number; reason: string }[];
}

const PRIORITE_EMPLOI_VERS_CODE: Record<string, CodePriorite> = {
  "RECH SERV": "A1",
  MUTATION: "B1",
  "CONC EXTER": "C1",
  "CONC INTER": "D1",
};

/** "DUPONT MARTIN" -> { nomUsage: "DUPONT", prenom: "MARTIN" } — la convention académique à 2 mots
 * (nom, prénom) couvre l'immense majorité des cas réels (plus de 9 sur 10, confirmé 2026-12-22) ;
 * au-delà de 2 mots (nom composé, double prénom), le dernier mot est pris comme prénom et le reste
 * comme nom — même principe de "meilleur effort signalé" que splitNameBlock (hcExcBaremeParser.ts),
 * à vérifier à la main dans ce cas. */
function splitCandidatName(raw: string, rowNumber: number, warnings: { rowNumber: number; reason: string }[]): { nomUsage: string; prenom: string } {
  const mots = raw.trim().replace(/\s+/g, " ").split(" ");
  if (mots.length === 1) {
    warnings.push({ rowNumber, reason: `Candidat "${raw}" : un seul mot, prénom non identifiable — à corriger à la main` });
    return { nomUsage: mots[0], prenom: "" };
  }
  if (mots.length > 2) {
    warnings.push({ rowNumber, reason: `Candidat "${raw}" : nom composé ou double prénom probable — séparation nom/prénom à vérifier` });
  }
  return { nomUsage: mots.slice(0, -1).join(" "), prenom: mots[mots.length - 1] };
}

/** "030901" -> 3*365 + 9*30 + 1 = 1366 jours (durée AAMMJJ : années, mois, jours — voir le doc
 * comment du module). null si la chaîne ne fait pas 6 chiffres ou décrit des mois/jours hors bornes
 * (approximation large, 0-11 mois et 0-31 jours, cette valeur étant une durée et non une date
 * calendaire stricte). */
function parseAgsDuree(raw: string): number | null {
  const digits = raw.replace(/\D/g, "");
  if (digits.length !== 6) return null;
  const annees = Number(digits.slice(0, 2));
  const mois = Number(digits.slice(2, 4));
  const jours = Number(digits.slice(4, 6));
  if (mois > 11 || jours > 31) return null;
  return annees * 365 + mois * 30 + jours;
}

export async function parseFichierCcmaXlsx(buffer: Buffer): Promise<FichierCcmaParseResult> {
  const workbook = new ExcelJS.Workbook();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await workbook.xlsx.load(buffer as any);
  const sheet = workbook.getWorksheet("Fichier pour CCMA") ?? workbook.worksheets[0];
  if (!sheet) return { records: [], warnings: [] };

  // Les en-têtes réels sont sur la ligne 6 (voir le doc comment du module) — recherchés sur les 10
  // premières lignes plutôt que fixés en dur, par robustesse si une version future du fichier
  // décale la légende de quelques lignes.
  let headerRowNumber = 6;
  let columnIndex = new Map<string, number>();
  for (let r = 1; r <= 10; r++) {
    const candidate = new Map<string, number>();
    sheet.getRow(r).eachCell({ includeEmpty: true }, (cell, colNumber) => {
      const header = normalizeHeader(cellToString(cell.value));
      if (header) candidate.set(header, colNumber);
    });
    if (candidate.has("code uai") && candidate.has("candidat au mouvement")) {
      headerRowNumber = r;
      columnIndex = candidate;
      break;
    }
  }
  if (columnIndex.size === 0) return { records: [], warnings: [{ rowNumber: 0, reason: "En-têtes attendus introuvables (Code UAI, Candidat au mouvement...)" }] };

  function col(header: string): number | null {
    return columnIndex.get(header) ?? null;
  }

  const c = {
    codeUai: col("code uai"),
    etablissement: col("etablissement"),
    numeroPoste: col("numero de service"),
    discipline: col("discipline service principal"),
    quotite: col("quotite service principal"),
    statut: col("v/sv"),
    motifVacance: col("motif de la vacance"),
    candidat: col("candidat au mouvement"),
    grade: col("grade du candidat"),
    ags: col("ags du candidat"),
    nVoeux: col("n°voeux candidat") ?? col("nvoeux candidat"),
    prioriteEmploi: col("priorite emploi"),
    email: col("courriel"),
  };

  const records: FichierCcmaRecord[] = [];
  const warnings: { rowNumber: number; reason: string }[] = [];

  sheet.eachRow((row, rowNumber) => {
    if (rowNumber <= headerRowNumber) return;

    const codeUai = c.codeUai ? cellToString(row.getCell(c.codeUai).value).trim() : "";
    const etablissementNom = c.etablissement ? cellToString(row.getCell(c.etablissement).value).trim() : "";
    const numeroPoste = c.numeroPoste ? cellToString(row.getCell(c.numeroPoste).value).trim() : "";
    if (!codeUai && !etablissementNom && !numeroPoste) return; // ligne vide (fin de tableau)
    if (!codeUai || !numeroPoste) {
      warnings.push({ rowNumber, reason: "Code UAI ou numéro de service manquant" });
      return;
    }

    const statutRaw = c.statut ? normalizeHeader(cellToString(row.getCell(c.statut).value)) : "";
    if (statutRaw === "nv") {
      warnings.push({ rowNumber, reason: `Poste ${codeUai} — service ${numeroPoste} non vacant (NV) — ignoré` });
      return;
    }
    const statutPoste: FichierCcmaStatutPoste | null = statutRaw === "v" ? "VACANT" : statutRaw === "s" ? "SUSCEPTIBLE_VACANT" : null;
    if (!statutPoste) {
      warnings.push({ rowNumber, reason: `Statut de poste non reconnu ("${statutRaw}") — attendu V, S ou NV` });
      return;
    }

    const quotiteRaw = c.quotite ? row.getCell(c.quotite).value : null;
    const quotiteHeures = typeof quotiteRaw === "number" ? quotiteRaw : Number(cellToString(quotiteRaw).replace(",", "."));
    if (!Number.isFinite(quotiteHeures) || quotiteHeures <= 0) {
      warnings.push({ rowNumber, reason: `Quotité de service invalide ("${quotiteRaw}") — ligne ignorée` });
      return;
    }

    const candidatNomBrut = c.candidat ? cellToString(row.getCell(c.candidat).value).trim() : "";
    let candidat: FichierCcmaRecord["candidat"] = null;
    if (candidatNomBrut) {
      const { nomUsage, prenom } = splitCandidatName(candidatNomBrut, rowNumber, warnings);

      const agsRaw = c.ags ? cellToString(row.getCell(c.ags).value).trim() : "";
      const ancienneteJours = agsRaw ? parseAgsDuree(agsRaw) : null;
      if (agsRaw && ancienneteJours === null) warnings.push({ rowNumber, reason: `AGS du candidat illisible ("${agsRaw}") — attendu AAMMJJ (années/mois/jours)` });

      const nVoeuxRaw = c.nVoeux ? cellToString(row.getCell(c.nVoeux).value).trim() : "";
      const candidatIdFichier = nVoeuxRaw.length > 3 ? nVoeuxRaw.slice(0, -3) : nVoeuxRaw || normalizeHeader(candidatNomBrut);
      const rangParsed = nVoeuxRaw.length >= 3 ? Number(nVoeuxRaw.slice(-3)) : NaN;
      const rang = Number.isFinite(rangParsed) && rangParsed >= 1 ? rangParsed : 1;

      const prioriteEmploiBrut = c.prioriteEmploi ? cellToString(row.getCell(c.prioriteEmploi).value).trim() : "";
      const prioriteEmploiNorm = prioriteEmploiBrut.toUpperCase().replace(/\s+/g, " ").trim();
      const codePriorite = PRIORITE_EMPLOI_VERS_CODE[prioriteEmploiNorm] ?? null;
      if (prioriteEmploiBrut && !codePriorite) {
        warnings.push({ rowNumber, reason: `Priorité Emploi non reconnue ("${prioriteEmploiBrut}") — attendu RECH SERV, MUTATION, CONC EXTER ou CONC INTER` });
      }

      candidat = {
        candidatIdFichier,
        nomUsage,
        prenom,
        grade: c.grade ? cellToString(row.getCell(c.grade).value).trim() || null : null,
        ancienneteJours,
        rang,
        prioriteEmploiBrut,
        codePriorite,
        email: c.email ? cellToString(row.getCell(c.email).value).trim() || null : null,
      };
    }

    records.push({
      rowNumber,
      codeUai,
      etablissementNom: etablissementNom || codeUai,
      numeroPoste,
      disciplineLibelle: c.discipline ? cellToString(row.getCell(c.discipline).value).trim() || null : null,
      quotiteHeures,
      statutPoste,
      motifVacance: c.motifVacance ? cellToString(row.getCell(c.motifVacance).value).trim() || null : null,
      candidat,
    });
  });

  return { records, warnings };
}

/** Déduit un corps agrégé/certifié/autre (voir inferQuotiteReferenceHeures, @spelc/domain) à partir
 * du libellé réel "Grade du candidat" — 20 valeurs distinctes observées dans le fichier réel
 * (2026-12-22) : CERTIFIE, CERTIF. CN, CERTIF. HC, CERT. CL N (-> CERTIFIE) ; AGREGE, AGREGE CN
 * (-> AGREGE) ; tout le reste (P. EPS*, PROF.EPS, PLP*, P ECOLE*, M.D., M.A., BOE...) -> AUTRE, qui
 * retombe sur 18h par défaut sauf si la discipline du poste est elle-même EPS ou documentation (la
 * quotité réelle d'un grade atypique comme "BOE" ou "M.D." n'étant pas déductible de son seul
 * libellé) — toujours éditable à la main, avec le grade brut conservé (voir
 * CandidatureMouvement.grade) pour vérifier/corriger en connaissance de cause. */
export function inferCorpsFromGradeLabel(grade: string | null): "AGREGE" | "CERTIFIE" | "AUTRE" {
  if (!grade) return "AUTRE";
  const g = grade.toUpperCase();
  if (g.includes("AGREGE")) return "AGREGE";
  if (g.includes("CERT")) return "CERTIFIE";
  return "AUTRE";
}

function normalizeHeader(header: string): string {
  return header
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[():°]/g, "")
    .replace(/\r?\n/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function cellToString(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "object") {
    if ("richText" in value) return value.richText.map((t) => t.text).join("");
    if ("text" in value) return String(value.text);
    if ("result" in value) return String(value.result ?? "");
    return "";
  }
  return String(value);
}
