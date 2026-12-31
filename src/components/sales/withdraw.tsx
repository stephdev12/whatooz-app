'use client'

import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { Icon } from '@/components/ui/icon'
import { Input } from '@/components/ui/input'
import { Field } from '@/components/ui/label'
import { Segmented } from '@/components/ui/segmented'
import { currencyLabel, formatMoney, formatNumber, formatPhone } from '@/lib/format'
import { notify } from '@/lib/notify'
import { play } from '@/lib/sound'

const MIN = 1000

/** Amount and number, a look back, then done. The same request is never sent twice. */
export function WithdrawDialog({ open, onOpenChange, organizationId, balance, currency, onDone }: { open: boolean; onOpenChange: (open: boolean) => void; organizationId?: string; balance: number; currency?: string | null; onDone: () => Promise<void> }) {
  const [step, setStep] = useState<'form' | 'check' | 'done'>('form')
  const [amount, setAmount] = useState(0)
  const [method, setMethod] = useState('MTN')
  const [phone, setPhone] = useState('')
  const [busy, setBusy] = useState(false)
  const [key, setKey] = useState('')
  useEffect(() => {
    if (!open) return
    setStep('form')
    setAmount(0)
    setKey(crypto.randomUUID())
    setPhone(localStorage.getItem('whatooz:withdraw-phone') ?? '')
  }, [open])

  const digits = phone.replace(/\D/g, '')
  const error = amount > balance ? `Vous avez ${formatMoney(balance, currency)}.` : amount && amount < MIN ? `${formatMoney(MIN, currency)} minimum.` : null
  const ready = amount >= MIN && amount <= balance && digits.length >= 10 && digits.length <= 15

  const send = async () => {
    setBusy(true)
    try {
      const response = await fetch('/api/wallet/withdraw', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-organization-id': organizationId!, 'idempotency-key': key }, body: JSON.stringify({ amount, phone: digits, method }) })
      const data = await response.json().catch(() => null)
      if (!response.ok) throw new Error(data?.error || 'Le retrait n’a pas pu être demandé. Réessayez.')
      localStorage.setItem('whatooz:withdraw-phone', digits)
      play('success')
      setStep('done')
      void onDone()
    } catch (e: any) {
      notify.failed(e.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={step === 'form' ? 'Retirer' : step === 'check' ? 'Tout est juste ?' : 'Retrait demandé'}
      className="max-w-sm"
      footer={
        step === 'form' ? (
          <Button disabled={!ready} onClick={() => setStep('check')} className="w-full">Continuer</Button>
        ) : step === 'check' ? (
          <>
            <Button variant="secondary" onClick={() => setStep('form')}>Modifier</Button>
            <Button loading={busy} onClick={() => void send()} className="flex-1">Retirer {formatMoney(amount, currency)}</Button>
          </>
        ) : (
          <Button onClick={() => onOpenChange(false)} className="w-full">Terminé</Button>
        )
      }
    >
      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={step} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.16, ease: [0.23, 1, 0.32, 1] }}>
          {step === 'form' ? (
            <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); if (ready) setStep('check') }}>
              <div>
                <label className="flex items-baseline justify-center gap-2 rounded-2xl py-3">
                  <input autoFocus aria-label="Montant" inputMode="numeric" autoComplete="off" value={amount ? formatNumber(amount) : ''} onChange={(e) => setAmount(Math.min(Number(e.target.value.replace(/\D/g, '')), 999_999_999))} placeholder="0" size={Math.max(1, formatNumber(amount).length)} className="min-w-[1ch] max-w-[75%] bg-transparent [field-sizing:content] text-right text-[44px] font-semibold leading-none tracking-tight tabular-nums outline-none placeholder:text-muted-foreground/40" />
                  <span className="text-[17px] font-medium text-muted-foreground">{currencyLabel(currency)}</span>
                </label>
                <div className="flex h-8 items-center justify-center text-[13px] text-muted-foreground">
                  {error ? <span role="alert" className="text-destructive">{error}</span> : <button type="button" onClick={() => setAmount(Math.floor(balance))} className="press rounded-full px-3 py-1.5 font-medium hover:bg-muted">Tout retirer, {formatMoney(Math.floor(balance), currency)}</button>}
                </div>
              </div>
              <Segmented label="Opérateur" options={[{ value: 'MTN', label: 'MTN MoMo' }, { value: 'Orange', label: 'Orange Money' }]} value={method} onChange={setMethod} className="w-full [&>*]:flex-1 [&>*]:justify-center" />
              <Field label="Numéro qui reçoit l’argent" hint={digits.length > 0 && digits.length < 10 ? 'Avec l’indicatif du pays, par exemple 237.' : undefined}><Input type="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="237 6 90 00 00 00" /></Field>
            </form>
          ) : step === 'check' ? (
            <dl className="divide-y divide-border text-[14.5px] [&>div]:flex [&>div]:justify-between [&>div]:gap-4 [&>div]:py-3 [&_dd]:font-medium [&_dt]:text-muted-foreground">
              <div><dt>Montant</dt><dd className="tabular-nums">{formatMoney(amount, currency)}</dd></div>
              <div><dt>Vers</dt><dd className="tabular-nums">{formatPhone(digits)}</dd></div>
              <div><dt>Avec</dt><dd>{method === 'MTN' ? 'MTN MoMo' : 'Orange Money'}</dd></div>
              <div><dt>Restera</dt><dd className="tabular-nums">{formatMoney(balance - amount, currency)}</dd></div>
            </dl>
          ) : (
            <div className="flex flex-col items-center py-4 text-center">
              <motion.span initial={{ scale: 0.7, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring', duration: 0.5, bounce: 0.25 }}><Icon name="success" tone="green" size={64} /></motion.span>
              <p className="mt-4 text-[28px] font-semibold leading-none tracking-tight tabular-nums">{formatMoney(amount, currency)}</p>
              <p className="mt-3 max-w-64 text-[14px] leading-relaxed text-muted-foreground">Nous vérifions, puis l’argent part vers {formatPhone(digits)}. Vous suivez l’état ici.</p>
            </div>
          )}
        </motion.div>
      </AnimatePresence>
    </Dialog>
  )
}
