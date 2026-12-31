export const MB = 1024 * 1024

/** Formats accepted by the WhatsApp Cloud API, with its size limits. */
export const ACCEPTED_FILES: Record<string, { ext: string; max: number }> = {
  'image/jpeg': { ext: 'jpg', max: 5 * MB },
  'image/png': { ext: 'png', max: 5 * MB },
  'video/mp4': { ext: 'mp4', max: 16 * MB },
  'video/3gpp': { ext: '3gp', max: 16 * MB },
  'audio/mpeg': { ext: 'mp3', max: 16 * MB },
  'audio/ogg': { ext: 'ogg', max: 16 * MB },
  'audio/mp4': { ext: 'm4a', max: 16 * MB },
  'audio/aac': { ext: 'aac', max: 16 * MB },
  'application/pdf': { ext: 'pdf', max: 25 * MB },
  'application/msword': { ext: 'doc', max: 25 * MB },
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': { ext: 'docx', max: 25 * MB },
  'application/vnd.ms-excel': { ext: 'xls', max: 25 * MB },
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': { ext: 'xlsx', max: 25 * MB },
}

export type FileFamily = 'image' | 'video' | 'audio' | 'document'
export const familyOf = (type: string): FileFamily => (/^(image|video|audio)\//.exec(type)?.[1] as FileFamily) ?? 'document'
export const acceptFor = (...families: FileFamily[]) =>
  [...Object.keys(ACCEPTED_FILES).filter((t) => families.includes(familyOf(t))), ...(families.includes('image') ? ['image/webp', 'image/heic'] : [])].join(',')

/** A public file of this organization in our own storage, and nothing else. */
export const isOwnFile = (url: string | null | undefined, organizationId: string) =>
  Boolean(url?.startsWith(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/media/${organizationId}/`)) && !url!.includes('..')
