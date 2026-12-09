import { Link } from 'react-router-dom';
import { uiText } from './i18n';
import { Icon } from './ui';

export function DashboardLink({ to, title, description, icon, tone }) {
  return <Link to={to} className="dashboard-shortcut" data-tone={tone}>
    <Icon name={icon} size={24}/>
    <span><strong>{uiText(title)}</strong>{description && <small>{uiText(description)}</small>}</span>
  </Link>;
}
