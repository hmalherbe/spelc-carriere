import { useState, type FormEvent } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "../AuthContext.js";
import { useCampagneContext, type Commission } from "../CampagneContext.js";
import { api } from "../api.js";
import { derivePeriodeFromAnneeScolaire } from "../format.js";

// Level 3 of the tree, in practice: everything already built under "Suivi de la carrière >
// Avancement" (échelon CCMA/CCMI). Kept as a flat list of paths so both the "Avancement" dropdown
// entry and the contextual sub-nav below know when they're in this section.
const AVANCEMENT_PATHS = [
  "/",
  "/revue",
  "/adherents-eligibles",
  "/import",
  "/mailing",
  "/reliquats",
  "/saisies-manuelles",
  "/regles",
  "/grilles",
  "/statistiques",
];

// Sous-menu "Hors classe / Classe exceptionnelle" — "/revue" (File de révision) n'y figure PAS :
// c'est la MÊME page que celle de l'Avancement échelon (pas filtrée par nature, voir
// ReviewQueuePage.tsx), donc la visiter affiche volontairement le sous-menu Avancement plutôt que
// de dupliquer la page ou d'ajouter une distinction artificielle — un lien y pointe tout de même
// depuis le sous-menu ci-dessous.
const HC_EXC_PATHS = [
  "/hors-classe-exceptionnelle",
  "/hors-classe-exceptionnelle/adherents-eligibles",
  "/hors-classe-exceptionnelle/import",
  "/hors-classe-exceptionnelle/mailing",
];

// Sous-menu "Mouvement des enseignants" — contrairement à HC/EXC, la nature (ici fixe : MOUVEMENT)
// ne distingue pas 1er/2nd degré ; c'est la COMMISSION (CCMA = 2nd degré / CCMI = 1er degré) qui le
// fait, et elle est déjà portée par le sélecteur d'en-tête partagé (CommissionPicker ci-dessous) —
// pas besoin d'un hook de sélection locale séparé comme pour HC/EXC (voir useCampagneSelection,
// CampagneContext.tsx, qui s'en sert déjà exactement ainsi pour Mailing/Reliquats/Statistiques).
const MOUVEMENT_PATHS = ["/mouvement", "/mouvement/candidatures", "/mouvement/avis", "/mouvement/placement", "/mouvement/algorithme", "/mouvement/mailing"];

/**
 * Bandeau en tête de page indiquant dans laquelle des 4 "applications" de Suivi de la carrière on
 * se trouve (Avancement échelon / Hors Classe / Classe Exceptionnelle / Reclassement) — demandé
 * par l'utilisateur (2026-11-03) : les pages partagées entre plusieurs de ces processus (Hors
 * Classe et Classe Exceptionnelle réutilisent les mêmes pages, seule la campagne sélectionnée
 * change) rendaient ambigu de savoir laquelle on regardait. Pour Avancement/Reclassement/File de
 * révision, Layout.tsx le déduit seul du chemin ci-dessous ; pour Hors Classe/Classe Exceptionnelle
 * (dont la nature n'est connue qu'à l'intérieur de la page, via la campagne sélectionnée), chaque
 * page HC/EXC l'affiche elle-même avec ce même composant.
 */
export function SectionBanner({ label }: { label: string }) {
  return <div className="section-banner">{label}</div>;
}

/** Libellé du bandeau pour une page Hors Classe/Classe Exceptionnelle, selon la nature de la
 * campagne actuellement sélectionnée dans CETTE page (chaque page HC/EXC garde sa propre sélection
 * locale, voir hcExcCampagneSelection.ts) — générique tant qu'aucune campagne n'est encore choisie. */
export function hcExcSectionLabel(nature: "ECHELON" | "HC" | "EXC" | "MOUVEMENT" | null | undefined): string {
  if (nature === "HC") return "Hors Classe";
  if (nature === "EXC") return "Classe Exceptionnelle";
  return "Hors Classe / Classe Exceptionnelle";
}

