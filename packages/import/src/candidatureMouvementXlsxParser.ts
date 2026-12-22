import ExcelJS from "exceljs";
import { CODE_PRIORITE_ORDER, type CodePriorite } from "@spelc/domain";

export interface CandidatureMouvementRecord {
  /** Position de la ligne source dans le fichier — permet de rattacher un avertissement de
   * résolution (poste introuvable pour l'un des vœux) à la bonne ligne une fois le fichier parsé. */
  rowNumber: number;
  nomUsage: string;
  prenom: string;
  codePriorite: CodePriorite;
  ancienneteJours: number;
  disciplineCode: string | null;
  disciplineLibelle: string | null;
  /** null = à déduire de la discipline (voir inferQuotiteReferenceHeures, @spelc/domain, et
   * routes/mouvement.ts qui applique cette valeur par défaut à l'import). */
  quotiteReferenceHeures: number | null;
  estEnseignantPublic: boolean;
  email: string | null;
  /** Vœux lus sur la même ligne, dans des colonnes "Vœu 1" à "Vœu 20" (voir le doc comment de la
   * fonction) — vide si le fichier n'a aucune colonne de ce type (un fichier "candidatures
   * seulement", sans vœux : voir CandidatureMouvementParseResult.hasVoeuxColumns). */
  voeux: { rang: number; codeUai: string; numeroPoste: string }[];
}

export interface CandidatureMouvementParseResult {
  records: CandidatureMouvementRecord[];
  /** Une ligne ignorée (nom/prénom ou code de priorité manquant/non reconnu), ou un vœu mal formé
   * (ligne conservée, ce seul vœu ignoré), par position dans le fichier. */
  warnings: { rowNumber: number; reason: string }[];
  /** true si le fichier contient au moins une colonne "Vœu N" — sinon `records[].voeux` est
   * toujours vide, et l'import (voir routes/mouvement.ts) ne touche jamais les vœux déjà existants
   * des candidats (un fichier "candidatures seulement" ne doit jamais les effacer). */
  hasVoeuxColumns: boolean;
}

/**
 * Parses un fichier Excel de candidatures au mouvement — une ligne par candidat, avec éventuellement
 * ses vœux sur la même ligne (colonnes "Vœu 1" à "Vœu 20", confirmé par l'union, 2026-12-22, pour
 * n'avoir qu'un seul fichier à préparer plutôt que deux) : chaque cellule contient
 * "<Code UAI>/<Numéro de poste>" (ex. "0060001A/3"), vide si ce rang n'est pas utilisé. Aucun format
 * d'export académique confirmé pour ce fichier (contrairement au recensement des postes, voir
 * posteRecensementXlsxParser.ts) : colonnes tolérées par alias, comme le reste de ce module, pour
 * s'adapter à ce que l'union reçoit réellement plutôt qu'imposer un gabarit rigide. Le format "long"
 * (une ligne par vœu) reste disponible séparément pour qui le préfère — voir voeuMouvementXlsxParser.ts.
 */
