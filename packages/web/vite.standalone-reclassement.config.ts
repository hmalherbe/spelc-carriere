import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { viteSingleFile } from "vite-plugin-singlefile";

/**
 * Build séparé produisant UN SEUL fichier "reclassement.html" (JS/CSS inlinés, aucune requête
 * externe) — à ouvrir directement dans un navigateur, sans serveur ni compte : pour le distribuer à
 * un délégué/collègue sans accès à l'application. N'affecte jamais le build normal (`npm run
 * build`), qui a son propre vite.config.ts et sa propre sortie (dist/).
 *
 * ../api.js est remplacé par src/standalone/fakeApi.ts (même interface, mais qui rejette
 * proprement l'enregistrement/rechargement par nom/prénom — fonctionnalité qui suppose un serveur,
 * absent ici) — ReclassementSimulateur.tsx lui-même reste strictement inchangé, pour ne jamais
 * dupliquer sa logique de calcul (voir son propre commentaire sur l'ancien outil HTML autonome
 * retiré pour cette raison).
 *
 * L'alias cible le spécificateur relatif "../api.js" tel qu'écrit dans le code (seul fichier du
 * build à l'importer ainsi), PAS le chemin absolu résolu — Vite compare les alias au spécificateur
 * brut avant résolution ; une clé en chemin absolu ne matche jamais un import relatif.
 */
export default defineConfig({
  plugins: [react(), viteSingleFile()],
  resolve: {
    alias: [
      // La clé doit matcher le spécificateur d'import tel qu'écrit dans le code source
      // ("../api.js", relatif) — un alias sur le chemin absolu résolu ne matche jamais, Vite
      // compare les alias AVANT de résoudre un import relatif (testé, voir le commentaire du
      // fichier en tête).
      { find: /^\.\.\/api\.js$/, replacement: fileURLToPath(new URL("./src/standalone/fakeApi.ts", import.meta.url)) },
    ],
  },
  build: {
    outDir: "dist-standalone",
    rollupOptions: {
      input: fileURLToPath(new URL("./standalone-reclassement.html", import.meta.url)),
    },
  },
});
