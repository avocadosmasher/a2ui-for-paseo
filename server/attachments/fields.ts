/**
 * The attachment fields of a form at a submit: which references the drawn `AttachmentInput`s
 * and `VoiceInput`s hold, whether the daemon stored each of them for this form, and what goes
 * to the agent (the answer lines with absolute paths, image blocks).
 *
 * The server never trusts the device here: a reference counts only when this store gave its
 * id for this agent and this form, and the answer is worded from the store's facts (name,
 * type, size, length), not from what the data model says about the file.
 */
import { isAttachmentInput, isVoiceInput } from "../../shared/a2ui/catalogs";
import type { ComponentDef } from "../../shared/a2ui/types";
import {
  MAX_ATTACHMENT_BYTES,
  MAX_PROMPT_IMAGES,
  PROMPT_IMAGE_TYPES,
  attachmentLimits,
  formatBytes,
  readAttachmentRef,
  type AttachmentRef,
} from "../../shared/attachments";
import type { AttachmentFacts, AttachmentResolver } from "../../shared/action/summary";
import { evaluateSafe, evaluateString } from "../../shared/eval/evaluate";
import type { FunctionRegistry } from "../../shared/functions/types";
import type { SurfaceRpcResult } from "../../shared/protocol/rpc";
import type { SurfaceState } from "../../shared/surface/state";
import { walkRendered } from "../../shared/surface/walk";
import type { AttachmentStore, StoredAttachment } from "./store";

export interface AttachmentField {
  component: ComponentDef;
  voice: boolean;
  /** The field's name for messages: its label, else its id. */
  name: string;
  /** What the value holds: references, or null for an entry that is not one. */
  entries: (AttachmentRef | null)[];
}

/** The drawn attachment fields of a form and what each holds. */
export function attachmentFields(state: SurfaceState, functions: FunctionRegistry): AttachmentField[] {
  const out: AttachmentField[] = [];
  walkRendered(state, functions, (node) => {
    const voice = isVoiceInput(node.component, state.catalogId);
    if (!voice && !isAttachmentInput(node.component, state.catalogId)) return;
    const value = evaluateSafe(node.component.value, node.scope).value;
    const label = node.component.label !== undefined ? evaluateString(node.component.label, node.scope).value.trim() : "";
    const empty = value === undefined || value === null || (voice && value === "");
    const raw: unknown[] = empty ? [] : voice ? [value] : Array.isArray(value) ? value : [value];
    out.push({ component: node.component, voice, name: label || node.component.id, entries: raw.map(readAttachmentRef) });
  });
  return out;
}

export interface PreparedAttachments {
  resolve: AttachmentResolver;
  images: { data: string; mimeType: string }[];
  /** Every attachment the answer names. */
  ids: string[];
}

function refusal(reason: string, error: string, detail?: string): { ok: false; result: SurfaceRpcResult } {
  return { ok: false, result: { ok: false, code: "invalid", reason, ...(detail ? { detail } : {}), error } };
}

/**
 * Checks every attachment of the form against the store and the field's limits, and prepares
 * what the answer needs. A form without attachment fields needs no store.
 */
export async function prepareAttachments(
  state: SurfaceState,
  functions: FunctionRegistry,
  agentId: string,
  files: AttachmentStore | undefined,
): Promise<{ ok: true; prepared: PreparedAttachments } | { ok: false; result: SurfaceRpcResult }> {
  const facts = new Map<string, AttachmentFacts>();
  const images: PreparedAttachments["images"] = [];
  const missing: string[] = [];
  for (const field of attachmentFields(state, functions)) {
    const limits = field.voice ? { accept: "file" as const, maxCount: 1, maxBytes: MAX_ATTACHMENT_BYTES } : attachmentLimits(field.component);
    if (field.entries.length > limits.maxCount) {
      return refusal("attachment_count", `"${field.name}" holds ${field.entries.length} files; it takes at most ${limits.maxCount}. Remove some and submit again.`, field.name);
    }
    for (const ref of field.entries) {
      const stored: StoredAttachment | null = ref && files ? await files.lookup(agentId, state.surfaceId, ref.id) : null;
      if (!ref || !stored) {
        missing.push(ref ? `"${ref.name}" (${field.name})` : `(${field.name})`);
        continue;
      }
      const wrongKind = field.voice ? stored.ref.kind !== "audio" : limits.accept === "image" && stored.ref.kind !== "image";
      if (wrongKind) return refusal("attachment_type", `"${stored.ref.name}" is not ${field.voice ? "a recording" : "an image"}; "${field.name}" does not take it.`, stored.ref.name);
      if (stored.ref.size > limits.maxBytes) {
        return refusal("attachment_size", `"${stored.ref.name}" is larger than "${field.name}" allows (${formatBytes(limits.maxBytes)}).`, stored.ref.name);
      }
      if (facts.has(stored.ref.id)) continue;
      const entry: AttachmentFacts = { path: stored.path, stored: stored.ref, ...(stored.ref.durationMs !== undefined && stored.meta.durationFrom !== "daemon" ? { lengthFromDevice: true } : {}) };
      if (!field.voice && stored.ref.kind === "image" && PROMPT_IMAGE_TYPES.includes(stored.ref.mimeType) && images.length < MAX_PROMPT_IMAGES) {
        const image = await files!.imageData(stored).catch(() => null);
        if (image) {
          images.push(image);
          entry.image = images.length;
        }
      }
      facts.set(stored.ref.id, entry);
    }
  }
  if (missing.length > 0) {
    return refusal(
      "attachment_missing",
      `${missing.length === 1 ? "An attached file is" : "Attached files are"} not stored on the daemon: ${missing.join(", ")}. Remove ${missing.length === 1 ? "it" : "them"} and attach again.`,
      missing.join(", "),
    );
  }
  return {
    ok: true,
    prepared: {
      resolve: (ref) => facts.get(ref.id) ?? null,
      images,
      ids: [...facts.keys()],
    },
  };
}
