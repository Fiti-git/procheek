import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Resend } from 'resend';

interface SendArgs {
  to: string;
  subject: string;
  html: string;
  text: string;
  attachments?: Array<{ filename: string; content: Buffer }>;
}

// ---------------------------------------------------------------------------
// Branded email template
//
// Shared, email-client-safe (table-based, inline styles) layout so every
// PROCHECK email looks consistent and on-brand. Colors mirror the app:
//   navy  #0F1E3D  (brand)   orange #FBB601 (accent)   ink #0F1725 (text)
// The logo is served publicly from the frontend; email clients require an
// absolute URL. Falls back gracefully if images are blocked (alt text).
// ---------------------------------------------------------------------------
const NAVY = '#0F1E3D';
const ORANGE = '#FBB601';
const INK = '#0F1725';
const MUTED = '#6E7684';
const BORDER = '#E4E6EA';
const BG = '#F5F6F7';

interface LayoutArgs {
  appUrl: string;
  preheader: string; // hidden inbox-preview snippet
  heading: string;
  // Inner body HTML (paragraphs, button, data blocks).
  body: string;
}

function emailLayout({ appUrl, preheader, heading, body }: LayoutArgs): string {
  const logoUrl = `${appUrl}/images/logo_bg_removed.png`;
  const year = new Date().getFullYear();
  return `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light only">
<title>PROCHECK</title>
</head>
<body style="margin:0;padding:0;background:${BG};">
<span style="display:none!important;visibility:hidden;opacity:0;height:0;width:0;overflow:hidden;mso-hide:all;">${preheader}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${BG};padding:32px 12px;">
  <tr><td align="center">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 1px 3px rgba(15,23,37,0.08),0 8px 24px rgba(15,23,37,0.06);">
      <!-- Header (logo only) -->
      <tr><td style="background:${NAVY};padding:24px 32px;text-align:center;">
        <img src="${logoUrl}" width="84" height="84" alt="PROCHECK Solutions" style="display:inline-block;border:0;background:#ffffff;border-radius:12px;padding:8px;">
      </td></tr>
      <!-- Orange accent -->
      <tr><td style="height:4px;background:${ORANGE};font-size:0;line-height:0;">&nbsp;</td></tr>
      <!-- Body -->
      <tr><td style="padding:40px 40px 8px;">
        <h1 style="margin:0 0 14px;font-family:'Segoe UI',system-ui,-apple-system,sans-serif;font-size:23px;line-height:1.25;color:${NAVY};font-weight:700;">${heading}</h1>
        <div style="font-family:'Segoe UI',system-ui,-apple-system,sans-serif;font-size:15px;line-height:1.65;color:${INK};">
          ${body}
        </div>
      </td></tr>
      <!-- spacer -->
      <tr><td style="height:16px;font-size:0;line-height:0;">&nbsp;</td></tr>
      <!-- Footer -->
      <tr><td style="padding:24px 40px 30px;background:${BG};border-top:1px solid ${BORDER};">
        <p style="margin:0 0 3px;font-family:'Segoe UI',system-ui,-apple-system,sans-serif;font-size:13px;color:${NAVY};font-weight:700;">PROCHECK Solutions</p>
        <p style="margin:0;font-family:'Segoe UI',system-ui,-apple-system,sans-serif;font-size:12px;line-height:1.5;color:${MUTED};">
          Capacitación y cumplimiento STPS · Constancias DC-3<br>
          <a href="${appUrl}" style="color:${MUTED};text-decoration:underline;">procheck.mx</a>
        </p>
        <p style="margin:16px 0 0;font-family:'Segoe UI',system-ui,-apple-system,sans-serif;font-size:11px;line-height:1.5;color:#A0A7B4;">
          Este es un correo automático, por favor no respondas a este mensaje.<br>
          © ${year} PROCHECK Solutions. Todos los derechos reservados.
        </p>
      </td></tr>
    </table>
  </td></tr>
</table>
</body>
</html>`;
}

