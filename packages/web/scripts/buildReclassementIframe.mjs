#!/usr/bin/env node
// Enveloppe dist-standalone/standalone-reclassement.html (voir npm run build:standalone-reclassement,
// à lancer AVANT celui-ci) dans un unique fichier reclassement-iframe.html contenant un <iframe
// srcdoc="...">, pour intégration dans un CMS externe (ex. ProcessWire) qui n'accepte qu'un lien/
// fichier unique à uploader — un seul fichier à héberger, pas deux.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const innerPath = fileURLToPath(new URL("../dist-standalone/standalone-reclassement.html", import.meta.url));
const outPath = fileURLToPath(new URL("../dist-standalone/reclassement-iframe.html", import.meta.url));

const inner = readFileSync(innerPath, "utf-8");
const escaped = inner.replace(/&/g, "&amp;").replace(/"/g, "&quot;");

const wrapper = `<!doctype html>
<html lang="fr">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Spelc — Simulateur de reclassement</title>
    <style>
      html, body { margin: 0; padding: 0; height: 100%; }
      iframe { width: 100%; height: 100vh; border: none; display: block; }
    </style>
  </head>
  <body>
    <iframe title="Simulateur de reclassement" srcdoc="${escaped}"></iframe>
  </body>
</html>
`;

writeFileSync(outPath, wrapper);
console.log(`Écrit : ${outPath} (${wrapper.length} octets)`);
