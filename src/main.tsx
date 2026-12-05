import React from 'react'
import ReactDOM from 'react-dom/client'
import './journal-library-runtime-fixes'
import './app-styles'
import App from './App'
// Install synchronous promise-returning entry points before rendering. The
// integration code is fetched only on the first native operation, not for
// ordinary browser logins. A failed import rejects the native operation.
const snapshotBridge = () => import('./integrations/qihubReadOnlySnapshot')
const paperBridge = () => import('./integrations/qihubPaperTimelineCrud')

// Only the real QiHub Android WebView defines the native snapshot channel.
// Keep all Supabase authentication inside this source application; native
// receives records, never password/session/refresh credentials.
if ('QiHubNativeSnapshot' in window) {
  Object.defineProperty(window, '__qihubReadOnlySnapshot', {
    value: (...args: Parameters<typeof import('./integrations/qihubReadOnlySnapshot').collectQiHubReadOnlySnapshot>) => snapshotBridge().then(m => m.collectQiHubReadOnlySnapshot(...args)),
    configurable: false,
  })
}
if ('QiHubNativeAttachment' in window) {
  Object.defineProperty(window, '__qihubVerifiedAttachment', {
    value: Object.freeze({
      list: (...args: Parameters<typeof import('./integrations/qihubReadOnlySnapshot').listQiHubPrivateAttachmentCandidates>) => snapshotBridge().then(m => m.listQiHubPrivateAttachmentCandidates(...args)),
      read: (...args: Parameters<typeof import('./integrations/qihubReadOnlySnapshot').readQiHubPrivateAttachment>) => snapshotBridge().then(m => m.readQiHubPrivateAttachment(...args)),
    }),
    configurable: false,
  })
}
if ('QiHubNativePaperEdit' in window) {
  Object.defineProperty(window, '__qihubCasPaperNotes', {
    value: (...args: Parameters<typeof import('./integrations/qihubReadOnlySnapshot').compareAndSetQiHubPaperNotes>) => snapshotBridge().then(m => m.compareAndSetQiHubPaperNotes(...args)), configurable: false,
  })
}
if ('QiHubNativeTopicCrud' in window) {
  Object.defineProperty(window, '__qihubResearchTopicCrud', {
    value: (...args: Parameters<typeof import('./integrations/qihubResearchTopicCrud').mutateQiHubResearchTopic>) => import('./integrations/qihubResearchTopicCrud').then(m => m.mutateQiHubResearchTopic(...args)), configurable: false,
  })
  Object.defineProperty(window, '__qihubJournalProfileCrud', {
    value: (...args: Parameters<typeof import('./integrations/qihubJournalProfileCrud').mutateQiHubJournalProfile>) => import('./integrations/qihubJournalProfileCrud').then(m => m.mutateQiHubJournalProfile(...args)), configurable: false,
  })
  Object.defineProperty(window, '__qihubManuscriptDraftCrud', {
    value: (...args: Parameters<typeof import('./integrations/qihubManuscriptDraftCrud').mutateQiHubManuscriptDraft>) => import('./integrations/qihubManuscriptDraftCrud').then(m => m.mutateQiHubManuscriptDraft(...args)), configurable: false,
  })
  Object.defineProperty(window, '__qihubPaperCrud', {
    value: (...args: Parameters<typeof import('./integrations/qihubPaperTimelineCrud').mutateQiHubPaper>) => paperBridge().then(m => m.mutateQiHubPaper(...args)), configurable: false,
  })
  Object.defineProperty(window, '__qihubTimelineEventCrud', {
    value: (...args: Parameters<typeof import('./integrations/qihubPaperTimelineCrud').mutateQiHubTimelineEvent>) => paperBridge().then(m => m.mutateQiHubTimelineEvent(...args)), configurable: false,
  })
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
