/**
 * Paseo's own dictation, reached from the plugin's server. UNDOCUMENTED PATH, isolated here.
 *
 * The plugin SDK offers no speech API. Paseo's composer streams 16 kHz PCM to the daemon over
 * its WebSocket (`dictation_stream_start` / `_chunk` / `_finish`, answered with `_ack`,
 * `_partial`, `_final`, `_error`), and the daemon transcribes it with the engine the user chose
 * in Paseo's settings (local sherpa-onnx models or OpenAI). This module opens its own session on
 * the daemon the way Paseo's CLI does: Paseo's internal client package
 * (`@getpaseo/client/node/lean`, `createLeanHostClient`) with the daemon's local credential
 * (`$PASEO_HOME/local-credential`, read by `@getpaseo/server/daemon-files`), connecting to the
 * address in `$PASEO_HOME/paseo.pid`. Both packages are the daemon's, not the plugin's: the
 * plugin's install has neither (`npm ci --omit=dev`), so they are loaded at run time through
 * the `require` Paseo hands the server bundle, which resolves names from the daemon's own
 * install, so the client always matches the daemon. The module names are built at run time so
 * the bundler leaves them to the host.
 *
 * Everything is feature-detected; a missing module, function or capability makes voice typing
 * "unavailable" with the reason, and nothing here can stop the rest of the plugin. Any Paseo
 * update may change this; the plugin then says so where the microphone button would be.
 */
import type { DictationProblem } from "../../shared/dictation";
import { PCM_FORMAT } from "../../shared/pcm";
import { DictationFailure, type DictationAvailability, type DictationEngine, type DictationHandlers, type DictationStream } from "./engine";

/** Untyped by nature: Paseo's internal modules. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Internal = any;

const CLIENT_MODULE = ["@getpaseo", "client", "node", "lean"].join("/");
const FILES_MODULE = ["@getpaseo", "server", "daemon-files"].join("/");
const CLIENT_FUNCTIONS = ["connect", "close", "startDictationStream", "sendDictationStreamChunk", "finishDictationStream", "cancelDictationStream", "subscribeRawMessages"] as const;
/** The connection is closed after this long without a dictation. */
const IDLE_CLOSE_MS = 2 * 60_000;
const CONNECT_TIMEOUT_MS = 10_000;

interface ProcessLike {
  env?: Record<string, string | undefined>;
  platform?: string;
}
const processOf = (): ProcessLike => (globalThis as { process?: ProcessLike }).process ?? {};

function unavailable(detail: string): DictationFailure {
  return new DictationFailure({ reason: "unavailable", detail });
}

function hostRequire(name: string): Internal {
  if (typeof require !== "function") throw unavailable("This Paseo version does not let the plugin reach its dictation.");
  try {
    return require(name);
  } catch (error) {
    throw unavailable(`This Paseo version does not offer what voice typing needs (${name}: ${error instanceof Error ? error.message : String(error)}).`);
  }
}

function platformName(): string {
  const platform = processOf().platform;
  return platform === "win32" ? "windows" : platform === "darwin" ? "macos" : platform === "linux" ? "linux" : "unknown";
}

function randomHex(length: number): string {
  let out = "";
  for (let i = 0; i < length; i += 1) out += Math.floor(Math.random() * 16).toString(16);
  return out;
}

/** The daemon's `dictation_stream_error` as a problem the devices can word. */
export function problemOfDaemonError(payload: { error?: unknown; reasonCode?: unknown; missingModelIds?: unknown }): DictationProblem {
  const detail = typeof payload.error === "string" ? payload.error : "";
  const withDetail = (reason: DictationProblem["reason"], text: string = detail): DictationProblem => ({ reason, ...(text ? { detail: text } : {}) });
  switch (payload.reasonCode) {
    case "models_missing": {
      const ids = Array.isArray(payload.missingModelIds) ? payload.missingModelIds.filter((id): id is string => typeof id === "string") : [];
      return withDetail("models_missing", ids.length > 0 ? ids.join(", ") : detail);
    }
    case "model_download_in_progress":
      return withDetail("model_downloading");
    case "disabled":
    case "stt_unavailable":
    case "model_download_failed":
      return withDetail("unavailable");
    default:
      return withDetail("failed");
  }
}

export class DaemonDictation implements DictationEngine {
  private client: Internal = null;
  private connecting: Promise<Internal> | null = null;
  private readonly running = new Set<string>();
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private closed = false;

  async availability(): Promise<DictationAvailability> {
    try {
      const client = await this.connection();
      this.scheduleIdleClose();
      const dictation = client.getLastServerInfoMessage?.()?.capabilities?.voice?.dictation;
      // An older daemon that reports no capability still has the stream messages.
      if (dictation && dictation.enabled === false) return { available: false, reason: "unavailable", ...(dictation.reason ? { detail: String(dictation.reason) } : {}) };
      return { available: true };
    } catch (error) {
      const problem = error instanceof DictationFailure ? error.problem : { reason: "daemon" as const, detail: error instanceof Error ? error.message : String(error) };
      return { available: false, reason: problem.reason, ...(problem.detail ? { detail: problem.detail } : {}) };
    }
  }

