export type AuthMode = 'login' | 'register';
export type EntryRole = 'student' | 'educator';

export function entryRole(search: URLSearchParams): EntryRole {
  return search.get('role') === 'educator' ? 'educator' : 'student';
}

export function authPath(mode: AuthMode, role: EntryRole, current = new URLSearchParams()): string {
  const params = new URLSearchParams(current);
  params.delete('mode');
  params.set('role', mode === 'register' || role === 'student' ? 'parent' : 'educator');
  return `/${mode}?${params}`;
}
