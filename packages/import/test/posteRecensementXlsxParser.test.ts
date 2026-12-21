import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { parsePosteRecensementXlsx } from "../src/posteRecensementXlsxParser.js";

async function buildXlsx(rows: (string | number)[][]): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Annexe 3");
  sheet.addRows(rows);
  return (await workbook.xlsx.writeBuffer()) as Buffer;
}

describe("parsePosteRecensementXlsx", () => {
  it("parses the 1er degré annexe 3 layout (Profil du poste / Classe / Statut / Quotité / Motif)", async () => {
    const buffer = await buildXlsx([
      ["Departement", "Etablissement", "Code UAI", "Commune", "Profil du poste", "Classe", "Quotite", "Statut", "Motif", "Nom et prenom du maitre", "Observations"],
      ["06", "Ecole Sainte-Marie", "0060001A", "Nice", "CE1", "CE1", 18, "Vacant", "Création de poste", "", ""],
      ["06", "Ecole Sainte-Marie", "0060001A", "Nice", "CM2", "CM2", 9, "Susceptible d'être vacant", "Demande de mutation", "DUPONT Jean", ""],
    ]);

    const { records, warnings } = await parsePosteRecensementXlsx(buffer);

    expect(warnings).toEqual([]);
    expect(records).toHaveLength(2);
    expect(records[0]).toMatchObject({ codeUai: "0060001A", statut: "VACANT", quotiteHeures: 18, disciplineLibelle: "CE1" });
    expect(records[1]).toMatchObject({ statut: "SUSCEPTIBLE_VACANT", motif: "Demande de mutation", quotiteHeures: 9 });
  });

  it("parses the 2nd degré column names (Discipline, Code discipline) via header aliasing", async () => {
    const buffer = await buildXlsx([
      ["Departement", "Etablissement", "Code UAI", "Commune", "Code discipline", "Discipline du poste", "Quotite", "Statut", "Motif"],
      ["83", "College Saint-Joseph", "0830001A", "Toulon", "0310", "Lettres classiques", 6, "vacant", ""],
    ]);
    const { records } = await parsePosteRecensementXlsx(buffer);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ disciplineCode: "0310", disciplineLibelle: "Lettres classiques", quotiteHeures: 6 });
  });

  it("defaults a missing or non-numeric quotité to 18h (service complet le plus courant)", async () => {
    const buffer = await buildXlsx([
      ["Code UAI", "Etablissement", "Quotite", "Statut"],
      ["0060001A", "Ecole Test", "", "vacant"],
    ]);
    const { records } = await parsePosteRecensementXlsx(buffer);
    expect(records[0].quotiteHeures).toBe(18);
  });

  it("skips a row with no code UAI, reporting a warning", async () => {
    const buffer = await buildXlsx([
      ["Code UAI", "Etablissement", "Statut"],
      ["", "Ecole Test", "vacant"],
      ["0060001A", "Ecole Test", "vacant"],
    ]);
    const { records, warnings } = await parsePosteRecensementXlsx(buffer);
    expect(records).toHaveLength(1);
    expect(warnings).toHaveLength(1);
    expect(warnings[0].reason).toContain("Code UAI");
  });

  it("skips a row with an unrecognized statut, reporting a warning", async () => {
    const buffer = await buildXlsx([
      ["Code UAI", "Etablissement", "Statut"],
      ["0060001A", "Ecole Test", "autre chose"],
    ]);
    const { records, warnings } = await parsePosteRecensementXlsx(buffer);
    expect(records).toHaveLength(0);
    expect(warnings[0].reason).toContain("Statut non reconnu");
  });

  it("ignores a trailing blank row", async () => {
    const buffer = await buildXlsx([
      ["Code UAI", "Etablissement", "Statut"],
      ["0060001A", "Ecole Test", "vacant"],
      ["", "", ""],
    ]);
    const { records, warnings } = await parsePosteRecensementXlsx(buffer);
    expect(records).toHaveLength(1);
    expect(warnings).toEqual([]);
  });
});
