// A photo is a surface texture, not a source of measured depth.
const angles = [-18, 0, 18]

function photoSource(product) {
  return product && (product.fabricTexture || (product.mediaType === 'image' && product.mediaPath)) || ''
}

function clothFacets(width) {
  if (!width) return []
  // Each ridge has a shaded face, a highlighted face and a face at the valley.
  const count = Math.min(4, Math.max(2, Math.round(width / 6))) * 3
  const round = n => Number(n.toFixed(4))
  return Array.from({ length: count }, (_, i) => ({
    index: i,
    x: round(i * 100 / count),
    width: round(100 / count + 0.25),
    imageWidth: round(100 * count / (1 + count * 0.0025)),
    imageLeft: round(-100 * i / (1 + count * 0.0025)),
    depth: [1, 5, 1][i % 3],
    angle: [-22, 22, 0][i % 3],
    shade: i % 3
  }))
}

module.exports = { angles, photoSource, clothFacets }
