import type { CustomPageMeta } from '../../shared/custom-widgets';

interface PulseEdgeClientConfig {
  basePath?: string;
  hasCustomWidgets?: boolean;
  customPages?: CustomPageMeta[];
}

declare global {
  interface Window {
    __PULSEEDGE_CONFIG__?: PulseEdgeClientConfig;
  }
}

export function getBasePath(): string {
  const raw = window.__PULSEEDGE_CONFIG__?.basePath ?? '';
  if (!raw || raw === '/') {
    return '';
  }
  return raw.replace(/\/+$/, '');
}

export function hasRuntimeCustomWidgets(): boolean {
  return Boolean(window.__PULSEEDGE_CONFIG__?.hasCustomWidgets);
}

export function getRuntimeCustomPages(): CustomPageMeta[] {
  return window.__PULSEEDGE_CONFIG__?.customPages ?? [];
}
