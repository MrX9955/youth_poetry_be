const Post = require('../models/Post');
const ReadingPosition = require('../models/ReadingPosition');

// Use the id as a tie-breaker when several posts share a timestamp.
function findPiece(cursor, direction = -1) {
  const op = direction === 1 ? '$gt' : '$lt';
  const query = { isPublished: true, type: { $in: ['text', 'image'] } };
  if (cursor) {
    query.$or = [
      { createdAt: { [op]: cursor.time } },
      { createdAt: cursor.time, _id: { [op]: cursor.post } },
    ];
  }
  return Post.findOne(query)
    .sort({ createdAt: direction, _id: direction })
    .select('author title content tags type fileUrl createdAt')
    .populate('author', 'firstName penName')
    .lean();
}

const mark = post => ({ time: post.createdAt, post: post._id });

async function choose(position) {
  if (position.newest) {
    // Drain new arrivals in publication order so a burst cannot skip a poet.
    const fresh = await findPiece(position.newest, 1);
    if (fresh) {
      position.newest = mark(fresh);
      return fresh;
    }
    const older = await findPiece(position.oldest);
    if (older) {
      position.oldest = mark(older);
      return older;
    }
  }

  // First visit or a completed pass through all available writing.
  const latest = await findPiece();
  if (!latest) return null;
  position.newest = mark(latest);
  const next = position.last?.equals(latest._id) && await findPiece(position.newest);
  position.oldest = mark(next || latest);
  return next || latest;
}

exports.nextReading = async (req, res, next) => {
  try {
    const _id = req.user._id;
    for (let attempt = 0; attempt < 4; attempt++) {
      const position = await ReadingPosition.findById(_id) || new ReadingPosition({ _id });
      const post = await choose(position);
      if (!post) return res.json({ post: null });
      position.last = post._id;
      try {
        await position.save();
        return res.json({ post });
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