// Primary call-to-action button (orange on-brand, navy label for contrast).
function emailButton(href: string, label: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 4px;"><tr><td style="border-radius:10px;background:${ORANGE};box-shadow:0 2px 8px rgba(251,182,1,0.35);">
    <a href="${href}" style="display:inline-block;padding:14px 30px;font-family:'Segoe UI',system-ui,-apple-system,sans-serif;font-size:15px;font-weight:700;color:${NAVY};text-decoration:none;border-radius:10px;">${label}&nbsp;&rarr;</a>
  </td></tr></table>`;
}

// Soft grey info box shown under the button (e.g. expiry notice).
function emailNote(innerHtml: string): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:14px 0 0;background:${BG};border-radius:10px;"><tr>
    <td style="padding:14px 18px;font-family:'Segoe UI',system-ui,-apple-system,sans-serif;font-size:13px;line-height:1.55;color:${MUTED};">${innerHtml}</td>
  </tr></table>`;
}

@Injectable()
export class MailService implements OnModuleInit {
  private readonly logger = new Logger(MailService.name);
  private resend: Resend | null = null;
  private from = 'PROCHEECK <onboarding@resend.dev>';
  private appUrl = 'http://localhost:3000';

  constructor(private readonly config: ConfigService) {}

  onModuleInit() {
    const apiKey = this.config.get<string>('RESEND_API_KEY');
    this.from = this.config.get<string>('MAIL_FROM', this.from);
    this.appUrl = this.config.get<string>('APP_URL', this.appUrl);

    if (!apiKey) {
      this.logger.warn('RESEND_API_KEY not configured — emails will only be logged (dev mode).');
      return;
    }
    this.resend = new Resend(apiKey);
  }

  private async send({ to, subject, html, text, attachments }: SendArgs) {
    if (!this.resend) {
      this.logger.log(`[DEV MAIL] To: ${to}`);
      this.logger.log(`[DEV MAIL] Subject: ${subject}`);
      this.logger.log(`[DEV MAIL] Text: ${text.slice(0, 400)}`);
      if (attachments?.length) {
        this.logger.log(`[DEV MAIL] Attachments: ${attachments.map((a) => a.filename).join(', ')}`);
      }
      return;
    }
    const res = await this.resend.emails.send({
      from: this.from,
      to,
      subject,
      html,
      text,
      attachments: attachments?.map((a) => ({
        filename: a.filename,
        content: a.content,
      })),
    });
    if (res.error) {
      this.logger.error(`Resend error: ${JSON.stringify(res.error)}`);
      throw new Error(res.error.message || 'Failed to send email');
    }
    this.logger.log(`Email sent to ${to} (id: ${res.data?.id})`);
  }

  async sendPasswordReset(to: string, resetUrl: string) {
    const subject = 'Restablecer contraseña — PROCHEECK';
    const text =
      `Hola,\n\nRecibimos una solicitud para restablecer tu contraseña.\n\n` +
      `Abre este enlace para elegir una nueva (válido por 1 hora):\n\n${resetUrl}\n\n` +
      `Si no solicitaste este correo, ignóralo. Tu contraseña actual seguirá funcionando.\n\n— PROCHEECK`;
    const html = emailLayout({
      appUrl: this.appUrl,
      preheader: 'Restablece tu contraseña de PROCHECK. El enlace expira en 1 hora.',
      heading: 'Restablece tu contraseña',
      body: `
        <p style="margin:0 0 16px;">Recibimos una solicitud para restablecer la contraseña de tu cuenta PROCHECK. Haz clic en el botón para elegir una nueva.</p>
        ${emailButton(resetUrl, 'Restablecer contraseña')}
        ${emailNote(`<span style="color:${NAVY};font-weight:600;">El enlace expira en 1 hora.</span><br>Si no solicitaste este correo, puedes ignorarlo: tu contraseña actual seguirá funcionando.`)}
      `,
    });
    await this.send({ to, subject, html, text });
  }

