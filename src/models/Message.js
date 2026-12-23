const mongoose = require('mongoose');

const messageSchema = new mongoose.Schema(
  {
    sender:   { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    receiver: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    text:     { type: String, required: true, trim: true, maxlength: 2000 },
    read:     { type: Boolean, default: false },
    editedAt: Date,
  },
  { timestamps: true }
);

// Index for fast conversation lookup
messageSchema.index({ sender: 1, receiver: 1, createdAt: -1 });

module.exports = mongoose.model('Message', messageSchema);
