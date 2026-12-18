import { useEffect, useRef, useState, type ComponentProps } from 'react'
import { lookupJournalRanks } from '../lib/journal-rank-client'
import type { JournalProfile } from '../lib/preparation'
import { useAuth } from '../lib/auth'
import { readAcademicRows } from '../lib/academic-account-data'
import { supabase } from '../lib/supabase'
import type { PaperFile } from '../lib/types'
import { deleteStoredFiles, downloadStoredFile, isManagedStoredFile, uploadFile } from '../lib/storage'
import FilePreviewPortal from './FilePreviewPortal'
import PaperFormIntelligent from './PaperFormIntelligent'

type Props = Omit<ComponentProps<typeof PaperFormIntelligent>, 'onUploadFile' | 'onPreviewFile' | 'onDownloadFile' | 'onLookupJournalRanks' | 'journalProfiles'>

function managedPaths(files?: PaperFile[] | null) {
  return (files || []).map(file => file.p).filter((path): path is string => isManagedStoredFile(path))
}

async function cleanupStoredFiles(paths: string[], context: string) {
  try {
    await deleteStoredFiles(paths)
  } catch (error) {
    console.error(`${context}:`, error)
  }
}

export default function PaperForm(props: Props) {
  const { user } = useAuth()
  const [journalProfiles, setJournalProfiles] = useState<JournalProfile[]>([])
  const [previewFile, setPreviewFile] = useState<PaperFile | null>(null)
  const newlyUploadedPaths = useRef(new Set<string>())
  const abandoned = useRef(false)

  useEffect(() => {
    let active = true
    if (!user?.id) return
    void readAcademicRows<JournalProfile>('journal_profiles',user.id)
      .then(data => {
        if (!active) return
        setJournalProfiles(data.sort((a,b)=>(b.updated_at||'').localeCompare(a.updated_at||'')).map(profile => ({
          ...profile,
          third_party_links: Array.isArray(profile.third_party_links) ? profile.third_party_links : [],
          subject_tags: Array.isArray(profile.subject_tags) ? profile.subject_tags : [],
          indexing: Array.isArray(profile.indexing) ? profile.indexing : [],
        })))
      }).catch(error => {if(active)console.error('Load journal profiles for paper form failed:',error)})
    return () => { active = false }
  }, [user?.id])

  const handleUploadFile = async (file: File) => {
    const result = await uploadFile(file)
    if (isManagedStoredFile(result.fileUrl)) {
      if (abandoned.current) await cleanupStoredFiles([result.fileUrl], 'Clean abandoned upload')
      else newlyUploadedPaths.current.add(result.fileUrl)
    }
    return result
  }

  const handleSave: Props['onSave'] = async data => {
    const files = data.files || []
    await props.onSave(data)

    const currentManaged = new Set(managedPaths(files))
    // Removing a reference must not delete a published object: other records,
    // devices or exported backups can refer to the same attachment.
    const obsolete = Array.from(newlyUploadedPaths.current).filter(path => !currentManaged.has(path))
    await cleanupStoredFiles(obsolete, 'Clean removed paper attachments')
    newlyUploadedPaths.current.clear()
  }

  const handleClose = () => {
    abandoned.current = true
    setPreviewFile(null)
    void cleanupStoredFiles(Array.from(newlyUploadedPaths.current), 'Clean unsaved paper attachments')
    props.onClose()
  }

  const handleDelete: Props['onDelete'] = async id => {
    await props.onDelete(id)
    if(!user?.id||!newlyUploadedPaths.current.size)return
    const {data,error}=await supabase.from('papers').select('id').eq('id',id).eq('user_id',user.id).maybeSingle()
    if(!data&&!error)await cleanupStoredFiles(Array.from(newlyUploadedPaths.current), 'Clean only unsaved attachments on paper deletion')
  }

  const handleDownloadFile = async (file: PaperFile) => {
    try {
      await downloadStoredFile(file.p, file.n || 'attachment')
    } catch (error) {
      console.error('Download stored attachment failed:', error)
      throw error
    }
  }

  return <>
    <PaperFormIntelligent
      {...props}
      onSave={handleSave}
      onDelete={handleDelete}
      onClose={handleClose}
      journalProfiles={journalProfiles}
      onUploadFile={handleUploadFile}
      onPreviewFile={setPreviewFile}
      onDownloadFile={handleDownloadFile}
      onLookupJournalRanks={lookupJournalRanks}
    />
    <FilePreviewPortal file={previewFile} onClose={() => setPreviewFile(null)} />
  </>
}
