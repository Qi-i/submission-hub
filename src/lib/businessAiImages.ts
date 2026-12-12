const imageTypes = new Set(['image/png', 'image/jpeg', 'image/webp'])
const MiB = 1024 * 1024

// Validate the complete request before replacing the selection. An invalid
// addition must not discard screenshots the user has already reviewed.
export function appendBusinessAiImages<T extends {type: string; size: number}>(current: readonly T[], picked: readonly T[]): T[] {
  const next = [...current, ...picked]
  if (next.length > 6 || next.some(file => !imageTypes.has(file.type) || file.size <= 0 || file.size > 3 * MiB) || next.reduce((total, file) => total + file.size, 0) > 6 * MiB) {
    throw new Error('图片最多6张，单张3 MiB，合计6 MiB，仅支持 PNG、JPEG、WebP')
  }
  return next
}
