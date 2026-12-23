const Post = require('../models/Post');
const continuousPosts = require('../models/continuousPosts');
const { cloudinary, uploadToCloudinary } = require('../config/cloudinary');

// @route  POST /api/posts/text
exports.createTextPost = async (req, res, next) => {
  try {
    const { title, content, tags } = req.body;
    if (!content) return res.status(400).json({ success: false, message: 'Content is required' });

    const post = await Post.create({
      author: req.user._id,
      type: 'text',
      title,
      content,
      tags: tags ? tags.split(',').map((t) => t.trim()) : [],
    });

    const populated = await post.populate('author', 'firstName lastName penName avatar');
    res.status(201).json({ success: true, post: populated });
  } catch (err) {
    next(err);
  }
};

// @route  POST /api/posts/pdf
exports.uploadPDF = async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ success: false, message: 'PDF file is required' });

    const result = await uploadToCloudinary(req.file.buffer, {
      folder: 'youth_poetry/pdfs',
      resource_type: 'auto',
      access_mode: 'public',
      type: 'upload',
      format: 'pdf',
    });

    const { title, tags } = req.body;
    const post = await Post.create({
      author: req.user._id,
      type: 'pdf',
      title: title || req.file.originalname,
      fileUrl: result.secure_url,
      filePublicId: result.public_id,
      fileName: req.file.originalname,
      tags: tags ? tags.split(',').map((t) => t.trim()) : [],
    });

    const populated = await post.populate('author', 'firstName lastName penName avatar');
    res.status(201).json({ success: true, post: populated });
  } catch (err) {
    next(err);
  }
};

// @route  POST /api/posts/image
exports.uploadImage = async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ success: false, message: 'Image file is required' });

    const result = await uploadToCloudinary(req.file.buffer, {
      folder: 'youth_poetry/images',
      transformation: [{ quality: 'auto', fetch_format: 'auto' }],
    });

    const { title, tags } = req.body;
    const post = await Post.create({
      author: req.user._id,
      type: 'image',
      title: title || req.file.originalname,
      fileUrl: result.secure_url,
      filePublicId: result.public_id,
      fileName: req.file.originalname,
      tags: tags ? tags.split(',').map((t) => t.trim()) : [],
    });

    const populated = await post.populate('author', 'firstName lastName penName avatar');
    res.status(201).json({ success: true, post: populated });
  } catch (err) {
    next(err);
  }
};

// @route  GET /api/posts/my
exports.getMyPosts = async (req, res, next) => {
  try {
    const { type } = req.query;
    const query = { author: req.user._id };
    if (type) query.type = type;

    const rows = await Post.find(query)
      .populate('author', 'firstName lastName penName avatar')
      .sort({ createdAt: -1 }).lean();
    const posts = type === 'text' && req.query.group === 'poem'
      ? await continuousPosts(rows, new Map(), true) : rows;

    res.status(200).json({ success: true, count: posts.length, posts });
  } catch (err) {
    next(err);
  }
};

// @route  GET /api/posts
exports.getAllPosts = async (req, res, next) => {
  try {
    const { type, page = 1, limit = 12, search } = req.query;
    const query = { isPublished: true };
    if (type) query.type = type;
    if (search) query.$text = { $search: search };

    const skip = (Number(page) - 1) * Number(limit);
    const posts = await Post.find(query)
      .populate('author', 'firstName lastName penName avatar')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(Number(limit));

    const total = await Post.countDocuments(query);
    res.status(200).json({ success: true, count: posts.length, total, posts });
  } catch (err) {
    next(err);
  }
};

// @route  GET /api/posts/:id
exports.getPost = async (req, res, next) => {
  try {
    const post = await Post.findById(req.params.id).populate('author', 'firstName lastName penName avatar');
    if (!post) return res.status(404).json({ success: false, message: 'Post not found' });
    post.views += 1;
    await post.save();
    res.status(200).json({ success: true, post });
  } catch (err) {
    next(err);
  }
};

// @route  PUT /api/posts/:id
exports.updatePost = async (req, res, next) => {
  try {
    const post = await Post.findById(req.params.id);
    if (!post) return res.status(404).json({ success: false, message: 'Post not found' });
    if (post.author.toString() !== req.user._id.toString()) {
      return res.status(403).json({ success: false, message: 'Not authorized' });
    }
    if (post.type !== 'text') return res.status(400).json({ message: 'Only text posts can be edited.' });
    const { title, content, tags } = req.body;
    if (typeof content !== 'string' || !content.trim() ||
        (title !== undefined && (typeof title !== 'string' || title.trim().length > 200)) ||
        (tags !== undefined && typeof tags !== 'string')) {
      return res.status(400).json({ message: 'Enter text and a title of at most 200 characters.' });
    }
    const [piece] = await continuousPosts([post.toObject()], new Map(), true);
    if (!piece) return res.status(409).json({ message: 'Open the complete poem in My Files.' });
    // Keep the original page titles as grouping keys. Page one holds the full revision.
    if (piece.pageIds) post.mergedTitle = title ?? piece.title;
    else if (title !== undefined) post.title = title;
    post.content = content;
    if (tags !== undefined) post.tags = tags.split(',').map(t => t.trim()).filter(Boolean);
    await post.save();
    res.json({ success: true, post: { ...post.toObject(), title: post.mergedTitle ?? post.title } });
  } catch (err) {
    next(err);
  }
};

// @route  DELETE /api/posts/:id
exports.deletePost = async (req, res, next) => {
  try {
    const post = await Post.findById(req.params.id);
    if (!post) return res.status(404).json({ success: false, message: 'Post not found' });
    if (post.author.toString() !== req.user._id.toString() && req.user.role !== 'admin') {
      return res.status(403).json({ success: false, message: 'Not authorized' });
    }
    if (req.body?.pageIds) {
      const [poem] = await continuousPosts([post.toObject()], new Map(), true);
      const ids = req.body.pageIds;
      if (!poem?.pageIds || !Array.isArray(ids) || ids.length !== poem.pageIds.length ||
          !poem.pageIds.every((id, i) => String(id) === ids[i])) {
        return res.status(409).json({ success: false, message: 'Poem changed. Refresh your files and try again.' });
      }
      await Post.deleteMany({ author: post.author, type: 'text', _id: { $in: poem.pageIds } });
      return res.json({ success: true, message: 'Poem deleted' });
    }
    if (post.filePublicId) {
      const resourceType = post.type === 'pdf' ? 'raw' : 'image';
      await cloudinary.uploader.destroy(post.filePublicId, { resource_type: resourceType });
    }
    await post.deleteOne();
    res.status(200).json({ success: true, message: 'Post deleted' });
  } catch (err) {
    next(err);
  }
};

// @route  PUT /api/posts/:id/like
exports.toggleLike = async (req, res, next) => {
  try {
    const post = await Post.findById(req.params.id);
    if (!post) return res.status(404).json({ success: false, message: 'Post not found' });
    const userId = req.user._id.toString();
    const idx = post.likes.findIndex((id) => id.toString() === userId);
    if (idx === -1) post.likes.push(req.user._id);
    else post.likes.splice(idx, 1);
    await post.save();
    res.status(200).json({ success: true, likes: post.likes.length, liked: idx === -1 });
  } catch (err) {
    next(err);
  }
};
