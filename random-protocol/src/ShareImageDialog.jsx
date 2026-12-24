import { useEffect, useState } from 'react'
import Dialog from './Dialog.jsx'
import { drawSquad } from './shareImage.js'

const FILE_NAME = 'random-protocol.png'

export default function ShareImageDialog({ cards, words, t, onClose }) {
  const [picture, setPicture] = useState(null)
  const [state, setState] = useState('working')

  // The squad is painted once, as it was when the dialog opened. A roll that
  // arrives meanwhile would otherwise swap the picture under the pointer.
  useEffect(() => {
    let url = null
    let gone = false
    drawSquad(cards, words).then((blob) => {
      if (gone) return
      url = URL.createObjectURL(blob)
      setPicture({ blob, url })
      setState('ready')
    }).catch(() => { if (!gone) setState('failed') })
    return () => {
      gone = true
      if (url) URL.revokeObjectURL(url)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const file = picture ? new File([picture.blob], FILE_NAME, { type: 'image/png' }) : null
  const canShare = Boolean(file && navigator.canShare?.({ files: [file] }))
  const canCopy = typeof ClipboardItem !== 'undefined' && Boolean(navigator.clipboard?.write)

  const copy = () => navigator.clipboard.write([new ClipboardItem({ 'image/png': picture.blob })])
    .then(() => setState('copied'), () => setState('blocked'))
  // Closing the share sheet rejects as well, and that is not a failure.
  const share = () => navigator.share({ files: [file] }).catch(() => {})

  return (
    <Dialog id="image-title" eyebrow={t.imageButton} title={t.imageTitle} className="image-dialog" onClose={onClose}>
      <p className="name-lead">{t.imageLead}</p>
      <div className="image-preview" aria-busy={state === 'working'}>
        {picture ? <img src={picture.url} alt={t.imageAlt} /> : <span>{state === 'failed' ? t.imageFailed : t.imageWorking}</span>}
      </div>
      <p className="name-hint" role="status">{state === 'blocked' ? t.imageBlocked : ''}</p>
      <div className="name-actions">
        <button type="button" className="copy-button" onClick={onClose}>{t.reportClose}</button>
        {canShare ? <button type="button" className="copy-button" onClick={share}>{t.imageShare}</button> : null}
        {picture ? <a className="copy-button" href={picture.url} download={FILE_NAME}>{t.imageSave}</a> : null}
        {canCopy ? (
          <button type="button" className={`primary-button ${state === 'copied' ? 'copied' : ''}`} disabled={!picture} onClick={copy}>
            {state === 'copied' ? t.copied : t.imageCopy}
          </button>
        ) : null}
      </div>
    </Dialog>
  )
}
