import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { inferCorpsFromGradeLabel, parseFichierCcmaXlsx } from "../src/fichierCcmaXlsxParser.js";

const HEADERS = [
  "Discipline Service Principal",
  "Numéro de service principal",
  "Numéro de service",
  "Établissement",
  "Code UAI",
  "Type Service",
  "Quotité Service Principal",
  "V/SV",
  "Motif de la vacance",
  "Occupant 2024-2025",
  "Candidat au mouvement",
  "Académie ou établissement d'origine",
  "Grade du candidat",
  "AGS du Candidat",
  "N°Voeux Candidat",
  "Priorité Emploi",
  "NUMEN",
  "Décision",
  "Rang Résultat",
  "Commentaire Etab",
  "Adresse 1",
  "Adresse 2",
  "CP Ville",
  "Téléphone",
  "Courriel",
];

/** Reproduit la mise en page réelle du fichier : 5 lignes de légende, en-têtes en ligne 6, données
 * à partir de la ligne 7 (voir le doc comment du parseur). Toutes les données de test sont
 * fictives ("Dupont test", UAI "0060001A"...). */
async function buildXlsx(dataRows: Record<string, string | number>[]): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Fichier pour CCMA");
  sheet.addRow(["Légende 1"]);
  sheet.addRow(["Légende 2"]);
  sheet.addRow(["Légende 3"]);
  sheet.addRow(["Légende 4"]);
  sheet.addRow([]);
  sheet.addRow(HEADERS);
  for (const data of dataRows) {
    sheet.addRow(HEADERS.map((h) => data[h] ?? ""));
  }
  return (await workbook.xlsx.writeBuffer()) as Buffer;
}

function baseRow(overrides: Record<string, string | number> = {}): Record<string, string | number> {
  return {
    "Discipline Service Principal": "MATHEMATIQUES",
    "Numéro de service": "258",
    Établissement: "COLLEGE TEST",
    "Code UAI": "0060001A",
    "Quotité Service Principal": 18,
    "V/SV": "V",
    "Candidat au mouvement": "DUPONT TEST",
    "Grade du candidat": "CERTIFIE",
    "AGS du Candidat": "030901",
    "N°Voeux Candidat": 347000004,
    "Priorité Emploi": "MUTATION",
    Courriel: "dupont.test@example.org",
    ...overrides,
  };
}