  async sendVerification(to: string, name: string, verifyUrl: string) {
    const subject = 'Verifica tu cuenta — PROCHECK';
    const text =
      `Hola ${name},\n\n¡Bienvenido a PROCHECK! Confirma tu correo para activar tu cuenta.\n\n` +
      `Abre este enlace (válido por 24 horas):\n\n${verifyUrl}\n\n` +
      `Al verificar tu cuenta podrás descargar tus certificados DC-3.\n\n— PROCHECK`;
    const html = emailLayout({
      appUrl: this.appUrl,
      preheader: 'Confirma tu correo para activar tu cuenta PROCHECK y descargar tus constancias DC-3.',
      heading: `¡Bienvenido a PROCHECK, ${name}!`,
      body: `
        <p style="margin:0 0 16px;">Gracias por registrarte. Confirma tu correo para activar tu cuenta y poder descargar tus constancias DC-3.</p>
        ${emailButton(verifyUrl, 'Verificar mi cuenta')}
        ${emailNote(`<span style="color:${NAVY};font-weight:600;">El enlace expira en 24 horas.</span>`)}
      `,
    });
    await this.send({ to, subject, html, text });
  }

  async sendInvite(args: {
    to: string;
    firstName: string;
    tempPassword: string;
    invitedByName?: string;
    companyName?: string;
  }) {
    const loginUrl = `${this.appUrl}/login`;
    const subject = 'Bienvenido a PROCHEECK — tu cuenta está lista';
    const text =
      `Hola ${args.firstName},\n\n` +
      `${args.invitedByName ? `${args.invitedByName} te ha` : 'Te hemos'} invitado a PROCHEECK` +
      `${args.companyName ? ` en ${args.companyName}` : ''}.\n\n` +
      `Tu correo: ${args.to}\n` +
      `Contraseña temporal: ${args.tempPassword}\n\n` +
      `Inicia sesión aquí: ${loginUrl}\n\n` +
      `Por seguridad, se te pedirá cambiar tu contraseña al ingresar por primera vez.\n\n— PROCHEECK`;
    const html = emailLayout({
      appUrl: this.appUrl,
      preheader: 'Tu cuenta PROCHECK está lista. Inicia sesión con tu contraseña temporal.',
      heading: `Hola ${args.firstName}, tu cuenta está lista`,
      body: `
        <p style="margin:0 0 16px;">${args.invitedByName ? `${args.invitedByName} te ha` : 'Te hemos'} invitado a PROCHECK${args.companyName ? ` en <strong>${args.companyName}</strong>` : ''}. Usa estos datos para iniciar sesión:</p>
        <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="background:${BG};border:1px solid ${BORDER};border-radius:8px;margin:0 0 20px;">
          <tr><td style="padding:14px 16px;font-family:ui-monospace,'SF Mono',monospace;font-size:14px;color:${INK};">
            <div style="margin-bottom:6px;"><span style="color:${MUTED};">Correo:</span> ${args.to}</div>
            <div><span style="color:${MUTED};">Contraseña temporal:</span> <strong>${args.tempPassword}</strong></div>
          </td></tr>
        </table>
        ${emailButton(loginUrl, 'Iniciar sesión')}
        <p style="margin:16px 0 0;font-size:13px;color:${MUTED};">Por seguridad, se te pedirá cambiar tu contraseña al ingresar por primera vez.</p>
      `,
    });
    await this.send({ to: args.to, subject, html, text });
  }

