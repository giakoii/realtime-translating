import { useState } from 'react'
import { useAudioSession } from './hooks/useAudioSession'
import { useMarkShortcut } from './hooks/useMarkShortcut'
import { Controls } from './components/Controls'
import { MicMonitor } from './components/MicMonitor'
import { StatusBar } from './components/StatusBar'
import { SubtitleList } from './components/SubtitleList'
import { GlossaryPanel } from './components/GlossaryPanel'
import { HistoryPanel } from './components/HistoryPanel'
import { ReplyPanel } from './components/ReplyPanel'
import { SettingsPanel } from './components/SettingsPanel'
import { SummaryPanel } from './components/SummaryPanel'
import { BackendStatus } from './desktop/BackendStatus'
import { DesktopControls } from './desktop/DesktopControls'
import { SystemAudioMonitor } from './desktop/SystemAudioMonitor'
import './App.css'

export default function App() {
  const s = useAudioSession()
  // New numbers look for the backend again and reload what comes from it.
  const [settingsVersion, setSettingsVersion] = useState(0)
  const [dataVersion, setDataVersion] = useState(0)
  const reload = () => setDataVersion(version => version + 1)
  const newest = s.lines[s.lines.length - 1]
  useMarkShortcut(() => { if (newest && newest.sessionId === s.sessionId) s.markImportant(newest.sequenceNumber, true) })
  const inSession = !['idle', 'closed', 'error'].includes(s.state)
  return (
    <main className="shell">
      <header className="topbar">
        <a className="brand" href="#"><span className="brand-mark">◖</span><span>Lingua<span className="brand-light">Live</span></span></a>
        <span className="top-note">PHIÊN DỊCH TRỰC TIẾP</span>
        <span className="avatar">LL</span>
      </header>
      <BackendStatus key={settingsVersion} onStarted={reload} />
      <DesktopControls state={s.state} lines={s.lines} />
      <section className="hero">
        <div className="eyebrow"><i /> SONG NGỮ · THỜI GIAN THỰC</div>
        <h1>Cuộc trò chuyện,<br /><em>không còn khoảng cách.</em></h1>
        <p>Nói tự nhiên. Theo dõi bản dịch tức thì. Tập trung vào điều quan trọng.</p>
      </section>
      <div className="workspace">
        <section className="main-card">
          <div className="card-head">
            <div><span className="section-kicker">BẢN CHÉP TRỰC TIẾP</span><h2>Lời nói &amp; bản dịch</h2></div>
            <span className="live-label"><i className={s.state === 'live' ? 'pulse' : ''} />{s.state === 'live' ? 'LIVE' : 'SONG NGỮ'}</span>
          </div>
          <StatusBar state={s.state} sessionId={s.sessionId} connected={s.connected} />
          <MicMonitor devices={s.devices} selectedDeviceId={s.selectedDeviceId} onSelectDevice={s.selectDevice} state={s.state} micLevel={s.micLevel} isSpeaking={s.isSpeaking} />
          <SystemAudioMonitor {...s.systemAudio} state={s.state} />
          {(s.error || s.micError) && <div className="error-banner" role="alert">{s.error || s.micError}</div>}
          <SubtitleList lines={s.lines} sessionId={s.connected && s.state !== 'closing' ? s.sessionId : ''} onMark={s.markImportant} />
          <Controls state={s.state} onStart={s.start} onPause={s.pause} onResume={s.resume} onSummary={s.requestSummary} onEnd={s.end} />
          <ReplyPanel sessionId={s.sessionId} />
          <p className="privacy">◈ Âm thanh được xử lý trực tiếp cho phiên này.</p>
        </section>
        <SummaryPanel title={s.title} summary={s.summary} actionItems={s.actionItems} notice={s.notice} />
      </div>
      <GlossaryPanel key={`glossary-${dataVersion}`} />
      <SettingsPanel locked={inSession} onServerChange={() => { setSettingsVersion(version => version + 1); reload() }} />
      <HistoryPanel key={`history-${dataVersion}`} refreshKey={`${s.sessionId}:${s.connected}:${s.state === 'closed'}`} />
      <footer><span>LinguaLive · Giao tiếp rõ ràng hơn</span><span>Được thiết kế cho những cuộc trò chuyện có ý nghĩa.</span></footer>
    </main>
  )
}
