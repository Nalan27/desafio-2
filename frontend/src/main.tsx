import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import App from './App';
import './styles.css';

const el = document.getElementById('root');
if (el === null) throw new Error('elemento #root ausente');
createRoot(el).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