  async sendCertificateExpiring(args: {
    to: string;
    firstName: string;
    courseTitle: string;
    code: string;
    expiresAt: Date;
    daysLeft: number;
  }) {
    const subject = `Tu certificado vence en ${args.daysLeft} día${args.daysLeft === 1 ? '' : 's'} — ${args.courseTitle}`;
    const expiresStr = args.expiresAt.toISOString().slice(0, 10);
    const dashUrl = `${this.appUrl}/dashboard/employee/certificates`;
    const text =
      `Hola ${args.firstName},\n\n` +
      `Tu certificado del curso "${args.courseTitle}" (${args.code}) vence el ${expiresStr} ` +
      `(${args.daysLeft} día${args.daysLeft === 1 ? '' : 's'}).\n\n` +
      `Para mantener tu cumplimiento NOM/STPS, inicia la recertificación desde tu panel:\n${dashUrl}\n\n— PROCHEECK`;
    const html = emailLayout({
      appUrl: this.appUrl,
      preheader: `Tu constancia de ${args.courseTitle} vence en ${args.daysLeft} día${args.daysLeft === 1 ? '' : 's'}.`,
      heading: `Tu constancia vence pronto`,
      body: `
        <p style="margin:0 0 16px;">Hola <strong>${args.firstName}</strong>, tu constancia del curso <strong>${args.courseTitle}</strong> vence en <strong>${args.daysLeft} día${args.daysLeft === 1 ? '' : 's'}</strong> (${expiresStr}).</p>
        <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="background:#FFF9E5;border-left:4px solid ${ORANGE};border-radius:6px;margin:0 0 20px;">
          <tr><td style="padding:12px 16px;">
            <div style="font-family:'Segoe UI',system-ui,sans-serif;color:${MUTED};font-size:11px;text-transform:uppercase;letter-spacing:0.08em;">Código de la constancia</div>
            <div style="font-family:ui-monospace,'SF Mono',monospace;font-size:16px;margin-top:4px;color:${INK};"><strong>${args.code}</strong></div>
          </td></tr>
        </table>
        <p style="margin:0 0 4px;">Para mantener tu cumplimiento NOM/STPS, inicia la recertificación desde tu panel:</p>
        ${emailButton(dashUrl, 'Ir a mis certificados')}
      `,
    });
    await this.send({ to: args.to, subject, html, text });
  }

  async sendCertificateIssued(args: {
    to: string;
    firstName: string;
    courseTitle: string;
    code: string;
    pdf: Buffer;
  }) {
    const verifyUrl = `${this.appUrl}/certificate-lookup`;
    const subject = `Certificado emitido — ${args.courseTitle}`;
    const text =
      `Hola ${args.firstName},\n\n` +
      `¡Felicidades! Has aprobado el curso "${args.courseTitle}".\n\n` +
      `Tu certificado está adjunto en PDF.\n` +
      `Código de verificación: ${args.code}\n` +
      `Cualquiera puede verificar su autenticidad en: ${verifyUrl}\n\n— PROCHEECK`;
    const html = emailLayout({
      appUrl: this.appUrl,
      preheader: `¡Felicidades! Aprobaste ${args.courseTitle}. Tu constancia DC-3 está adjunta.`,
      heading: `¡Felicidades, ${args.firstName}! 🎉`,
      body: `
        <p style="margin:0 0 16px;">Has aprobado el curso <strong>${args.courseTitle}</strong>. Tu constancia DC-3 está <strong>adjunta a este correo</strong> en formato PDF.</p>
        <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="background:${BG};border:1px solid ${BORDER};border-radius:8px;margin:0 0 20px;">
          <tr><td style="padding:14px 16px;">
            <div style="font-family:'Segoe UI',system-ui,sans-serif;color:${MUTED};font-size:11px;text-transform:uppercase;letter-spacing:0.08em;">Código de verificación</div>
            <div style="font-family:ui-monospace,'SF Mono',monospace;font-size:16px;margin-top:4px;color:${INK};"><strong>${args.code}</strong></div>
          </td></tr>
        </table>
        <p style="margin:0 0 4px;">Cualquier persona puede verificar su autenticidad en línea:</p>
        ${emailButton(verifyUrl, 'Verificar constancia')}
      `,
    });
    await this.send({
      to: args.to,
      subject,
      html,
      text,
      attachments: [{ filename: `certificate-${args.code}.pdf`, content: args.pdf }],
    });
  }
}
