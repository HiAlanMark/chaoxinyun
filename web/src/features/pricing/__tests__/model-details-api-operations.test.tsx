/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import i18next from 'i18next'
import { afterEach, expect, it, vi } from 'vitest'

import { catalog } from '@/features/chaoxinyun/catalog'
import {
  guideModels,
  modelAPIs,
  modelOperationExample,
  modelOperations,
} from '@/features/chaoxinyun/model-guides'
import zhLocale from '@/i18n/locales/zh.json'

import { ModelDetailsApi } from '../components/model-details-api'
import type { PricingData, PricingModel } from '../types'

vi.mock('@/hooks/use-api-origin', () => ({
  useAPIOrigin: () => 'https://chaoxinyun.com',
}))

const endpointMap: PricingData['supported_endpoint'] = {
  'ark-video-generation': {
    method: 'POST',
    path: '/api/v3/contents/generations/tasks',
  },
  'dashscope-video': {
    method: 'POST',
    path: '/api/v1/services/aigc/video-generation/video-synthesis',
  },
  'minimax-video-v1': {
    method: 'POST',
    path: '/v1/video_generation',
  },
  'minimax-video-v2': {
    method: 'POST',
    path: '/v2/video_generation',
  },
  'openai-video': {
    method: 'POST',
    path: '/v1/videos',
  },
  openai: {
    method: 'POST',
    path: '/v1/chat/completions',
  },
}

function makeModel(
  modelName: string,
  supportedEndpointTypes: string[]
): PricingModel {
  return {
    id: 1,
    model_name: modelName,
    quota_type: 0,
    model_ratio: 1,
    completion_ratio: 1,
    enable_groups: ['default'],
    supported_endpoint_types: supportedEndpointTypes,
  }
}

afterEach(async () => {
  cleanup()
  vi.restoreAllMocks()
  await i18next.changeLanguage('en')
})

it('switches Ark Seedance code examples across task creation, task query, task list, and model queries in all languages without exposing task deletion', async () => {
  const user = userEvent.setup()
  const { container } = render(
    <QueryClientProvider client={new QueryClient()}>
      <ModelDetailsApi
        model={makeModel('doubao-seedance-2.5', [
          'ark-video-generation',
          'openai-video',
        ])}
        endpointMap={endpointMap}
      />
    </QueryClientProvider>
  )

  const operationsGroup = await screen.findByRole('group', {
    name: 'API operations',
  })
  expect(
    within(operationsGroup).getByRole('button', { name: 'Create task' })
  ).toHaveAttribute('aria-pressed', 'true')
  expect(
    within(operationsGroup).queryByRole('button', { name: /delete/i })
  ).toBeNull()

  await user.click(
    within(operationsGroup).getByRole('button', { name: 'Query task' })
  )
  expect(container.textContent).toContain('GET')
  expect(container.textContent).toContain(
    'https://chaoxinyun.com/api/v3/contents/generations/tasks/{task_id}'
  )
  expect(container.textContent).toContain('TASK_ID=')

  await user.click(screen.getByRole('tab', { name: 'Python' }))
  expect(container.textContent).toContain('requests.get(')
  expect(container.textContent).toContain('ARK_API_KEY')

  await user.click(screen.getByRole('tab', { name: 'TypeScript' }))
  expect(container.textContent).toContain('encodeURIComponent(taskId)')

  await user.click(screen.getByRole('tab', { name: 'PowerShell' }))
  expect(container.textContent).toContain('Invoke-RestMethod -Method Get')

  await user.click(
    within(operationsGroup).getByRole('button', { name: 'List tasks' })
  )
  expect(container.textContent).toContain(
    'https://chaoxinyun.com/api/v3/contents/generations/tasks?page_num=1&page_size=20'
  )

  await user.click(
    within(operationsGroup).getByRole('button', { name: 'Query model' })
  )
  expect(container.textContent).toContain(
    'https://chaoxinyun.com/v1/models/doubao-seedance-2.5'
  )

  await user.click(
    within(operationsGroup).getByRole('button', { name: 'List models' })
  )
  expect(container.textContent).toContain('https://chaoxinyun.com/v1/models')
})

it('renders MiniMax v1 query-param task polling and file retrieval plus localized Chinese operation labels', async () => {
  i18next.addResourceBundle(
    'zhCN',
    'translation',
    zhLocale.translation,
    true,
    true
  )
  await act(() => i18next.changeLanguage('zhCN'))
  const user = userEvent.setup()
  const { container } = render(
    <QueryClientProvider client={new QueryClient()}>
      <ModelDetailsApi
        model={makeModel('MiniMax-H3', [
          'minimax-video-v1',
          'minimax-video-v2',
        ])}
        endpointMap={endpointMap}
      />
    </QueryClientProvider>
  )

  const operationsGroup = await screen.findByRole('group', {
    name: '接口操作',
  })
  expect(
    within(operationsGroup).queryByRole('button', { name: /删除/ })
  ).toBeNull()

  await user.click(
    within(operationsGroup).getByRole('button', { name: '查询任务' })
  )
  expect(container.textContent).toContain(
    'https://chaoxinyun.com/v1/query/video_generation?task_id={task_id}'
  )
  expect(container.textContent).toContain(
    '--data-urlencode "task_id=${TASK_ID}"'
  )

  await user.click(
    within(operationsGroup).getByRole('button', { name: '获取下载链接' })
  )
  expect(container.textContent).toContain(
    'https://chaoxinyun.com/v1/files/retrieve?file_id={file_id}'
  )
  await user.click(screen.getByRole('tab', { name: 'Python' }))
  expect(container.textContent).toContain('params={"file_id": file_id}')
})

it('emits pure executable code without comment lines across all operations and languages', () => {
  const models = guideModels(
    catalog([
      makeModel('doubao-seedance-2.5', [
        'ark-video-generation',
        'openai-video',
      ]),
      makeModel('happywan', ['dashscope-video']),
      makeModel('MiniMax-H3', ['minimax-video-v1', 'minimax-video-v2']),
    ])
  )
  for (const entry of models) {
    for (const api of modelAPIs(entry, endpointMap)) {
      for (const op of modelOperations(entry, api)) {
        for (const lang of ['cURL', 'Python', 'Node.js', 'PowerShell']) {
          const snippet = modelOperationExample(
            lang,
            'https://chaoxinyun.com',
            entry,
            api,
            op
          )
          expect(snippet.length).toBeGreaterThan(0)
          for (const line of snippet.split('\n')) {
            const trimmed = line.trimStart()
            expect(trimmed.startsWith('#')).toBe(false)
            expect(trimmed.startsWith('//')).toBe(false)
          }
        }
      }
    }
  }
})
