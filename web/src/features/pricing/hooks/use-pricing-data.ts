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
import { useMemo } from 'react'

import { useStatus } from '@/hooks/use-status'
import { requireServerSuccess } from '@/lib/server-error-message'
import { useAuthStore } from '@/stores/auth-store'

import { getPricing } from '../api'
import type { ChannelOffer, PricingData, PricingModel } from '../types'

// Validate before publishing data to React Query. A failed or paginated
// response must never take down the market or an open pricing editor.
export function readPricing(response: PricingData): PricingData {
  const result = requireServerSuccess(response)
  const models = result?.data ?? []
  const vendors = result?.vendors ?? []
  if (
    !result?.success ||
    !Array.isArray(models) ||
    !Array.isArray(vendors) ||
    !models.every(
      (model) =>
        typeof model?.model_name === 'string' &&
        (model.vendor_name == null || typeof model.vendor_name === 'string') &&
        (model.supported_endpoint_types == null ||
          (Array.isArray(model.supported_endpoint_types) &&
            model.supported_endpoint_types.every(
              (id: unknown) => typeof id === 'string'
            )))
    ) ||
    !vendors.every((vendor) => typeof vendor?.name === 'string')
  ) {
    throw new Error('Invalid pricing response')
  }
  return { ...result, data: models, vendors }
}

// The offer already carries the viewer's effective multiplier. Applying the
// general user group multiplier here again would discount the quote twice.
export function channelModel(
  model: PricingModel,
  offer: ChannelOffer,
  group: string
): PricingModel {
  const baseGroups = Array.isArray(offer.price.enable_groups)
    ? offer.price.enable_groups
    : []
  return {
    ...offer.price,
    key: model.key,
    vendor_name: model.vendor_name,
    vendor_icon: model.vendor_icon,
    vendor_description: model.vendor_description,
    enable_groups:
      group && !baseGroups.includes(group)
        ? [...baseGroups, group]
        : baseGroups,
    group_ratio: { [group]: offer.ratio },
  }
}

// A single configured route has a deterministic price. Multiple routes
// require a choice, so never present the old group price as a final quote.
export function viewerChannelPrice(
  model: PricingModel,
  group: string
): PricingModel {
  const offers = model.channels
  if (!offers?.some((o) => o.configured)) return model
  if (offers.length > 1) return { ...model, group_ratio: {} }
  return {
    ...model,
    ...channelModel(model, offers[0], group),
    channels: offers,
  }
}

export function usePricingData(enabled = true) {
  const { status } = useStatus()
  const account = useAuthStore((s) => s.auth.user?.id ?? 0)
  const group = useAuthStore((s) => s.auth.user?.group ?? '')

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['pricing', account, group],
    queryFn: async () => readPricing(await getPricing()),
    staleTime: 60 * 1000,
    enabled,
  })

  // Ensure rates never reach zero to prevent division errors
  const priceRate = useMemo(
    () => Math.max((status?.price as number) ?? 1, 0.001),
    [status?.price]
  )
  const usdExchangeRate = useMemo(
    () => Math.max((status?.usd_exchange_rate as number) ?? priceRate, 0.001),
    [status?.usd_exchange_rate, priceRate]
  )

  const trimmedUserGroup = group.trim()
  const activePricingGroup =
    data?.pricing_group?.trim() ||
    (account && trimmedUserGroup ? trimmedUserGroup : 'default')

  const models = useMemo(() => {
    if (!Array.isArray(data?.data)) return []

    const vendorMap = new Map((data.vendors ?? []).map((v) => [v.id, v]))

    return data.data.map((model) => {
      const vendor = model.vendor_id
        ? vendorMap.get(model.vendor_id)
        : undefined
      return viewerChannelPrice(
        {
          ...model,
          key: model.model_name,
          vendor_name: vendor?.name ?? model.vendor_name,
          vendor_icon: vendor?.icon,
          vendor_description: vendor?.description,
          group_ratio: data.group_ratio,
        },
        activePricingGroup
      )
    })
  }, [data, activePricingGroup])

  return {
    models,
    // Older replicas may briefly omit pricing_group during a rolling upgrade.
    pricingGroup: activePricingGroup,
    vendors: data?.vendors ?? [],
    groupRatio: data?.group_ratio ?? {},
    usableGroup: data?.usable_group ?? {},
    endpointMap: data?.supported_endpoint ?? {},
    autoGroups: data?.auto_groups ?? [],
    modelOrder: data?.model_order,
    isLoading,
    error,
    refetch,
    priceRate,
    usdExchangeRate,
  }
}
