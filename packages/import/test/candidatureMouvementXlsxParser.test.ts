import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { parseCandidatureMouvementXlsx } from "../src/candidatureMouvementXlsxParser.js";

async function buildXlsx(rows: (string | number)[][]): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Candidatures");
  sheet.addRows(rows);
  return (await workbook.xlsx.writeBuffer()) as Buffer;
}

describe("parseCandidatureMouvementXlsx", () => {
  it("parses a well-formed row with every column", async () => {
    const buffer = await buildXlsx([
      ["Nom", "Prenom", "Code priorite", "Anciennete jours", "Code discipline", "Discipline", "Quotite de reference", "Enseignant public", "Email"],
      ["DUPONT", "Test", "B2", 1200, "0310", "Mathématiques", 18, "non", "test.dupont@example.org"],
    ]);
    const { records, warnings } = await parseCandidatureMouvementXlsx(buffer);
    expect(warnings).toEqual([]);
    expect(records).toEqual([
      {
        rowNumber: 2,
        nomUsage: "DUPONT",
        prenom: "Test",
        codePriorite: "B2",
        ancienneteJours: 1200,
        disciplineCode: "0310",
        disciplineLibelle: "Mathématiques",
        quotiteReferenceHeures: 18,
        estEnseignantPublic: false,
        email: "test.dupont@example.org",
        voeux: [],
      },
    ]);
  });

  it("reads vœux on the same row when 'Vœu N' columns are present", async () => {
    const buffer = await buildXlsx([
      ["Nom", "Prenom", "Code priorite", "Voeu 1", "Voeu 2"],
      ["DUPONT", "Test", "B2", "0060001A/3", "0830001A/7"],
    ]);
    const { records, warnings, hasVoeuxColumns } = await parseCandidatureMouvementXlsx(buffer);
    expect(warnings).toEqual([]);
    expect(hasVoeuxColumns).toBe(true);
    expect(records[0].voeux).toEqual([
      { rang: 1, codeUai: "0060001A", numeroPoste: "3" },
      { rang: 2, codeUai: "0830001A", numeroPoste: "7" },
    ]);
  });

  it("recognizes the 'Vœu N' header spelled with the œ ligature", async () => {
    const buffer = await buildXlsx([
      ["Nom", "Prenom", "Code priorite", "Vœu 1"],
      ["DUPONT", "Test", "B2", "0060001A/3"],
    ]);
    const { records, hasVoeuxColumns } = await parseCandidatureMouvementXlsx(buffer);
    expect(hasVoeuxColumns).toBe(true);
    expect(records[0].voeux).toEqual([{ rang: 1, codeUai: "0060001A", numeroPoste: "3" }]);
  });

  it("skips an empty vœu cell silently, and warns on a malformed one without dropping the row", async () => {
    const buffer = await buildXlsx([
      ["Nom", "Prenom", "Code priorite", "Voeu 1", "Voeu 2"],
      ["DUPONT", "Test", "B2", "", "sans-separateur"],
    ]);
    const { records, warnings } = await parseCandidatureMouvementXlsx(buffer);
    expect(records).toHaveLength(1);
    expect(records[0].voeux).toEqual([]);
    expect(warnings).toHaveLength(1);
    expect(warnings[0].reason).toContain("Vœu 2 mal formé");
  });

  it("reports no vœux columns and always returns an empty voeux array for a candidatures-only file", async () => {
    const buffer = await buildXlsx([
      ["Nom", "Prenom", "Code priorite"],
      ["DUPONT", "Test", "B2"],
    ]);
    const { records, hasVoeuxColumns } = await parseCandidatureMouvementXlsx(buffer);
    expect(hasVoeuxColumns).toBe(false);
    expect(records[0].voeux).toEqual([]);
  });

  it("defaults quotité de référence to null (à déduire de la discipline) when the column is absent", async () => {
    const buffer = await buildXlsx([
      ["Nom", "Prenom", "Code priorite"],
      ["DUPONT", "Test", "A1"],
    ]);
    const { records } = await parseCandidatureMouvementXlsx(buffer);
    expect(records[0].quotiteReferenceHeures).toBeNull();
    expect(records[0].ancienneteJours).toBe(0);
  });

  it("recognizes 'oui' as enseignant public", async () => {
    const buffer = await buildXlsx([
      ["Nom", "Prenom", "Code priorite", "Enseignant public"],
      ["DUPONT", "Test", "A1", "Oui"],
    ]);
    const { records } = await parseCandidatureMouvementXlsx(buffer);
    expect(records[0].estEnseignantPublic).toBe(true);
  });

  it("skips a row with an unrecognized code de priorité, reporting a warning", async () => {
    const buffer = await buildXlsx([
      ["Nom", "Prenom", "Code priorite"],
      ["DUPONT", "Test", "Z9"],
    ]);
    const { records, warnings } = await parseCandidatureMouvementXlsx(buffer);
    expect(records).toHaveLength(0);
    expect(warnings[0].reason).toContain("Code de priorité non reconnu");
  });

  it("skips a row with no prénom, reporting a warning", async () => {
    const buffer = await buildXlsx([
      ["Nom", "Prenom", "Code priorite"],
      ["DUPONT", "", "A1"],
    ]);
    const { records, warnings } = await parseCandidatureMouvementXlsx(buffer);
    expect(records).toHaveLength(0);
    expect(warnings[0].reason).toContain("Nom ou prénom");
  });

  it("ignores a trailing blank row", async () => {
    const buffer = await buildXlsx([
      ["Nom", "Prenom", "Code priorite"],
      ["DUPONT", "Test", "A1"],
      ["", "", ""],
    ]);
    const { records, warnings } = await parseCandidatureMouvementXlsx(buffer);
    expect(records).toHaveLength(1);
    expect(warnings).toEqual([]);
  });
});
