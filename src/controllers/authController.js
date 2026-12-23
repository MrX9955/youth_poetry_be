const User = require('../models/User');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const { OAuth2Client } = require('google-auth-library');
const nodemailer = require('nodemailer');
const { uploadToCloudinary } = require('../config/cloudinary');
const { invalidateUserCache } = require('../middleware/auth');

const googleClient = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);

// ── In-memory OTP store ────────────────────────────────────────
// { email: { otp, expiresAt, verified } }
const otpStore = new Map();

const getTransporter = () => nodemailer.createTransport({
  host: process.env.EMAIL_HOST,
  port: Number(process.env.EMAIL_PORT) || 587,
  secure: false,
  auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASS },
});

// @route  POST /api/auth/send-otp
exports.sendOtp = async (req, res, next) => {
  try {
    const { email } = req.body;
    if (!email || !/\S+@\S+\.\S+/.test(email)) {
      return res.status(400).json({ success: false, message: 'Valid email is required' });
    }

    const existing = await User.findOne({ email });
    if (existing) {
      return res.status(400).json({ success: false, message: 'Email already registered' });
    }

    const otp = Math.floor(100000 + Math.random() * 900000).toString(); // 6-digit
    const expiresAt = Date.now() + 10 * 60 * 1000; // 10 minutes

    otpStore.set(email, { otp, expiresAt, verified: false });

    const transporter = getTransporter();
    await transporter.sendMail({
      from: `"Youth Poetry" <${process.env.EMAIL_USER}>`,
      to: email,
      subject: 'Youth Poetry — Email Verification OTP',
      html: `
        <div style="font-family:Inter,sans-serif;max-width:480px;margin:0 auto;background:#0d0b1a;border-radius:16px;padding:36px;color:#fff;">
          <h2 style="font-family:Georgia,serif;color:#c9a84c;margin-bottom:8px;">Youth Poetry 🪶</h2>
          <p style="color:rgba(255,255,255,0.7);margin-bottom:28px;">Use the OTP below to verify your email address. It expires in <strong>10 minutes</strong>.</p>
          <div style="background:rgba(255,255,255,0.08);border:1px solid rgba(201,168,76,0.3);border-radius:12px;padding:24px;text-align:center;margin-bottom:24px;">
            <span style="font-size:36px;font-weight:700;letter-spacing:12px;color:#c9a84c;">${otp}</span>
          </div>
          <p style="color:rgba(255,255,255,0.4);font-size:12px;">If you didn't request this, ignore this email.</p>
        </div>
      `,
    });

    res.status(200).json({ success: true, message: 'OTP sent to your email' });
  } catch (err) {
    next(err);
  }
};

// @route  POST /api/auth/verify-otp
exports.verifyOtp = async (req, res, next) => {
  try {
    const { email, otp } = req.body;
    if (!email || !otp) {
      return res.status(400).json({ success: false, message: 'Email and OTP are required' });
    }

    const record = otpStore.get(email);

    if (!record) {
      return res.status(400).json({ success: false, message: 'OTP not found. Please request a new one.' });
    }
    if (Date.now() > record.expiresAt) {
      otpStore.delete(email);
      return res.status(400).json({ success: false, message: 'OTP expired. Please request a new one.' });
    }
    if (record.otp !== otp.toString()) {
      return res.status(400).json({ success: false, message: 'Invalid OTP. Please try again.' });
    }

    // Mark as verified
    otpStore.set(email, { ...record, verified: true });

    res.status(200).json({ success: true, message: 'Email verified successfully' });
  } catch (err) {
    next(err);
  }
};

// Generate JWT
const generateToken = (id) => {
  return jwt.sign({ id }, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRE || '7d' });
};

// Send token response
const sendTokenResponse = (user, statusCode, res) => {
  const token = generateToken(user._id);
  res.status(statusCode).json({
    success: true,
    token,
    user: {
      _id: user._id,
      firstName: user.firstName,
      middleName: user.middleName,
      lastName: user.lastName,
      email: user.email,
      penName: user.penName,
      avatar: user.avatar,
      role: user.role,
      isGoogleUser: user.isGoogleUser,
      isVerified: user.isVerified,
    },
  });
};

