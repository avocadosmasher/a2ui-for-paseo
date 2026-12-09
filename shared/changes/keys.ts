/**
 * Identities of what is on screen. A component can be drawn several times (once per list
 * template item), so a drawn instance is named by component id plus its collection scope.
 *
 * - node key: `<componentId>@<scopePath>`, e.g. `price@/` or `memo@/features/1`
 * - slot key: `<nodeKey>#<propPath>`, e.g. `price@/#text` or `picker@/#options/2/label`
 *
 * Component ids are identifiers (no `@` or `#`) and property paths contain no `#`, so the
 * last `#` always separates the property path.
 */

export function nodeKey(componentId: string, scopePath: string): string {
  return `${componentId}@${scopePath}`;
}

export function slotKey(node: string, propPath: string): string {
  return `${node}#${propPath}`;
}

export function splitSlotKey(key: string): { node: string; propPath: string } {
  const at = key.lastIndexOf("#");
  return at < 0 ? { node: key, propPath: "" } : { node: key.slice(0, at), propPath: key.slice(at + 1) };
}
