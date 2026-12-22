const mongoose = require('mongoose');

const cursor = new mongoose.Schema({
  time: Date,
  post: mongoose.Schema.Types.ObjectId,
}, { _id: false });

// One compact record per reader, regardless of how many posts they read.
module.exports = mongoose.model('ReadingPosition', new mongoose.Schema({
  _id: mongoose.Schema.Types.ObjectId,
  newest: cursor,
  oldest: cursor,
  last: mongoose.Schema.Types.ObjectId,
}, { optimisticConcurrency: true }));
