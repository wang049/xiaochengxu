// data/image-analyzer.js
// 本地离屏 Canvas 窗帘实拍视觉分析：选图后毫秒级自动推断品名、品类、遮光率、材质、风格、参考价与简介

function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v))
}

function rgbToHex(r, g, b) {
  const toHex = n => clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0')
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`
}

function rgbToHsl(r, g, b) {
  const rn = r / 255
  const gn = g / 255
  const bn = b / 255
  const max = Math.max(rn, gn, bn)
  const min = Math.min(rn, gn, bn)
  const l = (max + min) / 2
  let h = 0
  let s = 0
  if (max !== min) {
    const d = max - min
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
    if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0)
    else if (max === gn) h = (bn - rn) / d + 2
    else h = (rn - gn) / d + 4
    h *= 60
  }
  return { h, s, l }
}

/**
 * 纯函数：根据中心布料区域的 RGBA 像素统计，推断专业软装属性。
 * @param {Uint8ClampedArray|Uint8Array|Array<number>} rgba
 * @param {number} width
 * @param {number} height
 */
function analyzeCurtainPixels(rgba, width, height) {
  if (!rgba || !width || !height || width < 4 || height < 4 || rgba.length < width * height * 4) {
    return buildDefaultAnalysis()
  }

  // 采样中心 60% x 68% 区域，避开四周白墙与地板
  const x0 = Math.floor(width * 0.2)
  const x1 = Math.max(x0 + 1, Math.floor(width * 0.8))
  const y0 = Math.floor(height * 0.16)
  const y1 = Math.max(y0 + 1, Math.floor(height * 0.84))

  let sumR = 0
  let sumG = 0
  let sumB = 0
  let count = 0
  let horizDiff = 0
  let vertDiff = 0
  let gradCount = 0

  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const idx = (y * width + x) * 4
      const r = rgba[idx]
      const g = rgba[idx + 1]
      const b = rgba[idx + 2]
      sumR += r
      sumG += g
      sumB += b
      count++

      if (x + 1 < x1 && y + 1 < y1) {
        const idxR = (y * width + x + 1) * 4
        const idxD = ((y + 1) * width + x) * 4
        const lum = 0.299 * r + 0.587 * g + 0.114 * b
        const lumR = 0.299 * rgba[idxR] + 0.587 * rgba[idxR + 1] + 0.114 * rgba[idxR + 2]
        const lumD = 0.299 * rgba[idxD] + 0.587 * rgba[idxD + 1] + 0.114 * rgba[idxD + 2]
        horizDiff += Math.abs(lum - lumR)
        vertDiff += Math.abs(lum - lumD)
        gradCount++
      }
    }
  }

  if (!count) return buildDefaultAnalysis()

  const r = sumR / count
  const g = sumG / count
  const b = sumB / count
  const { h, s, l } = rgbToHsl(r, g, b)
  const chroma = (Math.max(r, g, b) - Math.min(r, g, b)) / 255
  const warmth = r - b
  const avgHoriz = gradCount ? horizDiff / gradCount : 6
  const avgVert = gradCount ? vertDiff / gradCount : 4
  const dominantColor = rgbToHex(r, g, b)

  // 1. 高明度低色度 → 透光窗纱（用 chroma 避免 HSL 高亮区饱和度放大）
  if (l >= 0.80 && chroma <= 0.14) {
    const colorName = warmth > 8 ? '奶油法式' : '云白极简'
    return {
      name: `${colorName}幻影柔光金刚纱`,
      kind: 1, // 纱帘
      room: 0, // 客厅
      shadingRate: '透光窗纱',
      materialTag: '高支金刚柔光纱',
      priceLabel: '¥42/米起',
      styleTags: warmth > 8 ? ['奶油风', '法式复古'] : ['奶油风', '极简侘寂'],
      description: '高支透光柔纱织造，白天柔化刺眼日光、透光不透人，适合客厅与阳台单挂或配布帘双层使用。',
      dominantColor,
      aiSummary: `AI 识别：高透浅色柔纱质感 · 推荐「纱帘 / 客厅 · ¥42/米起」`,
      confidence: 'high'
    }
  }

  // 2. 深色调 → 重磅全遮光绒帘/遮光帘
  if (l < 0.36) {
    let colorName = '深炭灰'
    let styleTags = ['现代轻奢', '极简侘寂']
    if (s > 0.18 && h >= 185 && h <= 250) {
      colorName = '静谧墨蓝'
      styleTags = ['现代轻奢', '奶油风']
    } else if (warmth > 14) {
      colorName = '深咖胡桃'
      styleTags = ['现代轻奢', '原木风']
    }
    return {
      name: `${colorName}重磅丝绒全遮光帘`,
      kind: 0, // 遮光帘
      room: 1, // 卧室
      shadingRate: '95% 全遮光',
      materialTag: '重磅羊绒感丝绒',
      priceLabel: '¥108/米起',
      styleTags,
      description: '高克重全遮光垂感面料，隔热隔音与遮光表现出色，适合主卧安睡及影音客厅空间。',
      dominantColor,
      aiSummary: `AI 识别：${colorName}厚重高遮光面料 · 推荐「遮光帘 / 卧室 · ¥108/米起」`,
      confidence: 'high'
    }
  }

  // 3. 莫兰迪绿 / 鼠尾草绿
  if (s >= 0.10 && chroma >= 0.08 && h >= 75 && h <= 165) {
    return {
      name: '鼠尾草绿生态棉麻垂感帘',
      kind: 3, // 布艺帘
      room: 0, // 客厅
      shadingRate: '60% 半遮光',
      materialTag: '生态亚麻垂感织造',
      priceLabel: '¥88/米起',
      styleTags: ['原木风', '奶油风'],
      description: '清新低饱和度鼠尾草绿棉麻混纺，保留自然织纹肌理与柔和采光，适配原木与奶油家居。',
      dominantColor,
      aiSummary: 'AI 识别：鼠尾草绿自然肌理 · 推荐「布艺帘 / 客厅 · ¥88/米起」',
      confidence: 'high'
    }
  }

  // 4. 雾霾蓝 / 莫兰迪蓝
  if (s > 0.14 && h > 165 && h <= 255) {
    return {
      name: '雾霾蓝高精密静音遮光帘',
      kind: 0, // 遮光帘
      room: 1, // 卧室
      shadingRate: '85% 高遮光',
      materialTag: '高精密黑丝雪尼尔',
      priceLabel: '¥78/米起',
      styleTags: ['现代轻奢', '奶油风'],
      description: '莫兰迪雾霾蓝高精密织造，垂坠挺括不易起皱，兼顾高遮光与清爽空间层次感。',
      dominantColor,
      aiSummary: 'AI 识别：雾霾蓝高精密面料 · 推荐「遮光帘 / 卧室 · ¥78/米起」',
      confidence: 'high'
    }
  }

  // 5. 复古粉 / 藕荷粉
  if (s > 0.16 && (h >= 310 || h <= 16)) {
    return {
      name: '法式藕粉绒感记忆定型帘',
      kind: 0, // 遮光帘
      room: 1, // 卧室
      shadingRate: '85% 高遮光',
      materialTag: '绒感记忆定型',
      priceLabel: '¥88/米起',
      styleTags: ['法式复古', '奶油风'],
      description: '温润低饱和藕粉色柔绒面料，高温记忆定型波浪褶皱，营造温柔优雅的卧室氛围。',
      dominantColor,
      aiSummary: 'AI 识别：温润藕粉柔绒质感 · 推荐「遮光帘 / 卧室 · ¥88/米起」',
      confidence: 'high'
    }
  }

  // 6. 暖色系（奶咖 / 奶杏 / 燕麦色）
  if (warmth >= 14) {
    // 肌理感较强或明度偏亮 → 生态亚麻布艺帘；否则 → 奶咖高精密遮光帘
    const isLinenFeel = l >= 0.64 || avgVert > 5.5
    if (isLinenFeel) {
      return {
        name: '奶杏生态亚麻垂感布艺帘',
        kind: 3, // 布艺帘
        room: 0, // 客厅
        shadingRate: '60% 半遮光',
        materialTag: '生态亚麻垂感织造',
        priceLabel: '¥88/米起',
        styleTags: ['奶油风', '原木风'],
        description: '温润奶杏色生态棉麻织造，保留细腻亚麻肌理，垂坠自然透气，适配奶油原木客厅与卧室。',
        dominantColor,
        aiSummary: 'AI 识别：奶杏暖调亚麻肌理 · 推荐「布艺帘 / 客厅 · ¥88/米起」',
        confidence: 'high'
      }
    }
    return {
      name: '奶咖高精密黑丝遮光帘',
      kind: 0, // 遮光帘
      room: 1, // 卧室
      shadingRate: '95% 全遮光',
      materialTag: '高精密黑丝雪尼尔',
      priceLabel: '¥68/米起',
      styleTags: ['奶油风', '现代轻奢'],
      description: '高精密三层黑丝物理遮光，高温记忆定型大波浪褶皱，奶咖暖调百搭耐看。',
      dominantColor,
      aiSummary: 'AI 识别：奶咖暖调高密遮光 · 推荐「遮光帘 / 卧室 · ¥68/米起」',
      confidence: 'high'
    }
  }

  // 7. 中性冷灰 / 银灰 / 雾灰系
  const isPleatRich = avgHoriz >= avgVert * 1.15
  return {
    name: isPleatRich ? '珍珠灰高精密垂感遮光帘' : '雾灰天丝绒客厅布艺帘',
    kind: isPleatRich ? 0 : 3,
    room: 0, // 客厅
    shadingRate: isPleatRich ? '95% 全遮光' : '85% 高遮光',
    materialTag: isPleatRich ? '高精密缎面垂感' : '天丝混纺绒面',
    priceLabel: isPleatRich ? '¥98/米起' : '¥92/米起',
    styleTags: ['现代轻奢', '极简侘寂'],
    description: '高级中性灰调垂感面料，挺括顺滑自带轻奢质感，适配现代极简与轻奢客厅落地窗。',
    dominantColor,
    aiSummary: `AI 识别：中性高级灰垂感面料 · 推荐「${isPleatRich ? '遮光帘' : '布艺帘'} / 客厅 · ${isPleatRich ? '¥98' : '¥92'}/米起」`,
    confidence: 'high'
  }
}

function buildDefaultAnalysis() {
  return {
    name: '奶咖高精密垂感遮光帘',
    kind: 0,
    room: 0,
    shadingRate: '85% 高遮光',
    materialTag: '高精密黑丝雪尼尔',
    priceLabel: '¥78/米起',
    styleTags: ['奶油风', '现代轻奢'],
    description: '门店精选实拍垂感窗帘，高温记忆定型褶皱顺直，兼顾美观与遮光隔热。',
    dominantColor: '#d5c7b8',
    aiSummary: 'AI 已按默认热销标准预填全套信息，可直接一键上架或自由修改',
    confidence: 'fallback'
  }
}

/**
 * 在小程序环境通过离屏 Canvas 采样本地图片并返回 AI 分析结论；
 * 若运行环境不支持离屏 Canvas（如单测或旧基础库），平滑降级为默认专业结论。
 * @param {string} imagePath
 * @returns {Promise<object>}
 */
function analyzeCurtainImage(imagePath) {
  return new Promise(resolve => {
    if (!imagePath || typeof wx === 'undefined' || !wx || typeof wx.createOffscreenCanvas !== 'function') {
      resolve(buildDefaultAnalysis())
      return
    }
    try {
      const sampleSize = 64
      const canvas = wx.createOffscreenCanvas({ type: '2d', width: sampleSize, height: sampleSize })
      const ctx = canvas && canvas.getContext && canvas.getContext('2d')
      const img = canvas && canvas.createImage && canvas.createImage()
      if (!ctx || !img) {
        resolve(buildDefaultAnalysis())
        return
      }
      let settled = false
      const done = res => {
        if (settled) return
        settled = true
        resolve(res)
      }
      const timer = setTimeout(() => done(buildDefaultAnalysis()), 1800)
      img.onload = () => {
        clearTimeout(timer)
        try {
          ctx.clearRect(0, 0, sampleSize, sampleSize)
          ctx.drawImage(img, 0, 0, sampleSize, sampleSize)
          const imageData = ctx.getImageData(0, 0, sampleSize, sampleSize)
          done(analyzeCurtainPixels(imageData && imageData.data, sampleSize, sampleSize))
        } catch (_) {
          done(buildDefaultAnalysis())
        }
      }
      img.onerror = () => {
        clearTimeout(timer)
        done(buildDefaultAnalysis())
      }
      img.src = imagePath
    } catch (_) {
      resolve(buildDefaultAnalysis())
    }
  })
}

module.exports = {
  analyzeCurtainPixels,
  analyzeCurtainImage,
  buildDefaultAnalysis
}
