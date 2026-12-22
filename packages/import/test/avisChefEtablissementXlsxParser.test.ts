import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { parseAvisChefEtablissementXlsx } from "../src/avisChefEtablissementXlsxParser.js";

async function buildXlsx(rows: (string | number)[][]): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Avis");
  sheet.addRows(rows);
  return (await workbook.xlsx.writeBuffer()) as Buffer;
}

describe("parseAvisChefEtablissementXlsx", () => {
  it("parses a well-formed row with every column", async () => {
    const buffer = await buildXlsx([
      ["Code UAI", "Numero de poste", "Nom", "Prenom", "Classement", "Avis", "Motif de refus"],
      ["0060001A", "3", "DUPONT", "Test", 1, "Favorable", ""],
    ]);
    const { records, warnings } = await parseAvisChefEtablissementXlsx(buffer);
    expect(warnings).toEqual([]);
    expect(records).toEqual([{ rowNumber: 2, codeUai: "0060001A", numeroPoste: "3", nomUsage: "DUPONT", prenom: "Test", classement: 1, avis: "FAVORABLE", motifRefus: null }]);
  });

  it("parses 'défavorable' case/accent-insensitively, with a motif", async () => {
    const buffer = await buildXlsx([
      ["Code UAI", "Numero de poste", "Nom", "Prenom", "Avis", "Motif de refus"],
      ["0060001A", "3", "DUPONT", "Test", "DEFAVORABLE", "Profil non adapté"],
    ]);
    const { records } = await parseAvisChefEtablissementXlsx(buffer);
    expect(records[0].avis).toBe("DEFAVORABLE");
    expect(records[0].motifRefus).toBe("Profil non adapté");
  });

  it("leaves classement and avis null when absent or unrecognized", async () => {
    const buffer = await buildXlsx([
      ["Code UAI", "Numero de poste", "Nom", "Prenom"],
      ["0060001A", "3", "DUPONT", "Test"],
    ]);
    const { records } = await parseAvisChefEtablissementXlsx(buffer);
    expect(records[0].classement).toBeNull();
    expect(records[0].avis).toBeNull();
  });

  it("skips a row with no code UAI or numéro de poste, reporting a warning", async () => {
    const buffer = await buildXlsx([
      ["Code UAI", "Numero de poste", "Nom", "Prenom"],
      ["", "", "DUPONT", "Test"],
    ]);
    const { records, warnings } = await parseAvisChefEtablissementXlsx(buffer);
    expect(records).toHaveLength(0);
    expect(warnings[0].reason).toContain("Code UAI");
  });

  it("skips a row with no candidat identified, reporting a warning", async () => {
    const buffer = await buildXlsx([
      ["Code UAI", "Numero de poste", "Nom", "Prenom"],
      ["0060001A", "3", "", ""],
    ]);
    const { records, warnings } = await parseAvisChefEtablissementXlsx(buffer);
    expect(records).toHaveLength(0);
    expect(warnings[0].reason).toContain("Nom ou prénom");
  });

  it("ignores a trailing blank row", async () => {
    const buffer = await buildXlsx([
      ["Code UAI", "Numero de poste", "Nom", "Prenom"],
      ["0060001A", "3", "DUPONT", "Test"],
      ["", "", "", ""],
    ]);
    const { records, warnings } = await parseAvisChefEtablissementXlsx(buffer);
    expect(records).toHaveLength(1);
    expect(warnings).toEqual([]);
  });
});
