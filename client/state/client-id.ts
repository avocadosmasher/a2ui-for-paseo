/**
 * Identifies this app instance in draft saves, so the client can tell which of its edits
 * the server has already applied (the row lists the last applied sequence per client).
 */
function randomId(): string {
  let id = "";
  for (let i = 0; i < 4; i += 1) id += Math.floor(Math.random() * 0xffffffff).toString(36);
  return id;
}

export const CLIENT_ID = `c_${randomId()}`;

let lastSeq = 0;

/** Strictly increasing edit numbers for this app instance. */
export function nextSeq(): number {
  lastSeq += 1;
  return lastSeq;
}
