const { readCurtain } = require('../../data/curtain-glb')
const { createViewer } = require('../../data/curtain-renderer')
const MODEL = 'pages/model/curtain.glb'
const point = (p) => ({
  x: Number.isFinite(p.clientX) ? p.clientX : p.x,
  y: Number.isFinite(p.clientY) ? p.clientY : p.y
})

Page({
  data: { status: 'loading' },
  onReady() {
    this.yaw = 0.35
    this.pitch = 0.08
    this.createSelectorQuery().select('#curtain').fields({ node: true, size: true }).exec(result => {
      if (this.closed) return
      const surface = result && result[0]
      if (!surface || !surface.node || !surface.width || !surface.height) return this.unavailable()
      try {
        const canvas = surface.node
        const gl = canvas.getContext('webgl', { antialias: true })
        if (!gl) return this.unavailable()
        const ratio = Math.min(2, (wx.getWindowInfo ? wx.getWindowInfo().pixelRatio : wx.getSystemInfoSync().pixelRatio) || 1)
        canvas.width = Math.round(surface.width * ratio)
        canvas.height = Math.round(surface.height * ratio)
        this.canvas = canvas
        wx.getFileSystemManager().readFile({
          filePath: MODEL,
          success: ({ data }) => {
            if (this.closed) return
            try {
              this.viewer = createViewer(gl, readCurtain(data))
              this.draw()
              this.setData({ status: 'ready' })
            } catch (_) { this.unavailable() }
          },
          fail: () => this.unavailable()
        })
      } catch (_) { this.unavailable() }
    })
  },
  onUnload() {
    this.closed = true
    if (this.viewer) this.viewer.dispose()
    this.viewer = null
  },
  unavailable() {
    if (this.closed) return
    if (this.viewer) this.viewer.dispose()
    this.viewer = null
    this.setData({ status: 'failed' })
  },
  draw() {
    if (this.viewer) this.viewer.draw(this.canvas.width, this.canvas.height, this.yaw, this.pitch)
  },
  start(e) {
    if (this.viewer && e.touches.length === 1) this.touch = point(e.touches[0])
  },
  move(e) {
    if (!this.touch || e.touches.length !== 1) return this.end()
    const p = point(e.touches[0])
    if (![p.x, p.y, this.touch.x, this.touch.y].every(Number.isFinite)) return this.end()
    this.yaw = (this.yaw + (p.x - this.touch.x)*0.012) % (Math.PI*2)
    this.pitch = Math.max(-1.2, Math.min(1.2,this.pitch + (p.y - this.touch.y)*0.012))
    this.touch = p
    this.draw()
  },
  end() { this.touch = null },
  angle(e) {
    const n = Number(e.currentTarget.dataset.yaw)
    if (!this.viewer || !Number.isFinite(n)) return
    this.yaw = n
    this.pitch = 0.08
    this.draw()
  },
  back() {
    if (getCurrentPages().length > 1) wx.navigateBack()
    else wx.reLaunch({ url: '/pages/catalog/index' })
  }
})
