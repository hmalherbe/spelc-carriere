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
        nomUsage: "DUPONT",
        prenom: "Test",
        codePriorite: "B2",
        ancienneteJours: 1200,
        disciplineCode: "0310",
        disciplineLibelle: "Mathématiques",
        quotiteReferenceHeures: 18,
        estEnseignantPublic: false,
        email: "test.dupont@example.org",
      },
    ]);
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
