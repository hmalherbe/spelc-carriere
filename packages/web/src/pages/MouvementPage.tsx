import { useEffect, useState } from "react";
import { api, type Etablissement, type Poste } from "../api.js";
import { useCampagneSelection, labelForCampagneCandidate } from "../CampagneContext.js";

/** "Postes" — recensement des services vacants (V) / susceptibles de l'être (SV) pour une campagne
 * de mouvement. Voir packages/import/src/posteRecensementXlsxParser.ts pour le format d'import
 * accepté (modèle de l'annexe "Recensement" des circulaires académie de Nice). La quotité horaire
 * (confirmé par l'union, 2026-12-21) est l'unité réelle d'un poste — un poste peut être un service
 * complet (18h, 21h...) ou un complément partiel destiné à se combiner avec d'autres (voir l'onglet
 * "Algorithme du placement"). Les établissements (coordonnées GPS comprises, pour rapprocher
 * géographiquement les compléments de service) se gèrent dans la section dédiée ci-dessous. */
export function MouvementPage() {
  const { candidates, campagneId } = useCampagneSelection(["MOUVEMENT"]);

  const [postes, setPostes] = useState<Poste[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [etablissements, setEtablissements] = useState<Etablissement[]>([]);
  const [coordDraft, setCoordDraft] = useState<Record<string, { latitude: string; longitude: string }>>({});

  const [file, setFile] = useState<File | null>(null);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<{ imported: number; warnings: { rowNumber: number; reason: string }[] } | null>(null);

  const [ccmaFile, setCcmaFile] = useState<File | null>(null);
  const [importingCcma, setImportingCcma] = useState(false);
  const [ccmaImportResult, setCcmaImportResult] = useState<{ postesImportes: number; candidatsImportes: number; warnings: { rowNumber: number; reason: string }[] } | null>(null);

  const [showAdd, setShowAdd] = useState(false);
  const [draft, setDraft] = useState({
    etablissementCodeUai: "",
    etablissementNom: "",
    numeroPoste: "",
    disciplineLibelle: "",
    quotiteHeures: "18",
    statut: "VACANT" as Poste["statut"],
    motif: "",
  });

  function load() {
    if (!campagneId) {
      setPostes([]);
      setEtablissements([]);
      return;
    }
    setLoading(true);
    Promise.all([api.mouvementPostes(campagneId), api.mouvementEtablissements(campagneId)])
      .then(([p, e]) => {
        setPostes(p);
        setEtablissements(e);
        setCoordDraft(Object.fromEntries(e.map((etab) => [etab.codeUai, { latitude: etab.latitude?.toString() ?? "", longitude: etab.longitude?.toString() ?? "" }])));
      })
      .catch((e) => setError(String(e)))
      .finally(() => setLoading(false));
  }

  useEffect(load, [campagneId]);

  async function submitCoordonnees(codeUai: string) {
    const d = coordDraft[codeUai];
    try {
      await api.updateMouvementEtablissement(codeUai, {
        latitude: d.latitude.trim() === "" ? null : Number(d.latitude),
        longitude: d.longitude.trim() === "" ? null : Number(d.longitude),
      });
      load();
    } catch (e) {
      setError(String(e));
    }
  }

  async function submitImport(e: React.FormEvent) {
    e.preventDefault();
    if (!campagneId || !file) return;
    setImporting(true);
    setError(null);
    try {
      const result = await api.importMouvementPostes(campagneId, file);
      setImportResult(result);
      setFile(null);
      load();
    } catch (e) {
      setError(String(e));
    } finally {
      setImporting(false);
    }
  }

  async function submitImportCcma(e: React.FormEvent) {
    e.preventDefault();
    if (!campagneId || !ccmaFile) return;
    setImportingCcma(true);
    setError(null);
    try {
      const result = await api.importMouvementFichierCcma(campagneId, ccmaFile);
      setCcmaImportResult(result);
      setCcmaFile(null);
      load();
    } catch (e) {
      setError(String(e));
    } finally {
      setImportingCcma(false);
    }
  }

  async function submitAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!campagneId) return;
    try {
      await api.createMouvementPoste(campagneId, {
        etablissementCodeUai: draft.etablissementCodeUai,
        etablissementNom: draft.etablissementNom,
        numeroPoste: draft.numeroPoste,
        disciplineLibelle: draft.disciplineLibelle || null,
        quotiteHeures: Number(draft.quotiteHeures) || 18,
        statut: draft.statut,
        motif: draft.motif || null,
      });
      setShowAdd(false);
      setDraft({ etablissementCodeUai: "", etablissementNom: "", numeroPoste: "", disciplineLibelle: "", quotiteHeures: "18", statut: "VACANT", motif: "" });
      load();
    } catch (e) {
      setError(String(e));
    }
  }

  async function updateStatut(poste: Poste, statut: Poste["statut"]) {
    await api.updateMouvementPoste(poste.id, { statut });
    load();
  }

  async function remove(poste: Poste) {
    if (!confirm(`Supprimer le poste ${poste.numeroPoste} (${poste.etablissement.nom}) ?`)) return;
    await api.deleteMouvementPoste(poste.id);
    load();
  }

  return (
    <div className="import-page">
      <section className="card">
        <h2>Postes — recensement vacants (V) / susceptibles de l'être (SV)</h2>
        {candidates.length === 0 ? (
          <p className="hint">
            Aucune campagne de mouvement pour l'année scolaire sélectionnée — recliquez sur "+ Année scolaire" dans
            l'en-tête avec cette même année scolaire pour la créer (sans effet sur les campagnes déjà existantes).
          </p>
        ) : (
          <p className="hint">Campagne : {candidates.map((c) => labelForCampagneCandidate(c, 1)).join(" / ")}</p>
        )}
        {error && <p className="error-text">{error}</p>}
      </section>

      {campagneId && (
        <section className="card">
          <h2>Import du fichier officiel du mouvement (académie — Excel/xlsm)</h2>
          <p className="hint">
            Le fichier traité pour la CCMA (onglet "Fichier pour CCMA") — postes, candidatures et vœux importés en une seule fois.
            Un poste, un candidat ou ses vœux déjà présents sont mis à jour, jamais dupliqués. Un poste non vacant (NV) est ignoré.
            La quotité de référence de chaque candidat est déduite automatiquement de sa discipline et de son grade (toujours
            éditable ensuite dans l'onglet Candidatures).
          </p>
          <form className="inline-form" onSubmit={submitImportCcma}>
            <label>
              Fichier
              <input type="file" accept=".xlsx,.xlsm" onChange={(e) => setCcmaFile(e.target.files?.[0] ?? null)} />
            </label>
            <button type="submit" disabled={!ccmaFile || importingCcma}>
              {importingCcma ? "Import en cours..." : "Importer"}
            </button>
          </form>
          {ccmaImportResult && (
            <p className="hint">
              {ccmaImportResult.postesImportes} poste(s) et {ccmaImportResult.candidatsImportes} candidat(s) importé(s).
              {ccmaImportResult.warnings.length > 0 &&
                ` ${ccmaImportResult.warnings.length} ligne(s)/candidat(s) signalé(s) : ${ccmaImportResult.warnings
                  .slice(0, 20)
                  .map((w) => `L${w.rowNumber} (${w.reason})`)
                  .join(", ")}${ccmaImportResult.warnings.length > 20 ? "…" : ""}`}
            </p>
          )}
        </section>
      )}

      {campagneId && (
        <section className="card">
          <h2>Import du fichier de recensement (Excel)</h2>
          <p className="hint">
            Fichier "Recensement des services vacants et susceptibles de l'être" renvoyé par les établissements — un poste déjà importé
            (même code UAI + numéro de poste) est mis à jour, jamais dupliqué.
          </p>
          <form className="inline-form" onSubmit={submitImport}>
            <label>
              Fichier
              <input type="file" accept=".xlsx" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </label>
            <button type="submit" disabled={!file || importing}>
              {importing ? "Import en cours..." : "Importer"}
            </button>
          </form>
          {importResult && (
            <p className="hint">
              {importResult.imported} poste(s) importé(s).
              {importResult.warnings.length > 0 && ` ${importResult.warnings.length} ligne(s) ignorée(s) : ${importResult.warnings.map((w) => `L${w.rowNumber} (${w.reason})`).join(", ")}`}
            </p>
          )}
        </section>
      )}

      {campagneId && (
        <section className="card">
          <div className="toolbar">
            <h2>Postes ({postes.length})</h2>
            <button type="button" className="secondary" onClick={() => setShowAdd((v) => !v)}>
              {showAdd ? "Annuler" : "Ajouter un poste"}
            </button>
          </div>
          {showAdd && (
            <form className="inline-form" onSubmit={submitAdd}>
              <label>
                Code UAI
                <input required value={draft.etablissementCodeUai} onChange={(e) => setDraft((d) => ({ ...d, etablissementCodeUai: e.target.value }))} />
              </label>
              <label>
                Établissement
                <input required value={draft.etablissementNom} onChange={(e) => setDraft((d) => ({ ...d, etablissementNom: e.target.value }))} />
              </label>
              <label>
                N° de poste
                <input required value={draft.numeroPoste} onChange={(e) => setDraft((d) => ({ ...d, numeroPoste: e.target.value }))} />
              </label>
              <label>
                Discipline
                <input value={draft.disciplineLibelle} onChange={(e) => setDraft((d) => ({ ...d, disciplineLibelle: e.target.value }))} />
              </label>
              <label>
                Quotité (h)
                <input type="number" step="0.5" min="0.5" value={draft.quotiteHeures} onChange={(e) => setDraft((d) => ({ ...d, quotiteHeures: e.target.value }))} />
              </label>
              <label>
                Statut
                <select value={draft.statut} onChange={(e) => setDraft((d) => ({ ...d, statut: e.target.value as Poste["statut"] }))}>
                  <option value="VACANT">Vacant</option>
                  <option value="SUSCEPTIBLE_VACANT">Susceptible d'être vacant</option>
                </select>
              </label>
              <label>
                Motif
                <input value={draft.motif} onChange={(e) => setDraft((d) => ({ ...d, motif: e.target.value }))} />
              </label>
              <button type="submit">Créer</button>
            </form>
          )}
          {loading ? (
            <p>Chargement...</p>
          ) : postes.length === 0 ? (
            <p className="hint">Aucun poste pour cette campagne.</p>
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  <th>Établissement</th>
                  <th>N° poste</th>
                  <th>Discipline</th>
                  <th>Quotité (h)</th>
                  <th>Statut</th>
                  <th>Motif</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {postes.map((p) => (
                  <tr key={p.id}>
                    <td>
                      {p.etablissement.nom} <span className="hint">({p.etablissement.codeUai})</span>
                    </td>
                    <td>{p.numeroPoste}</td>
                    <td>{p.disciplineLibelle ?? p.disciplineCode ?? "—"}</td>
                    <td>{p.quotiteHeures}</td>
                    <td>
                      <select value={p.statut} onChange={(e) => updateStatut(p, e.target.value as Poste["statut"])}>
                        <option value="VACANT">Vacant</option>
                        <option value="SUSCEPTIBLE_VACANT">Susceptible d'être vacant</option>
                      </select>
                    </td>
                    <td>{p.motif ?? "—"}</td>
                    <td>
                      <button type="button" className="secondary" onClick={() => remove(p)}>
                        Supprimer
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}

      {campagneId && (
        <section className="card">
          <h2>Établissements ({etablissements.length})</h2>
          <p className="hint">
            Coordonnées GPS saisies à la main (aucun géocodage automatique disponible) — utilisées par l'algorithme de placement pour
            rapprocher géographiquement les compléments de service hors vœu (voir l'onglet "Algorithme du placement").
          </p>
          {etablissements.length === 0 ? (
            <p className="hint">Aucun établissement pour cette campagne.</p>
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  <th>Établissement</th>
                  <th>Commune</th>
                  <th>Latitude</th>
                  <th>Longitude</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {etablissements.map((etab) => (
                  <tr key={etab.codeUai}>
                    <td>
                      {etab.nom} <span className="hint">({etab.codeUai})</span>
                    </td>
                    <td>{etab.commune ?? "—"}</td>
                    <td>
                      <input
                        type="number"
                        step="0.0001"
                        value={coordDraft[etab.codeUai]?.latitude ?? ""}
                        onChange={(e) => setCoordDraft((d) => ({ ...d, [etab.codeUai]: { ...d[etab.codeUai], latitude: e.target.value } }))}
                      />
                    </td>
                    <td>
                      <input
                        type="number"
                        step="0.0001"
                        value={coordDraft[etab.codeUai]?.longitude ?? ""}
                        onChange={(e) => setCoordDraft((d) => ({ ...d, [etab.codeUai]: { ...d[etab.codeUai], longitude: e.target.value } }))}
                      />
                    </td>
                    <td>
                      <button type="button" className="secondary" onClick={() => submitCoordonnees(etab.codeUai)}>
                        Enregistrer
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}
    </div>
  );
}