function staticSectionLabel(pathname: string, selectedCommission: Commission | null): string | null {
  if (pathname === "/revue") return "File de révision (tous processus)";
  if (AVANCEMENT_PATHS.includes(pathname)) return "Avancement (échelon)";
  if (pathname === "/reclassement") return "Reclassement";
  if (MOUVEMENT_PATHS.includes(pathname)) {
    const degre = selectedCommission === "CCMI" ? "1er degré" : selectedCommission === "CCMA" ? "2nd degré" : null;
    return degre ? `Mouvement des enseignants — ${degre}` : "Mouvement des enseignants";
  }
  return null;
}

type AnneeScolaireDraft = { anneeScolaire: string; periodeDebut: string; periodeFin: string };
const EMPTY_DRAFT: AnneeScolaireDraft = { anneeScolaire: "", periodeDebut: "", periodeFin: "" };

/**
 * Sélecteur global d'année scolaire (voir l'étude de faisabilité "année scolaire comme entité de
 * premier niveau", 2026-10-15) — pilote le contexte (CampagneContext) dont dérivent toutes les
 * pages d'avancement/adhérents (Dashboard, Revue, Adhérents éligibles, Import, Mailing, Reliquats,
 * Statistiques, Hors classe/Classe exceptionnelle), chacune filtrant à son tour sur la nature qui la
 * concerne. Le compteur "X/6" à côté de chaque année montre d'un coup d'œil quelles années scolaires
 * restent incomplètes (ex. seules les CCMA/CCMI d'échelon existent, pas encore HC/EXC).
 */
