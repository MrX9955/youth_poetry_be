const router = require('express').Router({ mergeParams: true });
const mongoose = require('mongoose');
const Post = require('../models/Post');
const Video = require('../models/Video');
const { protect } = require('../middleware/auth');

const schema = new mongoose.Schema({
  target: { type: mongoose.Schema.Types.ObjectId, required: true },
  author: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  text: { type: String, trim: true, required: true, maxlength: 2000 },
  editedAt: Date,
}, { timestamps: true });
schema.index({ target: 1, _id: -1 });
const Comment = mongoose.model('Comment', schema);
const fields = 'penName firstName lastName';

router.use(protect, async (req, res, next) => {
  try {
    const { id } = req.params;
    const model = req.query.video === '1' ? Video : Post;
    if (!mongoose.isObjectIdOrHexString(id) || !await model.exists({ _id: id, isPublished: true })) {
      return res.status(404).json({ message: 'Post unavailable.' });
    }
    if (req.method !== 'GET') {
      const text = req.body?.text;
      if (typeof text !== 'string' || !text.trim() || text.trim().length > 2000) {
        return res.status(400).json({ message: 'Enter a comment of up to 2000 characters.' });
      }
    }
    next();
  } catch (err) { next(err); }
});

router.get('/', async (req, res, next) => {
  try {
    const query = { target: req.params.id };
    if (req.query.before) {
      if (!mongoose.isObjectIdOrHexString(req.query.before)) return res.sendStatus(400);
      query._id = { $lt: req.query.before };
    }
    const comments = await Comment.find(query).sort({ _id: -1 }).limit(31).populate('author', fields);
    res.json({ comments: comments.slice(0, 30), more: comments.length > 30 });
  } catch (err) { next(err); }
});

router.post('/', async (req, res, next) => {
  try {
    const comment = await Comment.create({ target: req.params.id, author: req.user._id, text: req.body.text });
    res.status(201).json({ comment: await comment.populate('author', fields) });
  } catch (err) { next(err); }
});

router.put('/:commentId', async (req, res, next) => {
  try {
    const comment = await Comment.findOneAndUpdate(
      { _id: req.params.commentId, target: req.params.id, author: req.user._id },
      { text: req.body.text.trim(), editedAt: new Date() }, { new: true, runValidators: true }
    ).populate('author', fields);
    if (!comment) return res.status(404).json({ message: 'Comment unavailable.' });
    res.json({ comment });
  } catch (err) { next(err); }
});

module.exports = router;
