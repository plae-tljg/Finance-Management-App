import { ScrollViewStyleReset } from 'expo-router/html';
import React from 'react';

// Consume the LAN credential before Expo Router captures the initial URL.
// Cleaning it only in a React effect lets navigation restore the fragment.
const bootstrap = `(() => {
  const token = new URLSearchParams(location.hash.slice(1)).get('token');
  if (!token) return;
  history.replaceState(history.state, '', location.pathname + location.search);
  try { sessionStorage.setItem('finance.lan', token); } catch {}
})();`;

export default function Root({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1, shrink-to-fit=no" />
        <meta name="referrer" content="no-referrer" />
        <title>财务助手 · Web 模式</title>
        <script dangerouslySetInnerHTML={{ __html: bootstrap }} />
        <ScrollViewStyleReset />
      </head>
      <body>{children}</body>
    </html>
  );
}
