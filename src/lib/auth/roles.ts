export type OrgRole = 'OWNER' | 'ADMIN' | 'MANAGER' | 'AGENT' | 'VIEWER'

const RANK: Record<OrgRole, number> = { VIEWER: 0, AGENT: 1, MANAGER: 2, ADMIN: 3, OWNER: 4 }

export const hasRole = (role: OrgRole, min: OrgRole) => RANK[role] >= RANK[min]
