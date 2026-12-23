const Post = require('../models/Post');
const ReadingPosition = require('../models/ReadingPosition');

// Use the id as a tie-breaker when several posts share a timestamp.
function findRows(cursor, direction, limit) {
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

// Older editors published one record per page. Only combine complete,
// sequential runs from the same author, leaving the stored originals intact.
async function continuousPosts(rows, resolved = new Map()) {
  const result = [];
  for (const row of rows) {
    const id = String(row._id);
    const match = row.type === 'text' && row.title?.match(/^(.*)\(Page (\d+) of (\d+)\)$/);
    const count = match && Number(match[3]);
    if (row.author && count >= 2 && count <= 100 && !resolved.has(id)) {
      const titles = Array.from({length: count}, (_, i) => match[1] + '(Page ' + (i+1) + ' of ' + count + ')');
      const time = row.createdAt.getTime();
      const pages = await Post.find({
        author: row.author._id, isPublished: true, type: 'text', title: { $in: titles },
        createdAt: { $gte: new Date(time - 300000), $lte: new Date(time + 300000) },
      }).select('title content createdAt').sort({createdAt: 1, _id: 1}).limit(count + 1).lean();
      if (pages.length === count && pages.every((p,i) => p.title === titles[i]) &&
          pages[count-1].createdAt - pages[0].createdAt <= 300000) {
        for (const page of pages) resolved.set(String(page._id), null);
        resolved.set(String(pages[0]._id), {
          title: match[1].trim(), content: pages.map(p => p.content).join('\n\n'),
        });
      }
    }
    if (!resolved.has(id)) result.push(row);
    else if (resolved.get(id)) result.push({ ...row, ...resolved.get(id) });
  }
  return result;
}

async function findPieces(cursor, direction, limit) {
  const pieces = [];
  const resolved = new Map();
  while (pieces.length < limit) {
    const size = pieces.length || resolved.size ? Math.max(10, limit) : limit;
    const rows = await findRows(cursor, direction, size);
    pieces.push(...await continuousPosts(rows, resolved));
    if (rows.length < size) break;
    cursor = mark(rows[rows.length - 1]);
  }
  return pieces.slice(0, limit);
}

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

// Moving backward must not advance the reader's new-post cursor.
exports.previousReading = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!/^[a-f\d]{24}$/i.test(id)) return res.status(400).json({ message: 'Invalid post ID' });
    const current = await Post.findById(id).select('createdAt').lean();
    const posts = await findPieces(current && mark(current), 1, 5);
    if (current && posts.length < 5) {
      const start = await findPieces(null, 1, 5 - posts.length);
      for (const post of start) {
        if (post._id.equals(current._id)) break;
        posts.push(post);
      }
    }
    res.json({ posts });
  } catch (err) {
    next(err);
  }
};

// Restore the small slice evicted from the browser during a long backward run.
exports.readingHistory = async (req, res, next) => {
  try {
    const ids = String(req.query.ids || '').split(',');
    if (ids.length > 5 || ids.some(id => !/^[a-f\d]{24}$/.test(id))) {
      return res.status(400).json({ message: 'Invalid post IDs' });
    }
    const posts = await Post.find({ _id: { $in: ids }, isPublished: true, type: { $in: ['text', 'image'] } })
      .select('author title content tags type fileUrl createdAt')
      .populate('author', 'firstName penName').lean();
    const byId = new Map((await continuousPosts(posts)).map(post => [String(post._id), post]));
    res.json({ posts: ids.map(id => byId.get(id)).filter(Boolean) });
  } catch (err) {
    next(err);
  }
};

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
