import { openFile as openFileUrl } from '../../utils/fileDownload'
import type { FileManagerState } from './useFileManager'
import { PdfDocumentPreview } from './PdfDocumentPreview'
import { FilePreviewDialog } from './FileManagerPreviewDialog'

/** A PDF read in place, in the planner's dialog: the name on the head band, open and download beside it. */
export function PdfPreviewModal(S: FileManagerState) {
  const { previewFile, setPreviewFile, previewFileUrl, toast, t } = S
  const close = () => setPreviewFile(null)
  const openInTab = () => openFileUrl(previewFile.url, previewFile.original_name).catch(() => toast.error(t('files.openError')))
  return (
    <FilePreviewDialog
      name={previewFile.original_name}
      url={previewFile.url}
      onClose={close}
      onOpenInTab={openInTab}
      t={t}
      width="wide"
      bodyClassName="flex min-h-0 flex-1 flex-col"
      iconClassName="text-danger"
    >
      <PdfDocumentPreview url={previewFileUrl || ''} name={previewFile.original_name} t={t} />
    </FilePreviewDialog>
  )
}
