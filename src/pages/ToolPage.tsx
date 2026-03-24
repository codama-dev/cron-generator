import { Check, Clock, Copy, Keyboard, Zap } from 'lucide-react'
import { useCallback, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { ShareModal, isShareDismissed } from '@/components/ShareModal'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { PageHeader } from '@/pages/PageHeader'

// ---- Types ----

type FieldMode = 'every' | 'specific' | 'range' | 'interval'

interface FieldState {
  mode: FieldMode
  specific: number
  rangeFrom: number
  rangeTo: number
  intervalStep: number
  intervalStart: number
}

interface FieldDef {
  label: string
  min: number
  max: number
}

// ---- Constants ----

const FIELD_DEFS: FieldDef[] = [
  { label: 'minute', min: 0, max: 59 },
  { label: 'hour', min: 0, max: 23 },
  { label: 'dayOfMonth', min: 1, max: 31 },
  { label: 'month', min: 1, max: 12 },
  { label: 'dayOfWeek', min: 0, max: 6 },
]

const DOW_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTH_NAMES = [
  '',
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
]

const PRESETS: { labelKey: string; cron: string }[] = [
  { labelKey: 'tool.everyMinute', cron: '* * * * *' },
  { labelKey: 'tool.every5Minutes', cron: '*/5 * * * *' },
  { labelKey: 'tool.everyHour', cron: '0 * * * *' },
  { labelKey: 'tool.daily', cron: '0 0 * * *' },
  { labelKey: 'tool.weeklyMonday', cron: '0 9 * * 1' },
  { labelKey: 'tool.monthly', cron: '0 0 1 * *' },
  { labelKey: 'tool.weekdays', cron: '0 8 * * 1-5' },
]

function defaultField(idx: number): FieldState {
  const def = FIELD_DEFS[idx]
  return {
    mode: 'every',
    specific: def.min,
    rangeFrom: def.min,
    rangeTo: def.max,
    intervalStep: 1,
    intervalStart: def.min,
  }
}

// ---- Cron Logic ----

function fieldToString(f: FieldState): string {
  switch (f.mode) {
    case 'every':
      return '*'
    case 'specific':
      return String(f.specific)
    case 'range':
      return `${f.rangeFrom}-${f.rangeTo}`
    case 'interval':
      if (f.intervalStart === 0 || f.intervalStart === FIELD_DEFS[0].min) {
        return `*/${f.intervalStep}`
      }
      return `${f.intervalStart}/${f.intervalStep}`
  }
}

function buildCron(fields: FieldState[]): string {
  return fields.map(fieldToString).join(' ')
}

function parseCronField(token: string, idx: number): FieldState | null {
  const def = FIELD_DEFS[idx]
  if (token === '*') return { ...defaultField(idx), mode: 'every' }

  // interval: */N or S/N
  const intervalMatch = token.match(/^(\*|(\d+))\/(\d+)$/)
  if (intervalMatch) {
    const start = intervalMatch[1] === '*' ? def.min : Number(intervalMatch[2])
    const step = Number(intervalMatch[3])
    if (start >= def.min && start <= def.max && step >= 1 && step <= def.max) {
      return { ...defaultField(idx), mode: 'interval', intervalStart: start, intervalStep: step }
    }
    return null
  }

  // range: A-B
  const rangeMatch = token.match(/^(\d+)-(\d+)$/)
  if (rangeMatch) {
    const from = Number(rangeMatch[1])
    const to = Number(rangeMatch[2])
    if (from >= def.min && to <= def.max && from <= to) {
      return { ...defaultField(idx), mode: 'range', rangeFrom: from, rangeTo: to }
    }
    return null
  }

  // specific single value
  const num = Number(token)
  if (!Number.isNaN(num) && num >= def.min && num <= def.max) {
    return { ...defaultField(idx), mode: 'specific', specific: num }
  }

  return null
}

function parseCron(expr: string): FieldState[] | null {
  const parts = expr.trim().split(/\s+/)
  if (parts.length !== 5) return null
  const fields: FieldState[] = []
  for (let i = 0; i < 5; i++) {
    const parsed = parseCronField(parts[i], i)
    if (!parsed) return null
    fields.push(parsed)
  }
  return fields
}

function describeCron(expr: string): string {
  const parts = expr.trim().split(/\s+/)
  if (parts.length !== 5) return ''

  const [min, hour, dom, mon, dow] = parts

  // Common patterns
  if (expr === '* * * * *') return 'Every minute'
  if (min.startsWith('*/') && hour === '*' && dom === '*' && mon === '*' && dow === '*') {
    const n = min.slice(2)
    return `Every ${n} minute(s)`
  }
  if (hour.startsWith('*/') && dom === '*' && mon === '*' && dow === '*') {
    const n = hour.slice(2)
    return min === '0'
      ? `Every ${n} hour(s)`
      : `Every ${n} hour(s) at minute ${min}`
  }

  const pieces: string[] = []

  // Time
  if (min !== '*' && hour !== '*') {
    const h = hour.includes('/') || hour.includes('-') ? hour : hour.padStart(2, '0')
    const m = min.includes('/') || min.includes('-') ? min : min.padStart(2, '0')
    if (!hour.includes('/') && !hour.includes('-') && !min.includes('/') && !min.includes('-')) {
      pieces.push(`At ${h}:${m}`)
    } else {
      pieces.push(`Minute ${m}, hour ${h}`)
    }
  } else if (min !== '*') {
    if (min.includes('/')) {
      pieces.push(`Every ${min.split('/')[1]} minute(s)`)
    } else {
      pieces.push(`At minute ${min}`)
    }
    if (hour === '*') pieces.push('of every hour')
  } else if (hour !== '*') {
    if (hour.includes('/')) {
      pieces.push(`Every ${hour.split('/')[1]} hour(s)`)
    } else {
      pieces.push(`At hour ${hour}`)
    }
  }

  // Day of month
  if (dom !== '*') {
    if (dom.includes('-')) pieces.push(`on days ${dom} of the month`)
    else if (dom.includes('/')) pieces.push(`every ${dom.split('/')[1]} day(s) of the month`)
    else pieces.push(`on day ${dom} of the month`)
  }

  // Month
  if (mon !== '*') {
    if (mon.includes('-')) {
      const [from, to] = mon.split('-').map(Number)
      pieces.push(`in ${MONTH_NAMES[from] || from}-${MONTH_NAMES[to] || to}`)
    } else if (mon.includes('/')) {
      pieces.push(`every ${mon.split('/')[1]} month(s)`)
    } else {
      const m = Number(mon)
      pieces.push(`in ${MONTH_NAMES[m] || mon}`)
    }
  }

  // Day of week
  if (dow !== '*') {
    if (dow.includes('-')) {
      const [from, to] = dow.split('-').map(Number)
      pieces.push(`on ${DOW_NAMES[from] || from}-${DOW_NAMES[to] || to}`)
    } else if (dow.includes('/')) {
      pieces.push(`every ${dow.split('/')[1]} day(s) of the week`)
    } else {
      const d = Number(dow)
      pieces.push(`on ${DOW_NAMES[d] || dow}`)
    }
  }

  return pieces.join(' ') || 'Custom schedule'
}

function getNextRuns(expr: string, count: number): Date[] {
  const parts = expr.trim().split(/\s+/)
  if (parts.length !== 5) return []

  const results: Date[] = []
  const now = new Date()
  const candidate = new Date(now)
  candidate.setSeconds(0, 0)
  candidate.setMinutes(candidate.getMinutes() + 1)

  // Limit iterations to avoid infinite loop
  const maxIterations = 525960 // ~1 year of minutes
  let iterations = 0

  while (results.length < count && iterations < maxIterations) {
    if (matchesCron(candidate, parts)) {
      results.push(new Date(candidate))
    }
    candidate.setMinutes(candidate.getMinutes() + 1)
    iterations++
  }

  return results
}

function matchesCron(date: Date, parts: string[]): boolean {
  const values = [
    date.getMinutes(),
    date.getHours(),
    date.getDate(),
    date.getMonth() + 1,
    date.getDay(),
  ]
  for (let i = 0; i < 5; i++) {
    if (!matchesField(values[i], parts[i], FIELD_DEFS[i])) return false
  }
  return true
}

function matchesField(value: number, field: string, def: FieldDef): boolean {
  if (field === '*') return true

  // interval
  const intervalMatch = field.match(/^(\*|(\d+))\/(\d+)$/)
  if (intervalMatch) {
    const start = intervalMatch[1] === '*' ? def.min : Number(intervalMatch[2])
    const step = Number(intervalMatch[3])
    return value >= start && (value - start) % step === 0
  }

  // range
  const rangeMatch = field.match(/^(\d+)-(\d+)$/)
  if (rangeMatch) {
    return value >= Number(rangeMatch[1]) && value <= Number(rangeMatch[2])
  }

  // specific
  return value === Number(field)
}

// ---- Components ----

function CronFieldEditor({
  index,
  field,
  onChange,
}: {
  index: number
  field: FieldState
  onChange: (f: FieldState) => void
}) {
  const { t } = useTranslation()
  const def = FIELD_DEFS[index]

  const options: number[] = []
  for (let i = def.min; i <= def.max; i++) options.push(i)

  const labelForValue = (val: number) => {
    if (index === 4) return `${val} (${DOW_NAMES[val]})`
    if (index === 3 && val >= 1 && val <= 12) return `${val} (${MONTH_NAMES[val]})`
    return String(val)
  }

  return (
    <div className="space-y-3 rounded-lg border bg-card p-4">
      <Label className="font-semibold text-sm">{t(`tool.${def.label}`)}</Label>

      <Select
        value={field.mode}
        onValueChange={(v: string) => onChange({ ...field, mode: v as FieldMode })}
      >
        <SelectTrigger className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="every">{t('tool.every')}</SelectItem>
          <SelectItem value="specific">{t('tool.specific')}</SelectItem>
          <SelectItem value="range">{t('tool.range')}</SelectItem>
          <SelectItem value="interval">{t('tool.interval')}</SelectItem>
        </SelectContent>
      </Select>

      {field.mode === 'specific' && (
        <Select
          value={String(field.specific)}
          onValueChange={v => onChange({ ...field, specific: Number(v) })}
        >
          <SelectTrigger className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {options.map(v => (
              <SelectItem key={v} value={String(v)}>
                {labelForValue(v)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}

      {field.mode === 'range' && (
        <div className="flex items-center gap-2">
          <Select
            value={String(field.rangeFrom)}
            onValueChange={v => onChange({ ...field, rangeFrom: Number(v) })}
          >
            <SelectTrigger className="flex-1">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {options.map(v => (
                <SelectItem key={v} value={String(v)}>
                  {labelForValue(v)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <span className="text-muted-foreground text-sm">-</span>
          <Select
            value={String(field.rangeTo)}
            onValueChange={v => onChange({ ...field, rangeTo: Number(v) })}
          >
            <SelectTrigger className="flex-1">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {options.map(v => (
                <SelectItem key={v} value={String(v)}>
                  {labelForValue(v)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      {field.mode === 'interval' && (
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <span className="shrink-0 text-muted-foreground text-sm">{t('tool.every')}</span>
            <Input
              type="number"
              min={1}
              max={def.max}
              value={field.intervalStep}
              onChange={e => {
                const v = Number(e.target.value)
                if (v >= 1 && v <= def.max) onChange({ ...field, intervalStep: v })
              }}
              className="w-20"
            />
          </div>
          <div className="flex items-center gap-2">
            <span className="shrink-0 text-muted-foreground text-sm">{t('tool.start')}</span>
            <Select
              value={String(field.intervalStart)}
              onValueChange={v => onChange({ ...field, intervalStart: Number(v) })}
            >
              <SelectTrigger className="flex-1">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {options.map(v => (
                  <SelectItem key={v} value={String(v)}>
                    {labelForValue(v)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      )}
    </div>
  )
}

export function ToolPage() {
  const { t } = useTranslation()
  const [fields, setFields] = useState<FieldState[]>(() => Array.from({ length: 5 }, (_, i) => defaultField(i)))
  const [manualInput, setManualInput] = useState('')
  const [manualError, setManualError] = useState(false)
  const [copied, setCopied] = useState(false)
  const [shareOpen, setShareOpen] = useState(false)
  const hasGenerated = useRef(false)

  const cronExpr = useMemo(() => buildCron(fields), [fields])
  const description = useMemo(() => describeCron(cronExpr), [cronExpr])
  const nextRuns = useMemo(() => getNextRuns(cronExpr, 5), [cronExpr])

  const updateField = useCallback((idx: number, f: FieldState) => {
    setFields(prev => {
      const next = [...prev]
      next[idx] = f
      return next
    })
    setManualInput('')
    setManualError(false)
    if (!hasGenerated.current) {
      hasGenerated.current = true
    }
  }, [])

  const handlePreset = useCallback(
    (cron: string) => {
      const parsed = parseCron(cron)
      if (parsed) {
        setFields(parsed)
        setManualInput('')
        setManualError(false)
        if (!hasGenerated.current && !isShareDismissed()) {
          hasGenerated.current = true
          setShareOpen(true)
        }
      }
    },
    []
  )

  const handleManualInput = useCallback(
    (value: string) => {
      setManualInput(value)
      if (!value.trim()) {
        setManualError(false)
        return
      }
      const parsed = parseCron(value)
      if (parsed) {
        setFields(parsed)
        setManualError(false)
        if (!hasGenerated.current && !isShareDismissed()) {
          hasGenerated.current = true
          setShareOpen(true)
        }
      } else {
        setManualError(true)
      }
    },
    []
  )

  const handleCopy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(cronExpr)
      setCopied(true)
      toast.success(t('tool.copiedToClipboard'))
      setTimeout(() => setCopied(false), 2000)
      if (!isShareDismissed()) {
        setShareOpen(true)
      }
    } catch {
      toast.error(t('tool.copyFailed'))
    }
  }, [cronExpr, t])

  return (
    <div className="space-y-8">
      <PageHeader />

      <div className="mx-auto max-w-5xl space-y-6 px-4">
        {/* Presets */}
        <div className="rounded-xl border bg-card p-6 shadow-sm">
          <div className="mb-4 flex items-center gap-2">
            <Zap className="size-5 text-orange-500" aria-hidden />
            <h2 className="font-semibold text-lg">{t('tool.presets')}</h2>
          </div>
          <div className="flex flex-wrap gap-2">
            {PRESETS.map(p => (
              <Button
                key={p.cron}
                variant="outline"
                size="sm"
                onClick={() => handlePreset(p.cron)}
                className="text-sm"
              >
                {t(p.labelKey)}
              </Button>
            ))}
          </div>
        </div>

        {/* Field Editors */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {fields.map((f, i) => (
            <CronFieldEditor
              key={FIELD_DEFS[i].label}
              index={i}
              field={f}
              onChange={updated => updateField(i, updated)}
            />
          ))}
        </div>

        {/* Generated Expression */}
        <div className="rounded-xl border bg-card p-6 shadow-sm">
          <div className="mb-3 flex items-center gap-2">
            <Clock className="size-5 text-orange-500" aria-hidden />
            <h2 className="font-semibold text-lg">{t('tool.expression')}</h2>
          </div>
          <div className="flex items-center gap-3">
            <code
              dir="ltr"
              className="flex-1 rounded-lg bg-muted px-5 py-4 text-center font-mono text-2xl tracking-widest sm:text-3xl"
            >
              {cronExpr}
            </code>
            <Button variant="outline" size="icon" onClick={handleCopy} title={t('tool.copy')}>
              {copied ? (
                <Check className="size-5 text-green-500" aria-hidden />
              ) : (
                <Copy className="size-5" aria-hidden />
              )}
            </Button>
          </div>

          {/* Description */}
          <div className="mt-4">
            <p className="text-muted-foreground text-sm">
              <span className="font-medium">{t('tool.description')}:</span> {description}
            </p>
          </div>

          {/* Next 5 runs */}
          {nextRuns.length > 0 && (
            <div className="mt-4">
              <p className="mb-2 font-medium text-muted-foreground text-sm">
                {t('tool.nextRuns')}:
              </p>
              <ul className="space-y-1">
                {nextRuns.map(d => (
                  <li key={d.toISOString()} className="font-mono text-sm" dir="ltr">
                    {d.toLocaleString(undefined, {
                      weekday: 'short',
                      year: 'numeric',
                      month: 'short',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        {/* Manual Input */}
        <div className="rounded-xl border bg-card p-6 shadow-sm">
          <div className="mb-3 flex items-center gap-2">
            <Keyboard className="size-5 text-orange-500" aria-hidden />
            <h2 className="font-semibold text-lg">{t('tool.manualInput')}</h2>
          </div>
          <Input
            dir="ltr"
            value={manualInput}
            onChange={e => handleManualInput(e.target.value)}
            placeholder={t('tool.manualPlaceholder')}
            className={`font-mono text-lg ${manualError ? 'border-red-500 focus-visible:ring-red-500' : ''}`}
          />
          {manualError && (
            <p className="mt-2 text-red-500 text-sm">{t('tool.invalidExpression')}</p>
          )}
        </div>
      </div>

      <ShareModal open={shareOpen} onOpenChange={setShareOpen} showDismissOption />
    </div>
  )
}
