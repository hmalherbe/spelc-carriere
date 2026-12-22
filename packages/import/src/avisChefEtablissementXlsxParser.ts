import ExcelJS from "exceljs";

export type AvisValue = "FAVORABLE" | "DEFAVORABLE";

export interface AvisChefEtablissementRecord {
  /** Position de la ligne source dans le fichier — permet de rattacher un avertissement de
   * résolution (candidat ou poste introuvable) à la bonne ligne une fois le fichier déjà parsé. */
  rowNumber: number;
  codeUai: string;
  numeroPoste: string;
  nomUsage: string;
  prenom: string;
  /** Numéro de préférence croissant du chef d'établissement pour ce poste (1 = préféré). */
  classement: number | null;
  avis: AvisValue | null;
  motifRefus: string | null;
}

export interface AvisChefEtablissementParseResult {
  records: AvisChefEtablissementRecord[];
  /** Une ligne ignorée (poste ou candidat non identifiable), par position dans le fichier. */
  warnings: { rowNumber: number; reason: string }[];
}

/**
 * Parses le fichier Excel de classement renvoyé par un chef d'établissement pour un poste donné —
 * une ligne par (poste, candidat) — voir les circulaires, étape "Recueil des avis et classement des
 * chefs d'établissement". Format non confirmé par un export académique réel (comme le reste de ce
 * module) : colonnes tolérées par alias. Le poste (code UAI + numéro de poste) et le candidat (nom +
 * prénom) doivent déjà exister dans la campagne.
 */
export async function parseAvisChefEtablissementXlsx(buffer: Buffer): Promise<AvisChefEtablissementParseResult> {
  const workbook = new ExcelJS.Workbook();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await workbook.xlsx.load(buffer as any);
  const sheet = workbook.worksheets[0];
  if (!sheet) return { records: [], warnings: [] };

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

  const col = {
    codeUai: findColumn(["code uai", "uai"]),
    numeroPoste: findColumn(["numero de poste", "n de poste", "numero poste"]),
    nomUsage: findColumn(["nom", "nom d usage", "nom usage", "nom du candidat"]),
    prenom: findColumn(["prenom", "prenom du candidat"]),
    classement: findColumn(["classement", "rang", "preference", "numero de preference"]),
    avis: findColumn(["avis"]),
    motifRefus: findColumn(["motif de refus", "motif du refus", "motif"]),
  };

  const records: AvisChefEtablissementRecord[] = [];
  const warnings: { rowNumber: number; reason: string }[] = [];

  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;

    const codeUai = col.codeUai ? cellToString(row.getCell(col.codeUai).value).trim() : "";
    const numeroPoste = col.numeroPoste ? cellToString(row.getCell(col.numeroPoste).value).trim() : "";
    const nomUsage = col.nomUsage ? cellToString(row.getCell(col.nomUsage).value).trim() : "";
    const prenom = col.prenom ? cellToString(row.getCell(col.prenom).value).trim() : "";
    if (!codeUai && !numeroPoste && !nomUsage && !prenom) return; // ligne vide (fin de tableau)
    if (!codeUai || !numeroPoste) {
      warnings.push({ rowNumber, reason: "Code UAI ou numéro de poste manquant" });
      return;
    }
    if (!nomUsage || !prenom) {
      warnings.push({ rowNumber, reason: "Nom ou prénom du candidat manquant" });
      return;
    }

    const classementRaw = col.classement ? row.getCell(col.classement).value : null;
    const classementParsed = typeof classementRaw === "number" ? classementRaw : Number(cellToString(classementRaw).trim());
    const classement = Number.isFinite(classementParsed) && classementParsed >= 1 ? Math.round(classementParsed) : null;

    const avisRaw = col.avis ? normalizeHeader(cellToString(row.getCell(col.avis).value)) : "";
    const avis = parseAvisValue(avisRaw);

    records.push({
      rowNumber,
      codeUai,
      numeroPoste,
      nomUsage,
      prenom,
      classement,
      avis,
      motifRefus: col.motifRefus ? cellToString(row.getCell(col.motifRefus).value).trim() || null : null,
    });
  });

  return { records, warnings };
}

function parseAvisValue(normalized: string): AvisValue | null {
  if (!normalized) return null;
  if (normalized.includes("defavorable")) return "DEFAVORABLE";
  if (normalized.includes("favorable")) return "FAVORABLE";
  return null;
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
