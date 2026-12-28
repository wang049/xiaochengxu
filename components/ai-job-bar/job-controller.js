const { getAppServices } = require('../service-bridge.js')

const POLL_INTERVAL_MS = 3000
const POLL_TIMEOUT_MS = 60000

const STATUS_META = Object.freeze({
  idle: { badge: '实景图助手', label: '可将实拍图提交云端生成高定实景效果，未开启云端时自动降级本地展示' },
  queued: { badge: '排队中', label: '任务已入队，正在等待云端算力分配（每 3 秒自动刷新）…' },
  running: { badge: '生成中', label: '正在渲染窗边光影与实景透视，请稍候…' },
  succeeded: { badge: '已生成', label: '云端实景效果已就绪，可一键应用为主图' },
  failed: { badge: '生成失败', label: '本次异步生成未完成，可点击重试或直接使用本地美化' },
  degraded: { badge: '本地降级', label: '云端 AI 实景服务暂未部署或额度已满，已自动降级为本地一键美化 / 实拍图展示' }
})

function normalizeJobStatus(raw) {
  const s = String(raw || '').trim().toLowerCase()
  if (s === 'queued' || s === 'pending') return 'queued'
  if (s === 'running' || s === 'processing') return 'running'
  if (s === 'succeeded' || s === 'done' || s === 'completed') return 'succeeded'
  if (s === 'failed' || s === 'error' || s === 'timeout') return 'failed'
  return 'queued'
}

function getStatusMeta(status) {
  return STATUS_META[status] || STATUS_META.idle
}

function createAiJobPoller({
  services,
  pollIntervalMs = POLL_INTERVAL_MS,
  timeoutMs = POLL_TIMEOUT_MS,
  onState
} = {}) {
  let timer = null
  let stopped = false
  let startedAt = 0

  function emit(patch) {
    if (stopped) return
    if (typeof onState === 'function') onState(patch)
  }

  function stop() {
    stopped = true
    if (timer) {
      clearTimeout(timer)
      timer = null
    }
  }

  async function start({ fileID, jobId } = {}) {
    stop()
    stopped = false
    startedAt = Date.now()

    const svc = getAppServices(services)
    if (!svc || !svc.AIJob || typeof svc.AIJob.create !== 'function' || typeof svc.AIJob.get !== 'function') {
      emit({
        status: 'degraded',
        jobId: '',
        resultUrl: '',
        error: 'AIJob 云端服务未就绪，已降级为本地美化/实拍模式'
      })
      return { ok: false, status: 'degraded' }
    }

    if (!fileID) {
      emit({
        status: 'failed',
        jobId: '',
        resultUrl: '',
        error: '请先选择商品实拍图后再提交生成'
      })
      return { ok: false, status: 'failed' }
    }

    const id = jobId || `aijob-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
    emit({ status: 'queued', jobId: id, resultUrl: '', error: '', elapsedSec: 0 })

    try {
      const created = await svc.AIJob.create({ id, fileID })
      if (stopped) return { ok: false, status: 'cancelled' }
      const st = normalizeJobStatus(created && created.status)
      const resolvedId = (created && created.id) || id
      if (st === 'succeeded') {
        emit({ status: 'succeeded', jobId: resolvedId, resultUrl: (created && created.resultUrl) || '', error: '' })
        return { ok: true, status: 'succeeded', resultUrl: (created && created.resultUrl) || '' }
      }
      if (st === 'failed') {
        emit({ status: 'failed', jobId: resolvedId, resultUrl: '', error: (created && created.error) || '生成任务创建失败' })
        return { ok: false, status: 'failed' }
      }
      emit({ status: st, jobId: resolvedId, resultUrl: '', error: '', elapsedSec: 0 })
      return await pollLoop(svc, resolvedId)
    } catch (err) {
      const msg = String((err && err.message) || '')
      const isDegraded = /not deployed|unavailable|quota|limit|未开通|额度|unsupported/i.test(msg)
      const nextStatus = isDegraded ? 'degraded' : 'failed'
      emit({
        status: nextStatus,
        jobId: id,
        resultUrl: '',
        error: msg || (isDegraded ? 'AI 服务额度受限或未启用，已降级为本地展示' : '提交异步生成失败，请重试')
      })
      return { ok: false, status: nextStatus, error: msg }
    }
  }

  function pollLoop(svc, jobId) {
    return new Promise(resolve => {
      const tick = async () => {
        if (stopped) {
          resolve({ ok: false, status: 'cancelled' })
          return
        }
        const elapsed = Date.now() - startedAt
        if (elapsed >= timeoutMs) {
          emit({
            status: 'failed',
            jobId,
            resultUrl: '',
            elapsedSec: Math.round(elapsed / 1000),
            error: '生成超时（已达 60 秒轮询上限），请稍后重试或使用本地美化'
          })
          resolve({ ok: false, status: 'failed', timeout: true })
          return
        }
        try {
          const job = await svc.AIJob.get(jobId)
          if (stopped) {
            resolve({ ok: false, status: 'cancelled' })
            return
          }
          const st = normalizeJobStatus(job && job.status)
          const elapsedSec = Math.round((Date.now() - startedAt) / 1000)
          if (st === 'succeeded') {
            const resultUrl = (job && job.resultUrl) || ''
            emit({ status: 'succeeded', jobId, resultUrl, error: '', elapsedSec })
            resolve({ ok: true, status: 'succeeded', resultUrl })
            return
          }
          if (st === 'failed') {
            const error = (job && job.error) || '云端渲染失败，请重试'
            emit({ status: 'failed', jobId, resultUrl: '', error, elapsedSec })
            resolve({ ok: false, status: 'failed', error })
            return
          }
          emit({ status: st, jobId, resultUrl: '', error: '', elapsedSec })
          timer = setTimeout(tick, pollIntervalMs)
        } catch (err) {
          const error = (err && err.message) || '查询生成进度失败，请重试'
          emit({ status: 'failed', jobId, resultUrl: '', error, elapsedSec: Math.round((Date.now() - startedAt) / 1000) })
          resolve({ ok: false, status: 'failed', error })
        }
      }
      timer = setTimeout(tick, pollIntervalMs)
    })
  }

  return { start, stop }
}

module.exports = {
  POLL_INTERVAL_MS,
  POLL_TIMEOUT_MS,
  STATUS_META,
  normalizeJobStatus,
  getStatusMeta,
  createAiJobPoller
}
