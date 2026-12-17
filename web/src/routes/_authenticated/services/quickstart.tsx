import { createFileRoute, redirect } from '@tanstack/react-router'

export const Route = createFileRoute('/_authenticated/services/quickstart')({
  beforeLoad: () => {
    throw redirect({
      to: '/guide/$topic',
      params: { topic: 'quickstart' },
      replace: true,
    })
  },
})
