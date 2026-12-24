import { useState } from 'react'

function Choice({ label, options, value, onChange, titles }) {
  return (
    <div className="rule-choice" role="group" aria-label={label}>
      <span className="rule-label">{label}</span>
      <div className="count-buttons">
        {options.map((option, index) => (
          <button
            type="button"
            key={option}
            className={value === index ? 'active' : ''}
            aria-pressed={value === index}
            title={titles?.[index]}
            onClick={() => onChange(index)}
          >
            {option}
          </button>
        ))}
      </div>
    </div>
  )
}

/** What a squad agrees on before it rolls. On a phone it folds away. */
export default function HouseRules({ level, balanced, limit, owned, total, sound, adult, t, onLevel, onBalanced, onLimit, onAgents, onSound }) {
  const [open, setOpen] = useState(false)
  const levelTitles = t.levelTitles.map((title, index) => (adult && index ? `${title}. ${t.levelAdult}` : title))
  return (
    <section className={`house-rules ${open ? 'house-rules-open' : ''}`} data-tour="rules" aria-label={t.houseRules}>
      <button type="button" className="toolbar-button house-rules-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        {t.houseRules}
        <span aria-hidden="true">{open ? '−' : '+'}</span>
      </button>
      <div className="house-rules-body">
        <Choice label={t.difficulty} options={t.levels} titles={levelTitles} value={level} onChange={onLevel} />
        <Choice label={t.rerolls} options={['∞', '1', '2', '3']} titles={t.rerollTitles} value={limit} onChange={onLimit} />
        <button
          type="button"
          className={`toolbar-button rule-toggle ${balanced ? 'active' : ''}`}
          aria-pressed={balanced}
          title={t.balancedTitle}
          onClick={onBalanced}
        >
          {t.balanced}
        </button>
        <button type="button" className="toolbar-button" title={t.agentsTitle} onClick={onAgents}>
          {t.myAgents}
          <span className="rule-count">{owned}/{total}</span>
        </button>
        <button
          type="button"
          className={`toolbar-button rule-toggle ${sound ? 'active' : ''}`}
          aria-pressed={sound}
          title={sound ? t.soundOff : t.soundOn}
          onClick={onSound}
        >
          {t.sound}
        </button>
      </div>
    </section>
  )
}
