import React, { useState, useEffect } from 'react';
import { useResume } from '../context/ResumeContext';
import { useAuth } from '../context/AuthContext';
import { fetchResumeHistoryList, getAPIBaseURL } from '../api';
import './StepCoverLetter.css';

function letterTemplate(type, name, position, company) {
  const role = `${position || '[Job title]'} at ${company || '[Company]'}`;
  const candidate = typeof name === 'string' ? name.trim() : '';
  const body = type === 'third_party'
    ? `I recommend ${candidate || '[Candidate name]'} for the role of ${role}.

[Explain how you know the candidate and describe a specific example of their work.]

Sincerely,
[Recommender name and contact details]`
    : `I am applying for the role of ${role}.

[Explain why this role interests you and give a relevant example from your experience.]

Thank you for considering my application.

Sincerely,
${candidate || '[Your name]'}`;
  return `Dear [Hiring manager],\n\n${body}`;
}

const StepCoverLetter = () => {
  const { data: resumeData, setData } = useResume();
  const { getAuthHeaders } = useAuth();
  const [companyName, setCompanyName] = useState('');
  const [position, setPosition] = useState('');
  const [jobDescription, setJobDescription] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState('');
  const [templates, setTemplates] = useState({});

  useEffect(() => {
    // Load job description from localStorage if available
    const savedJobDesc = localStorage.getItem('jobDescription');
    if (savedJobDesc) {
      setJobDescription(savedJobDesc);
      // Try to extract position and company from job description
      const lines = savedJobDesc.split('\n');
      lines.forEach(line => {
        if (line.startsWith('Position:')) {
          setPosition(line.replace('Position:', '').trim());
        }
        if (line.startsWith('Company:')) {
          setCompanyName(line.replace('Company:', '').trim());
        }
      });
    }
  }, []);

  const generateLetter = async (letterType) => {
    const headers = getAuthHeaders();
    if (!headers.Authorization) {
      setError('Please sign in to generate a letter.');
      return;
    }

    try {
      setError('');
      setIsGenerating(true);

      // Ensure the user has at least one generated resume in history
      const historyResponse = await fetchResumeHistoryList().catch((err) => {
        throw new Error(err.message || 'Unable to load resume history.');
      });
      const history = Array.isArray(historyResponse?.history) ? historyResponse.history : [];
      if (!history.length) {
        setError('Please generate your resume first in the builder before creating a cover or recommendation letter.');
        return;
      }

      const response = await fetch(`${getAPIBaseURL()}/api/cover-letter/generate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...headers
        },
        body: JSON.stringify({
          resumeData,
          companyName,
          position,
          jobDescription,
          letterType,
        })
      });

      if (response.status === 503) {
        const reason = await response.json().catch(() => null);
        if (['INTEGRATION_UNAVAILABLE', 'LOCAL_OFFLINE'].includes(reason?.code)) {
          // Keep drafts separate from saved letters and preserve edits across retries.
          setTemplates(prev => ({
            ...prev,
            [letterType]: prev[letterType] ?? letterTemplate(letterType, resumeData.name, position, companyName),
          }));
          return;
        }
      }
      if (!response.ok) {
        throw new Error('Failed to generate cover letter');
      }

      const data = await response.json();
      const text = data.coverLetter;
      if (typeof text !== 'string' || !text.trim()) throw new Error('No letter was returned. Please try again.');
      setData({ ...resumeData, coverLetterText: text, coverLetterType: letterType });
    } catch (err) {
      setError(err.message || 'Failed to generate cover letter');
    } finally {
      setIsGenerating(false);
    }
  };

  const downloadText = (content, filename) => {
    const blob = new Blob([content], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleDownload = () => downloadText(
    `${companyName}\n${new Date().toLocaleDateString()}\n\n${resumeData.coverLetterText}`,
    `Cover_Letter_${companyName.replace(/\s+/g, '_')}_${position.replace(/\s+/g, '_')}.txt`
  );

  return (
    <div className="step-cover-letter">
      <h2>Cover/Recommendation Letter</h2>
      <div className="cover-letter-form">
        <p style={{ marginBottom: '1rem', color: '#4b5563' }}>
          For job-customized letters, first fill the{" "}
          <strong>Job Description (Optional)</strong> section in the builder. We’ll use your
          latest generated resume as the core context and, when available, the job description
          content to customize the letter.
        </p>

        {error && <div role="alert" className="error-message">{error}</div>}

        <div className="letter-actions">
          <button
            onClick={() => generateLetter('first_party')}
            disabled={isGenerating}
            className="generate-button"
          >
            {isGenerating ? 'Generating...' : 'First party Cover Letter'}
          </button>
          <button
            onClick={() => generateLetter('third_party')}
            disabled={isGenerating}
            className="generate-button secondary"
          >
            {isGenerating ? 'Generating...' : '3rd party Recommendation Letter'}
          </button>
        </div>

        {Object.entries(templates).map(([type, text]) => {
          const title = type === 'third_party' ? 'Recommendation letter' : 'Cover letter';
          return (
            <div className="cover-letter-result form-group" key={type}>
              <p role="status">AI is unavailable. Complete the bracketed fields in this template and download your edits before leaving this step.</p>
              <label htmlFor={type}>{title} template</label>
              <textarea
                id={type}
                rows={12}
                value={text}
                onChange={event => {
                  const value = event.target.value;
                  setTemplates(prev => ({ ...prev, [type]: value }));
                }}
              />
              <button
                className="download-button"
                disabled={!text.trim()}
                onClick={() => downloadText(text, `${title.replace(' ', '_')}.txt`)}
              >
                Download {title.toLowerCase()}
              </button>
            </div>
          );
        })}

        {resumeData.coverLetterText && (
          <div className="cover-letter-result">
            <h3>Your Letter</h3>
            <div className="cover-letter-preview">
              <div className="letter-header">
                <p>{companyName}</p>
                <p>{new Date().toLocaleDateString()}</p>
              </div>
              <div className="letter-content">
                {resumeData.coverLetterText.split('\n').map((paragraph, index) => (
                  <p key={index}>{paragraph}</p>
                ))}
              </div>
            </div>
            <div className="letter-actions">
              <button onClick={handleDownload} className="download-button">
                Download as Text
              </button>
              <button
                onClick={() => navigator.clipboard.writeText(resumeData.coverLetterText || '')}
                className="copy-button"
              >
                Copy to Clipboard
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default StepCoverLetter;
