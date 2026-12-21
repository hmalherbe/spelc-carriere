import { useEffect, useState } from "react";
import { api, type Poste } from "../api.js";
import { useCampagneSelection, labelForCampagneCandidate } from "../CampagneContext.js";

/** "Postes" — recensement des services vacants (V) / susceptibles de l'être (SV) pour une campagne
 * de mouvement. Voir packages/import/src/posteRecensementXlsxParser.ts pour le format d'import
 * accepté (modèle de l'annexe "Recensement" des circulaires académie de Nice). */
export function MouvementPage() {
  const { candidates, campagneId } = useCampagneSelection(["MOUVEMENT"]);

  const [postes, setPostes] = useState<Poste[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [file, setFile] = useState<File | null>(null);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<{ imported: number; warnings: { rowNumber: number; reason: string }[] } | null>(null);

  const [showAdd, setShowAdd] = useState(false);
  const [draft, setDraft] = useState({
    etablissementCodeUai: "",
    etablissementNom: "",
    numeroPoste: "",
    disciplineLibelle: "",
    quotite: "1",
    statut: "VACANT" as Poste["statut"],
    motif: "",
  });

  function load() {
    if (!campagneId) {
      setPostes([]);
      return;
    }
    setLoading(true);
    api
      .mouvementPostes(campagneId)
      .then(setPostes)
      .catch((e) => setError(String(e)))
      .finally(() => setLoading(false));
  }

  useEffect(load, [campagneId]);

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

  async function submitAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!campagneId) return;
    try {
      await api.createMouvementPoste(campagneId, {
        etablissementCodeUai: draft.etablissementCodeUai,
        etablissementNom: draft.etablissementNom,
        numeroPoste: draft.numeroPoste,
        disciplineLibelle: draft.disciplineLibelle || null,
        quotite: Number(draft.quotite) || 1,
        statut: draft.statut,
        motif: draft.motif || null,
      });
      setShowAdd(false);
      setDraft({ etablissementCodeUai: "", etablissementNom: "", numeroPoste: "", disciplineLibelle: "", quotite: "1", statut: "VACANT", motif: "" });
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
            Aucune campagne de mouvement pour l'année scolaire sélectionnée — créez-la depuis "Nouvelle année scolaire" dans l'en-tête.
          </p>
        ) : (
          <p className="hint">Campagne : {candidates.map((c) => labelForCampagneCandidate(c, 1)).join(" / ")}</p>
        )}
        {error && <p className="error-text">{error}</p>}
      </section>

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
                Quotité
                <input type="number" step="0.1" min="0.1" max="1" value={draft.quotite} onChange={(e) => setDraft((d) => ({ ...d, quotite: e.target.value }))} />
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
                  <th>Quotité</th>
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
                    <td>{p.quotite}</td>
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
    </div>
  );
}
