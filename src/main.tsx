import '@fontsource/cairo/400.css';
import '@fontsource/cairo/600.css';
import '@fontsource/cairo/700.css';
import '@fontsource/cairo/800.css';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import './index.css';

// Prevent pinch/gesture zoom & double-tap zoom for native iPhone app feel
['gesturestart', 'gesturechange', 'gestureend'].forEach((e) =>
  document.addEventListener(e, (ev) => ev.preventDefault()),
);
document.addEventListener(
  'touchmove',
  (ev) => {
    if (ev.touches.length > 1) ev.preventDefault();
  },
  { passive: false },
);
let lastTouch = 0;
document.addEventListener(
  'touchend',
  (ev) => {
    const now = Date.now();
    if (now - lastTouch <= 300) ev.preventDefault();
    lastTouch = now;
  },
  { passive: false },
);

registerSW({ immediate: true });

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
);
