import ExcelJS from "exceljs";

export interface VoeuMouvementRecord {
  /** Position de la ligne source dans le fichier — permet de rattacher un avertissement de
   * résolution (candidat ou poste introuvable) à la bonne ligne une fois le fichier déjà parsé. */
  rowNumber: number;
  nomUsage: string;
  prenom: string;
  /** 1 à 20 — si la colonne "Rang" est absente ou vide, déduit de l'ordre des lignes du même
   * candidat dans le fichier (1 pour sa 1ère ligne, 2 pour sa 2e...). */
  rang: number;
  codeUai: string;
  numeroPoste: string;
}

export interface VoeuMouvementParseResult {
  records: VoeuMouvementRecord[];
  /** Une ligne ignorée (nom/prénom, code UAI ou numéro de poste manquant), par position dans le fichier. */
  warnings: { rowNumber: number; reason: string }[];
}

/**
 * Parses un fichier Excel de vœux au mouvement — format "long" (une ligne par vœu, pas une colonne
 * par rang) : un candidat avec 5 vœux occupe 5 lignes consécutives. Le candidat (nom + prénom) et le
 * poste (code UAI + numéro de poste) doivent déjà exister dans la campagne (voir
 * candidatureMouvementXlsxParser.ts et posteRecensementXlsxParser.ts) — resté sans référence
 * d'export académique confirmée, comme le reste de ce module : colonnes tolérées par alias.
 */
export async function parseVoeuMouvementXlsx(buffer: Buffer): Promise<VoeuMouvementParseResult> {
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
    nomUsage: findColumn(["nom", "nom d usage", "nom usage"]),
    prenom: findColumn(["prenom"]),
    rang: findColumn(["rang", "rang du voeu", "rang du vœu", "ordre"]),
    codeUai: findColumn(["code uai", "uai"]),
    numeroPoste: findColumn(["numero de poste", "n de poste", "numero poste"]),
  };

  const records: VoeuMouvementRecord[] = [];
  const warnings: { rowNumber: number; reason: string }[] = [];
  const rangAutoParCandidat = new Map<string, number>();

  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;

    const nomUsage = col.nomUsage ? cellToString(row.getCell(col.nomUsage).value).trim() : "";
    const prenom = col.prenom ? cellToString(row.getCell(col.prenom).value).trim() : "";
    const codeUai = col.codeUai ? cellToString(row.getCell(col.codeUai).value).trim() : "";
    const numeroPoste = col.numeroPoste ? cellToString(row.getCell(col.numeroPoste).value).trim() : "";
    if (!nomUsage && !prenom && !codeUai && !numeroPoste) return; // ligne vide (fin de tableau)
    if (!nomUsage || !prenom) {
      warnings.push({ rowNumber, reason: "Nom ou prénom manquant" });
      return;
    }
    if (!codeUai || !numeroPoste) {
      warnings.push({ rowNumber, reason: "Code UAI ou numéro de poste manquant" });
      return;
    }

    const rangRaw = col.rang ? row.getCell(col.rang).value : null;
    const rangParsed = typeof rangRaw === "number" ? rangRaw : Number(cellToString(rangRaw).trim());
    const cleKey = `${normalizeHeader(nomUsage)}|${normalizeHeader(prenom)}`;
    let rang: number;
    if (Number.isFinite(rangParsed) && rangParsed >= 1) {
      rang = Math.round(rangParsed);
    } else {
      rang = (rangAutoParCandidat.get(cleKey) ?? 0) + 1;
    }
    rangAutoParCandidat.set(cleKey, rang);

    records.push({ rowNumber, nomUsage, prenom, rang, codeUai, numeroPoste });
  });

  return { records, warnings };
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
