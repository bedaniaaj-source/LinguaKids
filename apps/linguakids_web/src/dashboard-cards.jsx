import { Link } from 'react-router-dom';
import { uiText } from './i18n';
import { Icon } from './ui';

export function DashboardLink({ to, title, description, icon, tone }) {
  return <Link to={to} className="dashboard-shortcut" data-tone={tone}>
    <Icon name={icon} size={24}/>
    <span><strong>{uiText(title)}</strong>{description && <small>{uiText(description)}</small>}</span>
  </Link>;
}

export function DashboardButton({ onClick, title, icon, tone }) {
  return <button type="button" className="dashboard-shortcut" data-tone={tone} onClick={onClick}>
    <Icon name={icon} size={24}/>
    <span><strong>{uiText(title)}</strong></span>
  </button>;
}