// @route  POST /api/auth/register
exports.register = async (req, res, next) => {
  try {
    const { firstName, middleName, lastName, email, password, penName, mobile, gender } = req.body;

    if (!firstName || !lastName || !email || !password) {
      return res.status(400).json({ success: false, message: 'Please fill all required fields' });
    }

    // Check OTP was verified
    const otpRecord = otpStore.get(email);
    if (!otpRecord || !otpRecord.verified) {
      return res.status(400).json({ success: false, message: 'Email not verified. Please verify your email with OTP first.' });
    }

    const existingUser = await User.findOne({ email });
    if (existingUser) {
      return res.status(400).json({ success: false, message: 'Email already registered' });
    }

    const userData = { firstName, middleName, lastName, email, password, penName, mobile, gender };

    const user = await User.create(userData);

    // Clear OTP after successful registration
    otpStore.delete(email);

    sendTokenResponse(user, 201, res);
  } catch (err) {
    console.error('Register error:', err.message, err.stack);
    next(err);
  }
};

// @route  POST /api/auth/login
exports.login = async (req, res, next) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ success: false, message: 'Please provide email and password' });
    }

    const user = await User.findOne({ email }).select('+password');
    if (!user) {
      return res.status(401).json({ success: false, message: 'Invalid credentials' });
    }

    if (user.isGoogleUser && !user.password) {
      return res.status(400).json({ success: false, message: 'This account uses Google Sign-In. Please use Google to login.' });
    }

    const isMatch = await user.matchPassword(password);
    if (!isMatch) {
      return res.status(401).json({ success: false, message: 'Invalid credentials' });
    }

    if (!user.isActive) {
      return res.status(403).json({ success: false, message: 'Account deactivated. Contact support.' });
    }

    sendTokenResponse(user, 200, res);
  } catch (err) {
    next(err);
  }
};

// @route  POST /api/auth/google        — LOGIN only (account must exist)
exports.googleLogin = async (req, res, next) => {
  try {
    const { credential } = req.body;
    if (!credential) {
      return res.status(400).json({ success: false, message: 'Google credential required' });
    }

    const ticket = await googleClient.verifyIdToken({
      idToken: credential,
      audience: process.env.GOOGLE_CLIENT_ID,
    });

    const payload = ticket.getPayload();
    const { sub: googleId, email, given_name, family_name, picture } = payload;

    let user = await User.findOne({ $or: [{ googleId }, { email }] });

    if (!user) {
      return res.status(403).json({
        success: false,
        message: 'No account found. Please sign up first using the Sign Up page.',
      });
    }

    // Link Google to existing email account if not already linked
    if (!user.googleId) {
      user.googleId = googleId;
      user.isGoogleUser = true;
      if (picture && !user.avatar) user.avatar = picture;
      await user.save();
    }

    sendTokenResponse(user, 200, res);
  } catch (err) {
    next(err);
  }
};

// @route  POST /api/auth/google-signup — SIGNUP only (creates new account)
exports.googleSignup = async (req, res, next) => {
  try {
    const { credential } = req.body;
    if (!credential) {
      return res.status(400).json({ success: false, message: 'Google credential required' });
    }

    const ticket = await googleClient.verifyIdToken({
      idToken: credential,
      audience: process.env.GOOGLE_CLIENT_ID,
    });

    const payload = ticket.getPayload();
    const { sub: googleId, email, given_name, family_name, picture } = payload;

    // If account already exists just log them in
    let user = await User.findOne({ $or: [{ googleId }, { email }] });

    if (user) {
      // Link Google if not already
      if (!user.googleId) {
        user.googleId = googleId;
        user.isGoogleUser = true;
        if (picture && !user.avatar) user.avatar = picture;
        await user.save();
      }
      return sendTokenResponse(user, 200, res);
    }

    // Create new account
    user = await User.create({
      googleId,
      email,
      firstName: given_name || email.split('@')[0] || 'Poet',
      lastName:  family_name || '.',
      avatar:    picture || '',
      isGoogleUser: true,
      isVerified:   true,
    });

    sendTokenResponse(user, 201, res);
  } catch (err) {
    next(err);
  }
};

