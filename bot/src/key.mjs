const encoder = new TextEncoder();
/** A run may answer this long after it started. */
const KEY_MS = 24 * 3_600_000;

const hmacKey = (secret) => crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);

export async function signHex(secret, text) {
  const mac = await crypto.subtle.sign('HMAC', await hmacKey(secret), encoder.encode(text));
  return [...new Uint8Array(mac)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Compares in constant time. */
export async function verifyHex(secret, text, hex) {
  if (!secret || !/^[0-9a-f]{64}$/.test(hex)) return false;
  const mac = Uint8Array.from(hex.match(/../g), (byte) => parseInt(byte, 16));
  return crypto.subtle.verify('HMAC', await hmacKey(secret), mac, encoder.encode(text));
}

/**
 * The key a run answers with. It says which message the answer replaces, and it's signed, so nothing has to be
 * stored. "answer:" keeps these apart from Slack's signatures, which use the same secret and start with "v0:".
 */
export async function newAnswerKey(secret, { thread, reply }, now) {
  const claims = `${thread}:${reply}:${now}`;
  return `${claims}:${await signHex(secret, `answer:${claims}`)}`;
}

export async function readAnswerKey(secret, key, now) {
  if (typeof key !== 'string' || key.length > 300) return null;
  const at = key.lastIndexOf(':');
  const claims = key.slice(0, Math.max(at, 0));
  if (!(await verifyHex(secret, `answer:${claims}`, key.slice(at + 1)))) return null;
  const [thread, reply, started] = claims.split(':');
  return now - Number(started) < KEY_MS ? { thread, reply } : null;
}
