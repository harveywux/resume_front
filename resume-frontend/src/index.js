import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './App.css';
import { GoogleOAuthProvider } from '@react-oauth/google';

const clientId = process.env.REACT_APP_GOOGLE_CLIENT_ID || '978604541120-fmcim15k16vbatesna24ulke8m4buldp.apps.googleusercontent.com';
const googleAuthEnabled = process.env.REACT_APP_GOOGLE_AUTH_ENABLED !== 'false';

const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(
  googleAuthEnabled ? (
    <GoogleOAuthProvider clientId={clientId}>
      <App />
    </GoogleOAuthProvider>
  ) : <App />
);
