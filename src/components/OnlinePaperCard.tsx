import { useState, type ComponentProps } from 'react'
import type { PaperFile } from '../lib/types'
import FilePreviewPortal from './FilePreviewPortal'
import PaperCardEnhanced from './PaperCardEnhanced'

type Props = ComponentProps<typeof PaperCardEnhanced>

// The account-scoped Dashboard snapshot is the sole source of journal metadata.
// A missing match is meaningful; do not fall back to a process-global cache.
export default function OnlinePaperCard({ journalProfile: providedProfile, ...props }: Props) {
  const [previewFile, setPreviewFile] = useState<PaperFile | null>(null)

  const handleOpenStoredFile = (path: string) => {
    const matched = props.paper.files?.find(file => file.p === path)
    setPreviewFile(matched || { n: '附件', p: path, t: '其它' })
  }

  return <>
    <PaperCardEnhanced {...props} journalProfile={providedProfile} onOpenStoredFile={handleOpenStoredFile} />
    <FilePreviewPortal file={previewFile} onClose={() => setPreviewFile(null)} />
  </>
}