describe("parseFichierCcmaXlsx", () => {
  it("parses a well-formed (poste, candidat) row", async () => {
    const buffer = await buildXlsx([baseRow()]);
    const { records, warnings } = await parseFichierCcmaXlsx(buffer);
    expect(warnings).toEqual([]);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      codeUai: "0060001A",
      etablissementNom: "COLLEGE TEST",
      numeroPoste: "258",
      disciplineLibelle: "MATHEMATIQUES",
      quotiteHeures: 18,
      statutPoste: "VACANT",
    });
    expect(records[0].candidat).toEqual({
      candidatIdFichier: "347000",
      nomUsage: "DUPONT",
      prenom: "TEST",
      grade: "CERTIFIE",
      ancienneteJours: 1366,
      rang: 4,
      prioriteEmploiBrut: "MUTATION",
      codePriorite: "B1",
      email: "dupont.test@example.org",
    });
  });

  it("maps the 4 real Priorité Emploi values to A1/B1/C1/D1", async () => {
    const buffer = await buildXlsx([
      baseRow({ "Priorité Emploi": "RECH SERV", "N°Voeux Candidat": 100000001 }),
      baseRow({ "Priorité Emploi": "CONC EXTER", "N°Voeux Candidat": 100000002 }),
      baseRow({ "Priorité Emploi": "CONC INTER", "N°Voeux Candidat": 100000003 }),
    ]);
    const { records } = await parseFichierCcmaXlsx(buffer);
    expect(records.map((r) => r.candidat?.codePriorite)).toEqual(["A1", "C1", "D1"]);
  });

  it("excludes a poste marked NV (non vacant), with a warning", async () => {
    const buffer = await buildXlsx([baseRow({ "V/SV": "NV" })]);
    const { records, warnings } = await parseFichierCcmaXlsx(buffer);
    expect(records).toHaveLength(0);
    expect(warnings[0].reason).toContain("non vacant");
  });

  it("imports a poste with no candidate on the row (recensement only)", async () => {
    const buffer = await buildXlsx([baseRow({ "Candidat au mouvement": "" })]);
    const { records, warnings } = await parseFichierCcmaXlsx(buffer);
    expect(warnings).toEqual([]);
    expect(records[0].candidat).toBeNull();
  });

  it("splits a 2-word candidat name as nom + prénom without warning", async () => {
    const buffer = await buildXlsx([baseRow({ "Candidat au mouvement": "MARTIN SOPHIE" })]);
    const { records, warnings } = await parseFichierCcmaXlsx(buffer);
    expect(warnings).toEqual([]);
    expect(records[0].candidat).toMatchObject({ nomUsage: "MARTIN", prenom: "SOPHIE" });
  });

  it("warns on a compound (3+ word) candidat name but still makes a best-effort split", async () => {
    const buffer = await buildXlsx([baseRow({ "Candidat au mouvement": "DE LA TOUR MARIE" })]);
    const { records, warnings } = await parseFichierCcmaXlsx(buffer);
    expect(records[0].candidat).toMatchObject({ nomUsage: "DE LA TOUR", prenom: "MARIE" });
    expect(warnings[0].reason).toContain("nom composé");
  });

  it("warns on an unrecognized Priorité Emploi value, codePriorite stays null", async () => {
    const buffer = await buildXlsx([baseRow({ "Priorité Emploi": "AUTRE CHOSE" })]);
    const { records, warnings } = await parseFichierCcmaXlsx(buffer);
    expect(records[0].candidat?.codePriorite).toBeNull();
    expect(warnings[0].reason).toContain("Priorité Emploi non reconnue");
  });

  it("warns on an unreadable AGS duration (mois > 11), ancienneteJours stays null", async () => {
    const buffer = await buildXlsx([baseRow({ "AGS du Candidat": "999999" })]);
    const { records, warnings } = await parseFichierCcmaXlsx(buffer);
    expect(records[0].candidat?.ancienneteJours).toBeNull();
    expect(warnings[0].reason).toContain("AGS du candidat illisible");
  });

  it("falls back to the row's position for the rang when N°Voeux Candidat can't be parsed", async () => {
    const buffer = await buildXlsx([baseRow({ "N°Voeux Candidat": "" })]);
    const { records } = await parseFichierCcmaXlsx(buffer);
    expect(records[0].candidat?.rang).toBe(1);
  });

  it("skips a row with no code UAI or numéro de service, reporting a warning", async () => {
    const buffer = await buildXlsx([baseRow({ "Code UAI": "", "Numéro de service": "" })]);
    const { records, warnings } = await parseFichierCcmaXlsx(buffer);
    expect(records).toHaveLength(0);
    expect(warnings[0].reason).toContain("Code UAI ou numéro de service");
  });
});

describe("inferCorpsFromGradeLabel", () => {
  it("recognizes every real CERTIFIE-family label", () => {
    for (const grade of ["CERTIFIE", "CERTIF. CN", "CERTIF. HC", "CERT. CL N"]) {
      expect(inferCorpsFromGradeLabel(grade)).toBe("CERTIFIE");
    }
  });

  it("recognizes every real AGREGE-family label", () => {
    for (const grade of ["AGREGE", "AGREGE CN"]) {
      expect(inferCorpsFromGradeLabel(grade)).toBe("AGREGE");
    }
  });

  it("falls back to AUTRE for an unrecognized or atypical grade", () => {
    for (const grade of ["P. EPS CN", "PLP CN", "M.D.", "BOE", null]) {
      expect(inferCorpsFromGradeLabel(grade)).toBe("AUTRE");
    }
  });
});
