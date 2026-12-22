import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { parseVoeuMouvementXlsx } from "../src/voeuMouvementXlsxParser.js";

async function buildXlsx(rows: (string | number)[][]): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Voeux");
  sheet.addRows(rows);
  return (await workbook.xlsx.writeBuffer()) as Buffer;
}

describe("parseVoeuMouvementXlsx", () => {
  it("parses one row per vœu, using the Rang column when present", async () => {
    const buffer = await buildXlsx([
      ["Nom", "Prenom", "Rang", "Code UAI", "Numero de poste"],
      ["DUPONT", "Test", 1, "0060001A", "3"],
      ["DUPONT", "Test", 2, "0060001A", "7"],
    ]);
    const { records, warnings } = await parseVoeuMouvementXlsx(buffer);
    expect(warnings).toEqual([]);
    expect(records).toEqual([
      { rowNumber: 2, nomUsage: "DUPONT", prenom: "Test", rang: 1, codeUai: "0060001A", numeroPoste: "3" },
      { rowNumber: 3, nomUsage: "DUPONT", prenom: "Test", rang: 2, codeUai: "0060001A", numeroPoste: "7" },
    ]);
  });

  it("deduces the rang from row order per candidate when the Rang column is absent", async () => {
    const buffer = await buildXlsx([
      ["Nom", "Prenom", "Code UAI", "Numero de poste"],
      ["DUPONT", "Test", "0060001A", "3"],
      ["DUPONT", "Test", "0060001A", "7"],
      ["MARTIN", "Autre", "0830001A", "1"],
    ]);
    const { records } = await parseVoeuMouvementXlsx(buffer);
    expect(records.map((r) => r.rang)).toEqual([1, 2, 1]);
  });

  it("skips a row with no code UAI, reporting a warning", async () => {
    const buffer = await buildXlsx([
      ["Nom", "Prenom", "Code UAI", "Numero de poste"],
      ["DUPONT", "Test", "", "3"],
    ]);
    const { records, warnings } = await parseVoeuMouvementXlsx(buffer);
    expect(records).toHaveLength(0);
    expect(warnings[0].reason).toContain("Code UAI");
  });

  it("skips a row with no nom, reporting a warning", async () => {
    const buffer = await buildXlsx([
      ["Nom", "Prenom", "Code UAI", "Numero de poste"],
      ["", "Test", "0060001A", "3"],
    ]);
    const { records, warnings } = await parseVoeuMouvementXlsx(buffer);
    expect(records).toHaveLength(0);
    expect(warnings[0].reason).toContain("Nom ou prénom");
  });

  it("ignores a trailing blank row", async () => {
    const buffer = await buildXlsx([
      ["Nom", "Prenom", "Code UAI", "Numero de poste"],
      ["DUPONT", "Test", "0060001A", "3"],
      ["", "", "", ""],
    ]);
    const { records, warnings } = await parseVoeuMouvementXlsx(buffer);
    expect(records).toHaveLength(1);
    expect(warnings).toEqual([]);
  });
});
