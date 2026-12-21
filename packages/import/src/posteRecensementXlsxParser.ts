import ExcelJS from "exceljs";

export interface PosteRecensementRecord {
  departement: string | null;
  etablissementNom: string;
  codeUai: string;
  commune: string | null;
  numeroPoste: string | null; // absent du modèle d'annexe 3 — généré par l'appelant si manquant
  disciplineLibelle: string | null;
  disciplineCode: string | null;
  quotite: number;
  statut: "VACANT" | "SUSCEPTIBLE_VACANT";
  motif: string | null;
}

export interface PosteRecensementParseResult {
  records: PosteRecensementRecord[];
  /** Une ligne ignorée (code UAI ou statut manquant/non reconnu), par position dans le fichier. */
  warnings: { rowNumber: number; reason: string }[];
}

/**
 * Parses l'annexe "Recensement des services vacants et susceptibles de l'être" des circulaires
 * académie de Nice "mouvement des maîtres contractuels" (1er degré : annexe 3 ; 2nd degré : géré
 * directement dans l'application académique, sans annexe Excel équivalente — ce parseur reste
 * utilisable si un établissement renvoie quand même un fichier sur ce modèle).
 *
 * Colonnes tolérées par alias (en-têtes normalisés : diacritiques retirés, casse ignorée) plutôt
 * qu'une correspondance exacte — les deux annexes 2nd/1er degré diffèrent légèrement ("Classe" vs
 * "Discipline", "Profil du poste" vs rien) et une future version du modèle ne doit pas casser
 * silencieusement l'import. `Numéro de poste` n'existe dans AUCUNE des deux annexes vues (il
 * n'apparaît que sur la liste PUBLIÉE des postes, pas sur la déclaration de l'établissement) : resté
 * optionnel ici, à numéroter par l'appelant (voir routes/mouvement.ts) quand absent.
 */
export async function parsePosteRecensementXlsx(buffer: Buffer): Promise<PosteRecensementParseResult> {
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
    departement: findColumn(["departement"]),
    etablissement: findColumn(["etablissement"]),
    codeUai: findColumn(["code uai", "uai"]),
    commune: findColumn(["commune"]),
    numeroPoste: findColumn(["numero de poste", "numero de poste a profiler", "n de poste"]),
    disciplineLibelle: findColumn(["profil du poste", "discipline", "discipline du poste", "classe"]),
    disciplineCode: findColumn(["code discipline"]),
    quotite: findColumn(["quotite"]),
    statut: findColumn(["statut", "statut vacant susceptible d etre vacant"]),
    motif: findColumn(["motif"]),
  };

  const records: PosteRecensementRecord[] = [];
  const warnings: { rowNumber: number; reason: string }[] = [];

  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;

    const codeUai = col.codeUai ? cellToString(row.getCell(col.codeUai).value).trim() : "";
    const etablissementNom = col.etablissement ? cellToString(row.getCell(col.etablissement).value).trim() : "";
    if (!codeUai && !etablissementNom) return; // ligne vide (fin de tableau)
    if (!codeUai) {
      warnings.push({ rowNumber, reason: "Code UAI manquant" });
      return;
    }

    const statutRaw = col.statut ? normalizeHeader(cellToString(row.getCell(col.statut).value)) : "";
    const statut = parseStatut(statutRaw);
    if (!statut) {
      warnings.push({ rowNumber, reason: `Statut non reconnu ("${statutRaw}") — attendu "vacant" ou "susceptible d'être vacant"` });
      return;
    }

    const quotiteRaw = col.quotite ? row.getCell(col.quotite).value : null;
    const quotite = parseQuotite(quotiteRaw);

    records.push({
      departement: col.departement ? cellToString(row.getCell(col.departement).value).trim() || null : null,
      etablissementNom: etablissementNom || codeUai,
      codeUai,
      commune: col.commune ? cellToString(row.getCell(col.commune).value).trim() || null : null,
      numeroPoste: col.numeroPoste ? cellToString(row.getCell(col.numeroPoste).value).trim() || null : null,
      disciplineLibelle: col.disciplineLibelle ? cellToString(row.getCell(col.disciplineLibelle).value).trim() || null : null,
      disciplineCode: col.disciplineCode ? cellToString(row.getCell(col.disciplineCode).value).trim() || null : null,
      quotite,
      statut,
      motif: col.motif ? cellToString(row.getCell(col.motif).value).trim() || null : null,
    });
  });

  return { records, warnings };
}

function parseStatut(normalized: string): "VACANT" | "SUSCEPTIBLE_VACANT" | null {
  if (!normalized) return null;
  if (normalized.includes("susceptible")) return "SUSCEPTIBLE_VACANT";
  if (normalized.includes("vacant")) return "VACANT";
  return null;
}

/** Une quotité peut être saisie en fraction (1, 0.5) ou en pourcentage (100, 50) selon
 * l'établissement — une valeur > 1 est traitée comme un pourcentage. Vide/non numérique -> 1
 * (temps plein), l'hypothèse la plus sûre par défaut plutôt que de rejeter la ligne entière pour un
 * champ accessoire au recensement. */
function parseQuotite(value: ExcelJS.CellValue): number {
  const n = typeof value === "number" ? value : Number(cellToString(value).replace(",", ".").replace("%", ""));
  if (!Number.isFinite(n) || n <= 0) return 1;
  return n > 1 ? n / 100 : n;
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
