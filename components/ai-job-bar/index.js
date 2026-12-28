const { getStatusMeta, createAiJobPoller } = require('./job-controller.js')

Component({
  properties: {
    fileId: {
      type: String,
      value: ''
    },
    compact: {
      type: Boolean,
      value: false
    }
  },
  data: {
    status: 'idle',
    badge: getStatusMeta('idle').badge,
    message: getStatusMeta('idle').label,
    jobId: '',
    resultUrl: '',
    elapsedSec: 0
  },
  lifetimes: {
    attached() {
      this._poller = createAiJobPoller({
        onState: patch => {
          const st = patch.status || 'idle'
          const meta = getStatusMeta(st)
          this.setData({
            status: st,
            badge: meta.badge,
            message: patch.error || meta.label,
            jobId: patch.jobId !== undefined ? patch.jobId : this.data.jobId,
            resultUrl: patch.resultUrl !== undefined ? patch.resultUrl : this.data.resultUrl,
            elapsedSec: patch.elapsedSec || 0
          })
          this.triggerEvent('statuschange', { ...patch, status: st })
        }
      })
    },
    detached() {
      if (this._poller) this._poller.stop()
    }
  },
  methods: {
    startJob() {
      if (!this._poller) return
      this._poller.start({ fileID: this.properties.fileId })
    },
    retryJob() {
      this.startJob()
    },
    applyResult() {
      if (!this.data.resultUrl) return
      this.triggerEvent('apply', {
        jobId: this.data.jobId,
        resultUrl: this.data.resultUrl
      })
    }
  }
})
