/** A glTF with its own materials and textures, for pictures; planning reads only its surface. */
import {
  BufferAttribute,
  BufferGeometry,
  type Group,
  LoadingManager,
  Mesh,
  type SkinnedMesh,
} from 'three';
import type { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { findFile } from '../app/files.ts';
import { type Decoders, decodersFor } from '../io/decoders.ts';
import { dracoWasm } from '../worker/draco-wasm.ts';
import type { GivenFile } from '../worker/messages.ts';

/** @returns the scene, and the names of the files it refers to that were not given */
export async function loadMaterials(
  files: GivenFile[],
  model: GivenFile,
): Promise<{ object: Group; missing: string[] }> {
  const bytes = await model.file.arrayBuffer();
  const decoders = await decodersFor(new Uint8Array(bytes), dracoWasm);
  const missing = new Set<string>();
  const urls: string[] = [];
  const manager = new LoadingManager();
  // Only what was given is read: an address on the network counts as missing.
  manager.setURLModifier((url) => {
    if (/^(blob|data):/.test(url)) return url;
    const name = decodeURIComponent(url);
    const given = findFile(files, model, name);
    if (!given) missing.add(name);
    const address = URL.createObjectURL(given?.file ?? new Blob());
    urls.push(address);
    return address;
  });
  const loader = new GLTFLoader(manager);
  if (decoders.draco) loader.setDRACOLoader(dracoLoader(decoders.draco) as unknown as DRACOLoader);
  if (decoders.meshopt)
    loader.setMeshoptDecoder({
      supported: true,
      ready: Promise.resolve(),
      decodeGltfBuffer: decoders.meshopt,
    } as Parameters<GLTFLoader['setMeshoptDecoder']>[0]);
  try {
    const { scene } = await loader.parseAsync(bytes, '');
    asPlanned(scene);
    return { object: scene, missing: [...missing] };
  } finally {
    for (const url of urls) URL.revokeObjectURL(url);
  }
}

/** Leaves what is planned for: the triangles, at rest, under the light of the pictures. */
function asPlanned(scene: Group): void {
  scene.updateMatrixWorld(true);
  const all: Mesh[] = [];
  scene.traverse((object) => {
    if (object instanceof Mesh) all.push(object);
    else if ('isPoints' in object || 'isLine' in object || 'isLight' in object)
      object.visible = false;
  });
  for (const mesh of all) {
    mesh.frustumCulled = false;
    mesh.morphTargetInfluences = undefined;
    mesh.geometry.morphAttributes = {};
    if (!(mesh as SkinnedMesh).isSkinnedMesh) continue;
    const still = new Mesh(mesh.geometry, mesh.material);
    still.frustumCulled = false;
    still.matrixAutoUpdate = false;
    still.matrix.copy(mesh.matrix);
    still.add(...mesh.children);
    mesh.parent?.add(still);
    mesh.removeFromParent();
  }
}

/** The part of DRACOLoader that GLTFLoader uses, with the decoder that planning uses. */
function dracoLoader(decode: NonNullable<Decoders['draco']>) {
  return {
    preload() {},
    decodeDracoFile(
      data: ArrayBuffer,
      done: (geometry: BufferGeometry) => void,
      ids: Record<string, number>,
      _types: unknown,
      _space: unknown,
      failed: (error: unknown) => void,
    ) {
      try {
        const mesh = decode(new Uint8Array(data));
        const geometry = new BufferGeometry();
        geometry.setIndex(new BufferAttribute(mesh.indices, 1));
        for (const [name, id] of Object.entries(ids)) {
          const found = mesh.attribute(id);
          if (found) geometry.setAttribute(name, new BufferAttribute(found.values, found.size));
        }
        done(geometry);
      } catch (error) {
        failed(error);
      }
    },
  };
}