function AnneeScolairePicker() {
  const { user } = useAuth();
  const canCreate = user?.role === "ADMIN" || user?.role === "GESTIONNAIRE";
  const { campagnes, campagnesAnneeSelectionnee, anneesScolaires, selectedAnneeScolaire, setSelectedAnneeScolaire, refresh } =
    useCampagneContext();

  const [showCreateForm, setShowCreateForm] = useState(false);
  const [draft, setDraft] = useState<AnneeScolaireDraft>(EMPTY_DRAFT);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const countByAnnee = new Map<string, number>();
  for (const c of campagnes) countByAnnee.set(c.anneeScolaire, (countByAnnee.get(c.anneeScolaire) ?? 0) + 1);

  async function submitCreate(e: FormEvent) {
    e.preventDefault();
    setCreating(true);
    setCreateError(null);
    try {
      const { created } = await api.createAnneeScolaire(draft);
      await refresh();
      setSelectedAnneeScolaire(draft.anneeScolaire);
      setShowCreateForm(false);
      setDraft(EMPTY_DRAFT);
      if (created.length === 0) {
        setCreateError(`"${draft.anneeScolaire}" existait déjà en entier (8/8) — rien de nouveau créé.`);
      }
    } catch (err) {
      setCreateError(String(err));
    } finally {
      setCreating(false);
    }
  }

  async function confirmDeleteAnneeScolaire() {
    if (!selectedAnneeScolaire || deleteConfirmText !== selectedAnneeScolaire) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await api.deleteAnneeScolaire(selectedAnneeScolaire);
      await refresh();
      setShowDeleteConfirm(false);
      setDeleteConfirmText("");
    } catch (err) {
      setDeleteError(String(err));
    } finally {
      setDeleting(false);
    }
  }

  const totalTeachers = campagnesAnneeSelectionnee.reduce((sum, c) => sum + c._count.teacherSnapshots + c._count.hcExcSnapshots, 0);
  const totalImports = campagnesAnneeSelectionnee.reduce((sum, c) => sum + c._count.imports, 0);

  return (
    <div className="annee-scolaire-picker">
      {anneesScolaires.length > 0 && (
        <select
          aria-label="Année scolaire"
          value={selectedAnneeScolaire ?? ""}
          onChange={(e) => {
            setSelectedAnneeScolaire(e.target.value);
            setShowDeleteConfirm(false);
            setDeleteConfirmText("");
          }}
        >
          {anneesScolaires.map((a) => (
            <option key={a} value={a}>
              {a} ({countByAnnee.get(a) ?? 0}/8)
            </option>
          ))}
        </select>
      )}
      {canCreate && (
        <button type="button" className="annee-scolaire-create-button" onClick={() => setShowCreateForm((s) => !s)}>
          + Année scolaire
        </button>
      )}
      {canCreate && selectedAnneeScolaire && campagnesAnneeSelectionnee.length > 0 && (
        <button type="button" className="secondary annee-scolaire-delete-button" onClick={() => setShowDeleteConfirm((s) => !s)}>
          Supprimer cette année scolaire
        </button>
      )}
      {showCreateForm && (
        <form className="annee-scolaire-form-panel" onSubmit={submitCreate}>
          <label>
            Année scolaire
            <input
              required
              placeholder="2026-2027"
              value={draft.anneeScolaire}
              onChange={(e) => {
                const anneeScolaire = e.target.value;
                const derived = derivePeriodeFromAnneeScolaire(anneeScolaire);
                setDraft((s) => ({ ...s, anneeScolaire, ...(derived ?? {}) }));
              }}
            />
          </label>
          <label>
            Début de période
            <input required type="date" value={draft.periodeDebut} onChange={(e) => setDraft((s) => ({ ...s, periodeDebut: e.target.value }))} />
          </label>
          <label>
            Fin de période
            <input required type="date" value={draft.periodeFin} onChange={(e) => setDraft((s) => ({ ...s, periodeFin: e.target.value }))} />
          </label>
          <p className="hint">
            Crée les 8 campagnes de cette année (CCMA/CCMI échelon, HC, EXC, Mouvement) — chaque commission ayant sa
            propre date de réunion, à renseigner ensuite individuellement depuis Import / Hors classe-Classe
            exceptionnelle / Mouvement une fois connue. Sans effet sur les campagnes déjà créées pour cette année
            scolaire.
          </p>
          <button type="submit" disabled={creating}>
            {creating ? "Création..." : "Créer"}
          </button>
          {createError && <p className="error-text">{createError}</p>}
        </form>
      )}
      {showDeleteConfirm && selectedAnneeScolaire && (
        <div className="annee-scolaire-form-panel annee-scolaire-delete-panel">
          <p className="error-text">
            <strong>Action irréversible.</strong> Supprime les {campagnesAnneeSelectionnee.length} campagne(s) de l'année
            scolaire « {selectedAnneeScolaire} » (avancement d'échelon CCMA/CCMI, hors classe, classe exceptionnelle) et
            TOUTES leurs données : {totalTeachers} enseignant(s) importé(s) au total, {totalImports} fichier(s) rectorat
            importé(s), les promotions calculées, les reliquats et l'historique d'envois de mailing de
            chacune.
          </p>
          <label>
            Retapez « {selectedAnneeScolaire} » pour confirmer
            <input value={deleteConfirmText} onChange={(e) => setDeleteConfirmText(e.target.value)} placeholder={selectedAnneeScolaire} />
          </label>
          <div className="annee-scolaire-delete-actions">
            <button
              type="button"
              onClick={() => {
                setShowDeleteConfirm(false);
                setDeleteConfirmText("");
                setDeleteError(null);
              }}
            >
              Annuler
            </button>
            <button
              type="button"
              className="secondary"
              disabled={deleteConfirmText !== selectedAnneeScolaire || deleting}
              onClick={confirmDeleteAnneeScolaire}
            >
              {deleting ? "Suppression..." : "Supprimer définitivement"}
            </button>
          </div>
          {deleteError && <p className="error-text">{deleteError}</p>}
        </div>
      )}
    </div>
  );
}

/**
 * Choix global de commission (CCMA/CCMI), à côté du sélecteur d'année scolaire — pilote
 * useCampagneSelection, donc les pages Dashboard ("Enseignants"), Mailing, Reliquats,
 * Statistiques et Adhérents éligibles, qui avaient chacune leur propre sélecteur local
 * jusqu'ici : choisir CCMI sur l'une n'avait aucun effet sur les autres. Import, Hors
 * classe/Classe exceptionnelle et la file de révision gardent leur propre sélection (rôle
 * différent — cibler un import précis, ou mélanger les natures), donc n'en dépendent pas.
 * Masqué quand une seule commission (ou aucune) existe pour l'année scolaire sélectionnée : rien à
 * choisir.
 */
