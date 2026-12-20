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
import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'

import { useAuthStore } from '@/stores/auth-store'

import { getUserGroups, getUserModels } from '../api'
import { DEFAULT_GROUP } from '../constants'
import {
  getGroupFallback,
  getModelFallback,
  shouldClearModelForGroup,
} from '../lib'
import type { ModelOption, PlaygroundConfig } from '../types'

const noModels: ModelOption[] = []

type UsePlaygroundOptionsParams = {
  requestedModel?: string
  currentGroup: string
  currentModel: string
  updateConfig: <K extends keyof PlaygroundConfig>(
    key: K,
    value: PlaygroundConfig[K]
  ) => void
}

export function usePlaygroundOptions({
  requestedModel,
  currentGroup,
  currentModel,
  updateConfig,
}: UsePlaygroundOptionsParams) {
  const account = useAuthStore((s) => s.auth.user?.id)
  const preferred = useAuthStore((s) => s.auth.user?.group) || DEFAULT_GROUP
  const request = useRef<string | undefined>(undefined)
  const groupQuery = useQuery({
    queryKey: ['playground-groups', account, preferred],
    queryFn: getUserGroups,
    enabled: !!account,
  })
  const groups = groupQuery.isError ? [] : (groupQuery.data ?? [])
  const groupValid = groups.some((g) => g.value === currentGroup)
  const group = groupValid
    ? currentGroup
    : (getGroupFallback(groups, preferred) ?? preferred)
  const modelQuery = useQuery({
    queryKey: ['playground-models', 'chat', account, preferred, group],
    queryFn: () => getUserModels(group),
    enabled: !!account && groups.length > 0,
  })
  // Do not mirror the previous group's results while loading another account or group.
  const available =
    groups.length > 0 && !modelQuery.isError && !!modelQuery.data
  const models = available && modelQuery.data ? modelQuery.data : noModels
  const requestedValid =
    !!requestedModel && models.some((m) => m.value === requestedModel)
  const modelValid = models.some((m) => m.value === currentModel)
  const failed = groupQuery.isError || modelQuery.isError
  const isLoadingModels = groupQuery.isLoading || modelQuery.isLoading
  useEffect(() => {
    if (groups.length && group !== currentGroup) updateConfig('group', group)
  }, [currentGroup, group, groups.length, updateConfig])

  useEffect(() => {
    if (!requestedModel) request.current = undefined
    if (!available || !groupValid) return
    if (
      requestedValid &&
      requestedModel &&
      request.current !== requestedModel
    ) {
      request.current = requestedModel
      if (currentModel !== requestedModel) updateConfig('model', requestedModel)
      return
    }
    const fallback = getModelFallback(models, currentModel)
    if (fallback) updateConfig('model', fallback)
    else if (shouldClearModelForGroup(models, currentModel)) {
      updateConfig('model', '')
    }
  }, [
    available,
    groupValid,
    requestedValid,
    requestedModel,
    currentModel,
    models,
    updateConfig,
  ])

  const switchToDefault =
    available &&
    !failed &&
    !isLoadingModels &&
    groupValid &&
    !models.length &&
    currentGroup !== DEFAULT_GROUP &&
    groups.some((item) => item.value === DEFAULT_GROUP)
      ? () => updateConfig('group', DEFAULT_GROUP)
      : undefined
  function retry() {
    if (groupQuery.isError || !groups.length) void groupQuery.refetch()
    else void modelQuery.refetch()
  }
  return {
    models,
    groups,
    failed,
    retry,
    switchToDefault,
    isLoadingModels,
    ready: groupValid && modelValid && !isLoadingModels && !failed,
    requestUnavailable: !!requestedModel && available && !requestedValid,
  }
}
