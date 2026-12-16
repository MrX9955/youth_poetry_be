const express = require('express');
const router = express.Router();
const {
  register, login, googleLogin, googleSignup, getMe,
  updateProfile, forgotPassword, resetPassword, changePassword,
  getUsers, toggleFollow, getFollowing, getUserProfile,
  sendOtp, verifyOtp,
} = require('../controllers/authController');
const { protect } = require('../middleware/auth');
const { uploadDocument, uploadImage } = require('../config/cloudinary');

router.post('/send-otp', sendOtp);
router.post('/verify-otp', verifyOtp);
router.post('/register', register);
router.post('/login', login);
router.post('/google', googleLogin);
router.post('/google-signup', googleSignup);
router.get('/me', protect, getMe);
router.get('/users', protect, getUsers);
router.get('/following', protect, getFollowing);
router.get('/profile/:id', protect, getUserProfile);
router.put('/follow/:id', protect, toggleFollow);
router.put('/profile', protect, uploadImage.single('avatar'), updateProfile);
router.post('/forgot-password', forgotPassword);
router.put('/reset-password/:token', resetPassword);
router.put('/change-password', protect, changePassword);

module.exports = router;
