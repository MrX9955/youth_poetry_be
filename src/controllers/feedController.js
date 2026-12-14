const User  = require('../models/User');
const Post  = require('../models/Post');
const Video = require('../models/Video');

// @route  GET /api/feed
// Returns text + image posts and videos from followed users.
// PDF posts are excluded from feed — they appear on user profiles only.
exports.getFeed = async (req, res, next) => {
  try {
    const { page = 1, limit = 10 } = req.query;
    const skip = (Number(page) - 1) * Number(limit);

    const me = await User.findById(req.user._id).select('following');
    const followingIds = me.following;

    if (!followingIds.length) {
      return res.status(200).json({ success: true, items: [], total: 0, hasMore: false });
    }

    // Posts — text and image only (NO pdf)
    const posts = await Post.find({
      author:      { $in: followingIds },
      isPublished: true,
      type:        { $in: ['text', 'image'] },
    })
      .populate('author', 'firstName lastName penName avatar')
      .sort({ createdAt: -1 })
      .limit(Number(limit) * 3);

    // Videos
    const videos = await Video.find({
      author:      { $in: followingIds },
      isPublished: true,
    })
      .populate('author', 'firstName lastName penName avatar')
      .sort({ createdAt: -1 })
      .limit(Number(limit) * 3);

    const postItems = posts.map(p => ({
      _id:       p._id,
      kind:      'post',
      type:      p.type,
      author:    p.author,
      title:     p.title,
      content:   p.content,
      fileUrl:   p.fileUrl,
      thumbnail: p.thumbnail,
      tags:      p.tags,
      likes:     p.likes,
      views:     p.views,
      createdAt: p.createdAt,
    }));

    const videoItems = videos.map(v => ({
      _id:       v._id,
      kind:      'video',
      type:      'video',
      author:    v.author,
      title:     v.title,
      content:   v.description,
      fileUrl:   v.videoUrl,
      thumbnail: v.thumbnail,
      tags:      v.tags,
      likes:     v.likes,
      views:     v.views,
      createdAt: v.createdAt,
    }));

    const merged = [...postItems, ...videoItems].sort(
      (a, b) => new Date(b.createdAt) - new Date(a.createdAt)
    );

    const total     = merged.length;
    const paginated = merged.slice(skip, skip + Number(limit));

    res.status(200).json({
      success: true,
      items:   paginated,
      total,
      hasMore: skip + paginated.length < total,
    });
  } catch (err) {
    next(err);
  }
};
