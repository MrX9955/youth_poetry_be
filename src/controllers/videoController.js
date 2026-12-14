const Video = require('../models/Video');
const { cloudinary, uploadToCloudinary } = require('../config/cloudinary');

// @route  POST /api/videos
exports.uploadVideo = async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ success: false, message: 'Video file is required' });

    const result = await uploadToCloudinary(req.file.buffer, {
      folder: 'youth_poetry/videos',
      resource_type: 'video',
    });

    const { title, description, tags } = req.body;
    const video = await Video.create({
      author: req.user._id,
      title: title || 'Untitled',
      description: description || '',
      videoUrl: result.secure_url,
      videoPublicId: result.public_id,
      tags: tags ? tags.split(',').map((t) => t.trim()) : [],
    });

    const populated = await video.populate('author', 'firstName lastName penName avatar');
    res.status(201).json({ success: true, video: populated });
  } catch (err) {
    next(err);
  }
};

// @route  GET /api/videos
exports.getAllVideos = async (req, res, next) => {
  try {
    const { page = 1, limit = 10 } = req.query;
    const skip = (Number(page) - 1) * Number(limit);
    const videos = await Video.find({ isPublished: true })
      .populate('author', 'firstName lastName penName avatar')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(Number(limit));
    const total = await Video.countDocuments({ isPublished: true });
    res.status(200).json({ success: true, count: videos.length, total, videos });
  } catch (err) {
    next(err);
  }
};

// @route  GET /api/videos/my
exports.getMyVideos = async (req, res, next) => {
  try {
    const videos = await Video.find({ author: req.user._id })
      .populate('author', 'firstName lastName penName avatar')
      .sort({ createdAt: -1 });
    res.status(200).json({ success: true, count: videos.length, videos });
  } catch (err) {
    next(err);
  }
};

// @route  GET /api/videos/:id
exports.getVideo = async (req, res, next) => {
  try {
    const video = await Video.findById(req.params.id).populate('author', 'firstName lastName penName avatar');
    if (!video) return res.status(404).json({ success: false, message: 'Video not found' });
    video.views += 1;
    await video.save();
    res.status(200).json({ success: true, video });
  } catch (err) {
    next(err);
  }
};

// @route  DELETE /api/videos/:id
exports.deleteVideo = async (req, res, next) => {
  try {
    const video = await Video.findById(req.params.id);
    if (!video) return res.status(404).json({ success: false, message: 'Video not found' });
    if (video.author.toString() !== req.user._id.toString() && req.user.role !== 'admin') {
      return res.status(403).json({ success: false, message: 'Not authorized' });
    }
    await cloudinary.uploader.destroy(video.videoPublicId, { resource_type: 'video' });
    await video.deleteOne();
    res.status(200).json({ success: true, message: 'Video deleted' });
  } catch (err) {
    next(err);
  }
};

// @route  PUT /api/videos/:id/like
exports.toggleLike = async (req, res, next) => {
  try {
    const video = await Video.findById(req.params.id);
    if (!video) return res.status(404).json({ success: false, message: 'Video not found' });
    const userId = req.user._id.toString();
    const idx = video.likes.findIndex((id) => id.toString() === userId);
    if (idx === -1) video.likes.push(req.user._id);
    else video.likes.splice(idx, 1);
    await video.save();
    res.status(200).json({ success: true, likes: video.likes.length, liked: idx === -1 });
  } catch (err) {
    next(err);
  }
};