function CommissionPicker() {
  const { commissionsDisponibles, selectedCommission, setSelectedCommission } = useCampagneContext();
  if (commissionsDisponibles.length <= 1) return null;

  return (
    <select
      aria-label="Commission"
      value={selectedCommission ?? ""}
      onChange={(e) => setSelectedCommission(e.target.value as Commission)}
    >
      {commissionsDisponibles.map((c) => (
        <option key={c} value={c}>
          {c}
        </option>
      ))}
    </select>
  );
}

export function Layout() {
  const { user, logout } = useAuth();
  const location = useLocation();
  const { selectedCommission } = useCampagneContext();
  const inAvancement = AVANCEMENT_PATHS.includes(location.pathname);
  const inHcExc = HC_EXC_PATHS.includes(location.pathname);
  const inMouvement = MOUVEMENT_PATHS.includes(location.pathname);
  const inCarriere = inAvancement || inHcExc || location.pathname === "/reclassement";

  return (
    <div className="app-shell">
      <header className="app-header">
        <h1>Spelc Côte d'Azur</h1>
        <AnneeScolairePicker />
        <CommissionPicker />
        <nav>
          <div className="nav-group">
            <button type="button" className={`nav-group-label${inCarriere ? " active" : ""}`}>
              Suivi de la carrière
            </button>
            <div className="nav-dropdown">
              <Link to="/" className={inAvancement ? "active" : undefined}>
                Avancement (échelon)
              </Link>
              <NavLink to="/hors-classe-exceptionnelle">Hors classe / Classe exceptionnelle</NavLink>
              <NavLink to="/reclassement">Reclassement</NavLink>
            </div>
          </div>
          <NavLink to="/mouvement">Mouvement des enseignants</NavLink>
          <NavLink to="/donnees-generales">Données générales</NavLink>
          <NavLink to="/assistant-ia">Assistant IA</NavLink>
          <NavLink to="/parametres">Paramètres</NavLink>
        </nav>
        <div className="user-badge">
          <span>
            {user?.name} <em>({user?.role})</em>
          </span>
          <button onClick={logout}>Déconnexion</button>
        </div>
      </header>
      {inAvancement && (
        <nav className="app-subnav">
          <NavLink to="/" end>
            Enseignants
          </NavLink>
          <NavLink to="/revue">File de révision</NavLink>
          <NavLink to="/adherents-eligibles">Adhérents éligibles</NavLink>
          <NavLink to="/import">Import</NavLink>
          <NavLink to="/mailing">Mailing</NavLink>
          <NavLink to="/reliquats">Reliquats</NavLink>
          <NavLink to="/saisies-manuelles">Saisies manuelles</NavLink>
          <NavLink to="/regles">Règles de gestion</NavLink>
          <NavLink to="/grilles">Grilles indiciaires</NavLink>
          <NavLink to="/statistiques">Statistiques</NavLink>
        </nav>
      )}
      {inHcExc && (
        <nav className="app-subnav">
          <NavLink to="/hors-classe-exceptionnelle" end>
            Enseignants promouvables
          </NavLink>
          <NavLink to="/revue">File de révision</NavLink>
          <NavLink to="/hors-classe-exceptionnelle/adherents-eligibles">Adhérents éligibles</NavLink>
          <NavLink to="/hors-classe-exceptionnelle/import">Import</NavLink>
          <NavLink to="/hors-classe-exceptionnelle/mailing">Mailing</NavLink>
        </nav>
      )}
      {inMouvement && (
        <nav className="app-subnav">
          <NavLink to="/mouvement" end>
            Postes
          </NavLink>
          <NavLink to="/mouvement/candidatures">Candidatures &amp; vœux</NavLink>
          <NavLink to="/mouvement/avis">Avis des chefs d'établissement</NavLink>
          <NavLink to="/mouvement/placement">Placement proposé</NavLink>
          <NavLink to="/mouvement/algorithme">Algorithme du placement</NavLink>
          <NavLink to="/mouvement/mailing">Mailing</NavLink>
        </nav>
      )}
      <main>
        {staticSectionLabel(location.pathname, selectedCommission) && (
          <SectionBanner label={staticSectionLabel(location.pathname, selectedCommission)!} />
        )}
        <Outlet />
      </main>
    </div>
  );
}
