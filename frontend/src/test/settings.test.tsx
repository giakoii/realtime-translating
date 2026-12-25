import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { SettingsPanel } from '../components/SettingsPanel'
import { apiUrl } from '../lib/apiUrl'
import { DEFAULT_SETTINGS, getSettings, parseServer, saveSettings, wsUrl } from '../lib/settings'

beforeEach(() => saveSettings(DEFAULT_SETTINGS))
afterEach(() => { cleanup(); localStorage.clear() })

test('accepts the usual ways to write an address and refuses the rest', () => {
  expect(['localhost:9090', ' ws://localhost:9090/ws/audio ', 'http://localhost:9090/'].map(parseServer))
    .toEqual(Array(3).fill('http://localhost:9090'))
  expect(parseServer('wss://dich.example.com')).toBe('https://dich.example.com')
  expect(['', 'ftp://host', 'http://host/other', 'http://user:pass@host', 'a b'].map(parseServer)).toEqual(Array(5).fill(null))
})

test('a chosen address is used for both the socket and the REST calls', () => {
  expect(apiUrl('/api/glossary')).toBe('/api/glossary')
  saveSettings({ ...DEFAULT_SETTINGS, server: 'https://dich.example.com' })
  expect(wsUrl()).toBe('wss://dich.example.com/ws/audio')
  expect(apiUrl('/api/glossary')).toBe('https://dich.example.com/api/glossary')
})

function open(locked = false) {
  const onServerChange = vi.fn()
  render(<SettingsPanel locked={locked} onServerChange={onServerChange} />)
  fireEvent.click(screen.getByRole('button', { name: 'Mở' }))
  return onServerChange
}

test('saves the pause without reloading and the address with reloading', () => {
  const onServerChange = open()
  fireEvent.change(screen.getByRole('slider'), { target: { value: '500' } })
  fireEvent.click(screen.getByRole('button', { name: 'Lưu' }))
  expect(getSettings()).toEqual({ server: '', pauseMs: 500, provider: '' })
  expect(onServerChange).not.toHaveBeenCalled()

  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'localhost:9090' } })
  fireEvent.click(screen.getByRole('button', { name: 'Lưu' }))
  expect(onServerChange).toHaveBeenCalledTimes(1)
  expect(JSON.parse(localStorage.getItem('lingualive.settings')!)).toEqual({ server: 'http://localhost:9090', pauseMs: 500, provider: '' })

  fireEvent.click(screen.getByRole('button', { name: 'Về mặc định' }))
  expect(getSettings()).toEqual(DEFAULT_SETTINGS)
  expect(screen.getByRole('textbox')).toHaveValue('http://localhost:8080')
})

test('explains a wrong address and keeps the saved one', () => {
  open()
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'http://host/khac' } })
  fireEvent.click(screen.getByRole('button', { name: 'Lưu' }))
  expect(screen.getByRole('alert')).toHaveTextContent('không hợp lệ')
  expect(getSettings().server).toBe('')
})

test('keeps the address fixed during a session', () => {
  open(true)
  expect(screen.getByRole('textbox')).toBeDisabled()
})
