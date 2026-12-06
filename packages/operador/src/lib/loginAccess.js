// Only the isolated read-only build sets the QA flag; ordinary builds keep document/company login.
export function operatorLoginRequest({ sandbox, company, email, cnpj, password }) {
  if (sandbox) {
    const value = String(email || '').trim().toLowerCase()
    if (!/^qa-parking-owner-[ab]@example\.invalid$/.test(value)) {
      throw new Error('Use o e-mail de uma das contas fictícias de estacionamento.')
    }
    return { email: value, password }
  }
  return company ? { email: email.trim(), password } : { cnpj, password }
}

export function canOpenOperatorSession(user, { sandbox, company }) {
  if (sandbox) return user?.user_type === 'operator' &&
    /^qa-parking-owner-[ab]@example\.invalid$/.test(user.email || '')
  return company ? user?.user_type === 'company' : ['operator','admin'].includes(user?.user_type)
}
