/** Draco's decoder as a file of the built page. */
import url from 'draco3d/draco_decoder.wasm?url';

export async function dracoWasm(): Promise<Uint8Array> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`draco_decoder.wasm: ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}
