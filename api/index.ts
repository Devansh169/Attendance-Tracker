import express from 'express';
import { createApiRouter } from '../server/routes.ts';

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));

// Mount backend API routes for Vercel Serverless Functions
app.use('/api', createApiRouter());

// Catch unknown API routes cleanly as JSON
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

export default app;
