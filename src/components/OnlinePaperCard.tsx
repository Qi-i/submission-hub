import { useState, type ComponentProps } from 'react'
import type { PaperFile } from '../lib/types'
import FilePreviewPortal from './FilePreviewPortal'
import PaperCardEnhanced from './PaperCardEnhanced'

type Props = ComponentProps<typeof PaperCardEnhanced>

// The parent dashboard supplies its owner-scoped journal profile. Never
// fall back to a module-wide cache or request using an unrelated session.
export default function OnlinePaperCard(props: Props) {
  const [previewFile, setPreviewFile] = useState<PaperFile | null>(null)

  const handleOpenStoredFile = (path: string) => {
    const matched = props.paper.files?.find(file => file.p === path)
    setPreviewFile(matched || { n: '附件', p: path, t: '其它' })
  }

  return <>
    <PaperCardEnhanced {...props} onOpenStoredFile={handleOpenStoredFile} />
    <FilePreviewPortal file={previewFile} onClose={() => setPreviewFile(null)} />
  </>
}
