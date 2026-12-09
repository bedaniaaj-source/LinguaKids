import { passwordChecks } from './account-password';
import { uiText } from './i18n';

export function PasswordRequirements({ id, password, confirmation }) {
  const checks = passwordChecks(password).filter((check, index, all) => index < all.length - 1 || !check.met);
  const confirmationStarted = Boolean(confirmation);
  return <div className="password-requirements" id={id}>
    <ul aria-label={uiText('Password requirements')}>
      {checks.map(({ label, met }) => <li key={label} data-met={met}>
        <span aria-hidden="true">{met ? '✓' : '○'}</span>
        <span className="sr-only">{uiText(met ? 'Met' : 'Required')}{' '}</span>{uiText(label)}
      </li>)}
    </ul>
    {confirmationStarted && <p role="status" data-met={password === confirmation}>
      {uiText(password === confirmation ? 'Passwords match.' : 'The passwords do not match.')}
    </p>}
  </div>;
}
