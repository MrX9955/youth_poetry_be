const Post = require('../models/Post');
const ReadingPosition = require('../models/ReadingPosition');

// Use the id as a tie-breaker when several posts share a timestamp.
function findPieces(cursor, direction, limit) {
  const op = direction === 1 ? '$gt' : '$lt';
  const query = { isPublished: true, type: { $in: ['text', 'image'] } };
  if (cursor) {
    query.$or = [
      { createdAt: { [op]: cursor.time } },
      { createdAt: cursor.time, _id: { [op]: cursor.post } },
    ];
  }
  return Post.find(query).limit(limit)
    .sort({ createdAt: direction, _id: direction })
    .select('author title content tags type fileUrl createdAt')
    .populate('author', 'firstName penName')
    .lean();
}

const mark = post => ({ time: post.createdAt, post: post._id });

// Fetch a short window, but only advance the cursor for the displayed post.
async function choose(position, limit) {
  const batch = [];
  if (position.newest) {
    const fresh = await findPieces(position.newest, 1, limit);
    if (fresh.length) {
      position.newest = mark(fresh[0]);
      batch.push(...fresh);
    }
    if (batch.length < limit) {
      const older = await findPieces(position.oldest, -1, limit - batch.length);
      if (!batch.length && older.length) position.oldest = mark(older[0]);
      batch.push(...older);
    }
  }

  if (batch.length < limit) {
    const latest = await findPieces(null, -1, limit - batch.length + 1);
    if (!latest.length) return batch;
    const last = batch.length ? batch[batch.length - 1]._id : position.last;
    const offset = latest.length > 1 && last?.equals(latest[0]._id) ? 1 : 0;
    if (!batch.length) {
      position.newest = mark(latest[0]);
      position.oldest = mark(latest[offset]);
    }
    if (latest.length > 1 || !batch.length) batch.push(...latest.slice(offset));
  }
  return batch.slice(0, limit);
}

exports.nextReading = async (req, res, next) => {
  try {
    const _id = req.user._id;
    for (let attempt = 0; attempt < 4; attempt++) {
      const position = await ReadingPosition.findById(_id) || new ReadingPosition({ _id });
      const [post, ...upcoming] = await choose(position, req.body?.preview ? 5 : 1);
      // A different tab or a new publication may have changed the next post.
      if (req.body?.expected && req.body.expected !== post?._id.toString()) {
        return res.json({ stale: true });
      }
      if (!post) return res.json({ post: null });
      position.last = post._id;
      try {
        await position.save();
        return res.json({ post, upcoming });
      } catch (err) {
        // Another tab advanced the same account or created its first record.
        if (err.name !== 'VersionError' && err.code !== 11000) throw err;
      }
    }
    return res.status(409).json({ message: 'Please retry loading the next post.' });
  } catch (err) {
    next(err);
  }
};
