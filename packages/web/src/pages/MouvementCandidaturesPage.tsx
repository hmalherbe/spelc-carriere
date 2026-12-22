import { useEffect, useMemo, useState } from "react";
import { CODE_PRIORITE_ORDER, inferQuotiteReferenceHeures } from "@spelc/domain";
import { api, type CandidatureMouvement, type CodePriorite, type Poste } from "../api.js";
import { useCampagneSelection } from "../CampagneContext.js";
import { formatPrenom } from "../format.js";

/** Candidatures au mouvement et leurs vœux ordonnés (1 à 20) — saisie manuelle, ou import Excel (voir
 * packages/import/src/candidatureMouvementXlsxParser.ts et voeuMouvementXlsxParser.ts). Aucun format
 * d'export de l'application académique confirmé, contrairement au recensement des postes (voir
 * posteRecensementXlsxParser.ts) : colonnes tolérées par alias comme le reste de ce module. */
export function MouvementCandidaturesPage() {
  const { candidates: campagnes, campagneId } = useCampagneSelection(["MOUVEMENT"]);

  const [candidatures, setCandidatures] = useState<CandidatureMouvement[]>([]);
  const [postes, setPostes] = useState<Poste[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [voeuxDraft, setVoeuxDraft] = useState<string[]>([]);
  const [addingVoeuPosteId, setAddingVoeuPosteId] = useState("");

  const [candidaturesFile, setCandidaturesFile] = useState<File | null>(null);
  const [importingCandidatures, setImportingCandidatures] = useState(false);
  const [candidaturesImportResult, setCandidaturesImportResult] = useState<{ imported: number; warnings: { rowNumber: number; reason: string }[] } | null>(null);

  const [voeuxFile, setVoeuxFile] = useState<File | null>(null);
  const [importingVoeux, setImportingVoeux] = useState(false);
  const [voeuxImportResult, setVoeuxImportResult] = useState<{ imported: number; warnings: { rowNumber: number; reason: string }[] } | null>(null);

  const [showAdd, setShowAdd] = useState(false);
  const [draft, setDraft] = useState({
    nomUsage: "",
    prenom: "",
    codePriorite: "B2" as CodePriorite,
    ancienneteJours: "0",
    disciplineCode: "",
    disciplineLibelle: "",
    // "Corps" n'est jamais persisté (CandidatureMouvement n'a pas ce champ) — il ne sert qu'à
    // préremplir la quotité de référence ci-dessous, qui reste seule stockée et toujours éditable.
    corps: "CERTIFIE" as "AGREGE" | "CERTIFIE" | "AUTRE",
    quotiteReferenceHeures: "18",
    email: "",
  });

  function load() {
    if (!campagneId) {
      setCandidatures([]);
      setPostes([]);
      return;
    }
    setLoading(true);
    Promise.all([api.mouvementCandidatures(campagneId), api.mouvementPostes(campagneId)])
      .then(([c, p]) => {
        setCandidatures(c);
        setPostes(p);
      })
      .catch((e) => setError(String(e)))
      .finally(() => setLoading(false));
  }

  useEffect(load, [campagneId]);

  async function submitImportCandidatures(e: React.FormEvent) {
    e.preventDefault();
    if (!campagneId || !candidaturesFile) return;
    setImportingCandidatures(true);
    setError(null);
    try {
      const result = await api.importMouvementCandidatures(campagneId, candidaturesFile);
      setCandidaturesImportResult(result);
      setCandidaturesFile(null);
      load();
    } catch (e) {
      setError(String(e));
    } finally {
      setImportingCandidatures(false);
    }
  }

  async function submitImportVoeux(e: React.FormEvent) {
    e.preventDefault();
    if (!campagneId || !voeuxFile) return;
    setImportingVoeux(true);
    setError(null);
    try {
      const result = await api.importMouvementVoeux(campagneId, voeuxFile);
      setVoeuxImportResult(result);
      setVoeuxFile(null);
      load();
    } catch (e) {
      setError(String(e));
    } finally {
      setImportingVoeux(false);
    }
  }

  const posteById = useMemo(() => new Map(postes.map((p) => [p.id, p])), [postes]);
  const expandedCandidature = candidatures.find((c) => c.id === expandedId) ?? null;
  // Même règle de compatibilité que l'algorithme de placement (computeMouvementPlacement,
  // @spelc/domain) : un poste d'une autre discipline que le candidat est de toute façon exclu du
  // calcul, donc jamais proposable comme vœu ici — sauf si l'un des deux n'a pas de discipline
  // renseignée, auquel cas aucune vérification n'est possible.
  const postesCompatibles = useMemo(() => {
    const disciplineCandidat = expandedCandidature?.disciplineCode;
    if (!disciplineCandidat) return postes;
    return postes.filter((p) => !p.disciplineCode || p.disciplineCode === disciplineCandidat);
  }, [postes, expandedCandidature]);

  async function submitAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!campagneId) return;
    try {
      await api.createMouvementCandidature(campagneId, {
        nomUsage: draft.nomUsage,
        prenom: draft.prenom,
        codePriorite: draft.codePriorite,
        ancienneteJours: Number(draft.ancienneteJours) || 0,
        disciplineCode: draft.disciplineCode || null,
        disciplineLibelle: draft.disciplineLibelle || null,
        quotiteReferenceHeures: Number(draft.quotiteReferenceHeures) || 18,
        email: draft.email || null,
      });
      setShowAdd(false);
      setDraft({
        nomUsage: "",
        prenom: "",
        codePriorite: "B2",
        ancienneteJours: "0",
        disciplineCode: "",
        disciplineLibelle: "",
        corps: "CERTIFIE",
        quotiteReferenceHeures: "18",
        email: "",
      });
      load();
    } catch (e) {
      setError(String(e));
    }
  }

  async function remove(c: CandidatureMouvement) {
    if (!confirm(`Supprimer la candidature de ${c.nomUsage} ${c.prenom} ?`)) return;
    await api.deleteMouvementCandidature(c.id);
    load();
  }

  function openVoeux(c: CandidatureMouvement) {
    setExpandedId(c.id);
    setVoeuxDraft(c.voeux.map((v) => v.posteId));
    setAddingVoeuPosteId("");
  }

  function addVoeu() {
    if (!addingVoeuPosteId || voeuxDraft.includes(addingVoeuPosteId) || voeuxDraft.length >= 20) return;
    setVoeuxDraft((v) => [...v, addingVoeuPosteId]);
    setAddingVoeuPosteId("");
  }

  function moveVoeu(index: number, direction: -1 | 1) {
    setVoeuxDraft((v) => {
      const next = [...v];
      const target = index + direction;
      if (target < 0 || target >= next.length) return v;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  function removeVoeu(index: number) {
    setVoeuxDraft((v) => v.filter((_, i) => i !== index));
  }

  async function saveVoeux() {
    if (!expandedId) return;
    await api.setMouvementVoeux(expandedId, voeuxDraft);
    setExpandedId(null);
    load();
  }

  return (
    <div className="import-page">
      <section className="card">
        <h2>Candidatures &amp; vœux</h2>
        {campagnes.length === 0 && <p className="hint">Aucune campagne de mouvement pour l'année scolaire sélectionnée.</p>}
        {error && <p className="error-text">{error}</p>}
      </section>

      {campagneId && (
        <section className="card">
          <h2>Import des candidatures — et vœux (Excel)</h2>
          <p className="hint">
            Une ligne par candidat (nom, prénom, code de priorité, ancienneté, discipline, quotité de référence, e-mail) — un
            candidat déjà présent (même nom et prénom) est mis à jour, jamais dupliqué. Pour inclure directement ses vœux dans
            ce même fichier, ajoutez des colonnes "Vœu 1" à "Vœu 20" (une par rang), chaque cellule au format
            "Code UAI/Numéro de poste" (ex. "0060001A/3", poste déjà importé — voir l'onglet Postes) ; sinon utilisez l'import
            "Vœux" séparé ci-dessous (format long, une ligne par vœu).
          </p>
          <form className="inline-form" onSubmit={submitImportCandidatures}>
            <label>
              Fichier
              <input type="file" accept=".xlsx" onChange={(e) => setCandidaturesFile(e.target.files?.[0] ?? null)} />
            </label>
            <button type="submit" disabled={!candidaturesFile || importingCandidatures}>
              {importingCandidatures ? "Import en cours..." : "Importer"}
            </button>
          </form>
          {candidaturesImportResult && (
            <p className="hint">
              {candidaturesImportResult.imported} candidat(s) importé(s).
              {candidaturesImportResult.warnings.length > 0 &&
                ` ${candidaturesImportResult.warnings.length} ligne(s) ignorée(s) : ${candidaturesImportResult.warnings.map((w) => `L${w.rowNumber} (${w.reason})`).join(", ")}`}
            </p>
          )}
        </section>
      )}

      {campagneId && (
        <section className="card">
          <h2>Import des vœux — format long (Excel)</h2>
          <p className="hint">
            Alternative à l'ajout de colonnes "Vœu N" ci-dessus : une ligne par vœu (nom, prénom, rang, code UAI, numéro de
            poste) — le candidat et le poste doivent déjà exister. Remplace entièrement la liste de vœux de chaque candidat
            présent dans le fichier.
          </p>
          <form className="inline-form" onSubmit={submitImportVoeux}>
            <label>
              Fichier
              <input type="file" accept=".xlsx" onChange={(e) => setVoeuxFile(e.target.files?.[0] ?? null)} />
            </label>
            <button type="submit" disabled={!voeuxFile || importingVoeux}>
              {importingVoeux ? "Import en cours..." : "Importer"}
            </button>
          </form>
          {voeuxImportResult && (
            <p className="hint">
              {voeuxImportResult.imported} candidat(s) dont les vœux ont été importés.
              {voeuxImportResult.warnings.length > 0 &&
                ` ${voeuxImportResult.warnings.length} ligne(s) ignorée(s) : ${voeuxImportResult.warnings.map((w) => `L${w.rowNumber} (${w.reason})`).join(", ")}`}
            </p>
          )}
        </section>
      )}

      {campagneId && (
        <section className="card">
          <div className="toolbar">
            <h2>Candidats ({candidatures.length})</h2>
            <button type="button" className="secondary" onClick={() => setShowAdd((v) => !v)}>
              {showAdd ? "Annuler" : "Ajouter un candidat"}
            </button>
          </div>
          {showAdd && (
            <form className="inline-form" onSubmit={submitAdd}>
              <label>
                Nom
                <input required value={draft.nomUsage} onChange={(e) => setDraft((d) => ({ ...d, nomUsage: e.target.value }))} />
              </label>
              <label>
                Prénom
                <input required value={draft.prenom} onChange={(e) => setDraft((d) => ({ ...d, prenom: e.target.value }))} />
              </label>
              <label>
                Code de priorité
                <select value={draft.codePriorite} onChange={(e) => setDraft((d) => ({ ...d, codePriorite: e.target.value as CodePriorite }))}>
                  {CODE_PRIORITE_ORDER.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Ancienneté (jours)
                <input type="number" min="0" value={draft.ancienneteJours} onChange={(e) => setDraft((d) => ({ ...d, ancienneteJours: e.target.value }))} />
              </label>
              <label>
                Code discipline
                <input value={draft.disciplineCode} onChange={(e) => setDraft((d) => ({ ...d, disciplineCode: e.target.value }))} />
              </label>
              <label>
                Libellé discipline
                <input
                  value={draft.disciplineLibelle}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, disciplineLibelle: e.target.value, quotiteReferenceHeures: String(inferQuotiteReferenceHeures(e.target.value || null, d.corps)) }))
                  }
                />
              </label>
              <label>
                Corps
                <select
                  value={draft.corps}
                  onChange={(e) => {
                    const corps = e.target.value as typeof draft.corps;
                    setDraft((d) => ({ ...d, corps, quotiteReferenceHeures: String(inferQuotiteReferenceHeures(d.disciplineLibelle || null, corps)) }));
                  }}
                >
                  <option value="CERTIFIE">Certifié</option>
                  <option value="AGREGE">Agrégé</option>
                  <option value="AUTRE">Autre</option>
                </select>
              </label>
              <label>
                Quotité de référence (h)
                <input type="number" min="1" value={draft.quotiteReferenceHeures} onChange={(e) => setDraft((d) => ({ ...d, quotiteReferenceHeures: e.target.value }))} />
              </label>
              <label>
                E-mail
                <input type="email" value={draft.email} onChange={(e) => setDraft((d) => ({ ...d, email: e.target.value }))} placeholder="adresse@exemple.fr" />
              </label>
              <button type="submit">Créer</button>
            </form>
          )}
          {loading ? (
            <p>Chargement...</p>
          ) : candidatures.length === 0 ? (
            <p className="hint">Aucune candidature pour cette campagne.</p>
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  <th>Nom</th>
                  <th>Prénom</th>
                  <th>Discipline</th>
                  <th>Priorité</th>
                  <th>Ancienneté (j)</th>
                  <th>Quotité réf. (h)</th>
                  <th>Grade</th>
                  <th>E-mail</th>
                  <th>Vœux</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {candidatures.map((c) => (
                  <tr key={c.id}>
                    <td>{c.nomUsage}</td>
                    <td>{formatPrenom(c.prenom)}</td>
                    <td>{c.disciplineLibelle ?? c.disciplineCode ?? "—"}</td>
                    <td>{c.codePriorite}</td>
                    <td>{c.ancienneteJours}</td>
                    <td>{c.quotiteReferenceHeures}</td>
                    <td>{c.grade ?? "—"}</td>
                    <td>{c.email ?? <span className="hint">Aucune — voir l'onglet Mailing</span>}</td>
                    <td>
                      {c.voeux.length} vœu(x){" "}
                      <button type="button" className="secondary" onClick={() => openVoeux(c)}>
                        Modifier
                      </button>
                    </td>
                    <td>
                      <button type="button" className="secondary" onClick={() => remove(c)}>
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

      {expandedId && (
        <div className="modal-overlay" onClick={() => setExpandedId(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h2>Vœux ordonnés ({voeuxDraft.length}/20)</h2>
            <ol>
              {voeuxDraft.map((posteId, i) => {
                const poste = posteById.get(posteId);
                return (
                  <li key={posteId}>
                    {poste ? `${poste.etablissement.nom} — poste ${poste.numeroPoste}` : posteId}{" "}
                    <button type="button" className="secondary" onClick={() => moveVoeu(i, -1)} disabled={i === 0}>
                      ↑
                    </button>
                    <button type="button" className="secondary" onClick={() => moveVoeu(i, 1)} disabled={i === voeuxDraft.length - 1}>
                      ↓
                    </button>
                    <button type="button" className="secondary" onClick={() => removeVoeu(i)}>
                      Retirer
                    </button>
                  </li>
                );
              })}
            </ol>
            <div className="inline-form">
              <select value={addingVoeuPosteId} onChange={(e) => setAddingVoeuPosteId(e.target.value)}>
                <option value="">— ajouter un vœu —</option>
                {postesCompatibles
                  .filter((p) => !voeuxDraft.includes(p.id))
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.etablissement.nom} — poste {p.numeroPoste} ({p.statut === "VACANT" ? "V" : "SV"})
                    </option>
                  ))}
              </select>
              {expandedCandidature?.disciplineCode && postesCompatibles.length < postes.length && (
                <p className="hint">
                  Filtré sur la discipline de {expandedCandidature.nomUsage} ({expandedCandidature.disciplineLibelle ?? expandedCandidature.disciplineCode}) —
                  un poste d'une autre discipline serait de toute façon exclu du calcul du placement.
                </p>
              )}
              <button type="button" onClick={addVoeu} disabled={!addingVoeuPosteId || voeuxDraft.length >= 20}>
                Ajouter
              </button>
            </div>
            <div className="toolbar">
              <button type="button" onClick={saveVoeux}>
                Enregistrer
              </button>
              <button type="button" className="secondary" onClick={() => setExpandedId(null)}>
                Annuler
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
