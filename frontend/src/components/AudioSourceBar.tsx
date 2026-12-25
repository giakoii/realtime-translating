import type { ReactNode } from 'react'

interface AudioSourceBarProps {
  label: string
  /** Name of the device list for assistive technology. */
  selectLabel: string
  value: string
  onChange: (deviceId: string) => void
  disabled: boolean
  level: number
  isSpeaking: boolean
  status: string
  children: ReactNode
}

/** A device list with a level meter; `children` are the options. */
export function AudioSourceBar({ label, selectLabel, value, onChange, disabled, level, isSpeaking, status, children }: AudioSourceBarProps) {
  return (
    <div className="mic-bar">
      <label className="mic-select-wrap">
        <span>{label}</span>
        <select aria-label={selectLabel} value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled}>
          {children}
        </select>
      </label>
      <div className="mic-meter-wrap">
        <div className="mic-meter" role="progressbar" aria-label={`Mức âm lượng: ${label}`} aria-valuenow={level} aria-valuemin={0} aria-valuemax={100}>
          <div className={`mic-meter-fill ${isSpeaking ? 'speaking' : ''}`} style={{ width: `${level}%` }} />
        </div>
        <span className={`mic-hint ${isSpeaking ? 'speaking' : ''}`}>{status}</span>
      </div>
    </div>
  )
}
