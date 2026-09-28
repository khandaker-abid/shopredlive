'use client';

import { useState } from 'react';
import { Alert, Box, Button, Card, CardContent, Container, TextField, Typography } from '@mui/material';
import ProtectedRoute from '../../components/ProtectedRoute';
import { useAuth } from '../../context/AuthContext';

function VerifyEmailContent() {
  const { user, login } = useAuth();
  const [token, setToken] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const call = async (method, body) => {
    setLoading(true);
    setError('');
    setMessage('');
    try {
      const response = await fetch('/api/auth/verify-email', {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Request failed');
      return data;
    } catch (err) {
      setError(err.message || 'Request failed');
      return null;
    } finally {
      setLoading(false);
    }
  };

  const resend = async () => {
    const data = await call('POST');
    if (data) setMessage(data.isVerifiedStudent ? 'Your email is already verified.' : 'A new code was sent to your email.');
  };

  const submit = async () => {
    const data = await call('PATCH', { token });
    if (data?.isVerifiedStudent) {
      login({ ...user, isVerifiedStudent: true });
      setMessage('Verified! Your profile now shows the Stony Brook student badge.');
    }
  };

  return (
    <Box sx={{ minHeight: '100vh', display: 'grid', placeItems: 'center', p: 2 }}>
      <Container maxWidth="sm">
        <Card>
          <CardContent sx={{ p: 4 }}>
            <Typography variant="h4" sx={{ fontWeight: 800, mb: 1 }}>
              Verify Student Email
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
              Enter the code sent to your Stony Brook email to get the verified student badge.
            </Typography>

            {error ? <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert> : null}
            {message ? <Alert severity="success" sx={{ mb: 2 }}>{message}</Alert> : null}

            <TextField label="Verification code" fullWidth value={token} onChange={(e) => setToken(e.target.value)} sx={{ mb: 2 }} />
            <Button variant="contained" fullWidth disabled={!token || loading} onClick={submit} sx={{ mb: 1 }}>
              {loading ? 'Checking...' : 'Verify'}
            </Button>
            <Button fullWidth disabled={loading} onClick={resend}>
              Send a new code
            </Button>
          </CardContent>
        </Card>
      </Container>
    </Box>
  );
}

export default function VerifyEmailPage() {
  return (
    <ProtectedRoute>
      <VerifyEmailContent />
    </ProtectedRoute>
  );
}
