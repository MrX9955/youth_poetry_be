const express = require('express');
const router = express.Router();
const {
  register, login, googleLogin, googleSignup, getMe,
  updateProfile, forgotPassword, resetPassword, changePassword,
  getUsers, toggleFollow, getFollowing, getUserProfile,
  sendOtp, verifyOtp,
} = require('../controllers/authController');
const { protect } = require('../middleware/auth');
const validatePassword = require('../middleware/password');
const { optionalMobile } = require('../middleware/mobile');
const { uploadDocument, uploadImage } = require('../config/cloudinary');

router.post('/send-otp', sendOtp);
router.post('/verify-otp', verifyOtp);
router.post('/register', validatePassword('password'), optionalMobile, register);
router.post('/login', login);
router.post('/google', googleLogin);
router.post('/google-signup', googleSignup);
router.get('/me', protect, getMe);
router.get('/users', protect, getUsers);
router.get('/following', protect, getFollowing);
router.get('/profile/:id', protect, getUserProfile);
router.put('/follow/:id', protect, toggleFollow);
router.put('/profile', protect, uploadImage.single('avatar'), optionalMobile, updateProfile);
router.post('/forgot-password', forgotPassword);
router.put('/reset-password/:token', validatePassword('password'), resetPassword);
router.put('/change-password', protect, validatePassword('newPassword'), changePassword);

module.exports = router;
