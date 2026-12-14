const express = require('express');
const router = express.Router();
const {
  uploadVideo, getAllVideos, getMyVideos,
  getVideo, deleteVideo, toggleLike,
} = require('../controllers/videoController');
const { protect } = require('../middleware/auth');
const { uploadVideo: videoUpload } = require('../config/cloudinary');

router.get('/', getAllVideos);
router.get('/my', protect, getMyVideos);
router.get('/:id', getVideo);

router.post('/', protect, videoUpload.single('video'), uploadVideo);
router.delete('/:id', protect, deleteVideo);
router.put('/:id/like', protect, toggleLike);

module.exports = router;
