// Vercel serverless entry: every /api/* request is rewritten here (see vercel.json).
import mongoose from 'mongoose';
import { createApp } from '../server/src/app.js';

const app = createApp({ serveClient: false });
let connecting = null;

export default async function handler(req, res) {
  if (mongoose.connection.readyState !== 1) {
    if (!process.env.MONGODB_URI) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json');
      return res.end(JSON.stringify({ error: 'MONGODB_URI is not set in the Vercel project settings.' }));
    }
    connecting ??= mongoose
      .connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 8000 })
      .catch((err) => { connecting = null; throw err; });
    try {
      await connecting;
    } catch (err) {
      res.statusCode = 503;
      res.setHeader('Content-Type', 'application/json');
      return res.end(JSON.stringify({ error: `Could not connect to MongoDB: ${err.message}` }));
    }
  }
  return app(req, res);
}
