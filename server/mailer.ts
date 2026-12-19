/**
 * Outgoing e-mail for password reset codes, over SMTP (free: a Gmail address with an app password).
 *
 *   SMTP_USER   the sending address, e.g. chesscivilizations@gmail.com
 *   SMTP_PASS   its app password (Google account → Security → App passwords); never the account password
 *   SMTP_HOST   default smtp.gmail.com     SMTP_PORT  default 465 (TLS)
 *   MAIL_FROM   default "Chess Civilizations <SMTP_USER>"
 *
 * Without SMTP_USER and SMTP_PASS there is no mailer and the game falls back to "write to support".
 * Addresses, codes and the SMTP password never reach the log.
 */
import nodemailer from 'nodemailer';

export interface Mail {
  to: string;
  subject: string;
  text: string;
}
export type Mailer = (mail: Mail) => Promise<void>;

export function smtpMailer(env: NodeJS.ProcessEnv): Mailer | undefined {
  const user = env.SMTP_USER?.trim();
  const pass = env.SMTP_PASS?.replace(/\s+/g, '');
  if (!user || !pass) return undefined;
  const port = Number(env.SMTP_PORT) || 465;
  const transport = nodemailer.createTransport({
    host: env.SMTP_HOST?.trim() || 'smtp.gmail.com',
    port,
    secure: port === 465,
    auth: { user, pass },
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 20_000,
  });
  const from = env.MAIL_FROM?.trim() || `Chess Civilizations <${user}>`;
  return async (m) => {
    await transport.sendMail({ from, to: m.to, subject: m.subject, text: m.text });
  };
}

/** The reset e-mail in the player's language. */
export function resetMail(lang: 'tr' | 'en', code: string, minutes: number): Omit<Mail, 'to'> {
  if (lang === 'tr')
    return {
      subject: `Chess Civilizations şifre sıfırlama kodu: ${code}`,
      text: [
        'Merhaba,',
        '',
        `Chess Civilizations hesabının şifresini sıfırlamak için kodun: ${code}`,
        '',
        `Kod ${minutes} dakika geçerlidir. Oyunda "Şifremi unuttum" ekranına bu kodu ve yeni şifreni yaz.`,
        'Bu isteği sen yapmadıysan bu e-postayı yok sayabilirsin; şifren değişmez.',
        '',
        'Kodu kimseyle paylaşma. Biz senden asla şifreni ya da bu kodu istemeyiz.',
        '',
        'Chess Civilizations',
      ].join('\n'),
    };
  return {
    subject: `Chess Civilizations password reset code: ${code}`,
    text: [
      'Hello,',
      '',
      `Your code to reset the password of your Chess Civilizations account: ${code}`,
      '',
      `The code is valid for ${minutes} minutes. Enter it with your new password on the "Forgot password" screen in the game.`,
      "If you did not ask for this, ignore this e-mail; your password stays the same.",
      '',
      'Do not share the code with anyone. We never ask for your password or this code.',
      '',
      'Chess Civilizations',
    ].join('\n'),
  };
}
