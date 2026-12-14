const mongoose = require('mongoose');

const videoSchema = new mongoose.Schema(
  {
    author: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    title: { type: String, trim: true, maxlength: 200 },
    description: { type: String, trim: true, maxlength: 500 },
    videoUrl: { type: String, required: true },
    videoPublicId: { type: String, required: true },
    thumbnail: { type: String, default: '' },
    duration: { type: Number, default: 0 }, // seconds
    tags: [{ type: String, trim: true }],
    isPublished: { type: Boolean, default: true },
    likes: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    views: { type: Number, default: 0 },
    isReported: { type: Boolean, default: false },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Video', videoSchema);
