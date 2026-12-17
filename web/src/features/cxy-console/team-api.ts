import { api } from '@/lib/api'
import { requireServerSuccess } from '@/lib/server-error-message'

export type Team = { id: number; name: string; created_at: number }
export type Member = {
  id: number
  alias: string
  owner: boolean
  manager: boolean
  self: boolean
  created_at: number
}
export type Invitation = { id: number; created_at: number; expires_at: number }
export type Roster = {
  teams: Team[]
  active: Team | null
  members: Member[]
  invitations: Invitation[]
}
export type TeamResult = {
  team_id: number
  name?: string
  code?: string
  expires_at?: number
}
export type TeamAction =
  | 'create'
  | 'preview'
  | 'join'
  | 'invite'
  | 'rename'
  | 'alias'
  | 'promote'
  | 'demote'
  | 'remove'
  | 'leave'
  | 'close'
  | 'revoke'
export type Change = {
  action: TeamAction
  team_id?: number
  invitation_id?: number
  member_id?: number
  alias?: string
  code?: string
  name?: string
}
type Response<T> = { data: T; success: boolean }
const endpoint = '/api/user/teams'
export async function readTeams(teamId: number, signal?: AbortSignal) {
  const result = await api.get<Response<Roster>>(endpoint, {
    params: { team_id: teamId },
    signal,
    disableDuplicate: true,
  })
  return requireServerSuccess(result.data).data
}
// Invitation codes exist only in this request and in the open, local dialog.
// Do not put them in query keys, router state, or a persistent mutation cache.
export async function changeTeam(input: Change) {
  const result = await api.post<Response<TeamResult>>(endpoint, input)
  return requireServerSuccess(result.data).data
}
