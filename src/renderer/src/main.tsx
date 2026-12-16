import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import { App } from './components/App';
import { useStore } from './store';

if (window.rout.testMode) {
  // Lets the automated checks drive the UI state.
  (window as unknown as { __rout: typeof useStore }).__rout = useStore;
}

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
