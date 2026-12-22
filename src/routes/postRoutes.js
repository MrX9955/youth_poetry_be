const express = require('express');
const router = express.Router();
const {
  createTextPost, uploadPDF, uploadImage,
  getMyPosts, getAllPosts, getPost,
  updatePost, deletePost, toggleLike,
} = require('../controllers/postController');
const { protect } = require('../middleware/auth');
const { nextReading } = require('../controllers/readingController');
const { uploadPDF: pdfUpload, uploadImage: imgUpload } = require('../config/cloudinary');

router.get('/', getAllPosts);
router.get('/my', protect, getMyPosts);
router.get('/:id', getPost);

router.post('/text', protect, createTextPost);
router.post('/reading/next', protect, nextReading);
router.post('/pdf', protect, pdfUpload.single('file'), uploadPDF);
router.post('/image', protect, imgUpload.single('file'), uploadImage);

router.put('/:id', protect, updatePost);
router.delete('/:id', protect, deletePost);
router.put('/:id/like', protect, toggleLike);

module.exports = router;
