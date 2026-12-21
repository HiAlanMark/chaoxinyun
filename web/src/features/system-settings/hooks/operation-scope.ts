import { createContext, useContext } from 'react'

import type { OperationPage } from '@/lib/admin-permissions'

export const OperationScope = createContext<OperationPage | undefined>(
  undefined
)
export function useOperationScope() {
  return useContext(OperationScope)
}
