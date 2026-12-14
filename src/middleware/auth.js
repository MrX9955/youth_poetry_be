const jwt  = require('jsonwebtoken');
const User = require('../models/User');

// ── Simple in-memory user cache ───────────────────────────────
// Stores { user, cachedAt } keyed by userId.
// TTL: 60 seconds — short enough to pick up deactivations quickly,
// long enough to cut DB calls by ~90% on a busy dashboard.
const USER_CACHE     = new Map();
const CACHE_TTL_MS   = 60 * 1000; // 60 s

function getCached(userId) {
  const entry = USER_CACHE.get(userId);
  if (!entry) return null;
  if (Date.now() - entry.cachedAt > CACHE_TTL_MS) {
    USER_CACHE.delete(userId);
    return null;
  }
  return entry.user;
}

function setCache(userId, user) {
  USER_CACHE.set(userId, { user, cachedAt: Date.now() });
  // Prevent unbounded growth — evict oldest entries when cache gets large
  if (USER_CACHE.size > 2000) {
    const firstKey = USER_CACHE.keys().next().value;
    USER_CACHE.delete(firstKey);
  }
}

// ── protect ───────────────────────────────────────────────────
exports.protect = async (req, res, next) => {
  let token;

  if (req.headers.authorization?.startsWith('Bearer ')) {
    token = req.headers.authorization.split(' ')[1];
  }

  if (!token) {
    return res.status(401).json({ success: false, message: 'Not authorized, no token' });
  }

  let decoded;
  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET);
  } catch {
    return res.status(401).json({ success: false, message: 'Token is not valid' });
  }

  // Try cache first
  let user = getCached(decoded.id);

  if (!user) {
    // Cache miss — hit the DB once and cache the result
    user = await User.findById(decoded.id).select('-password');
    if (!user) {
      return res.status(401).json({ success: false, message: 'User not found' });
    }
    setCache(decoded.id, user);
  }

  if (!user.isActive) {
    return res.status(401).json({ success: false, message: 'Account deactivated' });
  }

  req.user = user;
  next();
};

// ── adminOnly ─────────────────────────────────────────────────
exports.adminOnly = (req, res, next) => {
  if (req.user?.role === 'admin') return next();
  return res.status(403).json({ success: false, message: 'Admin access required' });
};

// ── invalidateCache (call after profile updates / deactivation) ──
exports.invalidateUserCache = (userId) => {
  USER_CACHE.delete(userId?.toString());
};
