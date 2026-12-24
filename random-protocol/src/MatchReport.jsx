import Dialog from './Dialog.jsx'

/** Who kept their word. Opens for the whole room at once when a match ends. */
export default function MatchReport({ entries, t, onNewMatch, onClose }) {
  const ranked = [...entries].sort((a, b) => b.strikes - a.strikes)
  const most = ranked[0]?.strikes ?? 0
  return (
    <Dialog id="report-title" eyebrow={t.reportEyebrow} title={most ? t.reportTitle : t.reportAllClean} className="report-dialog" onClose={onClose}>
      <ol className="report-list">
        {ranked.map(({ index, name, agent, image, strikes }) => {
          const award = strikes === 0 ? t.reportClean : strikes === most ? t.reportWorst : null
          return (
            <li key={index} className={strikes === 0 ? 'report-clean' : strikes === most ? 'report-worst' : ''}>
              <img src={image} alt="" width="46" height="46" />
              <div>
                <strong>{name}</strong>
                <span>{agent}{award ? <em> · {award}</em> : null}</span>
              </div>
              <span className="report-count" aria-label={(strikes === 1 ? t.strikeOne : t.strikeMany).replace('{n}', strikes)}>{strikes}</span>
            </li>
          )
        })}
      </ol>
      <p className="name-hint">{t.reportHint}</p>
      <div className="name-actions">
        <button type="button" className="copy-button" onClick={onClose}>{t.reportClose}</button>
        <button type="button" className="primary-button" onClick={onNewMatch}>{t.reportNew}</button>
      </div>
    </Dialog>
  )
}
