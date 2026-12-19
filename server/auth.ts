/**
 * What the account shows of its address: the provider's e-mail, masked ("g•••@gmail.com").
 * Sign-in itself is Google's or Apple's (server/oauth.ts); there are no passwords of ours.
 */
export function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!domain) return '•••';
  return `${local.slice(0, 1)}•••@${domain}`;
}
