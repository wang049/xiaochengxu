// Reader for the bundled Blender --lite export only; not a generic GLB loader.
function readCurtain(buffer) {
  const head = new DataView(buffer)
  if (head.getUint32(0, true) !== 0x46546c67 || head.getUint32(4, true) !== 2 ||
      head.getUint32(8, true) !== buffer.byteLength || head.getUint32(16, true) !== 0x4e4f534a) throw Error('Invalid GLB')
  const jsonSize = head.getUint32(12, true)
  const bytes = new Uint8Array(buffer, 20, jsonSize)
  let text = ''
  for (let i = 0; i < bytes.length; i++) text += String.fromCharCode(bytes[i])
  const gltf = JSON.parse(text)
  const bin = 20 + jsonSize + 8
  if (head.getUint32(bin - 4, true) !== 0x004e4942 || bin + head.getUint32(bin - 8, true) !== buffer.byteLength ||
      (gltf.extensionsRequired || []).length) throw Error('Unsupported GLB')
  const read = (index, type, ctor, component, n) => {
    const a = gltf.accessors[index]
    const v = gltf.bufferViews[a.bufferView]
    const offset = (v.byteOffset || 0) + (a.byteOffset || 0)
    if (a.type !== type || a.componentType !== component || v.buffer !== 0 || v.byteStride || a.sparse ||
        offset + a.count * n * ctor.BYTES_PER_ELEMENT > (v.byteOffset || 0) + v.byteLength) throw Error('Unsupported accessor')
    return new ctor(buffer, bin + offset, a.count * n)
  }
  const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity]
  const parts = []
  for (const index of gltf.scenes[gltf.scene || 0].nodes) {
    const node = gltf.nodes[index]
    if (node.children || node.matrix || node.scale) throw Error('Unsupported transform')
    const [x, y, z, w] = node.rotation || [0, 0, 0, 1]
    const t = node.translation || [0, 0, 0]
    const spin = (source, move) => {
      const out = new Float32Array(source.length)
      for (let i = 0; i < source.length; i += 3) {
        const a = source[i], b = source[i+1], c = source[i+2]
        const u = 2*(y*c-z*b), v = 2*(z*a-x*c), s = 2*(x*b-y*a)
        out[i] = a + w*u + y*s - z*v
        out[i+1] = b + w*v + z*u - x*s
        out[i+2] = c + w*s + x*v - y*u
        if (move) for (let axis = 0; axis < 3; axis++) {
          const p = out[i+axis] += t[axis]
          low[axis] = Math.min(low[axis], p); high[axis] = Math.max(high[axis], p)
        }
      }
      return out
    }
    for (const p of gltf.meshes[node.mesh].primitives) {
      if (p.mode !== undefined && p.mode !== 4) throw Error('Expected triangles')
      const position = spin(read(p.attributes.POSITION, 'VEC3', Float32Array, 5126, 3), true)
      const normal = spin(read(p.attributes.NORMAL, 'VEC3', Float32Array, 5126, 3), false)
      const indices = read(p.indices, 'SCALAR', Uint16Array, 5123, 1)
      if (normal.length !== position.length || indices.length % 3 || indices.some(i => 3*i >= position.length)) throw Error('Invalid mesh')
      const rgb = gltf.materials[p.material].pbrMetallicRoughness.baseColorFactor || [1, 1, 1]
      parts.push({ position, normal, indices, rgb: rgb.slice(0,3) })
    }
  }
  const extent = Math.max(...high.map((p,i) => p-low[i]))
  if (!Number.isFinite(extent) || extent <= 0) throw Error('Empty mesh')
  const center = low.map((p,i) => (p+high[i])/2)
  for (const part of parts) for (let i = 0; i < part.position.length; i++) part.position[i] = (part.position[i]-center[i%3])*2/extent
  return parts
}
module.exports = { readCurtain }