export async function parseCandidatureMouvementXlsx(buffer: Buffer): Promise<CandidatureMouvementParseResult> {
  const workbook = new ExcelJS.Workbook();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await workbook.xlsx.load(buffer as any);
  const sheet = workbook.worksheets[0];
  if (!sheet) return { records: [], warnings: [], hasVoeuxColumns: false };

  const headerRow = sheet.getRow(1);
  const columnIndex = new Map<string, number>();
  headerRow.eachCell((cell, colNumber) => {
    const header = normalizeHeader(cellToString(cell.value));
    if (header) columnIndex.set(header, colNumber);
  });

  function findColumn(aliases: string[]): number | null {
    for (const alias of aliases) {
      const col = columnIndex.get(alias);
      if (col) return col;
    }
    return null;
  }

  // "Vœu" contient le ligature "œ" (U+0153), que normalizeHeader ne décompose PAS (ce n'est pas une
  // lettre + diacritique) : les deux graphies ("vœu"/"voeu") doivent donc être testées séparément.
  const voeuColumns: { rang: number; col: number }[] = [];
  for (let rang = 1; rang <= 20; rang++) {
    const col = columnIndex.get(`voeu ${rang}`) ?? columnIndex.get(`vœu ${rang}`);
    if (col) voeuColumns.push({ rang, col });
  }
  const hasVoeuxColumns = voeuColumns.length > 0;

  const col = {
    nomUsage: findColumn(["nom", "nom d usage", "nom usage"]),
    prenom: findColumn(["prenom"]),
    codePriorite: findColumn(["code priorite", "code de priorite", "priorite"]),
    ancienneteJours: findColumn(["anciennete jours", "anciennete en jours", "anciennete"]),
    disciplineCode: findColumn(["code discipline"]),
    disciplineLibelle: findColumn(["discipline", "libelle discipline"]),
    quotiteReferenceHeures: findColumn(["quotite de reference", "quotite reference", "quotite de reference heures", "quotite horaire de reference"]),
    estEnseignantPublic: findColumn(["enseignant public", "enseignant du public"]),
    email: findColumn(["email", "e mail", "adresse email", "courriel"]),
  };

  const records: CandidatureMouvementRecord[] = [];
  const warnings: { rowNumber: number; reason: string }[] = [];

  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;

    const nomUsage = col.nomUsage ? cellToString(row.getCell(col.nomUsage).value).trim() : "";
    const prenom = col.prenom ? cellToString(row.getCell(col.prenom).value).trim() : "";
    if (!nomUsage && !prenom) return; // ligne vide (fin de tableau)
    if (!nomUsage || !prenom) {
      warnings.push({ rowNumber, reason: "Nom ou prénom manquant" });
      return;
    }

    const codePrioriteRaw = col.codePriorite ? cellToString(row.getCell(col.codePriorite).value).trim().toUpperCase() : "";
    const codePriorite = (CODE_PRIORITE_ORDER as readonly string[]).includes(codePrioriteRaw) ? (codePrioriteRaw as CodePriorite) : null;
    if (!codePriorite) {
      warnings.push({ rowNumber, reason: `Code de priorité non reconnu ("${codePrioriteRaw}") — attendu A1 à E4` });
      return;
    }

    const ancienneteRaw = col.ancienneteJours ? row.getCell(col.ancienneteJours).value : null;
    const ancienneteJours = parseAncienneteJours(ancienneteRaw);

    const quotiteRaw = col.quotiteReferenceHeures ? row.getCell(col.quotiteReferenceHeures).value : null;
    const quotiteReferenceHeures = parseQuotiteReferenceHeures(quotiteRaw);

    const estEnseignantPublicRaw = col.estEnseignantPublic ? normalizeHeader(cellToString(row.getCell(col.estEnseignantPublic).value)) : "";

    const voeux: CandidatureMouvementRecord["voeux"] = [];
    for (const { rang, col: voeuCol } of voeuColumns) {
      const raw = cellToString(row.getCell(voeuCol).value).trim();
      if (!raw) continue;
      const sepIndex = raw.indexOf("/");
      const codeUai = sepIndex > 0 ? raw.slice(0, sepIndex).trim() : "";
      const numeroPoste = sepIndex > 0 ? raw.slice(sepIndex + 1).trim() : "";
      if (!codeUai || !numeroPoste) {
        warnings.push({ rowNumber, reason: `Vœu ${rang} mal formé ("${raw}") — attendu "Code UAI/Numéro de poste"` });
        continue;
      }
      voeux.push({ rang, codeUai, numeroPoste });
    }

    records.push({
      rowNumber,
      nomUsage,
      prenom,
      codePriorite,
      ancienneteJours,
      disciplineCode: col.disciplineCode ? cellToString(row.getCell(col.disciplineCode).value).trim() || null : null,
      disciplineLibelle: col.disciplineLibelle ? cellToString(row.getCell(col.disciplineLibelle).value).trim() || null : null,
      quotiteReferenceHeures,
      estEnseignantPublic: estEnseignantPublicRaw === "oui" || estEnseignantPublicRaw === "o" || estEnseignantPublicRaw === "x",
      email: col.email ? cellToString(row.getCell(col.email).value).trim() || null : null,
      voeux,
    });
  });

  return { records, warnings, hasVoeuxColumns };
}

function parseAncienneteJours(value: ExcelJS.CellValue): number {
  const n = typeof value === "number" ? value : Number(cellToString(value).replace(",", "."));
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : 0;
}

function parseQuotiteReferenceHeures(value: ExcelJS.CellValue): number | null {
  const n = typeof value === "number" ? value : Number(cellToString(value).replace(",", "."));
  return Number.isFinite(n) && n > 0 ? n : null;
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
