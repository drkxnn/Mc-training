import type { DrillBlueprintV1 } from '../../core/scenarios/schema';
import { MAX_JSON_LENGTH, parseScenario, validateScenarioHeadless, type Validation } from '../../core/scenarios/validator';

// Bound both representations. Highly compressible input must not bypass the
// import size limit while a browser is still inflating the stream.
export const MAX_TOKEN_LENGTH = 512_000;
const bad = (message: string): Validation => ({ ok: false, errors: [message] });
const tooLarge = 'Der Drill ist zu groß für einen Share-Link. Nutze den JSON-Export.';
const broken = 'Der Share-Link ist unvollständig oder beschädigt.';

function base64url(bytes: Uint8Array) {
  let text = '';
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(text).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

export async function encodeScenario(drill: DrillBlueprintV1): Promise<string> {
  const validated = validateScenarioHeadless(drill);
  if (!validated.ok) throw new Error(validated.errors[0]);
  if (typeof CompressionStream === 'undefined') throw new Error('Dieser Browser unterstützt keine Share-Links. Nutze JSON.');
  const source = new Blob([JSON.stringify(validated.value)]);
  if (source.size > MAX_JSON_LENGTH) throw new Error(tooLarge);
  const zipped = source.stream().pipeThrough(new CompressionStream('deflate'));
  const bytes = new Uint8Array(await new Response(zipped).arrayBuffer());
  const token = base64url(bytes);
  if (token.length > MAX_TOKEN_LENGTH) throw new Error(tooLarge);
  return token;
}

export async function decodeScenario(token: string): Promise<Validation> {
  if (typeof token !== 'string' || !token || token.length % 4 === 1) return bad(broken);
  if (token.length > MAX_TOKEN_LENGTH) return bad(tooLarge);
  if (!/^[a-zA-Z0-9_-]+$/.test(token)) return bad(broken);
  if (typeof DecompressionStream === 'undefined') return bad('Dieser Browser kann keine Share-Links öffnen. Importiere die JSON-Datei.');
  try {
    const binary = atob(token.replaceAll('-', '+').replaceAll('_', '/'));
    const bytes = Uint8Array.from(binary, c => c.charCodeAt(0));
    if (base64url(bytes) !== token) return bad(broken);
    const raw = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'));
    const reader = raw.getReader();
    const decoder = new TextDecoder('utf-8', { fatal: true });
    const chunks: string[] = [];
    let length = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        length += value.byteLength;
        if (length > MAX_JSON_LENGTH) return bad(tooLarge);
        chunks.push(decoder.decode(value, { stream: true }));
      }
      chunks.push(decoder.decode());
      return parseScenario(chunks.join(''));
    } finally {
      await reader.cancel().catch(() => {});
      reader.releaseLock();
    }
  } catch {
    return bad(broken);
  }
}

export async function shareLink(drill: DrillBlueprintV1, current = window.location.href) {
  const url = new URL(current);
  url.search = '';
  url.hash = '';
  url.searchParams.set('scenario', await encodeScenario(drill));
  return url.href;
}

export async function readSharedScenario(search: string): Promise<Validation> {
  if (search.length > MAX_TOKEN_LENGTH + 2048) return bad(tooLarge);
  const values = new URLSearchParams(search).getAll('scenario');
  if (values.length !== 1) return bad('Ein Share-Link muss genau einen Drill enthalten.');
  return decodeScenario(values[0]);
}

// A pasted URL is a container for the embedded definition. Never visit it.
export async function parseImport(input: string): Promise<Validation> {
  const text = input.trim();
  if (text.startsWith('{') || text.startsWith('[')) return parseScenario(text);
  if (text.length > MAX_TOKEN_LENGTH + 2048) return bad(tooLarge);
  if (text.startsWith('?')) return readSharedScenario(text.split('#')[0]);
  try {
    const url = new URL(text);
    if (url.protocol === 'https:' || url.protocol === 'http:') return readSharedScenario(url.search);
  } catch { /* Common message for plain text and invalid URLs. */ }
  return bad('Füge einen Share-Link oder den JSON-Text eines Drills ein.');
}
