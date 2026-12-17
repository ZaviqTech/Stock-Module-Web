import { useConfigStore, DEFAULT_API_URL } from '@/store/configStore';

export const resolveImageUrl = (url?: string | null): string => {
  if (!url) return '';
  if (
    url.startsWith('http://') || 
    url.startsWith('https://') || 
    url.startsWith('data:') || 
    url.startsWith('blob:')
  ) {
    return url;
  }
  const apiBaseUrl = useConfigStore.getState().apiBaseUrl || DEFAULT_API_URL;
  const origin = apiBaseUrl.replace(/\/api\/?$/, '');
  const cleanPath = url.startsWith('/') ? url : `/${url}`;
  return `${origin}${cleanPath}`;
};
