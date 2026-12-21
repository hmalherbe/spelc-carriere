import { Navigate, Route, Routes } from "react-router-dom";
import { useAuth } from "./AuthContext.js";
import { CampagneProvider } from "./CampagneContext.js";
import { Layout } from "./components/Layout.js";
import { LoginPage } from "./pages/LoginPage.js";
import { DashboardPage } from "./pages/DashboardPage.js";
import { ReviewQueuePage } from "./pages/ReviewQueuePage.js";
import { AdherentsEligiblesPage } from "./pages/AdherentsEligiblesPage.js";
import { ImportPage } from "./pages/ImportPage.js";
import { MailingPage } from "./pages/MailingPage.js";
import { RulesPage } from "./pages/RulesPage.js";
import { GrillesPage } from "./pages/GrillesPage.js";
import { HorsClasseExceptionnellePage } from "./pages/HorsClasseExceptionnellePage.js";
import { HcExcImportPage } from "./pages/HcExcImportPage.js";
import { HcExcMailingPage } from "./pages/HcExcMailingPage.js";
import { ReclassementPage } from "./pages/ReclassementPage.js";
import { MouvementPage } from "./pages/MouvementPage.js";
import { MouvementCandidaturesPage } from "./pages/MouvementCandidaturesPage.js";
import { MouvementAvisPage } from "./pages/MouvementAvisPage.js";
import { MouvementPlacementPage } from "./pages/MouvementPlacementPage.js";
import { MouvementMailingPage } from "./pages/MouvementMailingPage.js";
import { MouvementAlgorithmePage } from "./pages/MouvementAlgorithmePage.js";
import { SettingsPage } from "./pages/SettingsPage.js";
import { StatsPage } from "./pages/StatsPage.js";
import { ElusPage } from "./pages/ElusPage.js";
import { ReliquatsPage } from "./pages/ReliquatsPage.js";
import { SaisiesManuellesPage } from "./pages/SaisiesManuellesPage.js";
import { AiAssistantPage } from "./pages/AiAssistantPage.js";
import { DonneesGeneralesPage } from "./pages/DonneesGeneralesPage.js";

function RequireAuth({ children }: { children: React.ReactElement }) {
  const { user, loading } = useAuth();
  if (loading) return <p className="hint">Chargement...</p>;
  if (!user) return <Navigate to="/connexion" replace />;
  return children;
}

export function App() {
  return (
    <Routes>
      <Route path="/connexion" element={<LoginPage />} />
      <Route
        path="/"
        element={
          <RequireAuth>
            <CampagneProvider>
              <Layout />
            </CampagneProvider>
          </RequireAuth>
        }
      >
        <Route index element={<DashboardPage />} />
        <Route path="revue" element={<ReviewQueuePage />} />
        <Route path="adherents-eligibles" element={<AdherentsEligiblesPage />} />
        <Route path="import" element={<ImportPage />} />
        <Route path="mailing" element={<MailingPage />} />
        <Route path="regles" element={<RulesPage />} />
        <Route path="grilles" element={<GrillesPage />} />
        <Route path="statistiques" element={<StatsPage />} />
        <Route path="elus" element={<ElusPage />} />
        <Route path="reliquats" element={<ReliquatsPage />} />
        <Route path="saisies-manuelles" element={<SaisiesManuellesPage />} />
        <Route path="hors-classe-exceptionnelle" element={<HorsClasseExceptionnellePage />} />
        <Route path="hors-classe-exceptionnelle/import" element={<HcExcImportPage />} />
        <Route path="hors-classe-exceptionnelle/adherents-eligibles" element={<AdherentsEligiblesPage natures={["HC", "EXC"]} />} />
        <Route path="hors-classe-exceptionnelle/mailing" element={<HcExcMailingPage />} />
        <Route path="reclassement" element={<ReclassementPage />} />
        <Route path="mouvement" element={<MouvementPage />} />
        <Route path="mouvement/candidatures" element={<MouvementCandidaturesPage />} />
        <Route path="mouvement/avis" element={<MouvementAvisPage />} />
        <Route path="mouvement/placement" element={<MouvementPlacementPage />} />
        <Route path="mouvement/mailing" element={<MouvementMailingPage />} />
        <Route path="mouvement/algorithme" element={<MouvementAlgorithmePage />} />
        <Route path="donnees-generales" element={<DonneesGeneralesPage />} />
        <Route path="parametres" element={<SettingsPage />} />
        <Route path="assistant-ia" element={<AiAssistantPage />} />
      </Route>
    </Routes>
  );
}
