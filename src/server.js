require('dotenv').config();
const express = require('express');
const cors    = require('cors');
const helmet  = require('helmet');
const morgan  = require('morgan');
const rateLimit = require('express-rate-limit');
const path    = require('path');

const connectDB      = require('./config/db');
const errorHandler   = require('./middleware/errorHandler');

const authRoutes     = require('./routes/authRoutes');
const postRoutes     = require('./routes/postRoutes');
const videoRoutes    = require('./routes/videoRoutes');
const feedbackRoutes = require('./routes/feedbackRoutes');
const feedRoutes     = require('./routes/feedRoutes');
const messageRoutes  = require('./routes/messageRoutes');

connectDB();

const app = express();
const isDev = process.env.NODE_ENV !== 'production';

app.set('trust proxy', 1);

// ── Security headers ──────────────────────────────────────────
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));

// ── CORS ──────────────────────────────────────────────────────
app.use(cors({
  origin: process.env.CLIENT_URL || 'http://localhost:3000',
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
}));

// ── Body parser ───────────────────────────────────────────────
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// ── HTTP logger ───────────────────────────────────────────────
if (isDev) app.use(morgan('dev'));

// ── Rate limiters ─────────────────────────────────────────────
// Only apply rate limiting in production.
// In development all requests come from 127.0.0.1 so a shared
// IP-based bucket causes false 429s during normal usage.

const makeLimiter = (opts) => {
  if (isDev) {
    // In dev: return a no-op middleware so nothing is ever blocked
    return (_req, _res, next) => next();
  }
  return rateLimit({
    standardHeaders: true,   // Return `RateLimit-*` headers
    legacyHeaders: false,
    ...opts,
  });
};

// Sensitive endpoints: login / register / forgot-password / google
// Keyed by IP — prevents brute-force / credential stuffing
const sensitiveAuthLimiter = makeLimiter({
  windowMs: 15 * 60 * 1000, // 15 min
  max: 30,                   // 30 attempts per IP per window
  message: { success: false, message: 'Too many attempts. Please wait 15 minutes and try again.' },
});

// Authenticated API calls: /me, /users, /feed, posts, videos, etc.
// Keyed by user ID (from JWT) so one user can't affect another.
// Falls back to IP when user is not yet identified.
const apiLimiter = makeLimiter({
  windowMs: 1 * 60 * 1000,  // 1 min window
  max: 120,                  // 120 req/min per user — plenty for normal use
  keyGenerator: (req) => {
    // Use Bearer token as key so each authenticated user has their own bucket
    const auth = req.headers.authorization;
    if (auth && auth.startsWith('Bearer ')) return auth.split(' ')[1];
    return req.ip;
  },
  message: { success: false, message: 'Too many requests. Please slow down.' },
  skip: (req) => {
    // Never throttle preflight OPTIONS
    return req.method === 'OPTIONS';
  },
});

// Global safety net — very generous, protects against floods
const globalLimiter = makeLimiter({
  windowMs: 1 * 60 * 1000,
  max: 500,
  message: { success: false, message: 'Server is busy. Please try again shortly.' },
});

app.use(globalLimiter);

// ── Static ────────────────────────────────────────────────────
app.use('/uploads', express.static(path.join(__dirname, '..', 'uploads')));

// ── Routes ────────────────────────────────────────────────────

// Sensitive auth routes get the tight limiter
app.use('/api/auth/login',           sensitiveAuthLimiter);
app.use('/api/auth/register',        sensitiveAuthLimiter);
app.use('/api/auth/google',          sensitiveAuthLimiter);
app.use('/api/auth/forgot-password', sensitiveAuthLimiter);
app.use('/api/auth/reset-password',  sensitiveAuthLimiter);

// All other routes get the per-user API limiter
app.use('/api/auth',    apiLimiter, authRoutes);
app.use('/api/posts',   apiLimiter, postRoutes);
app.use('/api/videos',  apiLimiter, videoRoutes);
app.use('/api/feed',     apiLimiter, feedRoutes);
app.use('/api/messages', apiLimiter, messageRoutes);
app.use('/api/events', apiLimiter, require('./routes/eventRoutes'));
app.use('/api',         feedbackRoutes);

// ── Health check ──────────────────────────────────────────────
app.get('/api/health', (req, res) => {
  res.status(200).json({ success: true, message: 'Youth Poetry API is running', timestamp: new Date() });
});

// ── 404 ───────────────────────────────────────────────────────
app.use((req, res) => {
  res.status(404).json({ success: false, message: 'Route not found' });
});

// ── Error handler ─────────────────────────────────────────────
app.use(errorHandler);

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`\n🚀 Youth Poetry Server running on port ${PORT} [${process.env.NODE_ENV || 'development'}]`);
  if (isDev) console.log('   ⚡ Rate limiting DISABLED in development mode');
});

module.exports = app;