// @route  GET /api/auth/me
exports.getMe = async (req, res, next) => {
  try {
    const user = await User.findById(req.user._id);
    res.status(200).json({ success: true, user });
  } catch (err) {
    next(err);
  }
};

// @route  PUT /api/auth/profile
exports.updateProfile = async (req, res, next) => {
  try {
    const { firstName, middleName, lastName, penName, mobile, gender } = req.body;
    const updates = { firstName, middleName, lastName, penName, mobile, gender };

    if (req.file) {
      const result = await uploadToCloudinary(req.file.buffer, {
        folder: 'youth_poetry/avatars',
      });
      updates.avatar = result.secure_url;
    }

    // Remove undefined fields
    Object.keys(updates).forEach((k) => updates[k] === undefined && delete updates[k]);

    const user = await User.findByIdAndUpdate(req.user._id, updates, { new: true, runValidators: true });
    invalidateUserCache(req.user._id);
    res.status(200).json({ success: true, user });
  } catch (err) {
    next(err);
  }
};

// @route  POST /api/auth/forgot-password
exports.forgotPassword = async (req, res, next) => {
  try {
    const user = await User.findOne({ email: req.body.email });
    if (!user) {
      return res.status(404).json({ success: false, message: 'No user with that email' });
    }

    const resetToken = crypto.randomBytes(32).toString('hex');
    user.resetPasswordToken = crypto.createHash('sha256').update(resetToken).digest('hex');
    user.resetPasswordExpire = Date.now() + 15 * 60 * 1000; // 15 minutes
    await user.save({ validateBeforeSave: false });

    const resetUrl = `${process.env.CLIENT_URL}/reset-password/${resetToken}`;

    try {
      const transporter = nodemailer.createTransport({
        host: process.env.EMAIL_HOST,
        port: process.env.EMAIL_PORT,
        auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASS },
      });

      await transporter.sendMail({
        from: `"Youth Poetry" <${process.env.EMAIL_USER}>`,
        to: user.email,
        subject: 'Youth Poetry - Password Reset',
        html: `<p>You requested a password reset.</p><p>Click <a href="${resetUrl}">here</a> to reset (valid 15 min).</p>`,
      });

      res.status(200).json({ success: true, message: 'Password reset email sent' });
    } catch (emailErr) {
      user.resetPasswordToken = undefined;
      user.resetPasswordExpire = undefined;
      await user.save({ validateBeforeSave: false });
      return res.status(500).json({ success: false, message: 'Email could not be sent' });
    }
  } catch (err) {
    next(err);
  }
};

// @route  PUT /api/auth/reset-password/:token
exports.resetPassword = async (req, res, next) => {
  try {
    const hashedToken = crypto.createHash('sha256').update(req.params.token).digest('hex');
    const user = await User.findOne({
      resetPasswordToken: hashedToken,
      resetPasswordExpire: { $gt: Date.now() },
    });

    if (!user) {
      return res.status(400).json({ success: false, message: 'Invalid or expired reset token' });
    }

    user.password = req.body.password;
    user.resetPasswordToken = undefined;
    user.resetPasswordExpire = undefined;
    await user.save();

    sendTokenResponse(user, 200, res);
  } catch (err) {
    next(err);
  }
};

