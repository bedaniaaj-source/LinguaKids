import { useRef, useState, useSyncExternalStore } from 'react';
import { uiText, useUiLanguage } from './i18n';
import { Button, Notice, useAction } from './ui';

const eventName = 'linguakids:profile-photo';
const acceptedTypes = ['image/jpeg', 'image/png', 'image/webp'];
const maxBytes = 5 * 1024 * 1024;
const photoSize = 192;

function subscribe(update) {
  window.addEventListener(eventName, update);
  window.addEventListener('storage', update);
  return () => {
    window.removeEventListener(eventName, update);
    window.removeEventListener('storage', update);
  };
}

function storageKey(scope, profileId) {
  return `linguakids.photo.${scope}.${profileId}`;
}

function readPhoto(key) {
  try {
    const photo = localStorage.getItem(key);
    return photo?.startsWith('data:image/jpeg;base64,') ? photo : null;
  } catch {
    return null;
  }
}

function useProfilePhoto(scope, profileId) {
  return useSyncExternalStore(subscribe, () => profileId ? readPhoto(storageKey(scope, profileId)) : null,
    () => null);
}

async function preparePhoto(file) {
  if (!acceptedTypes.includes(file.type)) throw new Error(uiText('Choose a JPG, PNG, or WebP image.'));
  if (file.size > maxBytes) throw new Error(uiText('Choose a photo that is 5 MB or smaller.'));

  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode().catch(() => { throw new Error(uiText('This image could not be opened.')); });
    const { naturalWidth: width, naturalHeight: height } = image;
    if (!width || !height || width * height > 30_000_000) {
      throw new Error(uiText('Choose a photo with smaller dimensions.'));
    }
    const canvas = document.createElement('canvas');
    canvas.width = photoSize;
    canvas.height = photoSize;
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) throw new Error(uiText('This image could not be opened.'));
    const side = Math.min(width, height);
    context.fillStyle = '#fff';
    context.fillRect(0, 0, photoSize, photoSize);
    context.drawImage(image, (width - side) / 2, (height - side) / 2, side, side, 0, 0, photoSize, photoSize);
    const photo = canvas.toDataURL('image/jpeg', 0.82);
    if (!photo.startsWith('data:image/jpeg;base64,')) throw new Error(uiText('This image could not be opened.'));
    return photo;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function ProfileAvatar({ scope, profileId, fallback, className = '' }) {
  const photo = useProfilePhoto(scope, profileId);
  return <span className={`profile-avatar ${className}`} aria-hidden="true">
    {photo ? <img src={photo} alt="" draggable={false}/> : fallback}
  </span>;
}

export function ProfilePhotoEditor({ scope, profileId, fallback }) {
  useUiLanguage();
  const photo = useProfilePhoto(scope, profileId);
  const [draft, setDraft] = useState(null);
  const [adultAssisted, setAdultAssisted] = useState(false);
  const [message, setMessage] = useState('');
  const fileInput = useRef(null);
  const action = useAction();
  const child = scope === 'learner';

  function save(value) {
    const key = storageKey(scope, profileId);
    try {
      if (value) localStorage.setItem(key, value);
      else localStorage.removeItem(key);
    } catch {
      throw new Error(uiText('This device could not save the profile photo.'));
    }
    setDraft(null);
    setMessage(uiText(value ? 'Profile photo saved.' : 'Profile photo removed.'));
    window.dispatchEvent(new Event(eventName));
  }

  if (!profileId) return null;
  return <section className="profile-photo-editor">
    <div className="profile-photo-heading">
      {draft ? <span className="profile-avatar profile-photo-preview"><img src={draft} alt={uiText('Photo preview')}/></span>
        : <ProfileAvatar scope={scope} profileId={profileId} fallback={fallback} className="profile-photo-preview"/>}
      <div><h3>{uiText('Profile photo')}</h3>
        <p>{uiText('Saved on this device. JPG, PNG, or WebP up to 5 MB.')}</p></div>
    </div>
    {child && <label className="checkbox profile-photo-consent">
      <input type="checkbox" checked={adultAssisted} disabled={action.busy} onChange={event => {
        setAdultAssisted(event.target.checked);
        if (!event.target.checked) setDraft(null);
      }}/>
      {uiText('I have permission from my parent or guardian to use this photo.')}
    </label>}
    <input ref={fileInput} type="file" accept={acceptedTypes.join(',')} aria-label={uiText('Choose profile image')}
      hidden onChange={event => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = '';
        if (!file || (child && !adultAssisted)) return;
        setDraft(null);
        setMessage('');
        void action.run(async () => setDraft(await preparePhoto(file)));
      }}/>
    <div className="actions profile-photo-actions">
      <Button type="button" variant="secondary" icon="camera" disabled={action.busy || child && !adultAssisted}
        onClick={() => fileInput.current?.click()}>{uiText(photo ? 'Change photo' : 'Choose photo')}</Button>
      {draft && <Button type="button" disabled={action.busy || child && !adultAssisted}
        onClick={() => void action.run(() => save(draft))}>{uiText('Save photo')}</Button>}
      {draft ? <Button type="button" variant="secondary" disabled={action.busy}
        onClick={() => setDraft(null)}>{uiText('Cancel preview')}</Button>
        : photo && <Button type="button" variant="secondary" disabled={action.busy}
          onClick={() => void action.run(() => save(null))}>{uiText('Remove photo')}</Button>}
    </div>
    {action.error && <Notice error>{action.error}</Notice>}
    {message && <span role="status">{message}</span>}
  </section>;
}
