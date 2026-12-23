import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { applyTheme, getInitialThemeForView, parseHashToView } from './utils/theme';
import './index.css';

const initialView = parseHashToView(window.location.hash);
applyTheme(getInitialThemeForView(initialView), false);

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
