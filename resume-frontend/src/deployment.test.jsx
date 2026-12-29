import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { getAPIBaseURL } from './api';
import Login from './components/auth/Login';

describe('Deployment authentication and API origin', () => {
  const originalLocation = window.location;
  const originalGoogleFlag = process.env.REACT_APP_GOOGLE_AUTH_ENABLED;
  const originalTelemetryFlag = process.env.REACT_APP_TELEMETRY_ENABLED;

  beforeEach(() => {
    window.location = { hostname: '34.72.20.9', origin: 'https://34.72.20.9', href: 'https://34.72.20.9/login' };
    process.env.REACT_APP_GOOGLE_AUTH_ENABLED = 'false';
    process.env.REACT_APP_TELEMETRY_ENABLED = 'false';
    global.fetch = jest.fn();
  });

  afterEach(() => {
    window.location = originalLocation;
    if (originalGoogleFlag === undefined) delete process.env.REACT_APP_GOOGLE_AUTH_ENABLED;
    else process.env.REACT_APP_GOOGLE_AUTH_ENABLED = originalGoogleFlag;
    if (originalTelemetryFlag === undefined) delete process.env.REACT_APP_TELEMETRY_ENABLED;
    else process.env.REACT_APP_TELEMETRY_ENABLED = originalTelemetryFlag;
  });

  it.each(['http', 'https'])('uses the current %s deployment origin for API requests', (scheme) => {
    window.location.origin = `${scheme}://34.72.20.9`;
    expect(getAPIBaseURL()).toBe(`${scheme}://34.72.20.9`);
  });

  it.each(['login', 'signup'])('keeps email %s working when Google authentication is disabled', async (mode) => {
    const onLogin = jest.fn();
    const user = { id: 1, email: 'deployment-check@example.invalid', name: 'Deployment Check' };
    fetch.mockResolvedValueOnce({ ok: true, status: 200, headers: {}, json: async () => ({ success: true, user, token: 'unit-test-session' }) });
    render(<MemoryRouter><Login onLogin={onLogin} onClose={jest.fn()} /></MemoryRouter>);
    expect(screen.queryByTestId('google-login')).not.toBeInTheDocument();
    if (mode === 'signup') fireEvent.click(screen.getByRole('button', { name: /^sign up$/i }));
    fireEvent.change(screen.getByPlaceholderText('Enter your email'), { target: { value: user.email } });
    fireEvent.change(screen.getByPlaceholderText('Enter your password'), { target: { value: 'unit-test-password' } });
    if (mode === 'signup') {
      fireEvent.change(screen.getByPlaceholderText('Confirm your password'), { target: { value: 'unit-test-password' } });
      fireEvent.click(screen.getByRole('checkbox', { name: /I agree to the/i }));
    }
    fireEvent.click(screen.getByRole('button', { name: mode === 'signup' ? /^sign up$/i : /^login$/i }));
    await waitFor(() => expect(onLogin).toHaveBeenCalledWith(user, 'unit-test-session'));
    const [requestURL, options] = fetch.mock.calls[0];
    expect(requestURL).toBe(`https://34.72.20.9/api/auth/${mode === 'signup' ? 'register' : 'login'}`);
    const expectedPayload = {
      email: user.email,
      password: 'unit-test-password',
      ...(mode === 'signup' ? { name: user.email } : {}),
    };
    expect(JSON.parse(options.body)).toMatchObject(expectedPayload);
    expect(JSON.parse(options.body)).not.toHaveProperty('plan_preference');
  });
});