// @route  GET /api/auth/profile/:id  — public user profile + their posts
exports.getUserProfile = async (req, res, next) => {
  try {
    const target = await User.findById(req.params.id)
      .select('firstName lastName penName avatar followers following createdAt');
    if (!target) return res.status(404).json({ success: false, message: 'User not found' });

    const Post  = require('../models/Post');
    const Video = require('../models/Video');

    // All post types visible on profile (including PDF)
    const continuousPosts = require('../models/continuousPosts');
    const rows = await Post.find({ author: req.params.id, isPublished: true })
      .select('author type title content fileUrl thumbnail tags likes views createdAt')
      .sort({ createdAt: -1 }).lean();
    const posts = await continuousPosts(rows);

    const videos = await Video.find({ author: req.params.id, isPublished: true })
      .select('title description videoUrl thumbnail tags likes views createdAt')
      .sort({ createdAt: -1 });

    const isFollowing = req.user
      ? (await require('../models/User').findById(req.user._id).select('following'))
          .following.map(id => id.toString()).includes(req.params.id)
      : false;

    res.status(200).json({
      success: true,
      user: {
        _id:           target._id,
        firstName:     target.firstName,
        lastName:      target.lastName,
        penName:       target.penName,
        avatar:        target.avatar,
        followersCount: target.followers.length,
        followingCount: target.following.length,
        joinedAt:      target.createdAt,
        isFollowing,
      },
      posts,
      videos,
    });
  } catch (err) {
    next(err);
  }
};

// @route  GET /api/auth/users  — returns users NOT yet followed (for suggestions)
exports.getUsers = async (req, res, next) => {
  try {
    const me = await User.findById(req.user._id).select('following');
    const excludeIds = [req.user._id, ...(me.following || [])];

    // Fetch all users not followed and not self
    const users = await User.find(
      { _id: { $nin: excludeIds }, isActive: true },
      'firstName lastName penName avatar followers'
    ).sort({ createdAt: -1 });

    // Shuffle so every user sees a different order
    const shuffled = users.sort(() => Math.random() - 0.5);

    const result = shuffled.map(u => ({
      _id: u._id,
      firstName: u.firstName,
      lastName: u.lastName,
      penName: u.penName,
      avatar: u.avatar,
      followersCount: u.followers.length,
      isFollowing: false,
    }));

    res.status(200).json({ success: true, users: result });
  } catch (err) {
    next(err);
  }
};

// @route  PUT /api/auth/follow/:id
exports.toggleFollow = async (req, res, next) => {
  try {
    const targetId = req.params.id;
    const myId = req.user._id;

    if (targetId === myId.toString()) {
      return res.status(400).json({ success: false, message: 'You cannot follow yourself' });
    }

    const me = await User.findById(myId);
    const isFollowing = me.following.map(id => id.toString()).includes(targetId);

    if (isFollowing) {
      // Unfollow
      await User.findByIdAndUpdate(myId, { $pull: { following: targetId } });
      await User.findByIdAndUpdate(targetId, { $pull: { followers: myId } });
    } else {
      // Follow
      await User.findByIdAndUpdate(myId, { $addToSet: { following: targetId } });
      await User.findByIdAndUpdate(targetId, { $addToSet: { followers: myId } });
    }

    res.status(200).json({ success: true, isFollowing: !isFollowing });
  } catch (err) {
    next(err);
  }
};

// @route  GET /api/auth/following
exports.getFollowing = async (req, res, next) => {
  try {
    const me = await User.findById(req.user._id)
      .populate('following', 'firstName lastName penName avatar followers');

    const users = (me.following || []).map(u => ({
      _id: u._id,
      firstName: u.firstName,
      lastName: u.lastName,
      penName: u.penName,
      avatar: u.avatar,
      followersCount: u.followers.length,
      isFollowing: true,
    }));

    res.status(200).json({ success: true, users });
  } catch (err) {
    next(err);
  }
};

// @route  PUT /api/auth/change-password
exports.changePassword = async (req, res, next) => {
  try {
    const user = await User.findById(req.user._id).select('+password');
    const { currentPassword, newPassword } = req.body;

    if (user.password && !(await user.matchPassword(currentPassword))) {
      return res.status(401).json({ success: false, message: 'Current password is incorrect' });
    }

    user.password = newPassword;
    await user.save();
    invalidateUserCache(req.user._id);
    sendTokenResponse(user, 200, res);
  } catch (err) {
    next(err);
  }
};
