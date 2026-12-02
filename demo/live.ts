import { useEffect } from 'react';
export function useInboxLive(_id: string | null, onChange: (id: string) => void) {
  useEffect(() => {
    const update = (e: Event) => onChange((e as CustomEvent<string>).detail || '');
    const changed = (e: StorageEvent) => {
      if (e.key === 'relay-demo-v1') onChange(_id || '');
    };
    window.addEventListener('demo-ticket', update);
    window.addEventListener('storage', changed);
    return () => {
      window.removeEventListener('demo-ticket', update);
      window.removeEventListener('storage', changed);
    };
  }, [_id, onChange]);
  return { typingNames: [] as string[], sendTyping: (_active: boolean) => {}, connected: true };
}
