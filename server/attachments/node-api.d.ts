/**
 * The few Node APIs the attachment store uses. The plugin typechecks without Node's types (so
 * that client code cannot reach for a Node global by accident); like `client/web.ts` for the
 * DOM, this declares only what is used. `scripts/` typechecks with `@types/node`, where the
 * real declarations apply and this file is not part of the program.
 */
declare module "node:fs/promises" {
  interface Stats {
    size: number;
    mtimeMs: number;
    isDirectory(): boolean;
  }
  interface BinaryData extends Uint8Array {
    toString(encoding: "base64" | "utf8"): string;
  }
  export function mkdir(path: string, options: { recursive: true }): Promise<string | undefined>;
  export function appendFile(path: string, data: Uint8Array): Promise<void>;
  export function writeFile(path: string, data: string | Uint8Array): Promise<void>;
  export function readFile(path: string): Promise<BinaryData>;
  export function readFile(path: string, encoding: "utf8"): Promise<string>;
  export function rename(from: string, to: string): Promise<void>;
  export function rm(path: string, options: { recursive?: boolean; force?: boolean }): Promise<void>;
  export function rmdir(path: string): Promise<void>;
  export function readdir(path: string): Promise<string[]>;
  export function stat(path: string): Promise<Stats>;
  export function mkdtemp(prefix: string): Promise<string>;
  interface FileHandle {
    read(buffer: Uint8Array, offset: number, length: number, position: number): Promise<{ bytesRead: number }>;
    close(): Promise<void>;
  }
  export function open(path: string, flags: "r"): Promise<FileHandle>;
  export function utimes(path: string, atime: Date, mtime: Date): Promise<void>;
}

declare module "node:path" {
  export function join(...parts: string[]): string;
  export function resolve(...parts: string[]): string;
  export function isAbsolute(path: string): boolean;
  export function relative(from: string, to: string): string;
  export const sep: string;
}

declare module "node:os" {
  export function homedir(): string;
  export function tmpdir(): string;
}

declare module "node:crypto" {
  export function randomBytes(size: number): { toString(encoding: "hex"): string };
  export function createHash(algorithm: "sha256"): { update(data: string): { digest(encoding: "hex"): string } };
}
