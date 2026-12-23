import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { callMistralChat } from "../src/aiAssistant/mistralClient.js";

describe("callMistralChat", () => {
  const messages = [{ role: "user" as const, content: "Combien d'adhérents ?" }];

  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn());
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function mockResponse(content: unknown) {
    (fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
      ok: true,
      json: async () => ({ choices: [{ message: { content } }] }),
    });
  }

  it("returns the plain string content as-is (ordinary, non-reasoning model)", async () => {
    mockResponse("SELECT 1");
    await expect(callMistralChat("key", "mistral-small-latest", messages)).resolves.toBe("SELECT 1");
  });

  // Cas réel rencontré en prod (2026-12-23) : un modèle "raisonneur" (magistral-*, ou
  // mistral-medium-3.5+ avec reasoning_effort != "none") renvoie `content` comme un tableau de blocs
  // plutôt qu'une chaîne, ce qui faisait planter `rawSql.trim()` en aval (sqlSafety.ts) avec une
  // TypeError non rattrapée, remontée au client comme "Erreur interne du serveur" générique.
  it("extracts only the 'text' chunks when content is a reasoning-model block array, skipping 'thinking'", async () => {
    mockResponse([
      { type: "thinking", thinking: [{ type: "text", text: "je réfléchis à la requête SQL..." }] },
      { type: "text", text: "SELECT count(*) FROM \"Adherent\"" },
    ]);
    await expect(callMistralChat("key", "magistral-medium-latest", messages)).resolves.toBe(
      'SELECT count(*) FROM "Adherent"',
    );
  });

  it("joins multiple 'text' chunks", async () => {
    mockResponse([
      { type: "text", text: "SELECT 1 " },
      { type: "text", text: "FROM \"Adherent\"" },
    ]);
    await expect(callMistralChat("key", "magistral-medium-latest", messages)).resolves.toBe('SELECT 1 FROM "Adherent"');
  });

  it("throws a clear error when content is an array with no 'text' chunk at all", async () => {
    mockResponse([{ type: "thinking", thinking: [{ type: "text", text: "..." }] }]);
    await expect(callMistralChat("key", "magistral-medium-latest", messages)).rejects.toThrow(
      "Réponse de l'API Mistral vide ou inattendue",
    );
  });

  it("throws a clear error when content is missing entirely", async () => {
    mockResponse(undefined);
    await expect(callMistralChat("key", "mistral-small-latest", messages)).rejects.toThrow(
      "Réponse de l'API Mistral vide ou inattendue",
    );
  });

  it("throws with the HTTP status and body on a non-2xx response", async () => {
    (fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
      ok: false,
      status: 401,
      text: async () => '{"message":"Unauthorized"}',
    });
    await expect(callMistralChat("bad-key", "mistral-small-latest", messages)).rejects.toThrow(
      "Échec de l'appel à l'API Mistral (HTTP 401)",
    );
  });
});
