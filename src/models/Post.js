const mongoose = require('mongoose');

const postSchema = new mongoose.Schema(
  {
    author: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    type: {
      type: String,
      enum: ['text', 'pdf', 'image'],
      required: true,
    },
    title: { type: String, trim: true, maxlength: 200 },
    mergedTitle: { type: String, trim: true, maxlength: 200 },
    content: { type: String, trim: true }, // for text posts
    fileUrl: { type: String },             // for pdf / image
    filePublicId: { type: String },        // cloudinary public_id for deletion
    fileName: { type: String },            // original file name
    thumbnail: { type: String },           // thumbnail for pdf / image preview
    tags: [{ type: String, trim: true }],
    isPublished: { type: Boolean, default: true },
    likes: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    views: { type: Number, default: 0 },
    isReported: { type: Boolean, default: false },
  },
  { timestamps: true }
);

// Text index for search
postSchema.index({ title: 'text', content: 'text', tags: 'text' });
postSchema.index({ isPublished: 1, createdAt: -1, _id: -1 });

module.exports = mongoose.model('Post', postSchema);
