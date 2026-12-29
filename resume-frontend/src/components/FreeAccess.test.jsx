import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { fetchResumeHistoryList } from '../api';
import { useAuth } from '../context/AuthContext';
import { useResume } from '../context/ResumeContext';
import Navigation from './Navigation';
import StepCoverLetter from './StepCoverLetter';

jest.mock('../api', () => ({
  fetchResumeHistoryList: jest.fn(),
  getAPIBaseURL: () => 'https://app.example',
}));
jest.mock('../context/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('../context/ResumeContext', () => ({ useResume: jest.fn() }));

describe('Free access', () => {
  const setData = jest.fn();
  const resume = { name: 'Alex' };

  beforeEach(() => {
    jest.clearAllMocks();
    fetch.mockReset();
    fetchResumeHistoryList.mockReset();
    useAuth.mockReturnValue({
      user: { name: 'Alex' },
      getAuthHeaders: () => ({ Authorization: 'Bearer test-session' }),
    });
    useResume.mockReturnValue({ data: resume, setData });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it.each([
    ['first_party', /cover letter/i],
    ['third_party', /recommendation letter/i],
  ])('generates a %s letter without a subscription lookup', async (letterType, buttonName) => {
    fetchResumeHistoryList.mockResolvedValueOnce({ history: [{ id: 1 }] });
    fetch.mockResolvedValueOnce({ ok: true, json: async () => ({ coverLetter: 'Dear Hiring Team' }) });
    render(<StepCoverLetter />);
    fireEvent.click(screen.getByRole('button', { name: buttonName }));

    await waitFor(() => expect(setData).toHaveBeenCalledWith({
      ...resume,
      coverLetterText: 'Dear Hiring Team',
      coverLetterType: letterType,
    }));
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith('https://app.example/api/cover-letter/generate', expect.objectContaining({
      method: 'POST',
      headers: expect.objectContaining({ Authorization: 'Bearer test-session' }),
    }));
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toMatchObject({ resumeData: resume, letterType });
  });

  it('keeps the sign-in requirement for generating letters', () => {
    useAuth.mockReturnValue({ user: null, getAuthHeaders: () => ({}) });
    render(<StepCoverLetter />);
    fireEvent.click(screen.getByRole('button', { name: /cover letter/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/sign in/i);
    expect(fetchResumeHistoryList).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('asks for a resume first when there is no history', async () => {
    fetchResumeHistoryList.mockResolvedValueOnce({ history: [] });
    render(<StepCoverLetter />);
    fireEvent.click(screen.getByRole('button', { name: /cover letter/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/generate your resume first/i);
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    ['INTEGRATION_UNAVAILABLE', /cover letter/i, 'I am applying'],
    ['LOCAL_OFFLINE', /recommendation letter/i, 'I recommend Alex'],
  ])('offers an editable template on %s without replacing an existing letter', async (code, name, phrase) => {
    jest.spyOn(Storage.prototype, 'getItem').mockReturnValue('Position: Editor\nCompany: Example Co');
    useResume.mockReturnValue({ data: { ...resume, coverLetterText: 'My saved letter' }, setData });
    fetchResumeHistoryList.mockResolvedValue({ history: [{ id: 1 }] });
    fetch.mockResolvedValue({ ok: false, status: 503, json: async () => ({ code }) });
    render(<StepCoverLetter />);
    const generate = screen.getByRole('button', { name });
    fireEvent.click(generate);
    const draft = await screen.findByRole('textbox', { name });
    expect(screen.getByRole('status')).toHaveTextContent(/AI is unavailable.*template/i);
    expect(draft.value).toContain(phrase);
    expect(draft.value).toContain('Editor at Example Co');
    expect(draft.value).toContain('[Hiring manager]');
    fireEvent.change(draft, { target: { value: 'My edited draft' } });
    fireEvent.click(generate);
    await waitFor(() => expect(generate).toBeEnabled());
    expect(draft).toHaveValue('My edited draft');
    expect(screen.getByText('My saved letter')).toBeInTheDocument();
    expect(setData).not.toHaveBeenCalled();

    const { createObjectURL, revokeObjectURL } = URL;
    URL.createObjectURL = jest.fn(() => 'blob:download');
    URL.revokeObjectURL = jest.fn();
    const download = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    try {
      fireEvent.click(screen.getByRole('button', { name: /^Download .*letter$/i }));
      expect(download).toHaveBeenCalledTimes(1);
      const reader = new FileReader();
      reader.readAsText(URL.createObjectURL.mock.calls[0][0]);
      await waitFor(() => expect(reader.result).toBe('My edited draft'));
    } finally {
      URL.createObjectURL = createObjectURL;
      URL.revokeObjectURL = revokeObjectURL;
    }
  });

  it.each([
    [401, 'INTEGRATION_UNAVAILABLE'],
    [403, 'LOCAL_OFFLINE'],
    [429, 'INTEGRATION_UNAVAILABLE'],
    [503, 'OTHER_FAILURE'],
    [0, 'NETWORK_ERROR'],
  ])('does not offer a template for HTTP %i or unrelated failures', async (status, code) => {
    fetchResumeHistoryList.mockResolvedValueOnce({ history: [{ id: 1 }] });
    if (status) fetch.mockResolvedValueOnce({ ok: false, status, json: async () => ({ code }) });
    else fetch.mockRejectedValueOnce(new Error('Network failure'));
    render(<StepCoverLetter />);
    fireEvent.click(screen.getByRole('button', { name: /cover letter/i }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(setData).not.toHaveBeenCalled();
  });

  it('keeps history and applications accessible without billing links on desktop and mobile', () => {
    render(<MemoryRouter><Navigation /></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: /Alex/ }));
    expect(screen.getByRole('menuitem', { name: 'Applications' })).toBeInTheDocument();
    expect(screen.queryByText(/pricing|membership|ads rewards/i)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Toggle menu' }));
    expect(screen.getAllByRole('link', { name: 'Resume History' })).toHaveLength(2);
    expect(screen.queryByText(/pricing|membership|ads rewards/i)).not.toBeInTheDocument();
  });
});
