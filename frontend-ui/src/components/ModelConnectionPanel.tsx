"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { userAPI, type ModelConnectionState } from "@/lib/api";

/**
 * Account page section where a person connects their own AI model.
 *
 * The model is used for the buy and sell chances on charts. The API key is
 * sent to the server once, stored encrypted there, and never comes back: only
 * its last four characters are shown.
 */
export default function ModelConnectionPanel() {
  const [state, setState] = useState<ModelConnectionState | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [provider, setProvider] = useState("");
  const [model, setModel] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [busy, setBusy] = useState<"save" | "test" | "disconnect" | null>(null);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  const fill = (next: ModelConnectionState) => {
    setState(next);
    const connection = next.connection;
    setProvider(connection?.provider ?? next.providers[0]?.id ?? "");
    setModel(connection?.model ?? "");
    setBaseUrl(connection?.baseUrl ?? "");
    setApiKey("");
  };

  useEffect(() => {
    userAPI.getModelConnection().then(fill).catch(() => setLoadFailed(true));
  }, []);

  const connection = state?.connection ?? null;
  const chosen = state?.providers.find((p) => p.id === provider);
  const sameProvider = connection?.provider === provider;
  const keySaved = Boolean(sameProvider && connection?.hasKey);
  const changed =
    !connection ||
    !sameProvider ||
    model.trim() !== connection.model ||
    apiKey.trim() !== "" ||
    (Boolean(chosen?.local) && baseUrl.trim() !== (connection.baseUrl ?? ""));

  const run = async (kind: "save" | "test" | "disconnect") => {
    setBusy(kind);
    setResult(null);
    try {
      if (kind === "save") {
        fill(
          await userAPI.saveModelConnection({
            provider,
            model: model.trim(),
            ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
            ...(chosen?.local ? { baseUrl: baseUrl.trim() } : {}),
          }),
        );
        setResult({ ok: true, text: "Saved. Press Test to check that the model answers." });
      } else if (kind === "test") {
        const { reply } = await userAPI.testModelConnection();
        setResult({ ok: true, text: reply ? `The model answered: ${reply}` : "The model answered." });
      } else {
        fill(await userAPI.deleteModelConnection());
        setResult({ ok: true, text: "Disconnected. The saved key was deleted." });
      }
    } catch (problem) {
      setResult({ ok: false, text: problem instanceof Error ? problem.message : "That did not work." });
    } finally {
      setBusy(null);
    }
  };

  return (
    <section id="ai-model" className="panel scroll-mt-6" aria-labelledby="acct-ai-model">
      <div className="panel-head px-5">
        <h2 id="acct-ai-model" className="panel-title">
          AI model
        </h2>
        {connection && <span className="text-xs text-muted">Connected: {connection.model}</span>}
      </div>

      <div className="p-5 flex flex-col gap-4">
        <p className="text-sm text-ink-2 leading-relaxed">
          Connect your own model to see its buy and sell chances on every price chart. Requests go through your
          account with the provider, which bills you for them.
        </p>

        {loadFailed && (
          <p role="alert" className="notice notice-error text-sm">
            The model settings could not be loaded. Reload the page to try again.
          </p>
        )}

        {state && (
          <form
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              run("save");
            }}
          >
            <div className="grid gap-4">
              <div>
                <label htmlFor="acct-model-provider" className="field-label">
                  Provider
                </label>
                <select
                  id="acct-model-provider"
                  value={provider}
                  onChange={(event) => {
                    const next = state.providers.find((p) => p.id === event.target.value);
                    setProvider(event.target.value);
                    setBaseUrl(
                      event.target.value === connection?.provider ? connection.baseUrl ?? "" : next?.defaultUrl ?? "",
                    );
                    setApiKey("");
                    setResult(null);
                  }}
                  className="field cursor-pointer"
                >
                  {state.providers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="acct-model-name" className="field-label">
                  Model
                </label>
                <input
                  id="acct-model-name"
                  type="text"
                  value={model}
                  onChange={(event) => setModel(event.target.value)}
                  placeholder={chosen?.exampleModel}
                  autoComplete="off"
                  spellCheck={false}
                  required
                  className="field"
                />
              </div>
            </div>

            {chosen?.local ? (
              <div>
                <label htmlFor="acct-model-url" className="field-label">
                  Address
                </label>
                <input
                  id="acct-model-url"
                  type="url"
                  value={baseUrl}
                  onChange={(event) => setBaseUrl(event.target.value)}
                  placeholder={chosen.defaultUrl}
                  autoComplete="off"
                  spellCheck={false}
                  className="field"
                />
                <p className="field-help">Where the model runs on this computer. No key is needed.</p>
              </div>
            ) : (
              <div>
                <label htmlFor="acct-model-key" className="field-label">
                  API key
                </label>
                <input
                  id="acct-model-key"
                  type="password"
                  value={apiKey}
                  onChange={(event) => setApiKey(event.target.value)}
                  placeholder={
                    keySaved ? `Saved, ending in ${connection?.keyHint}. Leave empty to keep it.` : "Paste your key"
                  }
                  autoComplete="off"
                  spellCheck={false}
                  required={!keySaved}
                  aria-describedby="acct-model-key-help"
                  className="field"
                />
                <p id="acct-model-key-help" className="field-help">
                  Stored encrypted and never shown again.{chosen?.keyHelp ? ` Get one at ${chosen.keyHelp}` : ""}
                </p>
              </div>
            )}

            {result && (
              <p role="status" className={`notice text-sm ${result.ok ? "notice-success" : "notice-error"}`}>
                {result.text}
              </p>
            )}

            <div className="flex flex-wrap gap-2">
              <button type="submit" disabled={busy !== null || !changed} className="btn btn-primary">
                {busy === "save" && <Loader2 size={14} aria-hidden="true" className="animate-spin motion-reduce:animate-none" />}
                {connection ? "Save changes" : "Connect"}
              </button>
              {connection && (
                <>
                  <button
                    type="button"
                    onClick={() => run("test")}
                    disabled={busy !== null || changed}
                    title={changed ? "Save your changes first" : undefined}
                    className="btn btn-secondary"
                  >
                    {busy === "test" && (
                      <Loader2 size={14} aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
                    )}
                    Test
                  </button>
                  <button
                    type="button"
                    onClick={() => run("disconnect")}
                    disabled={busy !== null}
                    className="btn btn-danger sm:ml-auto"
                  >
                    Disconnect
                  </button>
                </>
              )}
            </div>
          </form>
        )}
      </div>
    </section>
  );
}
