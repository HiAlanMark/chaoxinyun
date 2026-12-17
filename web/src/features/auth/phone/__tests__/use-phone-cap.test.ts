import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { solvePhoneCap } from '../cap-client'
import { usePhoneCap } from '../use-phone-cap'

vi.mock('../cap-client', () => ({ solvePhoneCap: vi.fn() }))

beforeEach(() => {
  vi.useFakeTimers()
  vi.mocked(solvePhoneCap).mockReset().mockResolvedValue('proof')
})
afterEach(() => {
  vi.useRealTimers()
})

it('expires a grant before server expiry and allows a fresh check', async () => {
  const { result } = renderHook(() => usePhoneCap('login', ''))
  await act(() => result.current.start())
  expect(result.current.state).toBe('verified')
  act(() => {
    vi.advanceTimersByTime(120_000)
  })
  expect(result.current.state).toBe('expired')
  await act(() => result.current.start())
  expect(solvePhoneCap).toHaveBeenCalledTimes(2)
  act(() => {
    expect(result.current.take()).toBe('proof')
    expect(result.current.take()).toBe('')
  })
})

it('checks elapsed time even when background tab timers are suspended', async () => {
  const { result } = renderHook(() => usePhoneCap('register', ''))
  await act(() => result.current.start())
  vi.setSystemTime(Date.now() + 135_000)
  act(() => {
    expect(result.current.take()).toBe('')
  })
  expect(result.current.state).toBe('expired')
})

it('bounds a hung verification and cancels it on unmount', async () => {
  vi.mocked(solvePhoneCap).mockImplementation(() => new Promise(() => {}))
  const { result, unmount } = renderHook(() => usePhoneCap('password', ''))
  act(() => {
    void result.current.start()
    void result.current.start()
  })
  expect(solvePhoneCap).toHaveBeenCalledOnce()
  act(() => {
    vi.advanceTimersByTime(45_000)
  })
  expect(result.current.state).toBe('failed')
  expect(vi.mocked(solvePhoneCap).mock.calls[0][1].aborted).toBe(true)
  act(() => {
    void result.current.start()
  })
  unmount()
  expect(vi.mocked(solvePhoneCap).mock.calls[1][1].aborted).toBe(true)
})
