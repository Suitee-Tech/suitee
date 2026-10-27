'use client'

import { useRef, useState, type FormEvent } from 'react'
import {
  currentPublicHost,
  currentUtmParams,
  publicSiteApiEndpoint,
} from '@/lib/public-api'
import { ArrowIcon, ShieldIcon } from './icons'

type SubmitState = 'idle' | 'submitting' | 'success' | 'error'

interface LeadFormProps {
  propertyId: string
  siteSlug: string
  propertyTitle: string
}

export function LeadForm({ propertyId, siteSlug, propertyTitle }: LeadFormProps) {
  const formRef = useRef<HTMLFormElement>(null)
  const [state, setState] = useState<SubmitState>('idle')
  const [errorMessage, setErrorMessage] = useState('')

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (state === 'submitting') {
      return
    }

    const form = event.currentTarget
    const data = new FormData(form)
    const payload = {
      property_id: propertyId,
      site_slug: siteSlug,
      name: String(data.get('name') ?? '').trim(),
      email: String(data.get('email') ?? '').trim(),
      phone: String(data.get('phone') ?? '').trim(),
      message: String(data.get('message') ?? '').trim(),
      accepted_contact: data.get('accepted_contact') === 'on',
      website: String(data.get('website') ?? ''),
      ...currentUtmParams(),
    }

    if (!payload.name || !payload.email || !payload.phone) {
      setErrorMessage('Preencha nome, e-mail e telefone para continuar.')
      setState('error')
      return
    }

    if (!payload.accepted_contact) {
      setErrorMessage('É necessário autorizar o contato para enviar a mensagem.')
      setState('error')
      return
    }

    setState('submitting')
    setErrorMessage('')

    try {
      const response = await fetch(publicSiteApiEndpoint('leads'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Site-Host': currentPublicHost(),
        },
        body: JSON.stringify(payload),
        cache: 'no-store',
      })

      if (!response.ok) {
        throw new Error(`lead request failed with ${response.status}`)
      }

      form.reset()
      setState('success')
    } catch {
      setState('error')
      setErrorMessage(
        'Não foi possível enviar agora. Tente novamente ou fale pelo WhatsApp da imobiliária.',
      )
    }
  }

  if (state === 'success') {
    return (
      <div className="lead-success" role="status">
        <span className="lead-success__icon">
          <ArrowIcon width={22} height={22} />
        </span>
        <h2>Mensagem enviada</h2>
        <p>
          A imobiliária recebeu seu interesse em <strong>{propertyTitle}</strong> e vai entrar em
          contato pelos dados informados.
        </p>
        <button type="button" className="button button--ghost" onClick={() => setState('idle')}>
          Enviar outra mensagem
        </button>
      </div>
    )
  }

  return (
    <form ref={formRef} className="lead-form" onSubmit={handleSubmit} noValidate={false}>
      <div className="lead-form__heading">
        <p className="eyebrow">Fale com a imobiliária</p>
        <h2>Tenho interesse neste imóvel</h2>
        <p>Preencha seus dados e receba o atendimento de um corretor.</p>
      </div>

      <div className="field">
        <label htmlFor="lead-name">Nome completo</label>
        <input id="lead-name" name="name" type="text" autoComplete="name" required maxLength={120} />
      </div>

      <div className="lead-form__row">
        <div className="field">
          <label htmlFor="lead-email">E-mail</label>
          <input
            id="lead-email"
            name="email"
            type="email"
            autoComplete="email"
            required
            maxLength={180}
          />
        </div>
        <div className="field">
          <label htmlFor="lead-phone">Telefone / WhatsApp</label>
          <input
            id="lead-phone"
            name="phone"
            type="tel"
            autoComplete="tel"
            required
            maxLength={30}
            placeholder="(00) 00000-0000"
          />
        </div>
      </div>

      <div className="field">
        <label htmlFor="lead-message">Mensagem (opcional)</label>
        <textarea
          id="lead-message"
          name="message"
          rows={4}
          maxLength={1200}
          placeholder="Gostaria de saber mais sobre este imóvel."
        />
      </div>

      <div className="lead-form__honeypot" aria-hidden="true">
        <label htmlFor="lead-website">Não preencha este campo</label>
        <input id="lead-website" name="website" type="text" tabIndex={-1} autoComplete="off" />
      </div>

      <label className="consent">
        <input type="checkbox" name="accepted_contact" required />
        <span>
          Autorizo o contato desta imobiliária por telefone, e-mail ou WhatsApp sobre este imóvel.
        </span>
      </label>

      {state === 'error' ? (
        <p className="form-error" role="alert">
          {errorMessage}
        </p>
      ) : null}

      <button type="submit" className="button button--primary button--block" disabled={state === 'submitting'}>
        {state === 'submitting' ? 'Enviando…' : 'Quero mais informações'}
      </button>

      <p className="lead-form__privacy">
        <ShieldIcon width={15} height={15} />
        Seus dados são enviados apenas para a imobiliária responsável por este anúncio.
      </p>
    </form>
  )
}
