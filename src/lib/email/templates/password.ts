import { emailAction, emailPage } from './layout'

export function passwordEmail(link: string) {
  const subject = 'Choisissez un nouveau mot de passe'
  const once = 'Ce lien ne sert qu’une fois et expire rapidement.'
  const note = 'Vous n’avez rien demandé ? Ignorez cet e-mail : votre mot de passe ne change pas.'
  return {
    subject,
    html: emailPage({
      subject,
      preview: 'Le lien pour retrouver votre compte Whatooz.',
      rows: `<tr><td style="padding:28px 32px 0">
      <h1 style="margin:0 0 12px;font-size:22px;line-height:1.3;letter-spacing:-0.3px">Nouveau mot de passe</h1>
      <p style="margin:0;font-size:15px;line-height:1.6;color:#3f3f46">Choisissez-en un nouveau pour retrouver votre compte.</p>
    </td></tr>
    ${emailAction('Choisir un mot de passe', link, once)}`,
      note,
    }),
    text: `Choisissez un nouveau mot de passe pour votre compte Whatooz : ${link}\n${once}\n\n${note}`,
  }
}
