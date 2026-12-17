export const usageRanges = ['today', 'yesterday', 'week', 'month'] as const
type WindowSize = (typeof usageRanges)[number]
export const rangeDays = { today: 1, yesterday: 1, week: 7, month: 30 }
export function rangeFor(preset: WindowSize, now = new Date()) {
  const startTime = new Date(now)
  startTime.setHours(0, 0, 0, 0)
  const endTime =
    preset === 'yesterday' ? new Date(startTime.getTime() - 1) : new Date(now)
  startTime.setDate(
    startTime.getDate() - (preset === 'yesterday' ? 1 : rangeDays[preset] - 1)
  )
  return { startTime, endTime }
}
export function selectedRange(
  filters: { startTime?: Date; endTime?: Date },
  now = new Date()
) {
  if (!filters.startTime || !filters.endTime) return
  const start = filters.startTime.getTime()
  const end = filters.endTime.getTime()
  return usageRanges.find((preset) => {
    const { startTime, endTime } = rangeFor(preset, now)
    return (
      startTime.getTime() === start &&
      Math.abs(endTime.getTime() - end) <
        (preset === 'yesterday' ? 1000 : 60000)
    )
  })
}