  async open(id: string, handlers: DictationHandlers): Promise<DictationStream> {
    const client = await this.connection();
    let lastError: DictationProblem | null = null;
    let ended = false;
    let started = false;
    const unsubscribe: () => void = client.subscribeRawMessages((message: Internal) => {
      if (ended || message?.payload?.dictationId !== id) return;
      if (message.type === "dictation_stream_partial" && typeof message.payload.text === "string") handlers.partial(message.payload.text);
      else if (message.type === "dictation_stream_error") {
        lastError = problemOfDaemonError(message.payload);
        if (started) handlers.error(lastError);
      }
    });
    const end = () => {
      if (ended) return;
      ended = true;
      try {
        unsubscribe();
      } catch {
        // Already gone.
      }
      this.running.delete(id);
      this.scheduleIdleClose();
    };
    this.running.add(id);
    this.cancelIdleClose();
    try {
      await client.startDictationStream(id, PCM_FORMAT);
      started = true;
    } catch (error) {
      end();
      throw new DictationFailure(lastError ?? { reason: "failed", detail: error instanceof Error ? error.message : String(error) });
    }
    const base64 = (pcm: Uint8Array): string => {
      const buffer = (globalThis as { Buffer?: { from(bytes: Uint8Array): { toString(encoding: "base64"): string } } }).Buffer;
      if (!buffer) throw new Error("No Buffer in this runtime.");
      return buffer.from(pcm).toString("base64");
    };
    return {
      send: (seq, pcm) => {
        if (ended) return;
        try {
          client.sendDictationStreamChunk(id, seq, base64(pcm), PCM_FORMAT);
        } catch (error) {
          lastError = { reason: "daemon", detail: error instanceof Error ? error.message : String(error) };
          handlers.error(lastError);
        }
      },
      finish: async (finalSeq) => {
        try {
          const result = await client.finishDictationStream(id, finalSeq);
          return typeof result?.text === "string" ? result.text : "";
        } catch (error) {
          throw new DictationFailure(lastError ?? { reason: "failed", detail: error instanceof Error ? error.message : String(error) });
        } finally {
          end();
        }
      },
      cancel: () => {
        if (ended) return;
        try {
          client.cancelDictationStream(id);
        } catch {
          // The connection is gone; so is the stream.
        }
        end();
      },
    };
  }

  close(): void {
    this.closed = true;
    this.cancelIdleClose();
    this.drop();
  }

  /** The daemon connection, opened on first use and again after it dropped. */
  private async connection(): Promise<Internal> {
    if (this.closed) throw unavailable("The plugin is stopping.");
    if (this.client && this.client.isConnected !== false) return this.client;
    if (this.client) this.drop();
    this.connecting ??= this.connect().finally(() => {
      this.connecting = null;
    });
    return this.connecting;
  }

  private async connect(): Promise<Internal> {
    const lean = hostRequire(CLIENT_MODULE);
    const files = hostRequire(FILES_MODULE);
    if (typeof lean?.createLeanHostClient !== "function") throw unavailable("This Paseo version has no daemon client the plugin can use.");
    for (const name of ["resolvePaseoHome", "readLocalCredentialForTarget", "readDaemonInstance"]) {
      if (typeof files?.[name] !== "function") throw unavailable(`This Paseo version does not offer ${name}.`);
    }
    const home: string = files.resolvePaseoHome(processOf().env ?? {});
    const instance = await files.readDaemonInstance(home);
    const listen = typeof instance?.listen === "string" ? instance.listen : null;
    if (!listen) throw new DictationFailure({ reason: "daemon", detail: "Paseo is not running on this computer (no daemon address)." });
    const client = lean.createLeanHostClient(listen, {
      clientId: `cid_${randomHex(32)}`,
      clientType: "cli",
      clientInfo: { name: "A2UI for Paseo (voice typing)", appKind: "plugin", platform: platformName() },
      localCredential: () => files.readLocalCredentialForTarget(home, listen) ?? undefined,
      connectTimeoutMs: CONNECT_TIMEOUT_MS,
      reconnect: { enabled: false },
    });
    for (const name of CLIENT_FUNCTIONS) {
      if (typeof client?.[name] !== "function") throw unavailable(`This Paseo version's daemon client has no ${name}.`);
    }
    try {
      await client.connect();
    } catch (error) {
      void Promise.resolve(client.close()).catch(() => undefined);
      throw new DictationFailure({ reason: "daemon", detail: error instanceof Error ? error.message : String(error) });
    }
    if (this.closed) {
      void Promise.resolve(client.close()).catch(() => undefined);
      throw unavailable("The plugin is stopping.");
    }
    this.client = client;
    console.log("[a2ui-for-paseo] voice typing: connected to Paseo's dictation");
    return client;
  }

  private drop(): void {
    const client = this.client;
    this.client = null;
    this.running.clear();
    if (client) void Promise.resolve(client.close()).catch(() => undefined);
  }

  private scheduleIdleClose(): void {
    this.cancelIdleClose();
    if (this.running.size > 0 || !this.client) return;
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null;
      if (this.running.size === 0) this.drop();
    }, IDLE_CLOSE_MS);
  }

  private cancelIdleClose(): void {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = null;
  }
}
