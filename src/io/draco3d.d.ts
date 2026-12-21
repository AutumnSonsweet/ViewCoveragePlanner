/** The parts of draco3d that are used; the package has no types of its own. */
declare module 'draco3d/draco_decoder_nodejs.js' {
  interface Status {
    ok(): boolean;
  }
  interface Attribute {
    unique_id(): number;
    num_components(): number;
  }
  interface Mesh {
    num_faces(): number;
    num_points(): number;
    num_attributes(): number;
  }
  interface DecoderBuffer {
    Init(data: Uint8Array, size: number): void;
  }
  interface Decoder {
    GetEncodedGeometryType(buffer: DecoderBuffer): number;
    DecodeBufferToMesh(buffer: DecoderBuffer, mesh: Mesh): Status;
    GetTrianglesUInt32Array(mesh: Mesh, bytes: number, at: number): boolean;
    GetAttribute(mesh: Mesh, index: number): Attribute;
    GetAttributeDataArrayForAllPoints(
      mesh: Mesh,
      attribute: Attribute,
      type: number,
      bytes: number,
      at: number,
    ): boolean;
  }
  interface DracoModule {
    Decoder: new () => Decoder;
    DecoderBuffer: new () => DecoderBuffer;
    Mesh: new () => Mesh;
    TRIANGULAR_MESH: number;
    DT_FLOAT32: number;
    HEAPF32: Float32Array;
    _malloc(bytes: number): number;
    _free(at: number): void;
    destroy(object: object): void;
  }
  export default function start(options: { wasmBinary: Uint8Array }): Promise<DracoModule>;
}
