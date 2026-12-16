// Optional Resend delivery helper for Sable Artist Scout (--send).

export async function sendViaResend({
  apiKey,
  from,
  to,
  subject,
  html,
  text,
  attachments = [],
  fetchImpl = globalThis.fetch,
} = {}) {
  if (!apiKey) throw new Error('RESEND_API_KEY is required when --send is passed.')
  if (!from) throw new Error('Sender address (--from or SCOUT_EMAIL_FROM) is required when --send is passed.')
  if (!to) throw new Error('Recipient address (--to or SCOUT_EMAIL_TO) is required when --send is passed.')

  const res = await fetchImpl('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from,
      to: [to],
      subject,
      html,
      text,
      ...(attachments.length ? { attachments } : {}),
    }),
    signal: AbortSignal.timeout(15000),
  })

  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(err.message || `Resend error ${res.status}`)
  }
  return res.json()
}
